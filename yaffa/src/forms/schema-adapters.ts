import { ValidatorFn } from './types';

export interface ZodLikeSchema {
  safeParse(value: unknown):
    | { success: true; data: unknown }
    | { success: false; error: { issues: Array<{ message: string; path?: Array<string | number> }> } };
}

export interface ValibotLikeResult {
  success: boolean;
  issues?: Array<{ message: string }>;
}

/**
 * Wraps a Zod schema (`schema.safeParse`) as a Yaffa `ValidatorFn`.
 *
 * @example
 * ```ts
 * const email = new FormField('', [zodValidator(z.string().email())]);
 * ```
 */
export function zodValidator(schema: ZodLikeSchema): ValidatorFn {
  return (value: unknown) => {
    const res = schema.safeParse(value);
    if (res.success) return null;
    const first = res.error.issues[0]?.message ?? 'Invalid value';
    return { schema: first, issues: res.error.issues };
  };
}

/**
 * Wraps a Valibot `safeParse(schema, value)` call as a Yaffa `ValidatorFn`.
 *
 * @example
 * ```ts
 * const email = new FormField('', [valibotValidator(v.safeParse, v.pipe(v.string(), v.email()))]);
 * ```
 */
export function valibotValidator<TSchema>(
  safeParse: (schema: TSchema, value: unknown) => ValibotLikeResult,
  schema: TSchema
): ValidatorFn {
  return (value: unknown) => {
    const res = safeParse(schema, value);
    if (res.success) return null;
    const first = res.issues?.[0]?.message ?? 'Invalid value';
    return { schema: first, issues: res.issues ?? [] };
  };
}
