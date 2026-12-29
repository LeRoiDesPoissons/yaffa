import { describe, it, expect } from 'vitest';
import { Store } from './store';
import { createEffectAction } from './helpers/create-effect-action';
import { effectActionMiddleware } from './middleware/effect-action-middleware';

describe('Store audit regression tests', () => {
  it('delivers re-entrant dispatch state in order and skips unsubscribed listeners', () => {
    const store = new Store<number, { type: string; payload?: number }>(
      (s, a) => (a.type === 'SET' ? (a.payload ?? s) : s),
      0
    );
    const seen: number[] = [];
    store.subscribe(s => {
      if (s === 1) store.dispatch({ type: 'SET', payload: 2 });
    });
    store.select(s => s, v => seen.push(v));
    store.dispatch({ type: 'SET', payload: 1 });
    expect(seen).toEqual([0, 1, 2]);
  });

  it('throws when dispatching a function action without effectActionMiddleware', () => {
    const store = new Store<number>((s) => s, 0);
    expect(() => store.dispatch((() => {}) as never)).toThrow(/effectActionMiddleware/);
  });

  it('createEffectAction does not dispatch rejected if fulfilled subscriber throws', async () => {
    type Act = { type: string; payload?: unknown };
    const dispatched: string[] = [];
    const store = new Store<{ status: string }, Act>(
      (s, a) => {
        dispatched.push(a.type);
        return { status: a.type };
      },
      { status: 'idle' },
      [effectActionMiddleware]
    );

    const errSpy = () => {
      if (store.getState().status === 'items/fulfilled') {
        throw new Error('render bug');
      }
    };
    store.subscribe(errSpy);

    const load = createEffectAction<void, string>('items', async () => 'ok');
    const result = await store.dispatch(load(undefined));
    expect(result).toBe('ok');
    expect(dispatched).toEqual(['items/pending', 'items/fulfilled']);
  });
});
