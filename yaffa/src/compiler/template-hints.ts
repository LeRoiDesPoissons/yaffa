/**
 * Detects common Angular and Vue template syntax "false friends" and returns an actionable
 * "Did you mean ...?" hint pointing to the equivalent Yaffa template syntax.
 */
export function getForeignSyntaxHint(tagName: string, attrName: string): string | null {
  const lower = attrName.toLowerCase();

  // Angular structural directives
  if (lower === '*ngif') {
    return `Unknown directive "${attrName}" on <${tagName}>. Did you mean "*if"?`;
  }
  if (lower === '*ngfor') {
    return `Unknown directive "${attrName}" on <${tagName}>. Did you mean "*for" (e.g. *for="item of items; index as i; trackBy: item.id")?`;
  }
  if (lower === '*ngswitch' || lower === '[ngswitch]') {
    return `Unknown directive "${attrName}" on <${tagName}>. Did you mean "*switch"?`;
  }
  if (lower === '*ngswitchcase') {
    return `Unknown directive "${attrName}" on <${tagName}>. Did you mean "*case"?`;
  }
  if (lower === '*ngswitchdefault') {
    return `Unknown directive "${attrName}" on <${tagName}>. Did you mean "*default"?`;
  }

  // Angular model / class / style bindings
  if (lower === '[(ngmodel)]') {
    return `Unknown binding "${attrName}" on <${tagName}>. Did you mean "[(value)]" (two-way binding) or "[formControl]" (reactive forms)?`;
  }
  if (lower === '[ngmodel]') {
    return `Unknown binding "${attrName}" on <${tagName}>. Did you mean "[value]" or "[formControl]"?`;
  }
  if (lower === '[ngclass]') {
    return `Unknown binding "${attrName}" on <${tagName}>. Yaffa uses individual "[class.className]" bindings (e.g. [class.active]="isActive").`;
  }
  if (lower === '[ngstyle]') {
    return `Unknown binding "${attrName}" on <${tagName}>. Yaffa uses individual "[style.prop]" bindings (e.g. [style.color]="textColor").`;
  }

  // Angular event binding: (click), (input), (submit), etc.
  const ngEventMatch = attrName.match(/^\(([a-zA-Z][\w.-]*)\)$/);
  if (ngEventMatch) {
    return `Angular-style event binding "${attrName}" on <${tagName}> is not supported in Yaffa. Did you mean "@${ngEventMatch[1]}"?`;
  }

  // Vue directives
  if (lower === 'v-if') {
    return `Vue directive "${attrName}" on <${tagName}> is not supported in Yaffa. Did you mean "*if"?`;
  }
  if (lower === 'v-else-if') {
    return `Vue directive "${attrName}" on <${tagName}> is not supported in Yaffa. Did you mean "*else-if"?`;
  }
  if (lower === 'v-else') {
    return `Vue directive "${attrName}" on <${tagName}> is not supported in Yaffa. Did you mean "*else"?`;
  }
  if (lower === 'v-for') {
    return `Vue directive "${attrName}" on <${tagName}> is not supported in Yaffa. Did you mean "*for" (e.g. *for="item of items; trackBy: item.id")?`;
  }
  if (lower === 'v-model') {
    return `Vue directive "${attrName}" on <${tagName}> is not supported in Yaffa. Did you mean "[(value)]" or "[formControl]"?`;
  }
  if (lower === 'v-show') {
    return `Vue directive "${attrName}" on <${tagName}> is not supported in Yaffa. Did you mean "*if" or "[style.display]"?`;
  }
  if (lower.startsWith('v-on:')) {
    const ev = attrName.slice(5);
    return `Vue directive "${attrName}" on <${tagName}> is not supported in Yaffa. Did you mean "@${ev}"?`;
  }
  if (lower.startsWith('v-bind:')) {
    const prop = attrName.slice(7);
    return `Vue directive "${attrName}" on <${tagName}> is not supported in Yaffa. Did you mean "[${prop}]"?`;
  }

  // Vue shorthand property binding (:disabled, :value, etc.)
  const vueBindMatch = attrName.match(/^:([a-zA-Z][\w.-]*)$/);
  if (vueBindMatch) {
    return `Vue-style binding "${attrName}" on <${tagName}> is not supported in Yaffa. Did you mean "[${vueBindMatch[1]}]"?`;
  }

  return null;
}
