import { describe, it, expect, vi } from 'vitest';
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
    const field = new FormField('alice', [], [
      async (_val, { http, signal }) => {
        hasHttp = typeof http.get === 'function';
        capturedSignal = signal;
        return null;
      }
    ]);

    expect(await field.validateAsync()).toBe(true);
    expect(hasHttp).toBe(true);
    expect(capturedSignal).toBeInstanceOf(AbortSignal);
    expect(capturedSignal?.aborted).toBe(false);

    // Calling reset() aborts the signal
    field.reset();
    expect(capturedSignal?.aborted).toBe(true);
  });
});
