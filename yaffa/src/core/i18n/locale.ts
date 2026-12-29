import { ref } from '../reactivity/ref';

/**
 * Reactive locale signal (`ref<string>`). Reading it inside templates, pipes, or `derived()`
 * automatically re-renders when `setLocale()` is called.
 */
export const currentLocale = ref<string>('en-US');
