import { parseTemplateHTML } from './html-parser';
import { compileExpression } from './expression-compiler';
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
  const regex = /\{\{([\s\S]*?)\}\}/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    result += escapeTemplateLiteral(text.slice(lastIndex, match.index));
    result += `\${${compileExpression(match[1], localVars)}}`;
    lastIndex = regex.lastIndex;
  }
  result += escapeTemplateLiteral(text.slice(lastIndex));
  result += '`';
  return result;
}

function compileEventHandler(rawVal: string, localVars: string[]): string {
  const trimmed = rawVal.trim();
  const compiled = compileExpression(trimmed, localVars);
  if (/^[a-zA-Z_$][\w$.]*$/.test(trimmed)) {
    return `${compiled}($event)`;
  }
  if (/^(async\s*)?(\([^)]*\)|[a-zA-Z_$][\w$]*)\s*=>/.test(trimmed)) {
    return `(${compiled})($event)`;
  }
  return compiled;
}

/**
 * Compiles a Yaffa HTML template into direct DOM `mountCode` and reactive `updateCode` statements.
 */
export function compileTemplate(html: string): { mountCode: string; updateCode: string } {
  const nodes = parseTemplateHTML(html);
  const mountLines: string[] = [];
  const updateLines: string[] = [];
  let idCounter = 0;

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
        if (prefix === 'this._nodes.' && localVars.length === 0 && /\(\s*\)/.test(node.text)) {
          mOut.push(`this.__bindEffect(() => { const ${valVar} = ${expr}; if (${tRef}.nodeValue !== ${valVar}) { ${tRef}.nodeValue = ${valVar}; } });`);
        } else {
          uOut.push(`const ${valVar} = ${expr}; if (${tRef}.nodeValue !== ${valVar}) { ${tRef}.nodeValue = ${valVar}; }`);
        }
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
        const parts = forAttr.split(';').map(s => s.trim()).filter(Boolean);
        const ofIdx = parts[0].indexOf(' of ');
        const itemVar = parts[0].slice(0, ofIdx).trim().replace(/^let\s+/, '');
        const listExpr = parts[0].slice(ofIdx + 4).trim();
        let indexVar = '__idx';
        let trackExprRaw: string | undefined;

        for (let p = 1; p < parts.length; p++) {
          const part = parts[p];
          if (part.startsWith('trackBy:')) {
            trackExprRaw = part.replace('trackBy:', '').trim();
          } else if (part.startsWith('index as ')) {
            indexVar = part.replace('index as ', '').trim();
          }
        }

        const nextLocals = [...localVars, itemVar, indexVar];
        const compiledList = compileExpression(listExpr, localVars);
        const keyExpr = trackExprRaw
          ? compileExpression(trackExprRaw, nextLocals)
          : itemVar;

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
            ${compiledList} || [],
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
                  ${rowCleanupsVar}.forEach(fn => fn());
                  for (const __p of ${rowPoolsVar}.values()) {
                    for (const __e of __p.values()) __e.cleanup?.();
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

        const childUpdate: string[] = [];
        buildSingleElement(node, elRef, 'null', mOut, childUpdate, localVars, prefix, poolsExpr, inSvg);

        uOut.push(`
          if (${compiledCond}) {
            ${childUpdate.join('\n')}
            if (!${elRef}.parentNode) ${anchorRef}.after(${elRef});
          } else if (${elRef}.parentNode) {
            ${elRef}.parentNode.removeChild(${elRef});
          }
        `);
        return;
      }

      if (node.attributes.has('*defer')) {
        const deferTrigger = node.attributes.get('*defer') || 'idle';
        const anchorRef = `${prefix}anchor_${idCounter++}`;
        const readyRef = `${prefix}deferReady_${idCounter++}`;
        const mountedRef = `${prefix}deferMounted_${idCounter++}`;
        mOut.push(`${decl}${anchorRef} = document.createComment('*defer');`);
        mOut.push(`${parentExpr}.appendChild(${anchorRef});`);
        mOut.push(`${decl}${readyRef} = false;`);
        mOut.push(`${decl}${mountedRef} = false;`);

        const deferMount: string[] = [];
        const childUpdate: string[] = [];
        buildSingleElement(node, elRef, 'null', deferMount, childUpdate, localVars, prefix, poolsExpr, inSvg, cleanupSink);

        mOut.push(`this.__setupDefer(${anchorRef}, ${JSON.stringify(deferTrigger)}, () => { ${readyRef} = true; this.__triggerUpdate(); });`);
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
    cleanupSink = ''
  ) {
    const isSvg = inSvg || node.tagName.toLowerCase() === 'svg';
    const decl = elRef.startsWith('this._nodes.') ? '' : 'const ';
    if (isSvg) {
      mOut.push(`${decl}${elRef} = document.createElementNS('http://www.w3.org/2000/svg', ${JSON.stringify(node.tagName)});`);
    } else {
      mOut.push(`${decl}${elRef} = document.createElement(${JSON.stringify(node.tagName)});`);
    }

    const postChildUpdates: string[] = [];

    for (const [attr, val] of node.attributes.entries()) {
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
        const normalizedVal =
          propName === 'checked'
            ? `Boolean(${targetExpr})`
            : propName === 'value'
            ? `(${targetExpr} ?? '')`
            : targetExpr;
        const targetOut = node.tagName === 'select' && propName === 'value' ? postChildUpdates : uOut;
        targetOut.push(`if (${elRef}[${propKey}] !== ${normalizedVal}) { ${elRef}[${propKey}] = ${normalizedVal}; }`);
        const isCustomEl = node.tagName.includes('-');
        const eventName = isCustomEl
          ? `${propName}Change`
          : propName === 'checked'
          ? 'change'
          : node.tagName.toLowerCase() === 'select' && propName === 'value'
          ? 'change'
          : propName === 'value'
          ? 'input'
          : `${propName}Change`;
        mOut.push(`
          ${elRef}.addEventListener(${JSON.stringify(eventName)}, ($event) => {
            const nextVal = $event instanceof CustomEvent ? $event.detail : $event.target[${propKey}];
            ${targetExpr} = nextVal;
          });
        `);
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
          uOut.push(`const ${valVar} = ${styleExpr}; if (${elRef}.style[${styleKey}] !== ${valVar}) { ${elRef}.style[${styleKey}] = ${valVar}; }`);
        }
      } else if (attr.startsWith('[attr.') && attr.endsWith(']')) {
        const attrName = attr.slice(6, -1);
        const attrKey = JSON.stringify(attrName);
        const attrExpr = compileExpression(val, localVars);
        const valVar = `__a_${idCounter++}`;
        uOut.push(`const ${valVar} = ${attrExpr}; if (${valVar} === null || ${valVar} === undefined || ${valVar} === false) { ${elRef}.removeAttribute(${attrKey}); } else { ${elRef}.setAttribute(${attrKey}, ${valVar} === true ? '' : String(${valVar})); }`);
      } else if (attr === '[formControl]') {
        const ctrlExpr = compileExpression(val, localVars);
        const boundVar = `__fcBound_${idCounter++}`;
        uOut.push(`
          if (${ctrlExpr}) {
            if (!${elRef}.${boundVar} && typeof ${ctrlExpr}.onChange === 'function') {
              ${elRef}.${boundVar} = true;
              const __unsub = ${ctrlExpr}.onChange(() => this.__triggerUpdate());
              this.__registerCleanup(__unsub);
            }
            const prop = ${elRef}.type === 'checkbox' ? 'checked' : 'value';
            const expected = prop === 'checked' ? Boolean(${ctrlExpr}.value) : (${ctrlExpr}.value ?? '');
            if (${elRef}[prop] !== expected) {
              ${elRef}[prop] = expected;
            }
          }
        `);
        const onInputCode = `
          const ctrl = ${ctrlExpr};
          if (!ctrl) return;
          const nextVal = ${elRef}.type === 'checkbox' ? ${elRef}.checked : ${elRef}.value;
          ctrl.setValue(nextVal);
          this.__triggerUpdate();
        `;
        mOut.push(`
          ${elRef}.addEventListener('input', () => { ${onInputCode} });
          ${elRef}.addEventListener('change', () => { ${onInputCode} });
          ${elRef}.addEventListener('blur', () => {
            const ctrl = ${ctrlExpr};
            if (ctrl) {
              ctrl.markAsTouched();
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
        const targetOut = node.tagName === 'select' && propName === 'value' ? postChildUpdates : uOut;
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
      mOut.push(`${swDecl}${swAnchor} = document.createComment('*switch');`);
      mOut.push(`${elRef}.appendChild(${swAnchor});`);

      const cases: Array<{ elRef: string; cond?: string; update: string[] }> = [];
      let defaultBranch: { elRef: string; update: string[] } | null = null;
      const normalChildren: ParsedNode[] = [];

      for (const ch of node.children) {
        if (ch.type === 'element' && ch.attributes.has('*case')) {
          const caseElRef = `${prefix}el_${idCounter++}`;
          const caseUpdate: string[] = [];
          buildSingleElement(ch, caseElRef, 'null', mOut, caseUpdate, localVars, prefix, poolsExpr, isSvg, cleanupSink);
          cases.push({
            elRef: caseElRef,
            cond: `${swVar} === (${compileExpression(ch.attributes.get('*case')!, localVars)})`,
            update: caseUpdate
          });
        } else if (ch.type === 'element' && ch.attributes.has('*default')) {
          const defElRef = `${prefix}el_${idCounter++}`;
          const defUpdate: string[] = [];
          buildSingleElement(ch, defElRef, 'null', mOut, defUpdate, localVars, prefix, poolsExpr, isSvg, cleanupSink);
          defaultBranch = { elRef: defElRef, update: defUpdate };
        } else {
          normalChildren.push(ch);
        }
      }

      if (normalChildren.length > 0) {
        compileChildren(normalChildren, elRef, mOut, uOut, localVars, prefix, poolsExpr, isSvg, cleanupSink);
      }

      const allBranchRefs = [...cases.map(c => c.elRef), ...(defaultBranch ? [defaultBranch.elRef] : [])];
      if (allBranchRefs.length > 0) {
        const lines: string[] = [`const ${swVar} = ${switchExpr};`];
        cases.forEach((c, idx) => {
          const others = allBranchRefs.filter(r => r !== c.elRef);
          const removeOthers = others.map(r => `if (${r}.parentNode) ${r}.parentNode.removeChild(${r});`).join(' ');
          lines.push(`${idx === 0 ? 'if' : 'else if'} (${c.cond}) { ${removeOthers} ${c.update.join('\n')} if (!${c.elRef}.parentNode) ${swAnchor}.after(${c.elRef}); }`);
        });
        if (defaultBranch) {
          const others = allBranchRefs.filter(r => r !== defaultBranch!.elRef);
          const removeOthers = others.map(r => `if (${r}.parentNode) ${r}.parentNode.removeChild(${r});`).join(' ');
          lines.push(`${cases.length > 0 ? 'else' : ''} { ${removeOthers} ${defaultBranch.update.join('\n')} if (!${defaultBranch.elRef}.parentNode) ${swAnchor}.after(${defaultBranch.elRef}); }`);
        } else if (cases.length > 0) {
          const removeAll = allBranchRefs.map(r => `if (${r}.parentNode) ${r}.parentNode.removeChild(${r});`).join(' ');
          lines.push(`else { ${removeAll} }`);
        }
        uOut.push(lines.join('\n'));
      }
    } else {
      compileChildren(node.children, elRef, mOut, uOut, localVars, prefix, poolsExpr, isSvg, cleanupSink);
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
        while (j < children.length) {
          const sib = children[j];
          if (sib.type === 'element' && sib.attributes.has('*else-if')) {
            branches.push({ node: sib, cond: compileExpression(sib.attributes.get('*else-if')!, localVars) });
            j++;
          } else if (sib.type === 'element' && sib.attributes.has('*else')) {
            branches.push({ node: sib });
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

          const compiledBranches = branches.map(b => {
            const bRef = `${prefix}el_${idCounter++}`;
            const bUpdate: string[] = [];
            buildSingleElement(b.node, bRef, 'null', mOut, bUpdate, localVars, prefix, poolsExpr, inSvg, cleanupSink);
            return { ref: bRef, cond: b.cond, update: bUpdate };
          });

          const allRefs = compiledBranches.map(b => b.ref);
          const lines: string[] = [];
          compiledBranches.forEach((b, idx) => {
            const others = allRefs.filter(r => r !== b.ref);
            const removeOthers = others.map(r => `if (${r}.parentNode) ${r}.parentNode.removeChild(${r});`).join(' ');
            const header = idx === 0 ? `if (${b.cond})` : b.cond ? `else if (${b.cond})` : 'else';
            lines.push(`${header} { ${removeOthers} ${b.update.join('\n')} if (!${b.ref}.parentNode) ${anchorRef}.after(${b.ref}); }`);
          });
          if (compiledBranches[compiledBranches.length - 1].cond) {
            const removeAll = allRefs.map(r => `if (${r}.parentNode) ${r}.parentNode.removeChild(${r});`).join(' ');
            lines.push(`else { ${removeAll} }`);
          }
          uOut.push(lines.join('\n'));
          i = j - 1;
          continue;
        }
      }

      if (child.type === 'element' && child.attributes.has('*for')) {
        const nextSibling = children[i + 1];
        compileSubtree(child, parentExpr, mOut, uOut, localVars, prefix, poolsExpr, inSvg, cleanupSink);
        if (nextSibling && nextSibling.type === 'element' && nextSibling.attributes.has('*empty')) {
          const forAttr = child.attributes.get('*for')!;
          const firstPart = forAttr.split(';')[0];
          const ofIdx = firstPart.indexOf(' of ');
          const listExpr = compileExpression(firstPart.slice(ofIdx + 4).trim(), localVars);
          const emptyAnchor = `${prefix}anchor_${idCounter++}`;
          const emptyElRef = `${prefix}el_${idCounter++}`;
          const decl = prefix ? '' : 'const ';
          mOut.push(`${decl}${emptyAnchor} = document.createComment('*empty');`);
          mOut.push(`${parentExpr}.appendChild(${emptyAnchor});`);
          const emptyUpdate: string[] = [];
          buildSingleElement(nextSibling, emptyElRef, 'null', mOut, emptyUpdate, localVars, prefix, poolsExpr, inSvg, cleanupSink);
          uOut.push(`
            if (!(${listExpr}) || (${listExpr}).length === 0) {
              ${emptyUpdate.join('\n')}
              if (!${emptyElRef}.parentNode) ${emptyAnchor}.after(${emptyElRef});
            } else if (${emptyElRef}.parentNode) {
              ${emptyElRef}.parentNode.removeChild(${emptyElRef});
            }
          `);
          i++;
        }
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
