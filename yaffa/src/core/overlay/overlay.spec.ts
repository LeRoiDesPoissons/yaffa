import { describe, it, expect, vi } from 'vitest';
import './yaffa-modal';
import './yaffa-tooltip';
import type { YaffaModalElement } from './yaffa-modal';
import type { YaffaTooltipElement } from './yaffa-tooltip';

describe('Built-in <modal-dialog> and <tooltip-overlay>', () => {
  it('<modal-dialog> portals content to document.body when open and emits close on Escape', () => {
    const modal = document.createElement('modal-dialog') as YaffaModalElement;
    modal.modalTitle = 'Delete Item';
    modal.innerHTML = '<p>Confirm deletion?</p>';
    document.body.appendChild(modal);

    expect(document.body.querySelector('[data-yaffa-modal]')).toBeNull();

    modal.open = true;
    const portal = document.body.querySelector('[data-yaffa-modal]');
    expect(portal).not.toBeNull();
    expect(portal?.textContent).toContain('Delete Item');
    expect(portal?.textContent).toContain('Confirm deletion?');

    const onClose = vi.fn();
    modal.addEventListener('close', onClose);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(modal.open).toBe(false);
    expect(document.body.querySelector('[data-yaffa-modal]')).toBeNull();

    modal.remove();
  });

  it('<tooltip-overlay> renders floating tooltip in document.body on hover and removes on mouseleave', () => {
    const tip = document.createElement('tooltip-overlay') as YaffaTooltipElement;
    tip.text = 'Helpful info';
    tip.innerHTML = '<button>Hover me</button>';
    document.body.appendChild(tip);

    tip.dispatchEvent(new Event('mouseenter'));
    const rendered = document.body.querySelector('[data-yaffa-tooltip]');
    expect(rendered?.textContent).toBe('Helpful info');

    tip.dispatchEvent(new Event('mouseleave'));
    expect(document.body.querySelector('[data-yaffa-tooltip]')).toBeNull();

    tip.remove();
  });
});
