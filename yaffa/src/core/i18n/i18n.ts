import { currentLocale } from './locale';
import { pipeRegistry } from '../pipes/pipe-registry';
import { ref } from '../reactivity/ref';

export { currentLocale };

const translations = new Map<string, Record<string, string>>();
const translationsVersion = ref(0);

/**
 * Registers a dictionary of translation key-value pairs for the given locale.
 */
export function registerTranslations(locale: string, messages: Record<string, string>): void {
  const existing = translations.get(locale) ?? Object.create(null);
  translations.set(locale, Object.assign(Object.create(null), existing, messages));
  translationsVersion.update(v => v + 1);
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
 * falling back per-key to the base language tag (e.g. `en-US` -> `en`) and interpolating `{param}` placeholders.
 */
export function t(
  key: string,
  params?: Record<string, string | number>,
  locale?: string
): string {
  // Subscribe to translation dictionary updates
  translationsVersion();
  const activeLocale = locale ?? currentLocale();
  const exactDict = translations.get(activeLocale);
  const baseLocale = activeLocale.includes('-') ? activeLocale.split('-')[0] : '';
  const baseDict = baseLocale ? translations.get(baseLocale) : undefined;

  let template: string;
  if (exactDict && Object.prototype.hasOwnProperty.call(exactDict, key)) {
    template = exactDict[key];
  } else if (baseDict && Object.prototype.hasOwnProperty.call(baseDict, key)) {
    template = baseDict[key];
  } else {
    template = key;
  }

  if (params) {
    template = template.replace(/\{(\w+)\}/g, (_, k: string) =>
      Object.prototype.hasOwnProperty.call(params, k) ? String(params[k]) : `{${k}}`
    );
  }
  return template;
}

const MAX_FORMATTER_CACHE = 200;
const numberFormatterCache = new Map<string, Intl.NumberFormat>();

function getNumberFormatter(locale: string, options?: Intl.NumberFormatOptions): Intl.NumberFormat {
  const key = `${locale}:${options ? JSON.stringify(options) : ''}`;
  let fmt = numberFormatterCache.get(key);
  if (!fmt) {
    if (numberFormatterCache.size >= MAX_FORMATTER_CACHE) {
      const oldest = numberFormatterCache.keys().next().value;
      if (oldest !== undefined) numberFormatterCache.delete(oldest);
    }
    fmt = new Intl.NumberFormat(locale, options);
    numberFormatterCache.set(key, fmt);
  }
  return fmt;
}

// Register locale-aware `number` and `translate` pipes
pipeRegistry.register('number', {
  transform(val: unknown, locale?: unknown, minFrac?: unknown, maxFrac?: unknown) {
    if (val === null || val === undefined || val === '' || typeof val === 'boolean') return '';
    const num = Number(val);
    if (Number.isNaN(num)) return String(val);
    const loc = typeof locale === 'string' && locale ? locale : currentLocale();
    const opts: Intl.NumberFormatOptions = {};
    if (typeof minFrac === 'number') opts.minimumFractionDigits = minFrac;
    if (typeof maxFrac === 'number') opts.maximumFractionDigits = maxFrac;
    try {
      return getNumberFormatter(loc, opts).format(num);
    } catch {
      return String(num);
    }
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
