import * as parser from '@babel/parser';
import traverseModule, { NodePath } from '@babel/traverse';
import generateModule from '@babel/generator';
import * as t from '@babel/types';
import { ComponentMeta, TransformResult } from './types';

type TraverseFn = typeof traverseModule;
type GenerateFn = typeof generateModule;

const traverse: TraverseFn =
  (traverseModule as unknown as { default?: TraverseFn }).default ?? traverseModule;
const generate: GenerateFn =
  (generateModule as unknown as { default?: GenerateFn }).default ?? generateModule;

const TS_UTILITY_TYPES = new Set([
  'Partial', 'Required', 'Readonly', 'Record', 'Pick', 'Omit',
  'Exclude', 'Extract', 'NonNullable', 'ReturnType', 'Parameters', 'Awaited',
  'Promise', 'Array', 'ReadonlyArray', 'Map', 'Set', 'WeakMap', 'WeakSet', 'Date', 'RegExp', 'Error'
]);

function extractStringValue(node: t.Node): string | null {
  if (t.isStringLiteral(node)) return node.value;
  if (t.isTemplateLiteral(node) && node.expressions.length === 0 && node.quasis.length === 1) {
    return node.quasis[0].value.cooked ?? node.quasis[0].value.raw;
  }
  return null;
}

/**
 * Transforms `@Component()` and `@Injectable()` TypeScript classes via Babel, extracting metadata
 * and injecting `static __inject`, `static __providers`, and constructor DI resolution statements.
 */
export function transformComponentClass(sourceCode: string, filename = 'component.ts'): TransformResult {
  const ast = parser.parse(sourceCode, {
    sourceType: 'module',
    plugins: ['typescript', 'decorators-legacy']
  });

  const typeOnlyNames = new Set<string>();
  traverse(ast, {
    TSInterfaceDeclaration(p: NodePath<t.TSInterfaceDeclaration>) {
      typeOnlyNames.add(p.node.id.name);
    },
    TSTypeAliasDeclaration(p: NodePath<t.TSTypeAliasDeclaration>) {
      typeOnlyNames.add(p.node.id.name);
    },
    ImportDeclaration(p: NodePath<t.ImportDeclaration>) {
      if (p.node.importKind === 'type') {
        p.node.specifiers.forEach(s => typeOnlyNames.add(s.local.name));
      } else {
        p.node.specifiers.forEach(s => {
          if (t.isImportSpecifier(s) && s.importKind === 'type') {
            typeOnlyNames.add(s.local.name);
          }
        });
      }
    }
  });

  const meta: ComponentMeta = {};
  let className = '';
  let isComponent = false;
  let hasInjectable = false;

  traverse(ast, {
    ClassDeclaration(classPath: NodePath<t.ClassDeclaration>) {
      const decorators = classPath.node.decorators;
      if (!decorators) return;

      const compDec = decorators.find(
        (d: t.Decorator) =>
          t.isCallExpression(d.expression) &&
          t.isIdentifier(d.expression.callee, { name: 'Component' })
      );
      const injDec = decorators.find(
        (d: t.Decorator) =>
          t.isCallExpression(d.expression) &&
          t.isIdentifier(d.expression.callee, { name: 'Injectable' })
      );

      if (injDec && !compDec) {
        hasInjectable = true;
        injectConstructorDeps(classPath, false, typeOnlyNames);
      }

      if (compDec && t.isCallExpression(compDec.expression)) {
        isComponent = true;
        if (!classPath.node.id) {
          classPath.node.id = t.identifier('__YaffaAnonymousComponent');
        }
        className = classPath.node.id.name;
        const arg = compDec.expression.arguments[0];

        let providersExpr: t.Expression | null = null;
        if (arg && t.isObjectExpression(arg)) {
          arg.properties.forEach(prop => {
            if (t.isObjectProperty(prop) && t.isIdentifier(prop.key)) {
              const key = prop.key.name;
              if (key === 'providers' && t.isExpression(prop.value)) {
                providersExpr = prop.value;
                return;
              }
              const strVal = extractStringValue(prop.value);
              if (strVal !== null) {
                if (key === 'selector' || key === 'templateUrl' || key === 'styleUrl') {
                  meta[key] = strVal;
                }
              }
            }
          });
        }

        if (providersExpr) {
          classPath.node.body.body.unshift(
            t.classProperty(
              t.identifier('__providers'),
              providersExpr,
              null,
              null,
              false,
              true
            )
          );
        }

        classPath.node.decorators = decorators.filter((d: t.Decorator) => d !== compDec);
        if (!classPath.node.superClass) {
          classPath.node.superClass = t.identifier('__YaffaBaseComponent');
        }
        injectConstructorDeps(classPath, true, typeOnlyNames);
      }
    }
  });

  const output = generate(ast, {
    sourceMaps: true,
    sourceFileName: filename
  }, sourceCode);

  return {
    isComponent,
    hasInjectable,
    className,
    meta,
    code: output.code,
    map: output.map
  };
}

