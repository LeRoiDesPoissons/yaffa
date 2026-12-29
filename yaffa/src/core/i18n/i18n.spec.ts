import { describe, it, expect, afterEach } from 'vitest';
import { pipeRegistry } from '../pipes/pipe-registry';
import { effect } from '../reactivity/effect';
import { registerTranslations, setLocale, getLocale, t } from './i18n';

describe('Built-in i18n & locale-aware pipes', () => {
  afterEach(() => {
    setLocale('en-US');
  });

  it('translates keys with params and reacts to setLocale()', () => {
    registerTranslations('en-US', { welcome: 'Hello {name}!' });
    registerTranslations('nl-NL', { welcome: 'Hallo {name}!' });

    const seen: string[] = [];
    const stop = effect(() => {
      seen.push(t('welcome', { name: 'Yaffa' }));
    });

    expect(seen).toEqual(['Hello Yaffa!']);
    setLocale('nl-NL');
    expect(getLocale()).toBe('nl-NL');
    expect(seen).toEqual(['Hello Yaffa!', 'Hallo Yaffa!']);
    stop();
  });

  it('registers translate and number pipes in pipeRegistry', () => {
    registerTranslations('fr-FR', { save: 'Enregistrer' });
    setLocale('fr-FR');
    expect(pipeRegistry.transform('translate', 'save')).toBe('Enregistrer');

    const formatted = pipeRegistry.transform('number', 1234.5, 'en-US', 2, 2);
    expect(formatted).toBe('1,234.50');
  });
});
