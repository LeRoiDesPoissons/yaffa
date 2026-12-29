import { describe, it, expect, vi } from 'vitest';
import { BaseComponent } from '../base.component';
import { Model } from './model.decorator';
import { ViewChild } from './view-child.decorator';

describe('@Model and @ViewChild decorators', () => {
  it('@Model records input changes and dispatches <prop>Change CustomEvent when connected', () => {
    class ModelTestEl extends BaseComponent {
      @Model() declare value: string;
      public __mount() {}
      public __update() {}
    }

    const tag = 'yaffa-model-test-el';
    if (!customElements.get(tag)) {
      customElements.define(tag, ModelTestEl);
    }

    const el = document.createElement(tag) as ModelTestEl;
    const listener = vi.fn();
    el.addEventListener('valueChange', listener);

    // Not connected yet: sets value without dispatching
    el.value = 'initial';
    expect(el.value).toBe('initial');
    expect(listener).not.toHaveBeenCalled();

    // Connected: dispatches valueChange with detail
    document.body.appendChild(el);
    el.value = 'updated';
    expect(el.value).toBe('updated');
    expect(listener).toHaveBeenCalledTimes(1);
    const event = listener.mock.calls[0][0] as CustomEvent;
    expect(event.detail).toBe('updated');

    // Setting same value does not re-dispatch
    el.value = 'updated';
    expect(listener).toHaveBeenCalledTimes(1);

    el.remove();
  });

  it('@ViewChild resolves element references from __refs by explicit or inferred name', () => {
    class RefTestEl extends BaseComponent {
      @ViewChild('searchInput') declare inputEl: HTMLInputElement;
      @ViewChild() declare submitBtn: HTMLButtonElement;

      public __mount() {
        const input = document.createElement('input');
        const btn = document.createElement('button');
        this.__refs['searchInput'] = input;
        this.__refs['submitBtn'] = btn;
        this.__root.append(input, btn);
      }
      public __update() {}
    }

    const tag = 'yaffa-view-child-test-el';
    if (!customElements.get(tag)) {
      customElements.define(tag, RefTestEl);
    }

    const el = document.createElement(tag) as RefTestEl;
    document.body.appendChild(el);

    expect(el.inputEl).toBeInstanceOf(HTMLInputElement);
    expect(el.submitBtn).toBeInstanceOf(HTMLButtonElement);

    el.remove();
  });
});
