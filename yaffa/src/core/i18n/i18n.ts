import { ref } from '../reactivity/ref';
import { pipeRegistry } from '../pipes/pipe-registry';

const translations = new Map<string, Record<string, string>>();

/**
 * Reactive locale signal (`ref<string>`). Reading it inside templates or `derived()`
 * automatically re-renders when `setLocale()` is called.
 */
export const currentLocale = ref<string>('en-US');

/**
 * Registers a dictionary of translation key-value pairs for the given locale.
 */
export function registerTranslations(locale: string, messages: Record<string, string>): void {
  const existing = translations.get(locale) ?? {};
  translations.set(locale, { ...existing, ...messages });
}

/**
 * Switches the active application locale and triggers reactive updates across all
 * components reading `currentLocale`, `t()`, or locale-aware pipes.
 */
export function setLocale(locale: string): void {
  currentLocale.set(locale);
}

/**
 * Returns the active locale string (reactively tracked when called inside templates or effects).
 */
export function getLocale(): string {
  return currentLocale();
}

/**
 * Translates a message key using the active locale (or an explicit `locale` override),
 * interpolating `{param}` placeholders.
 *
 * @example
 * ```ts
 * registerTranslations('nl-NL', { greeting: 'Hallo {name}!' });
 * setLocale('nl-NL');
 * t('greeting', { name: 'Yaffa' }); // 'Hallo Yaffa!'
 * ```
 */
export function t(
  key: string,
  params?: Record<string, string | number>,
  locale?: string
): string {
  const activeLocale = locale ?? currentLocale();
  const dict = translations.get(activeLocale) ?? translations.get(activeLocale.split('-')[0]);
  let template = dict?.[key] ?? key;
  if (params) {
    template = template.replace(/\{(\w+)\}/g, (_, k: string) =>
      k in params ? String(params[k]) : `{${k}}`
    );
  }
  return template;
}

const numberFormatterCache = new Map<string, Intl.NumberFormat>();

function getNumberFormatter(locale: string, options?: Intl.NumberFormatOptions): Intl.NumberFormat {
  const key = `${locale}:${options ? JSON.stringify(options) : ''}`;
  let fmt = numberFormatterCache.get(key);
  if (!fmt) {
    fmt = new Intl.NumberFormat(locale, options);
    numberFormatterCache.set(key, fmt);
  }
  return fmt;
}

// Register locale-aware `number` and `translate` pipes
pipeRegistry.register('number', {
  transform(val: unknown, locale?: unknown, minFrac?: unknown, maxFrac?: unknown) {
    const num = Number(val);
    if (Number.isNaN(num)) return String(val ?? '');
    const loc = typeof locale === 'string' && locale ? locale : currentLocale();
    const opts: Intl.NumberFormatOptions = {};
    if (typeof minFrac === 'number') opts.minimumFractionDigits = minFrac;
    if (typeof maxFrac === 'number') opts.maximumFractionDigits = maxFrac;
    return getNumberFormatter(loc, opts).format(num);
  }
});

pipeRegistry.register('translate', {
  transform(key: unknown, params?: unknown, locale?: unknown) {
    return t(
      String(key ?? ''),
      params && typeof params === 'object' ? (params as Record<string, string | number>) : undefined,
      typeof locale === 'string' ? locale : undefined
    );
  }
});
