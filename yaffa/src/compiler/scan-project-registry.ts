import fs from 'node:fs';
import path from 'node:path';
import * as parser from '@babel/parser';
import traverseModule from '@babel/traverse';
import * as t from '@babel/types';
import { scanProjectRoutes } from './scan-project-routes';
import { ProjectRegistry } from './types';

const traverse =
  (traverseModule as unknown as { default?: typeof traverseModule }).default ?? traverseModule;

function getStringValue(node: t.Node | null | undefined): string | null {
  if (!node) return null;
  if (t.isStringLiteral(node)) return node.value;
  if (t.isTemplateLiteral(node) && node.expressions.length === 0 && node.quasis.length === 1) {
    return node.quasis[0].value.cooked ?? node.quasis[0].value.raw;
  }
  return null;
}

export function scanProjectRegistry(srcRoot: string): ProjectRegistry {
  const selectorToComponent = new Map<string, string>();
  const declaredComponents = new Set<string>();

  function walkDir(dir: string) {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory() && entry.name !== 'node_modules' && entry.name !== 'dist') {
        walkDir(fullPath);
      } else if (
        entry.isFile() &&
        entry.name.endsWith('.ts') &&
        !entry.name.endsWith('.d.ts') &&
        !entry.name.endsWith('.spec.ts') &&
        !entry.name.endsWith('.test.ts')
      ) {
        const content = fs.readFileSync(fullPath, 'utf-8');
        if (!content.includes('@Component') && !content.includes('@Module')) continue;

        let ast: t.File;
        try {
          ast = parser.parse(content, {
            sourceType: 'module',
            plugins: ['typescript', 'decorators-legacy']
          });
        } catch {
          continue;
        }

        traverse(ast, {
          ClassDeclaration(classPath) {
            const decorators = classPath.node.decorators;
            if (!decorators || decorators.length === 0) return;

            for (const dec of decorators) {
              if (!t.isCallExpression(dec.expression) || !t.isIdentifier(dec.expression.callee)) continue;
              const decName = dec.expression.callee.name;
              const arg = dec.expression.arguments[0];
              if (!t.isObjectExpression(arg)) continue;

              if (decName === 'Component' && classPath.node.id) {
                for (const prop of arg.properties) {
                  if (
                    t.isObjectProperty(prop) &&
                    ((t.isIdentifier(prop.key) && prop.key.name === 'selector') ||
                      (t.isStringLiteral(prop.key) && prop.key.value === 'selector'))
                  ) {
                    const sel = getStringValue(prop.value);
                    if (sel) selectorToComponent.set(sel, classPath.node.id.name);
                  }
                }
              } else if (decName === 'Module') {
                for (const prop of arg.properties) {
                  if (
                    t.isObjectProperty(prop) &&
                    ((t.isIdentifier(prop.key) && prop.key.name === 'declarations') ||
                      (t.isStringLiteral(prop.key) && prop.key.value === 'declarations')) &&
                    t.isArrayExpression(prop.value)
                  ) {
                    for (const el of prop.value.elements) {
                      if (t.isIdentifier(el)) {
                        declaredComponents.add(el.name);
                      }
                    }
                  }
                }
              }
            }
          }
        });
      }
    }
  }

  walkDir(srcRoot);
  const routes = scanProjectRoutes(srcRoot);
  return { selectorToComponent, declaredComponents, routes };
}