function injectConstructorDeps(
  classPath: NodePath<t.ClassDeclaration>,
  isComponent: boolean,
  typeOnlyNames: Set<string>
) {
  const ctor = classPath.node.body.body.find(
    (m): m is t.ClassMethod => t.isClassMethod(m) && m.kind === 'constructor'
  );
  if (!ctor) return;

  if (isComponent) {
    const hasSuper = ctor.body.body.some(
      stmt =>
        t.isExpressionStatement(stmt) &&
        t.isCallExpression(stmt.expression) &&
        t.isSuper(stmt.expression.callee)
    );
    if (!hasSuper) {
      ctor.body.body.unshift(t.expressionStatement(t.callExpression(t.super(), [])));
    }
  }

  const paramTypes: Array<t.Identifier> = [];
  const paramInfos: Array<{ name: string; isProp: boolean; typeId: t.Identifier }> = [];

  ctor.params.forEach(param => {
    const isProp = t.isTSParameterProperty(param);
    const rawParam = isProp ? param.parameter : param;
    const actualParam = t.isAssignmentPattern(rawParam) ? rawParam.left : rawParam;
    if (
      t.isIdentifier(actualParam) &&
      actualParam.typeAnnotation &&
      t.isTSTypeAnnotation(actualParam.typeAnnotation) &&
      t.isTSTypeReference(actualParam.typeAnnotation.typeAnnotation) &&
      t.isIdentifier(actualParam.typeAnnotation.typeAnnotation.typeName)
    ) {
      const typeName = actualParam.typeAnnotation.typeAnnotation.typeName.name;
      if (TS_UTILITY_TYPES.has(typeName) || typeOnlyNames.has(typeName)) {
        paramTypes.push(t.identifier('undefined'));
        return;
      }
      const typeId = t.identifier(typeName);
      paramTypes.push(typeId);
      paramInfos.push({ name: actualParam.name, isProp, typeId });
    } else {
      paramTypes.push(t.identifier('undefined'));
    }
  });

  if (paramInfos.length === 0) return;

  // Trim trailing undefined slots so static __inject stays compact
  while (paramTypes.length > 0 && paramTypes[paramTypes.length - 1].name === 'undefined') {
    paramTypes.pop();
  }

  classPath.node.body.body.unshift(
    t.classProperty(
      t.identifier('__inject'),
      t.arrayExpression(paramTypes),
      null,
      null,
      false,
      true
    )
  );

  const resolveStmts: t.Statement[] = [];
  for (const { name, isProp, typeId } of paramInfos) {
    const resolveCall = isComponent
      ? t.callExpression(
          t.memberExpression(t.thisExpression(), t.identifier('inject')),
          [typeId]
        )
      : t.callExpression(
          t.memberExpression(t.identifier('__Injector'), t.identifier('resolve')),
          [typeId]
        );
    const fallbackExpr = t.logicalExpression('??', t.identifier(name), resolveCall);
    resolveStmts.push(
      t.expressionStatement(
        t.assignmentExpression('=', t.identifier(name), fallbackExpr)
      )
    );
    if (isProp) {
      resolveStmts.push(
        t.expressionStatement(
          t.assignmentExpression(
            '=',
            t.memberExpression(t.thisExpression(), t.identifier(name)),
            t.identifier(name)
          )
        )
      );
    }
  }

  // Lower non-static, non-decorated instance class field initializers into the constructor
  // after DI resolution so fields like `filter = this.store.select('filter')` or
  // `api = this.http.scope('/tasks')` can safely reference constructor-injected deps
  // even under native ES2022 class fields (Vite 8 / Vitest 5).
  const fieldInitStmts: t.Statement[] = [];
  classPath.node.body.body = classPath.node.body.body.filter(member => {
    if (
      t.isClassProperty(member) &&
      !member.static &&
      (!member.decorators || member.decorators.length === 0) &&
      member.value
    ) {
      fieldInitStmts.push(
        t.expressionStatement(
          t.assignmentExpression(
            '=',
            t.memberExpression(t.thisExpression(), member.key, Boolean(member.computed)),
            member.value
          )
        )
      );
      return false;
    }
    return true;
  });

  const superIdx = ctor.body.body.findIndex(
    stmt =>
      t.isExpressionStatement(stmt) &&
      t.isCallExpression(stmt.expression) &&
      t.isSuper(stmt.expression.callee)
  );
  ctor.body.body.splice(superIdx + 1, 0, ...resolveStmts, ...fieldInitStmts);
}
