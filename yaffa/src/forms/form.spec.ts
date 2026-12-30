import { describe, it, expect, vi } from 'vitest';
import { effect } from '../core/reactivity/effect';
import { Form } from './form';
import { FormField } from './form-field';
import { FormArray } from './form-array';
import { Validators } from './validators';
import { zodValidator, valibotValidator } from './schema-adapters';

describe('Form & FormField', () => {
  it('validates fields, notifies on markAsTouched, and validates falsy 0', () => {
    const form = new Form({
      title: new FormField('Initial', [Validators.required, Validators.minLength(3)]),
      done: new FormField(false),
      code: new FormField<number>(0, [Validators.minLength(2)])
    });

    expect(form.get('code').invalid).toBe(true);
    expect(form.get('title').valid).toBe(true);

    const listener = vi.fn();
    form.get('title').onChange(listener);
    form.get('title').markAsTouched();
    expect(listener).toHaveBeenCalledTimes(1);

    form.get('title').setValue('Hi');
    expect(form.get('title').valid).toBe(false);

    form.reset();
    expect(form.get('title').value).toBe('Initial');
    expect(form.get('title').valid).toBe(true);
  });

  it('supports async validators, submitted state, FormArray, and Zod/Valibot adapters', async () => {
    const username = new FormField('taken', [Validators.required], [
      async (v) => (v === 'taken' ? { taken: true } : null)
    ]);
    const form = new Form({ username });
    expect(await form.validateAsync()).toBe(false);
    expect(username.errors).toEqual({ taken: true });

    username.setValue('available');
    expect(await form.validateAsync()).toBe(true);

    form.markAsSubmitted();
    expect(form.submitted).toBe(true);
    form.reset();
    expect(form.submitted).toBe(false);

    const arr = new FormArray([new FormField('a'), new FormField('b')]);
    arr.push(new FormField('c'));
    expect(arr.value).toEqual(['a', 'b', 'c']);
    arr.removeAt(1);
    expect(arr.value).toEqual(['a', 'c']);

    const mockZod = {
      safeParse: (val: unknown) =>
        typeof val === 'string' && val.includes('@')
          ? { success: true as const, data: val }
          : { success: false as const, error: { issues: [{ message: 'Invalid email' }] } }
    };
    const zField = new FormField('nope', [zodValidator(mockZod)]);
    expect(zField.invalid).toBe(true);
    expect(zField.errors?.schema).toBe('Invalid email');

    const vField = new FormField('ok', [
      valibotValidator((_s, val) => ({ success: val === 'ok', issues: [{ message: 'Bad' }] }), {})
    ]);
    expect(vField.valid).toBe(true);
  });

  it('passes { http, signal } context to async validators and aborts stale runs', async () => {
    let capturedSignal: AbortSignal | undefined;
    let hasHttp = false;
    let resolveRun!: (v: null) => void;
    const field = new FormField('alice', [], [
      async (_val, { http, signal }) => {
        hasHttp = typeof http.get === 'function';
        capturedSignal = signal;
        return new Promise<null>(r => {
          resolveRun = r;
        });
      }
    ]);

    const pendingRun = field.validateAsync();
    expect(hasHttp).toBe(true);
    expect(capturedSignal).toBeInstanceOf(AbortSignal);
    expect(capturedSignal?.aborted).toBe(false);

    // Calling reset() while in-flight aborts the signal
    field.reset();
    expect(capturedSignal?.aborted).toBe(true);
    resolveRun(null);
    await pendingRun;
  });

  it('invalidates stale validateAsync on setValue, supports nested Form, pending invalid, FormArray dirty, and validator edge cases', async () => {
    let resolveOld!: (e: { taken: true } | null) => void;
    const name = new FormField('valid-name', [Validators.minLength(5)], [
      () => new Promise(r => { resolveOld = r; })
    ]);
    const p = name.validateAsync();
    const form = new Form({ name });
    expect(form.pending).toBe(true);
    expect(form.invalid).toBe(false);

    name.setValue('no');
    resolveOld(null);
    await p;
    expect(name.errors).toHaveProperty('minLength');
    expect(name.valid).toBe(false);

    // Nested Form + FormArray markAsSubmitted does not throw
    const nested = new Form({ city: new FormField('') });
    const tags = new FormArray([new FormField('a')]);
    const parent = new Form({ address: nested, tags });
    expect(tags.dirty).toBe(false);
    tags.push(new FormField('b'));
    expect(tags.dirty).toBe(true);
    tags.removeAt(-1);
    expect(tags.length).toBe(2);

    // FormArray getters are signal-reactive so *for="ctrl of form.controls.tags.controls" re-renders
    const observedCounts: number[] = [];
    const stop = effect(() => {
      observedCounts.push(tags.controls.length);
    });
    expect(observedCounts).toEqual([2]);
    tags.push(new FormField('c'));
    expect(observedCounts).toEqual([2, 3]);
    tags.removeAt(0);
    expect(observedCounts).toEqual([2, 3, 2]);
    tags.clear();
    expect(observedCounts).toEqual([2, 3, 2, 0]);
    stop();
    parent.markAsSubmitted();
    expect(nested.touched).toBe(true);
    parent.destroy();

    // Validator edge cases
    const gPattern = Validators.pattern(/^[a-z]+$/g);
    expect(gPattern('abc')).toBeNull();
    expect(gPattern('def')).toBeNull();
    expect(Validators.required(NaN)).toEqual({ required: true });
    expect(Validators.minLength(3)(['alpha'])).toHaveProperty('minLength');
    expect(Validators.email('user@domain..com')).toEqual({ email: true });
  });
});
