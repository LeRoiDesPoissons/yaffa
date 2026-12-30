import { ref } from '../core/reactivity/ref';
import { FormField } from './form-field';
import { Form } from './form';
import { FieldsMap } from './types';

export type ArrayControl<T = any> = FormField<T> | Form<FieldsMap> | FormArray<any>;

interface ArrayEntry<C extends ArrayControl> {
  control: C;
  unsub: () => void;
}

/**
 * Dynamic array of {@link FormField}, nested {@link Form}, or nested `FormArray` controls with combined
 * `value`, `valid`, `invalid`, `dirty`, `touched`, and `pending` state.
 */
export class FormArray<C extends ArrayControl = FormField<any>> {
  private _entries: ArrayEntry<C>[] = [];
  private _listeners = new Set<(val: Array<C['value']>) => void>();
  private _dirty = false;
  private _batching = false;
  private _version = ref(0);

  constructor(controls: C[] = []) {
    controls.forEach(c => this.insertInternal(this._entries.length, c));
    this._dirty = false;
  }

  public get controls(): readonly C[] {
    this._version();
    return this._entries.map(e => e.control);
  }

  public get length(): number {
    this._version();
    return this._entries.length;
  }

  public get value(): Array<C['value']> {
    this._version();
    return this._entries.map(e => e.control.value);
  }

  public get valid(): boolean {
    this._version();
    return this._entries.every(e => e.control.valid);
  }

  public get invalid(): boolean {
    this._version();
    return this._entries.some(e => e.control.invalid);
  }

  public get dirty(): boolean {
    this._version();
    return this._dirty || this._entries.some(e => e.control.dirty);
  }

  public get touched(): boolean {
    this._version();
    return this._entries.some(e => e.control.touched);
  }

  public get pending(): boolean {
    this._version();
    return this._entries.some(e => e.control.pending);
  }

  public at(index: number): C | undefined {
    this._version();
    return this._entries[index]?.control;
  }

  /** Partially updates existing controls by index without resizing the array. */
  public patchValue(values: Array<C['value']>): void {
    if (!Array.isArray(values)) return;
    this._batching = true;
    try {
      for (let i = 0; i < Math.min(values.length, this._entries.length); i++) {
        const ctrl = this._entries[i].control;
        if ('patchValue' in ctrl && typeof (ctrl as { patchValue?: (v: unknown) => void }).patchValue === 'function') {
          (ctrl as { patchValue: (v: unknown) => void }).patchValue(values[i]);
        } else if ('setValue' in ctrl && typeof (ctrl as { setValue?: (v: unknown) => void }).setValue === 'function') {
          (ctrl as { setValue: (v: unknown) => void }).setValue(values[i]);
        }
      }
    } finally {
      this._batching = false;
    }
    this.notify();
  }

  private insertInternal(index: number, control: C): void {
    const unsub = control.onChange(() => {
      if (!this._batching) this.notify();
    });
    this._entries.splice(index, 0, { control, unsub });
  }

  public push(control: C): void {
    this._dirty = true;
    this.insertInternal(this._entries.length, control);
    this.notify();
  }

  public insert(index: number, control: C): void {
    const clamped = Math.max(0, Math.min(index, this._entries.length));
    this._dirty = true;
    this.insertInternal(clamped, control);
    this.notify();
  }

  public removeAt(index: number): void {
    if (index < 0 || index >= this._entries.length) return;
    const [removed] = this._entries.splice(index, 1);
    if (removed) {
      this._dirty = true;
      removed.unsub();
      if ('destroy' in removed.control && typeof (removed.control as { destroy?: () => void }).destroy === 'function') {
        (removed.control as { destroy: () => void }).destroy();
      }
      this.notify();
    }
  }

  public clear(): void {
    if (this._entries.length === 0) return;
    this._dirty = true;
    for (const entry of this._entries) {
      entry.unsub();
      if ('destroy' in entry.control && typeof (entry.control as { destroy?: () => void }).destroy === 'function') {
        (entry.control as { destroy: () => void }).destroy();
      }
    }
    this._entries = [];
    this.notify();
  }

  public markAsTouched(): void {
    this.markAllAsTouched();
  }

  public markAllAsTouched(): void {
    const wasBatching = this._batching;
    this._batching = true;
    try {
      for (const { control } of this._entries) {
        if ('markAllAsTouched' in control) control.markAllAsTouched();
        else control.markAsTouched();
      }
    } finally {
      this._batching = wasBatching;
    }
    if (!wasBatching) this.notify();
  }

  public async validateAsync(): Promise<boolean> {
    const results = await Promise.all(this._entries.map(e => e.control.validateAsync()));
    return results.every(Boolean);
  }

  public reset(values?: Array<C['value']>): void {
    this._dirty = false;
    this._batching = true;
    try {
      this._entries.forEach((e, idx) => {
        if (values && idx < values.length) {
          e.control.reset(values[idx] as never);
        } else {
          e.control.reset();
        }
      });
    } finally {
      this._batching = false;
    }
    this.notify();
  }

  public onChange(fn: (val: Array<C['value']>) => void): () => void {
    this._listeners.add(fn);
    return () => this._listeners.delete(fn);
  }

  public destroy(): void {
    for (const entry of this._entries) {
      entry.unsub();
      if ('destroy' in entry.control && typeof (entry.control as { destroy?: () => void }).destroy === 'function') {
        (entry.control as { destroy: () => void }).destroy();
      }
    }
    this._entries = [];
    this._listeners.clear();
  }

  private notify(): void {
    this._version.update(v => v + 1);
    const val = this._entries.map(e => e.control.value);
    this._listeners.forEach(fn => fn(val));
  }
}
