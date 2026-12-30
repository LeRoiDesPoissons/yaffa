import { ValidationErrors, ValidatorFn } from "./types";

function isEmpty(value: unknown): boolean {
  return (
    value === null ||
    value === undefined ||
    value === '' ||
    (typeof value === 'number' && Number.isNaN(value)) ||
    (Array.isArray(value) && value.length === 0)
  );
}

/**
 * Built-in synchronous form validators for {@link FormField}.
 */
export const Validators = {
  required(value: unknown): ValidationErrors {
    const empty =
      value === null ||
      value === undefined ||
      (typeof value === 'number' && Number.isNaN(value)) ||
      (typeof value === 'string' && value.trim() === '') ||
      (Array.isArray(value) && value.length === 0);
    return empty ? { required: true } : null;
  },

  requiredTrue(value: unknown): ValidationErrors {
    return value === true ? null : { requiredTrue: true };
  },

  min(minVal: number): ValidatorFn {
    return (value: unknown) => {
      if (isEmpty(value)) return null;
      const num = typeof value === 'number' ? value : Number(value);
      if (Number.isNaN(num)) return null;
      return num < minVal ? { min: { min: minVal, actual: num } } : null;
    };
  },

  max(maxVal: number): ValidatorFn {
    return (value: unknown) => {
      if (isEmpty(value)) return null;
      const num = typeof value === 'number' ? value : Number(value);
      if (Number.isNaN(num)) return null;
      return num > maxVal ? { max: { max: maxVal, actual: num } } : null;
    };
  },

  minLength(min: number): ValidatorFn {
    return (value: unknown) => {
      if (isEmpty(value)) return null;
      const len = Array.isArray(value) ? value.length : String(value).length;
      return len < min ? { minLength: { requiredLength: min, actualLength: len } } : null;
    };
  },

  maxLength(max: number): ValidatorFn {
    return (value: unknown) => {
      if (isEmpty(value)) return null;
      const len = Array.isArray(value) ? value.length : String(value).length;
      return len > max ? { maxLength: { requiredLength: max, actualLength: len } } : null;
    };
  },

  pattern(regex: RegExp): ValidatorFn {
    return (value: unknown) => {
      if (isEmpty(value)) return null;
      if (regex.global || regex.sticky) regex.lastIndex = 0;
      return regex.test(String(value)) ? null : { pattern: { requiredPattern: regex.toString() } };
    };
  },

  email(value: unknown): ValidationErrors {
    if (isEmpty(value)) return null;
    const str = String(value);
    if (str.includes('..') || str.startsWith('.') || str.endsWith('.')) {
      return { email: true };
    }
    const valid = /^[^\s@.]+(?:\.[^\s@.]+)*@[^\s@.]+(?:\.[^\s@.]+)+$/.test(str);
    return valid ? null : { email: true };
  }
};
