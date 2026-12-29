import { describe, it, expect } from 'vitest';
import { compileTemplate } from './template-compiler';
import { typeCheckTemplate } from './typecheck';

describe('compileTemplate & typeCheckTemplate', () => {
  it('escapes backticks in interpolated text and supports multiline interpolations', () => {
    const { updateCode } = compileTemplate('<p>Use `code` {{ \n name \n }}</p>');
    expect(updateCode).toContain('`Use \\`code\\` ${ctx.name}`');
  });

  it('isolates nested *for pools per outer row', () => {
    const { updateCode } = compileTemplate(
      '<ul><li *for="g of groups"><span *for="i of g.items">{{ i }}</span></li></ul>'
    );
    expect(updateCode).toContain('new Map()');
    expect(updateCode).not.toMatch(/__reconcileList\(\s*this\.__keyedPools,\s*'pool_7'/);
  });

  it('compiles @click count++ and arrow handlers cleanly', () => {
    const inc = compileTemplate('<button @click="count++">+</button>').mountCode;
    expect(inc).toContain('ctx.count++;');
    const arrow = compileTemplate('<button @click="() => save()">Save</button>').mountCode;
    expect(arrow).toContain('(() => ctx.save())($event)');
  });

  it('typechecks index as i, duplicate *for variable names, and $event.target', () => {
    const code = 'export class TestComp { items = [1, 2]; onIn(v: string) {} }';
    const html = `
      <div *for="x of items; index as i">{{ x }} {{ i }}</div>
      <div *for="x of items">{{ x }}</div>
      <input @input="onIn($event.target.value)" />
    `;
    const errors = typeCheckTemplate('test.component.ts', code, 'TestComp', html);
    expect(errors).toEqual([]);
  });

  it('safely JSON-escapes attribute, class, and event names in generated code', () => {
    const evil = `<div [class.a');alert(1);(']="true" [attr.x');alert(2);(']="val" @click');alert(3);('="fn">hi</div>`;
    const { mountCode, updateCode } = compileTemplate(evil);
    expect(mountCode).toContain(`addEventListener("click');alert(3);('"`);
    expect(updateCode).toContain(`classList.toggle("a');alert(1);('"`);
    expect(updateCode).toContain(`setAttribute("x');alert(2);('"`);
  });

  it('compiles #ref template references without setting DOM attributes', () => {
    const { mountCode } = compileTemplate('<input #searchInput type="text" />');
    expect(mountCode).toContain('this.__refs["searchInput"] =');
    expect(mountCode).not.toContain('setAttribute("#searchInput"');
  });

  it('compiles [(value)] with input on native inputs, change on select, and valueChange on custom elements', () => {
    const nativeInput = compileTemplate('<input [(value)]="query" />');
    expect(nativeInput.mountCode).toContain('addEventListener("input"');
    expect(nativeInput.updateCode).toContain('["value"]');

    const selectEl = compileTemplate('<select [(value)]="filter"></select>');
    expect(selectEl.mountCode).toContain('addEventListener("change"');

    const customEl = compileTemplate('<search-box [(value)]="query"></search-box>');
    expect(customEl.mountCode).toContain('addEventListener("valueChange"');
  });

  it('typechecks [(prop)] writability and #ref templates', () => {
    const code = `
      export class FormComp {
        query = '';
        readonly locked = 'fixed';
      }
    `;
    const validErrors = typeCheckTemplate(
      'form.component.ts',
      code,
      'FormComp',
      '<input #searchInput [(value)]="query" />'
    );
    expect(validErrors).toEqual([]);

    const invalidErrors = typeCheckTemplate(
      'form.component.ts',
      code,
      'FormComp',
      '<input [(value)]="locked" />'
    );
    expect(invalidErrors.length).toBeGreaterThan(0);
  });

  it('compiles *else-if chains, *switch/*case/*default, and *for with *empty', () => {
    const elseIf = compileTemplate(
      '<p *if="status === 1">One</p><p *else-if="status === 2">Two</p><p *else>Other</p>'
    );
    expect(elseIf.updateCode).toContain('else if (ctx.status === 2)');
    expect(elseIf.updateCode).toContain('else {');

    const sw = compileTemplate(
      '<div *switch="mode"><span *case="\'a\'">A</span><span *default>Def</span></div>'
    );
    expect(sw.mountCode).toContain("document.createComment('*switch')");
    expect(sw.updateCode).toContain("=== ('a')");

    const emptyFor = compileTemplate(
      '<ul><li *for="x of items">{{ x }}</li><li *empty>Nothing</li></ul>'
    );
    expect(emptyFor.mountCode).toContain("document.createComment('*empty')");
    expect(emptyFor.updateCode).toContain('.length === 0');

    const deferred = compileTemplate('<heavy-chart *defer="viewport"></heavy-chart>');
    expect(deferred.mountCode).toContain('this.__setupDefer(');
    expect(deferred.mountCode).toContain('"viewport"');

    const signalText = compileTemplate('<span>{{ count() }}</span>');
    expect(signalText.updateCode).toContain('ctx.count()');
    expect(signalText.mountCode).not.toContain('this.__bindEffect(');
  });
});
