import { readdirSync, readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, relative } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const root = fileURLToPath(new URL('..', import.meta.url));
const LIVE = new Set(['theme', 'chartTheme', 'editorTheme', 'upColor', 'downColor', 'wickUpColor', 'wickDownColor', 'borderUpColor', 'borderDownColor', 'volumeUpColor', 'volumeDownColor']);

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return sources(p);
    return /\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name) ? [p] : [];
  });
}

/** Module-scope code that reads a live theme value while the module loads (not inside a function body). */
export function capturesAtLoad(text: string, fileName = 'x.ts'): string[] {
  const sf = ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, true);
  const found: string[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isTypeNode(node)) return; // a type query such as keyof typeof theme reads nothing at load
    if (ts.isFunctionLike(node) && !ts.isClassStaticBlockDeclaration(node)) return;
    if (ts.isIdentifier(node) && LIVE.has(node.text)) {
      const parent = node.parent;
      const isDeclName = (ts.isVariableDeclaration(parent) || ts.isImportSpecifier(parent) || ts.isPropertyAssignment(parent) || ts.isPropertySignature(parent) || ts.isPropertyDeclaration(parent) || ts.isBindingElement(parent)) && parent.name === node;
      const isMember = ts.isPropertyAccessExpression(parent) && parent.name === node;
      if (!isDeclName && !isMember && !ts.isImportSpecifier(parent) && !ts.isImportClause(parent)) {
        found.push(`${fileName}:${sf.getLineAndCharacterOfPosition(node.getStart()).line + 1} ${node.text}`);
      }
    }
    ts.forEachChild(node, visit);
  };
  sf.statements.forEach((st) => {
    if (ts.isImportDeclaration(st)) return;
    visit(st);
  });
  return found;
}

describe('no module-scope capture of a theme value', () => {
  it('finds a capture in a fixture (the guard works)', () => {
    expect(capturesAtLoad("import { theme } from './theme';\nexport const A = theme.amber;\nconst B = [chartTheme.text];\nfunction f() { return theme.bg; }\nconst g = () => upColor();\nclass K { x = theme.bg; m() { return theme.bg; } }\ntype T = keyof typeof theme;")).toEqual([
      'x.ts:2 theme',
      'x.ts:3 chartTheme',
      'x.ts:6 theme',
    ]);
  });

  it('keeps every theme read inside a function, so it is live when painted', () => {
    const own = join(root, 'lib', 'theme.ts');
    const bad = sources(root)
      .filter((f) => f !== own)
      .flatMap((f) => capturesAtLoad(readFileSync(f, 'utf8'), relative(root, f)));
    expect(bad).toEqual([]);
  });
});
