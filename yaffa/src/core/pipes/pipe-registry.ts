import { currentLocale } from "../i18n/locale";
import { PipeTransform } from "./types";

const MAX_FORMATTER_CACHE = 200;
const currencyFormatterCache = new Map<string, Intl.NumberFormat>();

function getCurrencyFormatter(locale: string, currency: string): Intl.NumberFormat {
  const key = `${locale}::${currency}`;
  let formatter = currencyFormatterCache.get(key);
  if (!formatter) {
    if (currencyFormatterCache.size >= MAX_FORMATTER_CACHE) {
      const oldest = currencyFormatterCache.keys().next().value;
      if (oldest !== undefined) currencyFormatterCache.delete(oldest);
    }
    formatter = new Intl.NumberFormat(locale, { style: 'currency', currency });
    currencyFormatterCache.set(key, formatter);
  }
  return formatter;
}

const builtinPipes = new Map<string, PipeTransform>([
  ['uppercase', { transform: (v: unknown) => String(v ?? '').toUpperCase() }],
  ['lowercase', { transform: (v: unknown) => String(v ?? '').toLowerCase() }],
  [
    'json',
    {
      transform: (v: unknown) => {
        if (v === undefined) return '';
        try {
          return JSON.stringify(v, null, 2);
        } catch {
          return String(v);
        }
      }
    }
  ],
  [
    'currency',
    {
      transform: (v: unknown, currency = 'USD', locale?: unknown) => {
        if (v === null || v === undefined || v === '' || typeof v === 'boolean') return '';
        const num = Number(v);
        if (Number.isNaN(num)) return '';
        const resolvedLocale = typeof locale === 'string' && locale ? locale : currentLocale();
        try {
          return getCurrencyFormatter(resolvedLocale, String(currency || 'USD')).format(num);
        } catch {
          return String(num);
        }
      }
    }
  ],
  [
    'date',
    {
      transform: (v: unknown, locale?: unknown) => {
        if (v === null || v === undefined || v === '') return '';
        const d =
          v instanceof Date
            ? v
            : typeof v === 'number'
            ? new Date(v)
            : new Date(String(v));
        const resolvedLocale = typeof locale === 'string' && locale ? locale : currentLocale();
        if (Number.isNaN(d.getTime())) return '';
        try {
          return d.toLocaleDateString(resolvedLocale);
        } catch {
          return d.toISOString();
        }
      }
    }
  ]
]);

/**
 * Global registry of built-in (`uppercase`, `lowercase`, `json`, `currency`, `date`, `number`, `translate`) and custom `@Pipe()` transforms.
 */
export const pipeRegistry = {
  register(name: string, pipe: PipeTransform): void {
    builtinPipes.set(name, pipe);
  },
  transform(name: string, value: unknown, ...args: unknown[]): unknown {
    const pipe = builtinPipes.get(name);
    if (!pipe) {
      throw new Error(`[yaffa/pipe] Unknown pipe: "${name}"`);
    }
    return pipe.transform(value, ...args);
  }
};
