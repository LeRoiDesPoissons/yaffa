import { ref } from "../core/reactivity/ref";
import { FieldsMap, FormValue } from "./types";

/**
 * Reactive form group aggregating a map of {@link FormField}, nested {@link Form}, or `FormArray` controls
 * with combined validity, dirty, touched, pending, and submitted state.
 */
export class Form<T extends FieldsMap = FieldsMap> {
  private _listeners = new Set<(val: FormValue<T>) => void>();
  private _childUnsubs: Array<() => void> = [];
  private _batching = false;
  private _submittedRef = ref(false);

  public get submitted(): boolean {
    return this._submittedRef();
  }

  public set submitted(val: boolean) {
    this._submittedRef.set(Boolean(val));
  }

  constructor(public readonly controls: T) {
    for (const ctrl of Object.values(controls)) {
      this._childUnsubs.push(
        ctrl.onChange(() => {
          if (!this._batching) {
            this._listeners.forEach(fn => fn(this.value));
          }
        })
      );
    }
  }

  public get value(): FormValue<T> {
    const result: Record<string, unknown> = {};
    for (const [key, ctrl] of Object.entries(this.controls)) {
      result[key] = ctrl.value;
    }
    return result as FormValue<T>;
  }

  public get valid(): boolean {
    return Object.values(this.controls).every(c => c.valid);
  }

  public get invalid(): boolean {
    return Object.values(this.controls).some(c => c.invalid);
  }

  public get dirty(): boolean {
    return Object.values(this.controls).some(c => c.dirty);
  }

  public get touched(): boolean {
    return Object.values(this.controls).some(c => c.touched);
  }

  public get pending(): boolean {
    return Object.values(this.controls).some(c => 'pending' in c && Boolean((c as { pending?: boolean }).pending));
  }

  public markAsTouched() {
    this.markAllAsTouched();
  }

  public markAsSubmitted() {
    this.submitted = true;
    this._batching = true;
    try {
      this.markAllAsTouched();
    } finally {
      this._batching = false;
    }
    this._listeners.forEach(fn => fn(this.value));
  }

  public async validateAsync(): Promise<boolean> {
    const results = await Promise.all(
      Object.values(this.controls).map(c =>
        'validateAsync' in c && typeof (c as { validateAsync?: () => Promise<boolean> }).validateAsync === 'function'
          ? (c as { validateAsync: () => Promise<boolean> }).validateAsync()
          : Promise.resolve(c.valid)
      )
    );
    return results.every(Boolean);
  }

  public get<K extends keyof T>(name: K): T[K] {
    return this.controls[name];
  }

  /** Marks every control in the form as touched and notifies bound templates. */
  public markAllAsTouched() {
    const wasBatching = this._batching;
    this._batching = true;
    try {
      Object.values(this.controls).forEach(c => {
        if ('markAllAsTouched' in c && typeof (c as { markAllAsTouched?: () => void }).markAllAsTouched === 'function') {
          (c as { markAllAsTouched: () => void }).markAllAsTouched();
        } else {
          c.markAsTouched();
        }
      });
    } finally {
      this._batching = wasBatching;
    }
    if (!wasBatching) {
      this._listeners.forEach(fn => fn(this.value));
    }
  }

  /** Partially updates controls matching keys in `values` without resetting untouched controls. */
  public patchValue(values: Partial<FormValue<T>>): void {
    this._batching = true;
    try {
      for (const [key, val] of Object.entries(values)) {
        if (!Object.prototype.hasOwnProperty.call(this.controls, key)) continue;
        const ctrl = this.controls[key];
        if ('patchValue' in ctrl && typeof (ctrl as { patchValue?: (v: unknown) => void }).patchValue === 'function') {
          (ctrl as { patchValue: (v: unknown) => void }).patchValue(val);
        } else if ('setValue' in ctrl && typeof (ctrl as { setValue?: (v: unknown) => void }).setValue === 'function') {
          (ctrl as { setValue: (v: unknown) => void }).setValue(val);
        }
      }
    } finally {
      this._batching = false;
    }
    this._listeners.forEach(fn => fn(this.value));
  }

  /** Resets all controls to their initial values (or provided overrides) and clears dirty/touched/submitted flags. */
  public reset(values?: Partial<FormValue<T>> | null) {
    this.submitted = false;
    this._batching = true;
    try {
      const record = (values ?? {}) as Record<string, never>;
      for (const [key, ctrl] of Object.entries(this.controls)) {
        if (values != null && Object.prototype.hasOwnProperty.call(values, key)) {
          ctrl.reset(record[key]);
        } else {
          ctrl.reset();
        }
      }
    } finally {
      this._batching = false;
    }
    this._listeners.forEach(fn => fn(this.value));
  }

  public onChange(fn: (val: FormValue<T>) => void): () => void {
    this._listeners.add(fn);
    return () => this._listeners.delete(fn);
  }

  /** Unsubscribes this form from all child controls and cascades `destroy()` to children. */
  public destroy(): void {
    this._childUnsubs.forEach(fn => fn());
    this._childUnsubs = [];
    for (const ctrl of Object.values(this.controls)) {
      if ('destroy' in ctrl && typeof (ctrl as { destroy?: () => void }).destroy === 'function') {
        (ctrl as { destroy: () => void }).destroy();
      }
    }
    this._listeners.clear();
  }
}
