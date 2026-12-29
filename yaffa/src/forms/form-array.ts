import { FormField } from './form-field';
import { Form } from './form';
import { FieldsMap } from './types';

export type ArrayControl<T = any> = FormField<T> | Form<FieldsMap>;

/**
 * Dynamic array of {@link FormField} or nested {@link Form} controls with combined
 * `value`, `valid`, `dirty`, `touched`, and `pending` state.
 *
 * @example
 * ```ts
 * const tags = new FormArray([new FormField('yaffa'), new FormField('web')]);
 * tags.push(new FormField('ts'));
 * tags.removeAt(0);
 * ```
 */
export class FormArray<C extends ArrayControl = FormField<any>> {
  private _controls: C[] = [];
  private _unsubs = new Map<C, () => void>();
  private _listeners = new Set<(val: unknown[]) => void>();

  constructor(controls: C[] = []) {
    controls.forEach(c => this.push(c));
  }

  public get controls(): readonly C[] {
    return this._controls;
  }

  public get length(): number {
    return this._controls.length;
  }

  public get value(): unknown[] {
    return this._controls.map(c => c.value);
  }

  public get valid(): boolean {
    return this._controls.every(c => c.valid);
  }

  public get invalid(): boolean {
    return !this.valid;
  }

  public get dirty(): boolean {
    return this._controls.some(c => c.dirty);
  }

  public get touched(): boolean {
    return this._controls.some(c => c.touched);
  }

  public get pending(): boolean {
    return this._controls.some(c => c.pending);
  }

  public at(index: number): C | undefined {
    return this._controls[index];
  }

  public push(control: C): void {
    this._controls.push(control);
    const unsub = control.onChange(() => this.notify());
    this._unsubs.set(control, unsub);
    this.notify();
  }

  public insert(index: number, control: C): void {
    this._controls.splice(index, 0, control);
    const unsub = control.onChange(() => this.notify());
    this._unsubs.set(control, unsub);
    this.notify();
  }

  public removeAt(index: number): void {
    const [removed] = this._controls.splice(index, 1);
    if (removed) {
      this._unsubs.get(removed)?.();
      this._unsubs.delete(removed);
      this.notify();
    }
  }

  public clear(): void {
    for (const unsub of this._unsubs.values()) unsub();
    this._unsubs.clear();
    this._controls = [];
    this.notify();
  }

  public markAllAsTouched(): void {
    for (const c of this._controls) {
      if ('markAllAsTouched' in c) c.markAllAsTouched();
      else c.markAsTouched();
    }
  }

  public async validateAsync(): Promise<boolean> {
    const results = await Promise.all(this._controls.map(c => c.validateAsync()));
    return results.every(Boolean);
  }

  public reset(): void {
    this._controls.forEach(c => c.reset());
    this.notify();
  }

  public onChange(fn: (val: unknown[]) => void): () => void {
    this._listeners.add(fn);
    return () => this._listeners.delete(fn);
  }

  private notify(): void {
    const val = this.value;
    this._listeners.forEach(fn => fn(val));
  }
}
