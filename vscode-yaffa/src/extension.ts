import fs from 'node:fs';
import path from 'node:path';
import * as vscode from 'vscode';
import { YaffaCompletionItem, YaffaLanguageService } from '../../yaffa/src/lsp/language-service';

const services = new Map<string, YaffaLanguageService>();

function findProjectRoot(filePath: string): string | null {
  let dir = path.dirname(filePath);
  while (true) {
    if (fs.existsSync(path.join(dir, 'tsconfig.json')) && fs.existsSync(path.join(dir, 'src'))) {
      return dir;
    }
    const parent = path.dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

function getServiceForFile(filePath: string): YaffaLanguageService | null {
  const root = findProjectRoot(filePath);
  if (!root) return null;
  let svc = services.get(root);
  if (!svc) {
    svc = new YaffaLanguageService(root);
    services.set(root, svc);
  }
  return svc;
}

function toCompletionKind(kind: YaffaCompletionItem['kind']): vscode.CompletionItemKind {
  switch (kind) {
    case 'method':
      return vscode.CompletionItemKind.Method;
    case 'property':
      return vscode.CompletionItemKind.Property;
    case 'variable':
      return vscode.CompletionItemKind.Variable;
    case 'component':
      return vscode.CompletionItemKind.Class;
    case 'directive':
      return vscode.CompletionItemKind.Keyword;
    case 'pipe':
      return vscode.CompletionItemKind.Function;
    case 'route':
      return vscode.CompletionItemKind.Reference;
    case 'event':
      return vscode.CompletionItemKind.Event;
  }
}

const activeTimers = new Map<string, ReturnType<typeof setTimeout>>();

export function activate(context: vscode.ExtensionContext) {
  const diagnosticCollection = vscode.languages.createDiagnosticCollection('yaffa');
  context.subscriptions.push(diagnosticCollection);

  const timers = activeTimers;

  function runDiagnostics(doc: vscode.TextDocument) {
    if (doc.languageId !== 'html' || doc.uri.scheme !== 'file') return;
    const svc = getServiceForFile(doc.uri.fsPath);
    if (!svc) return;

    const results = svc.getDiagnostics(doc.uri.fsPath, doc.getText());
    const vsDiags = results.map(d => {
      const startPos = doc.positionAt(d.start);
      const endPos = doc.positionAt(d.start + d.length);
      const diag = new vscode.Diagnostic(
        new vscode.Range(startPos, endPos),
        d.message,
        d.severity === 'error' ? vscode.DiagnosticSeverity.Error : vscode.DiagnosticSeverity.Warning
      );
      diag.source = 'yaffa';
      return diag;
    });
    diagnosticCollection.set(doc.uri, vsDiags);
  }

  function scheduleDiagnostics(doc: vscode.TextDocument) {
    const key = doc.uri.toString();
    const existing = timers.get(key);
    if (existing) clearTimeout(existing);
    timers.set(
      key,
      setTimeout(() => {
        timers.delete(key);
        runDiagnostics(doc);
      }, 250)
    );
  }

  const hoverProvider = vscode.languages.registerHoverProvider(
    { language: 'html', scheme: 'file' },
    {
      provideHover(document, position) {
        const svc = getServiceForFile(document.uri.fsPath);
        if (!svc) return null;
        const offset = document.offsetAt(position);
        const result = svc.getHover(document.uri.fsPath, document.getText(), offset);
        if (!result) return null;

        const md = new vscode.MarkdownString(result.markdown);
        md.isTrusted = false;
        const range =
          result.start !== undefined && result.end !== undefined
            ? new vscode.Range(document.positionAt(result.start), document.positionAt(result.end))
            : undefined;
        return new vscode.Hover(md, range);
      }
    }
  );

  const completionProvider = vscode.languages.registerCompletionItemProvider(
    { language: 'html', scheme: 'file' },
    {
      provideCompletionItems(document, position) {
        const svc = getServiceForFile(document.uri.fsPath);
        if (!svc) return [];
        const offset = document.offsetAt(position);
        const items = svc.getCompletions(document.uri.fsPath, document.getText(), offset);
        return items.map(item => {
          const ci = new vscode.CompletionItem(item.label, toCompletionKind(item.kind));
          ci.detail = item.detail;
          if (item.documentation) {
            ci.documentation = new vscode.MarkdownString(item.documentation);
          }
          if (item.insertText) {
            ci.insertText = new vscode.SnippetString(item.insertText);
          }
          if (item.replaceStart !== undefined && item.replaceEnd !== undefined) {
            ci.range = new vscode.Range(
              document.positionAt(item.replaceStart),
              document.positionAt(item.replaceEnd)
            );
          }
          return ci;
        });
      }
    },
    '.', '|', '<', '[', '@', '*', '"', "'", '/'
  );

  const definitionProvider = vscode.languages.registerDefinitionProvider(
    { language: 'html', scheme: 'file' },
    {
      provideDefinition(document, position) {
        const svc = getServiceForFile(document.uri.fsPath);
        if (!svc) return null;
        const offset = document.offsetAt(position);
        const def = svc.getDefinition(document.uri.fsPath, document.getText(), offset);
        if (!def || !fs.existsSync(def.filePath)) return null;

        const targetText = fs.readFileSync(def.filePath, 'utf-8');
        let line = 0;
        let col = 0;
        for (let i = 0; i < def.start && i < targetText.length; i++) {
          if (targetText[i] === '\n') {
            line++;
            col = 0;
          } else {
            col++;
          }
        }
        const pos = new vscode.Position(line, col);
        return new vscode.Location(vscode.Uri.file(def.filePath), new vscode.Range(pos, pos));
      }
    }
  );

  context.subscriptions.push(
    hoverProvider,
    completionProvider,
    definitionProvider,
    vscode.workspace.onDidOpenTextDocument(doc => runDiagnostics(doc)),
    vscode.workspace.onDidChangeTextDocument(e => {
      if (e.document.languageId === 'html') {
        scheduleDiagnostics(e.document);
      } else if (e.document.uri.fsPath.endsWith('.ts')) {
        const svc = getServiceForFile(e.document.uri.fsPath);
        svc?.updateOpenFile(e.document.uri.fsPath, e.document.getText());
        for (const doc of vscode.workspace.textDocuments) {
          if (doc.languageId === 'html') scheduleDiagnostics(doc);
        }
      }
    }),
    vscode.workspace.onDidCloseTextDocument(doc => {
      const key = doc.uri.toString();
      const pending = timers.get(key);
      if (pending) {
        clearTimeout(pending);
        timers.delete(key);
      }
      if (doc.languageId === 'html') {
        diagnosticCollection.delete(doc.uri);
      } else if (doc.uri.fsPath.endsWith('.ts')) {
        const svc = getServiceForFile(doc.uri.fsPath);
        svc?.clearOpenFile(doc.uri.fsPath);
      }
    })
  );

  for (const doc of vscode.workspace.textDocuments) {
    runDiagnostics(doc);
  }
}

export function deactivate() {
  for (const timer of activeTimers.values()) {
    clearTimeout(timer);
  }
  activeTimers.clear();
  for (const svc of services.values()) {
    svc.dispose();
  }
  services.clear();
}
