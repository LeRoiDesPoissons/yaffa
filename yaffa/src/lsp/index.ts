#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  CompletionItem,
  CompletionItemKind,
  createConnection,
  Diagnostic,
  DiagnosticSeverity,
  InitializeParams,
  InitializeResult,
  InsertTextFormat,
  Location,
  MarkupKind,
  ProposedFeatures,
  Range,
  TextDocuments,
  TextDocumentSyncKind
} from 'vscode-languageserver/node';
import { TextDocument } from 'vscode-languageserver-textdocument';
import { YaffaCompletionItem, YaffaLanguageService } from './language-service';

const services = new Map<string, YaffaLanguageService>();

function uriToPath(uri: string): string | null {
  try {
    if (uri.startsWith('file://')) return fileURLToPath(uri);
    return null;
  } catch {
    return null;
  }
}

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

function toLspCompletionKind(kind: YaffaCompletionItem['kind']): CompletionItemKind {
  switch (kind) {
    case 'method':
      return CompletionItemKind.Method;
    case 'property':
      return CompletionItemKind.Property;
    case 'variable':
      return CompletionItemKind.Variable;
    case 'component':
      return CompletionItemKind.Class;
    case 'directive':
      return CompletionItemKind.Keyword;
    case 'pipe':
      return CompletionItemKind.Function;
    case 'route':
      return CompletionItemKind.Reference;
    case 'event':
      return CompletionItemKind.Event;
  }
}

function offsetToPosition(text: string, offset: number): { line: number; character: number } {
  let line = 0;
  let character = 0;
  for (let i = 0; i < offset && i < text.length; i++) {
    if (text[i] === '\n') {
      line++;
      character = 0;
    } else {
      character++;
    }
  }
  return { line, character };
}

/**
 * Starts the Yaffa Language Server Protocol (LSP) server over stdio.
 * Works with any LSP-capable editor (Neovim, Zed, Helix, Emacs, Sublime Text, JetBrains via LSP4IJ, VS Code).
 */
