export interface ReadonlyRef<T> {
  (): T;
  readonly value: T;
  /** Reads the current value without registering a reactive dependency. */
  peek(): T;
}
