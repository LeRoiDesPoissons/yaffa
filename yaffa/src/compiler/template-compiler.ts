import * as parser from '@babel/parser';
import * as t from '@babel/types';
import { findInterpolationEnd, parseTemplateHTML } from './html-parser';
import { compileExpression, compileStatements } from './expression-compiler';
import { getForeignSyntaxHint } from './template-hints';
import { ParsedElement, ParsedNode } from './types';

const DOM_PROP_MAP: Record<string, string> = {
  readonly: 'readOnly',
  colspan: 'colSpan',
  rowspan: 'rowSpan',
  tabindex: 'tabIndex',
  for: 'htmlFor',
  maxlength: 'maxLength',
  minlength: 'minLength',
  contenteditable: 'contentEditable'
};

function escapeTemplateLiteral(str: string): string {
  return str.replace(/\\/g, '\\\\').replace(/`/g, '\\`').replace(/\$\{/g, '\\${');
}

function compileInterpolation(text: string, localVars: string[]): string {
  let result = '`';
  let lastIndex = 0;
  while (lastIndex < text.length) {
    const open = text.indexOf('{{', lastIndex);
    if (open === -1) {
      result += escapeTemplateLiteral(text.slice(lastIndex));
      break;
    }
    result += escapeTemplateLiteral(text.slice(lastIndex, open));
    const close = findInterpolationEnd(text, open);
    if (close === -1) {
      result += escapeTemplateLiteral(text.slice(open));
      break;
    }
    const inner = text.slice(open + 2, close);
    result += `\${${compileExpression(inner, localVars)}}`;
    lastIndex = close + 2;
  }
  result += '`';
  return result;
}

function isCallableFunctionLiteral(expr: string): boolean {
  try {
    const ast = parser.parse(`(${expr})`, {
      sourceType: 'module',
      plugins: ['typescript']
    });
    const stmt = ast.program.body[0];
    return (
      t.isExpressionStatement(stmt) &&
      (t.isArrowFunctionExpression(stmt.expression) || t.isFunctionExpression(stmt.expression))
    );
  } catch {
    return false;
  }
}

function compileEventHandler(rawVal: string, localVars: string[]): string {
  const trimmed = rawVal.trim();
  if (!trimmed) return '';
  // Check callable function/arrow literals BEFORE `includes(';')` so `(e) => { save(); close(); }` is invoked properly
  if (isCallableFunctionLiteral(trimmed)) {
    const compiled = compileExpression(trimmed, localVars);
    return `(${compiled})($event)`;
  }
  if (trimmed.includes(';')) {
    return compileStatements(trimmed, localVars);
  }
  const compiled = compileExpression(trimmed, localVars);
  if (/^[a-zA-Z_$][\w$.]*$/.test(trimmed)) {
    return `${compiled}($event)`;
  }
  return compiled;
}

export function parseForExpression(forAttr: string): {
  itemVar: string;
  listExpr: string;
  indexVar: string;
  trackExprRaw?: string;
} {
  const parts: string[] = [];
  let current = '';
  let depth = 0;
  let quote: string | null = null;
  let escaped = false;
  for (let i = 0; i < forAttr.length; i++) {
    const ch = forAttr[i];
    if (quote) {
      current += ch;
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      quote = ch;
      escaped = false;
      current += ch;
      continue;
    }
    if (ch === '(' || ch === '[' || ch === '{') depth++;
    else if (ch === ')' || ch === ']' || ch === '}') depth--;
    if (ch === ';' && depth === 0) {
      if (current.trim()) parts.push(current.trim());
      current = '';
      continue;
    }
    current += ch;
  }
  if (current.trim()) parts.push(current.trim());

  const header = parts[0] || '';
  const ofMatch = header.match(/^(?:(?:let|const)\s+)?([a-zA-Z_$][\w$]*)\s+of\s+([\s\S]+)$/);
  if (!ofMatch) {
    throw new Error(`[yaffa/compiler] Invalid *for syntax: "${forAttr}". Expected "item of list".`);
  }
  const itemVar = ofMatch[1].trim();
  const listExpr = ofMatch[2].trim();
  let indexVar = '__idx';
  let trackExprRaw: string | undefined;

  for (let p = 1; p < parts.length; p++) {
    const part = parts[p];
    const trackMatch = part.match(/^trackBy\s*:\s*([\s\S]+)$/);
    const idxMatch = part.match(/^index\s+as\s+([a-zA-Z_$][\w$]*)$/);
    if (trackMatch) {
      trackExprRaw = trackMatch[1].trim();
    } else if (idxMatch) {
      indexVar = idxMatch[1].trim();
    }
  }

  return { itemVar, listExpr, indexVar, trackExprRaw };
}

/**
 * Compiles a Yaffa HTML template into direct DOM `mountCode` and reactive `updateCode` statements.
 */
export function compileTemplate(html: string): { mountCode: string; updateCode: string } {
  const nodes = parseTemplateHTML(html);
  const mountLines: string[] = [];
  const updateLines: string[] = [];
  let idCounter = 0;

  function isWhitespaceText(n: ParsedNode | undefined): boolean {
    return Boolean(n && n.type === 'text' && !n.text.trim());
  }

  function createLazyBranch(
    branchNode: ParsedElement,
    anchorRef: string,
    mOut: string[],
    localVars: string[],
    prefix: string,
    inSvg: boolean,
    cleanupSink: string
  ): { show: string; hide: string } {
    const brState = `${prefix}br_${idCounter++}`;
    const decl = prefix ? '' : 'const ';
    const regCleanup = cleanupSink || 'this.__registerMountCleanup.bind(this)';
    const brPools = `__brPools_${idCounter++}`;
    const brCleanups = `__brCleanups_${idCounter++}`;
    const bRoot = `brEl_${idCounter++}`;
    const bMount: string[] = [];
    const bUpdate: string[] = [];

    buildSingleElement(
      branchNode,
      bRoot,
      'null',
      bMount,
      bUpdate,
      localVars,
      '',
      brPools,
      inSvg,
      `(fn) => ${brCleanups}.push(fn)`
    );

    mOut.push(`${decl}${brState} = { el: null, update: null, cleanup: null };`);
    mOut.push(
      `(${regCleanup})(() => { ${brState}.cleanup?.(); ${brState}.el = null; ${brState}.update = null; ${brState}.cleanup = null; });`
    );

    const show = `
      if (!${brState}.el) {
        const ${brPools} = new Map();
        const ${brCleanups} = [];
        ${bMount.join('\n')}
        ${brState}.el = ${bRoot};
        ${brState}.update = () => { ${bUpdate.join('\n')} };
        ${brState}.cleanup = () => {
          ${brCleanups}.forEach(fn => { try { fn(); } catch {} });
          for (const __p of ${brPools}.values()) {
            for (const __e of __p.values()) { try { __e.cleanup?.(); } catch {} }
            __p.clear();
          }
          ${brPools}.clear();
        };
      }
      ${brState}.update();
      if (!${brState}.el.parentNode) ${anchorRef}.after(${brState}.el);
    `;

    const hide = `
      if (${brState}.el) {
        ${brState}.cleanup?.();
        if (${brState}.el.parentNode) ${brState}.el.parentNode.removeChild(${brState}.el);
        ${brState}.el = null;
        ${brState}.update = null;
        ${brState}.cleanup = null;
      }
    `;

    return { show, hide };
  }

  function compileSubtree(
    node: ParsedNode,
    parentExpr: string,
    mOut: string[],
    uOut: string[],
    localVars: string[] = [],
    prefix = 'this._nodes.',
    poolsExpr = 'this.__keyedPools',
    inSvg = false,
    cleanupSink = ''
  ) {
    if (node.type === 'text') {
      const tRef = `${prefix}t_${idCounter++}`;
      const decl = prefix ? '' : 'const ';

      if (node.text.includes('{{')) {
        const expr = compileInterpolation(node.text, localVars);
        const valVar = `__v_${idCounter++}`;
        mOut.push(`${decl}${tRef} = document.createTextNode('');`);
        mOut.push(`${parentExpr}.appendChild(${tRef});`);
        uOut.push(`const ${valVar} = ${expr}; if (${tRef}.nodeValue !== ${valVar}) { ${tRef}.nodeValue = ${valVar}; }`);
      } else {
        mOut.push(`${parentExpr}.appendChild(document.createTextNode(${JSON.stringify(node.text)}));`);
      }
      return;
    }

    if (node.type === 'element') {
      const elRef = `${prefix}el_${idCounter++}`;
      const decl = prefix ? '' : 'const ';

      const forAttr = node.attributes.get('*for');
      if (forAttr) {
        if (node.attributes.has('*if')) {
          throw new Error(
            `[yaffa/compiler] Cannot use *for and *if on the same <${node.tagName}> element. Wrap one in an outer container element.`
          );
        }
        const { itemVar, listExpr, indexVar, trackExprRaw } = parseForExpression(forAttr);
        const nextLocals = [...localVars, itemVar, indexVar];
        const compiledList = compileExpression(listExpr, localVars);
        const keyExpr = trackExprRaw ? compileExpression(trackExprRaw, nextLocals) : itemVar;

        const anchorRef = `${prefix}anchor_${idCounter++}`;
        const poolId = `pool_${idCounter++}`;
        const rowPoolsVar = `__rowPools_${idCounter++}`;
        const rowCleanupsVar = `__rowCleanups_${idCounter++}`;

        mOut.push(`${decl}${anchorRef} = document.createComment('*for');`);
        mOut.push(`${parentExpr}.appendChild(${anchorRef});`);

        const rowMount: string[] = [];
        const rowUpdate: string[] = [];
        const rowRootVar = `row_${idCounter++}`;

        buildSingleElement(
          node,
          rowRootVar,
          'null',
          rowMount,
          rowUpdate,
          nextLocals,
          '',
          rowPoolsVar,
          inSvg,
          `(fn) => ${rowCleanupsVar}.push(fn)`
        );

        uOut.push(`
          __reconcileList(
            ${poolsExpr},
            '${poolId}',
            ${anchorRef},
            ((${compiledList}) || []),
            (${itemVar}, ${indexVar}) => ${keyExpr},
            (__initItem, __initIdx) => {
              let ${itemVar} = __initItem;
              let ${indexVar} = __initIdx;
              const ${rowPoolsVar} = new Map();
              const ${rowCleanupsVar} = [];
              ${rowMount.join('\n')}
              return {
                el: ${rowRootVar},
                update: (__nextItem, __nextIdx) => {
                  ${itemVar} = __nextItem;
                  ${indexVar} = __nextIdx;
                  ${rowUpdate.join('\n')}
                },
                cleanup: () => {
                  ${rowCleanupsVar}.forEach(fn => { try { fn(); } catch {} });
                  for (const __p of ${rowPoolsVar}.values()) {
                    for (const __e of __p.values()) { try { __e.cleanup?.(); } catch {} }
                    __p.clear();
                  }
                  ${rowPoolsVar}.clear();
                }
              };
            }
          );
        `);
        return;
      }

      const ifAttr = node.attributes.get('*if');
      if (ifAttr) {
        const anchorRef = `${prefix}anchor_${idCounter++}`;
        const compiledCond = compileExpression(ifAttr, localVars);
        mOut.push(`${decl}${anchorRef} = document.createComment('*if');`);
        mOut.push(`${parentExpr}.appendChild(${anchorRef});`);

        const branch = createLazyBranch(node, anchorRef, mOut, localVars, prefix, inSvg, cleanupSink);

        uOut.push(`
          if (${compiledCond}) {
            ${branch.show}
          } else {
            ${branch.hide}
          }
        `);
        return;
      }

      if (node.attributes.has('*defer')) {
        const deferTrigger = node.attributes.get('*defer') || 'idle';
        const anchorRef = `${prefix}anchor_${idCounter++}`;
        const readyRef = `${prefix}deferReady_${idCounter++}`;
        const mountedRef = `${prefix}deferMounted_${idCounter++}`;
        const letDecl = prefix ? '' : 'let ';
        const sinkArg = cleanupSink ? `, ${cleanupSink}` : '';

        mOut.push(`${decl}${anchorRef} = document.createComment('*defer');`);
        mOut.push(`${parentExpr}.appendChild(${anchorRef});`);
        mOut.push(`${letDecl}${readyRef} = false;`);
        mOut.push(`${letDecl}${mountedRef} = false;`);
        if (!prefix) {
          mOut.push(`let ${elRef};`);
        }

        const deferMount: string[] = [];
        const childUpdate: string[] = [];
        buildSingleElement(
          node,
          elRef,
          'null',
          deferMount,
          childUpdate,
          localVars,
          prefix,
          poolsExpr,
          inSvg,
          cleanupSink,
          !prefix
        );

        mOut.push(`this.__setupDefer(${anchorRef}, ${JSON.stringify(deferTrigger)}, () => { ${readyRef} = true; this.__triggerUpdate(); }${sinkArg});`);
        uOut.push(`
          if (${readyRef}) {
            if (!${mountedRef}) {
              ${mountedRef} = true;
              ${deferMount.join('\n')}
              ${anchorRef}.after(${elRef});
            }
            ${childUpdate.join('\n')}
          }
        `);
        return;
      }

      if (node.attributes.has('*else')) {
        return;
      }

      buildSingleElement(node, elRef, parentExpr, mOut, uOut, localVars, prefix, poolsExpr, inSvg, cleanupSink);
    }
  }

  function buildSingleElement(
    node: ParsedElement,
    elRef: string,
    parentExpr: string,
    mOut: string[],
    uOut: string[],
    localVars: string[],
    prefix = 'this._nodes.',
    poolsExpr = 'this.__keyedPools',
    inSvg = false,
    cleanupSink = '',
    skipElDecl = false
  ) {
    const tagLower = node.tagName.toLowerCase();
    const isSvg = inSvg || tagLower === 'svg';
    const childInSvg = tagLower === 'foreignobject' ? false : isSvg;
    const decl = skipElDecl || elRef.startsWith('this._nodes.') ? '' : 'const ';
    if (isSvg) {
      mOut.push(`${decl}${elRef} = document.createElementNS('http://www.w3.org/2000/svg', ${JSON.stringify(node.tagName)});`);
    } else {
      mOut.push(`${decl}${elRef} = document.createElement(${JSON.stringify(node.tagName)});`);
    }

    const postChildUpdates: string[] = [];

    for (const [attr, val] of node.attributes.entries()) {
      const foreignHint = getForeignSyntaxHint(node.tagName, attr);
      if (foreignHint) {
        throw new Error(`[yaffa/compiler] ${foreignHint}`);
      }
      if (attr === '*for' || attr === '*if' || attr === '*else' || attr === '*else-if' || attr === '*switch' || attr === '*case' || attr === '*default' || attr === '*empty' || attr === '*defer') continue;

      if (attr.startsWith('#')) {
        const refName = attr.slice(1).trim();
        if (refName) {
          mOut.push(`this.__refs[${JSON.stringify(refName)}] = ${elRef};`);
        }
      } else if (attr.startsWith('use:')) {
        const dirName = attr.slice(4).trim();
        const dirRef = `${prefix}dir_${idCounter++}`;
        const dirDecl = prefix ? '' : 'const ';
        const hasVal = val.trim().length > 0;
        const compiledVal = hasVal ? compileExpression(val, localVars) : 'true';
        const sinkArg = cleanupSink ? `, ${cleanupSink}` : '';
        mOut.push(`${dirDecl}${dirRef} = this.__applyDirective(${elRef}, ${JSON.stringify(dirName)}, ${compiledVal}${sinkArg});`);
        if (hasVal) {
          uOut.push(`${dirRef}.update(${compiledVal});`);
        }
      } else if (attr.startsWith('@')) {
        const eventName = attr.slice(1);
        const handler = compileEventHandler(val, localVars);
        mOut.push(`${elRef}.addEventListener(${JSON.stringify(eventName)}, ($event) => { ${handler}; });`);
      } else if (attr.startsWith('[(') && attr.endsWith(')]')) {
        const propName = attr.slice(2, -2);
        const propKey = JSON.stringify(propName);
        const targetExpr = compileExpression(val, localVars);
        const isCustomEl = node.tagName.includes('-');
        const valVar = `__mv_${idCounter++}`;
        const nextVar = `__nv_${idCounter++}`;
        const targetOut = tagLower === 'select' && propName === 'value' ? postChildUpdates : uOut;

        if (!isCustomEl && propName === 'checked') {
          targetOut.push(`const ${valVar} = Boolean(${targetExpr}); if (${elRef}[${propKey}] !== ${valVar}) { ${elRef}[${propKey}] = ${valVar}; }`);
        } else if (!isCustomEl && propName === 'value') {
          targetOut.push(`const ${valVar} = ${targetExpr} ?? ''; if (String(${elRef}[${propKey}]) !== String(${valVar})) { ${elRef}[${propKey}] = ${valVar}; }`);
        } else {
          targetOut.push(`const ${valVar} = ${targetExpr}; if (${elRef}[${propKey}] !== ${valVar}) { ${elRef}[${propKey}] = ${valVar}; }`);
        }

        const eventName = isCustomEl
          ? `${propName}Change`
          : propName === 'checked'
          ? 'change'
          : tagLower === 'select' && propName === 'value'
          ? 'change'
          : propName === 'value'
          ? 'input'
          : `${propName}Change`;
        mOut.push(`
          ${elRef}.addEventListener(${JSON.stringify(eventName)}, ($event) => {
            if ($event.target !== ${elRef}) return;
            const ${nextVar} = $event instanceof CustomEvent ? $event.detail : $event.target[${propKey}];
            ${targetExpr} = ${nextVar};
          });
        `);
      } else if (attr === '[class]') {
        const clsExpr = compileExpression(val, localVars);
        const valVar = `__cls_${idCounter++}`;
        if (isSvg) {
          uOut.push(`const ${valVar} = ${clsExpr} ?? ''; ${elRef}.setAttribute('class', String(${valVar}));`);
        } else {
          uOut.push(`const ${valVar} = String(${clsExpr} ?? ''); if (${elRef}.className !== ${valVar}) { ${elRef}.className = ${valVar}; }`);
        }
      } else if (attr.startsWith('[class.') && attr.endsWith(']')) {
        const className = attr.slice(7, -1);
        const condExpr = compileExpression(val, localVars);
        uOut.push(`${elRef}.classList.toggle(${JSON.stringify(className)}, Boolean(${condExpr}));`);
      } else if (attr.startsWith('[style.') && attr.endsWith(']')) {
        const styleProp = attr.slice(7, -1);
        const styleKey = JSON.stringify(styleProp);
        const styleExpr = compileExpression(val, localVars);
        const valVar = `__s_${idCounter++}`;
        if (styleProp.includes('-')) {
          uOut.push(`const ${valVar} = ${styleExpr}; ${elRef}.style.setProperty(${styleKey}, ${valVar} == null ? '' : String(${valVar}));`);
        } else {
          uOut.push(`const ${valVar} = ${styleExpr} == null ? '' : String(${styleExpr}); if (${elRef}.style[${styleKey}] !== ${valVar}) { ${elRef}.style[${styleKey}] = ${valVar}; }`);
        }
      } else if (attr.startsWith('[attr.') && attr.endsWith(']')) {
        const attrName = attr.slice(6, -1);
        const attrKey = JSON.stringify(attrName);
        const attrExpr = compileExpression(val, localVars);
        const valVar = `__a_${idCounter++}`;
        uOut.push(`const ${valVar} = ${attrExpr}; if (${valVar} === null || ${valVar} === undefined || ${valVar} === false) { ${elRef}.removeAttribute(${attrKey}); } else { ${elRef}.setAttribute(${attrKey}, ${valVar} === true ? '' : String(${valVar})); }`);
      } else if (attr === '[formControl]') {
        const ctrlExpr = compileExpression(val, localVars);
        const id = idCounter++;
        const boundVar = `__fcBound_${id}`;
        const fcCtrlVar = `__fcCtrl_${id}`;
        const fcPropVar = `__fcProp_${id}`;
        const fcExpVar = `__fcExp_${id}`;
        const fcValVar = `__fcVal_${id}`;
        const regCleanup = cleanupSink ? `${cleanupSink}` : 'this.__registerMountCleanup.bind(this)';

        mOut.push(`(${regCleanup})(() => { ${elRef}.${boundVar}?.unsub?.(); ${elRef}.${boundVar} = null; });`);

        uOut.push(`
          const ${fcCtrlVar} = ${ctrlExpr};
          if (${fcCtrlVar}) {
            const __prevFc_${id} = ${elRef}.${boundVar};
            if (!__prevFc_${id} || __prevFc_${id}.ctrl !== ${fcCtrlVar}) {
              if (__prevFc_${id}?.unsub) __prevFc_${id}.unsub();
              const __unsub_${id} = typeof ${fcCtrlVar}.onChange === 'function'
                ? ${fcCtrlVar}.onChange(() => this.__triggerUpdate())
                : null;
              ${elRef}.${boundVar} = { ctrl: ${fcCtrlVar}, unsub: __unsub_${id} };
            }
          } else if (${elRef}.${boundVar}?.unsub) {
            ${elRef}.${boundVar}.unsub();
            ${elRef}.${boundVar} = null;
          }
        `);
        const valueSyncOut = tagLower === 'select' ? postChildUpdates : uOut;
        valueSyncOut.push(`
          if (${fcCtrlVar}) {
            const ${fcPropVar} = ${elRef}.type === 'checkbox' ? 'checked' : 'value';
            const ${fcExpVar} = ${fcPropVar} === 'checked' ? Boolean(${fcCtrlVar}.value) : (${fcCtrlVar}.value ?? '');
            if (${elRef}[${fcPropVar}] !== ${fcExpVar}) {
              ${elRef}[${fcPropVar}] = ${fcExpVar};
            }
          }
        `);
        const onInputCode = `
          const ${fcCtrlVar} = ${ctrlExpr};
          if (!${fcCtrlVar}) return;
          const ${fcValVar} = ${elRef}.type === 'checkbox' ? ${elRef}.checked : ${elRef}.value;
          ${fcCtrlVar}.setValue(${fcValVar});
          this.__triggerUpdate();
        `;
        mOut.push(`
          ${elRef}.addEventListener('input', () => { ${onInputCode} });
          ${elRef}.addEventListener('change', () => { ${onInputCode} });
          ${elRef}.addEventListener('blur', () => {
            const ${fcCtrlVar} = ${ctrlExpr};
            if (${fcCtrlVar}) {
              ${fcCtrlVar}.markAsTouched();
              this.__triggerUpdate();
            }
          });
        `);
      } else if (attr.startsWith('[') && attr.endsWith(']')) {
        const rawPropName = attr.slice(1, -1);
        const propName = DOM_PROP_MAP[rawPropName] ?? rawPropName;
        const propKey = JSON.stringify(propName);
        const propExpr = compileExpression(val, localVars);
        const valVar = `__p_${idCounter++}`;
        const targetOut = tagLower === 'select' && propName === 'value' ? postChildUpdates : uOut;
        targetOut.push(`const ${valVar} = ${propExpr}; if (${elRef}[${propKey}] !== ${valVar}) { ${elRef}[${propKey}] = ${valVar}; }`);
      } else {
        mOut.push(`${elRef}.setAttribute(${JSON.stringify(attr)}, ${JSON.stringify(val)});`);
      }
    }

    if (parentExpr !== 'null') {
      mOut.push(`${parentExpr}.appendChild(${elRef});`);
    }

    if (node.attributes.has('*switch')) {
      const switchExpr = compileExpression(node.attributes.get('*switch')!, localVars);
      const swVar = `__sw_${idCounter++}`;
      const swAnchor = `${prefix}anchor_${idCounter++}`;
      const swDecl = prefix ? '' : 'const ';
      let anchorEmitted = false;
      const emitAnchor = () => {
        if (!anchorEmitted) {
          anchorEmitted = true;
          mOut.push(`${swDecl}${swAnchor} = document.createComment('*switch');`);
          mOut.push(`${elRef}.appendChild(${swAnchor});`);
        }
      };

      const cases: Array<{ branch: { show: string; hide: string }; cond: string }> = [];
      let defaultBranch: { show: string; hide: string } | null = null;

      for (const ch of node.children) {
        if (ch.type === 'element' && ch.attributes.has('*case')) {
          emitAnchor();
          const branch = createLazyBranch(ch, swAnchor, mOut, localVars, prefix, childInSvg, cleanupSink);
          cases.push({
            branch,
            cond: `${swVar} === (${compileExpression(ch.attributes.get('*case')!, localVars)})`
          });
        } else if (ch.type === 'element' && ch.attributes.has('*default')) {
          emitAnchor();
          defaultBranch = createLazyBranch(ch, swAnchor, mOut, localVars, prefix, childInSvg, cleanupSink);
        } else {
          compileSubtree(ch, elRef, mOut, uOut, localVars, prefix, poolsExpr, childInSvg, cleanupSink);
        }
      }

      const allBranches = [...cases.map(c => c.branch), ...(defaultBranch ? [defaultBranch] : [])];
      if (allBranches.length > 0 && anchorEmitted) {
        const lines: string[] = [`const ${swVar} = ${switchExpr};`];
        cases.forEach((c, idx) => {
          const hideOthers = allBranches.filter(b => b !== c.branch).map(b => b.hide).join('\n');
          lines.push(`${idx === 0 ? 'if' : 'else if'} (${c.cond}) { ${hideOthers} ${c.branch.show} }`);
        });
        if (defaultBranch) {
          const hideOthers = allBranches.filter(b => b !== defaultBranch).map(b => b.hide).join('\n');
          lines.push(`${cases.length > 0 ? 'else' : ''} { ${hideOthers} ${defaultBranch.show} }`);
        } else if (cases.length > 0) {
          const hideAll = allBranches.map(b => b.hide).join('\n');
          lines.push(`else { ${hideAll} }`);
        }
        uOut.push(lines.join('\n'));
      }
    } else {
      compileChildren(node.children, elRef, mOut, uOut, localVars, prefix, poolsExpr, childInSvg, cleanupSink);
    }
    if (postChildUpdates.length > 0) {
      uOut.push(...postChildUpdates);
    }
  }

  function compileChildren(
    children: ParsedNode[],
    parentExpr: string,
    mOut: string[],
    uOut: string[],
    localVars: string[],
    prefix: string,
    poolsExpr: string,
    inSvg: boolean,
    cleanupSink = ''
  ) {
    for (let i = 0; i < children.length; i++) {
      const child = children[i];
      if (child.type === 'element' && child.attributes.has('*if')) {
        const branches: Array<{ node: ParsedElement; cond?: string }> = [
          { node: child, cond: compileExpression(child.attributes.get('*if')!, localVars) }
        ];
        let j = i + 1;
        let lastMatchedIdx = i;
        while (j < children.length) {
          const sib = children[j];
          if (isWhitespaceText(sib)) {
            j++;
            continue;
          }
          if (sib.type === 'element' && sib.attributes.has('*else-if')) {
            branches.push({ node: sib, cond: compileExpression(sib.attributes.get('*else-if')!, localVars) });
            lastMatchedIdx = j;
            j++;
          } else if (sib.type === 'element' && sib.attributes.has('*else')) {
            branches.push({ node: sib });
            lastMatchedIdx = j;
            j++;
            break;
          } else {
            break;
          }
        }

        if (branches.length > 1) {
          const anchorRef = `${prefix}anchor_${idCounter++}`;
          const decl = prefix ? '' : 'const ';
          mOut.push(`${decl}${anchorRef} = document.createComment('*if-chain');`);
          mOut.push(`${parentExpr}.appendChild(${anchorRef});`);

          const compiledBranches = branches.map(b => ({
            branch: createLazyBranch(b.node, anchorRef, mOut, localVars, prefix, inSvg, cleanupSink),
            cond: b.cond
          }));

          const allBranches = compiledBranches.map(b => b.branch);
          const lines: string[] = [];
          compiledBranches.forEach((b, idx) => {
            const hideOthers = allBranches.filter(o => o !== b.branch).map(o => o.hide).join('\n');
            const header = idx === 0 ? `if (${b.cond})` : b.cond ? `else if (${b.cond})` : 'else';
            lines.push(`${header} { ${hideOthers} ${b.branch.show} }`);
          });
          if (compiledBranches[compiledBranches.length - 1].cond) {
            const hideAll = allBranches.map(o => o.hide).join('\n');
            lines.push(`else { ${hideAll} }`);
          }
          uOut.push(lines.join('\n'));
          i = lastMatchedIdx;
          continue;
        }
      }

      if (child.type === 'element' && child.attributes.has('*for')) {
        let nextIdx = i + 1;
        while (nextIdx < children.length && isWhitespaceText(children[nextIdx])) {
          nextIdx++;
        }
        const nextSibling = children[nextIdx];
        if (nextSibling && nextSibling.type === 'element' && nextSibling.attributes.has('*empty')) {
          if (child.attributes.has('*if')) {
            throw new Error(
              `[yaffa/compiler] Cannot use *for and *if on the same <${child.tagName}> element. Wrap one inside the other.`
            );
          }
          const forAttr = child.attributes.get('*for')!;
          const { itemVar, listExpr, indexVar, trackExprRaw } = parseForExpression(forAttr);
          const nextLocals = [...localVars, itemVar, indexVar];
          const compiledList = compileExpression(listExpr, localVars);
          const rawListVar = `__rawList_${idCounter++}`;
          const cachedListVar = `__list_${idCounter++}`;
          const keyExpr = trackExprRaw ? compileExpression(trackExprRaw, nextLocals) : itemVar;
          const anchorRef = `${prefix}anchor_${idCounter++}`;
          const poolId = `pool_${idCounter++}`;
          const rowPoolsVar = `__rowPools_${idCounter++}`;
          const rowCleanupsVar = `__rowCleanups_${idCounter++}`;
          const emptyAnchor = `${prefix}anchor_${idCounter++}`;
          const decl = prefix ? '' : 'const ';

          mOut.push(`${decl}${anchorRef} = document.createComment('*for');`);
          mOut.push(`${parentExpr}.appendChild(${anchorRef});`);
          mOut.push(`${decl}${emptyAnchor} = document.createComment('*empty');`);
          mOut.push(`${parentExpr}.appendChild(${emptyAnchor});`);

          const rowMount: string[] = [];
          const rowUpdate: string[] = [];
          const rowRootVar = `row_${idCounter++}`;
          buildSingleElement(child, rowRootVar, 'null', rowMount, rowUpdate, nextLocals, '', rowPoolsVar, inSvg, `(fn) => ${rowCleanupsVar}.push(fn)`);

          const emptyBranch = createLazyBranch(nextSibling, emptyAnchor, mOut, localVars, prefix, inSvg, cleanupSink);

          uOut.push(`
            const ${rawListVar} = ${compiledList};
            const ${cachedListVar} = !${rawListVar} ? [] : Array.isArray(${rawListVar}) ? ${rawListVar} : Array.from(${rawListVar});
            __reconcileList(
              ${poolsExpr},
              '${poolId}',
              ${anchorRef},
              ${cachedListVar},
              (${itemVar}, ${indexVar}) => ${keyExpr},
              (__initItem, __initIdx) => {
                let ${itemVar} = __initItem;
                let ${indexVar} = __initIdx;
                const ${rowPoolsVar} = new Map();
                const ${rowCleanupsVar} = [];
                ${rowMount.join('\n')}
                return {
                  el: ${rowRootVar},
                  update: (__nextItem, __nextIdx) => {
                    ${itemVar} = __nextItem;
                    ${indexVar} = __nextIdx;
                    ${rowUpdate.join('\n')}
                  },
                  cleanup: () => {
                    ${rowCleanupsVar}.forEach(fn => { try { fn(); } catch {} });
                    for (const __p of ${rowPoolsVar}.values()) {
                      for (const __e of __p.values()) { try { __e.cleanup?.(); } catch {} }
                      __p.clear();
                    }
                    ${rowPoolsVar}.clear();
                  }
                };
              }
            );
            if (${cachedListVar}.length === 0) {
              ${emptyBranch.show}
            } else {
              ${emptyBranch.hide}
            }
          `);
          i = nextIdx;
          continue;
        }
        compileSubtree(child, parentExpr, mOut, uOut, localVars, prefix, poolsExpr, inSvg, cleanupSink);
        continue;
      }

      if (child.type === 'element' && (child.attributes.has('*else-if') || child.attributes.has('*empty'))) {
        continue;
      }

      compileSubtree(child, parentExpr, mOut, uOut, localVars, prefix, poolsExpr, inSvg, cleanupSink);
    }
  }

  compileChildren(nodes, 'this.__root', mountLines, updateLines, [], 'this._nodes.', 'this.__keyedPools', false);
  return {
    mountCode: mountLines.join('\n'),
    updateCode: updateLines.join('\n')
  };
}