export function startLanguageServer(): void {
  const connection = createConnection(ProposedFeatures.all);
  const documents = new TextDocuments(TextDocument);

  connection.onInitialize((_params: InitializeParams): InitializeResult => {
    return {
      capabilities: {
        textDocumentSync: TextDocumentSyncKind.Incremental,
        hoverProvider: true,
        definitionProvider: true,
        completionProvider: {
          triggerCharacters: ['.', '|', '<', '[', '@', '*', '"', "'", '/']
        }
      },
      serverInfo: {
        name: 'yaffa-lsp',
        version: '1.0.0'
      }
    };
  });

  function publishDiagnostics(doc: TextDocument) {
    const filePath = uriToPath(doc.uri);
    if (!filePath || !filePath.endsWith('.html')) return;
    const svc = getServiceForFile(filePath);
    if (!svc) return;

    const results = svc.getDiagnostics(filePath, doc.getText());
    const diagnostics: Diagnostic[] = results.map(d => ({
      severity: d.severity === 'error' ? DiagnosticSeverity.Error : DiagnosticSeverity.Warning,
      range: Range.create(doc.positionAt(d.start), doc.positionAt(d.start + d.length)),
      message: d.message,
      source: 'yaffa'
    }));

    void connection.sendDiagnostics({ uri: doc.uri, diagnostics });
  }

  const diagTimers = new Map<string, ReturnType<typeof setTimeout>>();

  function scheduleDiagnostics(doc: TextDocument) {
    const prev = diagTimers.get(doc.uri);
    if (prev) clearTimeout(prev);
    const timer = setTimeout(() => {
      diagTimers.delete(doc.uri);
      const current = documents.get(doc.uri);
      if (current) publishDiagnostics(current);
    }, 150);
    diagTimers.set(doc.uri, timer);
  }

  documents.onDidOpen(e => {
    const filePath = uriToPath(e.document.uri);
    if (filePath?.endsWith('.ts')) {
      getServiceForFile(filePath)?.updateOpenFile(filePath, e.document.getText());
    } else {
      publishDiagnostics(e.document);
    }
  });

  documents.onDidChangeContent(e => {
    const filePath = uriToPath(e.document.uri);
    if (filePath?.endsWith('.ts')) {
      getServiceForFile(filePath)?.updateOpenFile(filePath, e.document.getText());
      for (const doc of documents.all()) {
        if (doc.uri.endsWith('.html')) scheduleDiagnostics(doc);
      }
    } else {
      scheduleDiagnostics(e.document);
    }
  });

  documents.onDidClose(e => {
    const timer = diagTimers.get(e.document.uri);
    if (timer) {
      clearTimeout(timer);
      diagTimers.delete(e.document.uri);
    }
    const filePath = uriToPath(e.document.uri);
    if (filePath?.endsWith('.ts')) {
      getServiceForFile(filePath)?.clearOpenFile(filePath);
    } else {
      void connection.sendDiagnostics({ uri: e.document.uri, diagnostics: [] });
    }
  });

  connection.onHover(params => {
    const doc = documents.get(params.textDocument.uri);
    const filePath = uriToPath(params.textDocument.uri);
    if (!doc || !filePath || !filePath.endsWith('.html')) return null;

    const svc = getServiceForFile(filePath);
    if (!svc) return null;

    const result = svc.getHover(filePath, doc.getText(), doc.offsetAt(params.position));
    if (!result) return null;

    return {
      contents: {
        kind: MarkupKind.Markdown,
        value: result.markdown
      },
      range:
        result.start !== undefined && result.end !== undefined
          ? Range.create(doc.positionAt(result.start), doc.positionAt(result.end))
          : undefined
    };
  });

  connection.onCompletion(params => {
    const doc = documents.get(params.textDocument.uri);
    const filePath = uriToPath(params.textDocument.uri);
    if (!doc || !filePath || !filePath.endsWith('.html')) return [];

    const svc = getServiceForFile(filePath);
    if (!svc) return [];

    const items = svc.getCompletions(filePath, doc.getText(), doc.offsetAt(params.position));
    return items.map(
      (item): CompletionItem => ({
        label: item.label,
        kind: toLspCompletionKind(item.kind),
        detail: item.detail,
        documentation: item.documentation
          ? { kind: MarkupKind.Markdown, value: item.documentation }
          : undefined,
        insertText: item.insertText,
        insertTextFormat: item.insertText ? InsertTextFormat.Snippet : InsertTextFormat.PlainText
      })
    );
  });

  connection.onDefinition(params => {
    const doc = documents.get(params.textDocument.uri);
    const filePath = uriToPath(params.textDocument.uri);
    if (!doc || !filePath || !filePath.endsWith('.html')) return null;

    const svc = getServiceForFile(filePath);
    if (!svc) return null;

    const def = svc.getDefinition(filePath, doc.getText(), doc.offsetAt(params.position));
    if (!def) return null;

    const targetUri = pathToFileURL(def.filePath).toString();
    const openDoc = documents.get(targetUri);
    const targetText = openDoc
      ? openDoc.getText()
      : fs.existsSync(def.filePath)
        ? fs.readFileSync(def.filePath, 'utf-8')
        : null;
    if (targetText === null) return null;
    const pos = offsetToPosition(targetText, def.start);
    return Location.create(targetUri, Range.create(pos, pos));
  });

  connection.onShutdown(() => {
    for (const timer of diagTimers.values()) clearTimeout(timer);
    diagTimers.clear();
    for (const svc of services.values()) {
      svc.dispose();
    }
    services.clear();
  });

  documents.listen(connection);
  connection.listen();
}

const isDirectRun = (() => {
  if (typeof process === 'undefined' || !process.argv[1]) return false;
  try {
    return fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
  }
})();

if (isDirectRun) {
  startLanguageServer();
}
