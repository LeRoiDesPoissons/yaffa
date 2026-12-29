import { describe, it, expect } from 'vitest';
import { resource } from '../reactivity/resource';
import './suspense';
import type { YaffaSuspenseElement } from './suspense';

describe('<suspense-boundary>', () => {
  it('shows fallback while resources are loading and reveals content once resolved', async () => {
    let resolveFn!: (v: string) => void;
    const res = resource(() => new Promise<string>(r => { resolveFn = r; }));

    const suspense = document.createElement('suspense-boundary') as YaffaSuspenseElement;
    suspense.resources = [res];
    document.body.appendChild(suspense);

    const fb = suspense.shadowRoot?.querySelector('.yaffa-suspense-fallback');
    expect(fb?.classList.contains('active')).toBe(true);

    resolveFn('done');
    await Promise.resolve();
    await Promise.resolve();

    expect(fb?.classList.contains('active')).toBe(false);
    suspense.remove();
  });

  it('shows error slot when a resource rejects', async () => {
    const res = resource(() => Promise.reject(new Error('Network down')));
    const suspense = document.createElement('suspense-boundary') as YaffaSuspenseElement;
    suspense.resources = [res];
    document.body.appendChild(suspense);

    await Promise.resolve();
    await Promise.resolve();

    const errWrap = suspense.shadowRoot?.querySelector('.yaffa-suspense-error');
    expect(errWrap?.classList.contains('active')).toBe(true);
    expect(errWrap?.textContent).toContain('Network down');
    suspense.remove();
  });
});
