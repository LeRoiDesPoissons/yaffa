import { ValidatorFn, ValidationErrors } from "./types";

export type AsyncValidatorFn<T = unknown> = (value: T) => Promise<ValidationErrors>;

/**
 * Reactive form control holding a typed value, synchronous and async validators,
 * and `dirty`/`touched`/`pending`/`errors` state.
 */
export class FormField<T = unknown> {
  private _value: T;
  private readonly _initialValue: T;
  private _validators: ValidatorFn[];
  private _asyncValidators: AsyncValidatorFn<T>[];
  private _asyncRunId = 0;
  private _listeners = new Set<(val: T) => void>();

  public touched = false;
  public dirty = false;
  public pending = false;
  public errors: ValidationErrors = null;

  constructor(
    initialValue: T,
    validators: ValidatorFn[] = [],
    asyncValidators: AsyncValidatorFn<T>[] = []
  ) {
    this._value = initialValue;
    this._initialValue = initialValue;
    this._validators = validators;
    this._asyncValidators = asyncValidators;
    this.validate();
  }

  public get value(): T {
    return this._value;
  }

  public set value(next: T) {
    this.setValue(next);
  }

  public get valid(): boolean {
    return this.errors === null && !this.pending;
  }

  public get invalid(): boolean {
    return this.errors !== null;
  }

  /** Runs synchronous and async validators, cancelling stale in-flight runs. */
  public async validateAsync(): Promise<boolean> {
    this.validate();
    if (this.errors !== null || this._asyncValidators.length === 0) {
      this.pending = false;
      return this.valid;
    }

    const runId = ++this._asyncRunId;
    this.pending = true;
    this._listeners.forEach(fn => fn(this._value));

    const results = await Promise.all(this._asyncValidators.map(fn => fn(this._value)));
    if (runId !== this._asyncRunId) return this.valid;

    let merged: Record<string, unknown> | null = null;
    for (const err of results) {
      if (err) merged = { ...(merged || {}), ...err };
    }
    this.errors = merged;
    this.pending = false;
    this._listeners.forEach(fn => fn(this._value));
    return this.valid;
  }

  /** Updates the field value, marks it dirty, re-runs validators, and notifies listeners. */
  public setValue(next: T, emitEvent = true) {
    if (!Object.is(this._value, next)) {
      this._value = next;
      this.dirty = true;
      this.validate();
      if (emitEvent) {
        this._listeners.forEach(fn => fn(this._value));
      }
    }
  }

  /** Marks the field as touched and notifies listeners so validation errors can render. */
  public markAsTouched() {
    if (!this.touched) {
      this.touched = true;
      this._listeners.forEach(fn => fn(this._value));
    }
  }

  /** Resets the field to `value` (or its initial value), clears `dirty`/`touched`, and re-validates. */
  public reset(value: T = this._initialValue) {
    this._value = value;
    this.dirty = false;
    this.touched = false;
    this.validate();
    this._listeners.forEach(fn => fn(this._value));
  }

  public onChange(fn: (val: T) => void): () => void {
    this._listeners.add(fn);
    return () => this._listeners.delete(fn);
  }

  private validate() {
    let merged: Record<string, unknown> | null = null;
    for (const validator of this._validators) {
      const err = validator(this._value);
      if (err) {
        merged = { ...(merged || {}), ...err };
      }
    }
    this.errors = merged;
  }
}
