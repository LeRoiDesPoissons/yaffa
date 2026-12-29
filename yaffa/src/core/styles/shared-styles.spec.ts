import { describe, it, expect, afterEach } from 'vitest';
import { BaseComponent } from '../component/base.component';
import { createStyleSheet, registerSharedStyles, clearSharedStyles } from './shared-styles';

describe('Shared Constructable Stylesheets (adoptedStyleSheets)', () => {
  afterEach(() => {
    clearSharedStyles();
  });

  it('adopts registered shared stylesheets into component ShadowRoots', () => {
    const sheet = createStyleSheet(':host { color: rgb(1, 2, 3); }');
    registerSharedStyles(sheet);

    class StyledComp extends BaseComponent {
      public __mount() {}
      public __update() {}
    }

    const tag = 'yaffa-shared-style-test';
    if (!customElements.get(tag)) {
      customElements.define(tag, StyledComp);
    }

    const el = document.createElement(tag) as StyledComp;
    document.body.appendChild(el);

    if ('adoptedStyleSheets' in el.__root && typeof sheet !== 'string') {
      expect(el.__root.adoptedStyleSheets).toContain(sheet);
    } else {
      const styleEl = el.__root.querySelector('style[data-yaffa-shared]');
      expect(styleEl?.textContent).toContain('rgb(1, 2, 3)');
    }

    el.remove();
  });
});
