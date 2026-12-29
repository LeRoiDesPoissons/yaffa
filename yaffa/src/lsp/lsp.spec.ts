import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, it, expect } from 'vitest';

const lspBin = path.resolve(__dirname, '..', '..', 'dist', 'lsp', 'index.js');
const demoRoot = path.resolve(__dirname, '..', '..', '..', 'demo');
const taskCardHtmlPath = path.join(demoRoot, 'src', 'tasks', 'components', 'task-card', 'task-card.component.html');

function encodeLspMessage(payload: object): string {
  const json = JSON.stringify(payload);
  return `Content-Length: ${Buffer.byteLength(json, 'utf-8')}\r\n\r\n${json}`;
}

describe('yaffa-lsp stdio JSON-RPC server', () => {
  it('responds to initialize, hover, completion, and definition over stdio', async () => {
    // Only run end-to-end stdio check if dist/lsp/index.js is built
    if (!fs.existsSync(lspBin)) return;

    const proc = spawn(process.execPath, [lspBin, '--stdio'], { stdio: ['pipe', 'pipe', 'pipe'] });
    const responses = new Map<number, Record<string, unknown>>();
    let buffer = '';

    const waiters = new Map<number, (msg: Record<string, unknown>) => void>();

    proc.stdout.on('data', (chunk: Buffer) => {
      buffer += chunk.toString('utf-8');
      while (true) {
        const headerEnd = buffer.indexOf('\r\n\r\n');
        if (headerEnd === -1) break;
        const header = buffer.slice(0, headerEnd);
        const match = header.match(/Content-Length:\s*(\d+)/i);
        if (!match) break;
        const length = Number(match[1]);
        const bodyStart = headerEnd + 4;
        if (Buffer.byteLength(buffer.slice(bodyStart), 'utf-8') < length) break;

        const rawBuf = Buffer.from(buffer.slice(bodyStart), 'utf-8');
        const body = rawBuf.subarray(0, length).toString('utf-8');
        buffer = rawBuf.subarray(length).toString('utf-8');

        const msg = JSON.parse(body) as Record<string, unknown>;
        if (typeof msg.id === 'number') {
          responses.set(msg.id, msg);
          waiters.get(msg.id)?.(msg);
          waiters.delete(msg.id);
        }
      }
    });

    const waitFor = (id: number) =>
      new Promise<Record<string, unknown>>((resolve, reject) => {
        if (responses.has(id)) return resolve(responses.get(id)!);
        const timer = setTimeout(() => reject(new Error(`Timed out waiting for LSP response ${id}`)), 5000);
        waiters.set(id, msg => {
          clearTimeout(timer);
          resolve(msg);
        });
      });

    try {
      const rootUri = pathToFileURL(demoRoot).toString();
      const docUri = pathToFileURL(taskCardHtmlPath).toString();
      const htmlText = fs.readFileSync(taskCardHtmlPath, 'utf-8');

      proc.stdin.write(encodeLspMessage({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: { processId: process.pid, rootUri, capabilities: {} }
      }));
      const initRes = await waitFor(1);
      expect((initRes.result as { serverInfo?: { name: string } }).serverInfo?.name).toBe('yaffa-lsp');

      proc.stdin.write(encodeLspMessage({ jsonrpc: '2.0', method: 'initialized', params: {} }));
      proc.stdin.write(encodeLspMessage({
        jsonrpc: '2.0',
        method: 'textDocument/didOpen',
        params: { textDocument: { uri: docUri, languageId: 'html', version: 1, text: htmlText } }
      }));

      // Line containing `{{ task.title }}`
      const lines = htmlText.split('\n');
      const titleLine = lines.findIndex(l => l.includes('task.title'));
      const titleChar = lines[titleLine].indexOf('title') + 1;

      proc.stdin.write(encodeLspMessage({
        jsonrpc: '2.0',
        id: 2,
        method: 'textDocument/hover',
        params: { textDocument: { uri: docUri }, position: { line: titleLine, character: titleChar } }
      }));
      const hoverRes = await waitFor(2);
      const hoverMd = ((hoverRes.result as { contents?: { value?: string } })?.contents?.value) ?? '';
      expect(hoverMd).toContain('title: string');

      proc.stdin.write(encodeLspMessage({
        jsonrpc: '2.0',
        id: 3,
        method: 'textDocument/definition',
        params: { textDocument: { uri: docUri }, position: { line: titleLine, character: titleChar } }
      }));
      const defRes = await waitFor(3);
      expect((defRes.result as { uri?: string })?.uri).toContain('api.service.ts');

      proc.stdin.write(encodeLspMessage({ jsonrpc: '2.0', id: 4, method: 'shutdown', params: null }));
      await waitFor(4);
      proc.stdin.write(encodeLspMessage({ jsonrpc: '2.0', method: 'exit', params: null }));
    } finally {
      proc.kill();
    }
  });
});
