import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Duplex } from 'node:stream';
import type { Plugin } from 'vite';

interface TaskRecord {
  id: string;
  title: string;
  description: string;
  status: 'todo' | 'in-progress' | 'done';
  priority: 'low' | 'medium' | 'high';
  assignee: string;
  tags: string[];
  budget: number;
  createdAt: string;
}

interface CommentRecord {
  id: string;
  taskId: string;
  author: string;
  body: string;
  createdAt: string;
}

function encodeWsTextFrame(text: string): Buffer {
  const payload = Buffer.from(text, 'utf8');
  const len = payload.length;
  if (len < 126) {
    return Buffer.concat([Buffer.from([0x81, len]), payload]);
  }
  if (len < 65536) {
    const header = Buffer.alloc(4);
    header[0] = 0x81;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
    return Buffer.concat([header, payload]);
  }
  const header = Buffer.alloc(10);
  header[0] = 0x81;
  header[1] = 127;
  header.writeBigUInt64BE(BigInt(len), 2);
  return Buffer.concat([header, payload]);
}

function decodeWsFrames(buf: Buffer): { messages: string[]; rest: Buffer } {
  const messages: string[] = [];
  let offset = 0;
  while (offset + 2 <= buf.length) {
    const opcode = buf[offset] & 0x0f;
    const masked = (buf[offset + 1] & 0x80) !== 0;
    let payloadLen = buf[offset + 1] & 0x7f;
    let cursor = offset + 2;
    if (payloadLen === 126) {
      if (cursor + 2 > buf.length) break;
      payloadLen = buf.readUInt16BE(cursor);
      cursor += 2;
    } else if (payloadLen === 127) {
      if (cursor + 8 > buf.length) break;
      payloadLen = Number(buf.readBigUInt64BE(cursor));
      cursor += 8;
    }
    const maskLen = masked ? 4 : 0;
    if (cursor + maskLen + payloadLen > buf.length) break;
    const mask = masked ? buf.subarray(cursor, cursor + 4) : null;
    cursor += maskLen;
    const data = Buffer.from(buf.subarray(cursor, cursor + payloadLen));
    if (mask) {
      for (let i = 0; i < data.length; i++) data[i] ^= mask[i % 4];
    }
    offset = cursor + payloadLen;
    if (opcode === 0x01) {
      messages.push(data.toString('utf8'));
    }
  }
  return { messages, rest: buf.subarray(offset) };
}

function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve(raw ? (JSON.parse(raw) as Record<string, unknown>) : {});
      } catch (err) {
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res: ServerResponse, status: number, body: unknown) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify(body));
}

export function mockBackendPlugin(): Plugin {
  const tasks: TaskRecord[] = [
    {
      id: 't-101',
      title: 'Design Shadow DOM token architecture',
      description: 'Consolidate CSS custom properties and adopted stylesheets across feature modules.',
      status: 'done',
      priority: 'high',
      assignee: 'Ada Lovelace',
      tags: ['design-system', 'core'],
      budget: 2400,
      createdAt: new Date(Date.now() - 86_400_000 * 3).toISOString()
    },
    {
      id: 't-102',
      title: 'Wire OpenAPI 3.0 contract validation',
      description: 'Enable strict runtime schema validation and generated route types for scoped HTTP clients.',
      status: 'in-progress',
      priority: 'high',
      assignee: 'Grace Hopper',
      tags: ['api', 'openapi'],
      budget: 3600,
      createdAt: new Date(Date.now() - 86_400_000 * 2).toISOString()
    },
    {
      id: 't-103',
      title: 'Add live WebSocket activity feed',
      description: 'Stream task mutations to connected clients with store batching and signal bridges.',
      status: 'in-progress',
      priority: 'medium',
      assignee: 'Alan Turing',
      tags: ['realtime', 'ws'],
      budget: 1850,
      createdAt: new Date(Date.now() - 86_400_000).toISOString()
    },
    {
      id: 't-104',
      title: 'Audit lazy analytics chunk splitting',
      description: 'Verify deterministic route chunks and SHA-256 manifest emission in production builds.',
      status: 'todo',
      priority: 'low',
      assignee: 'Margaret Hamilton',
      tags: ['performance', 'router'],
      budget: 1200,
      createdAt: new Date(Date.now() - 3_600_000 * 5).toISOString()
    }
  ];

  const comments: Record<string, CommentRecord[]> = {
    't-101': [
      {
        id: 'c-1',
        taskId: 't-101',
        author: 'Grace Hopper',
        body: 'Shared CSSStyleSheet adoption looks super clean across all Shadow DOM components.',
        createdAt: new Date(Date.now() - 86_400_000 * 2).toISOString()
      }
    ],
    't-102': [
      {
        id: 'c-2',
        taskId: 't-102',
        author: 'Ada Lovelace',
        body: 'Remember to include x-yaffa-ws channels so WebSocket events are typed too.',
        createdAt: new Date(Date.now() - 3_600_000 * 6).toISOString()
      }
    ]
  };

  let nextId = 105;
  let nextCommentId = 3;
  const wsClients = new Set<Duplex>();

  function broadcast(type: string, payload: unknown) {
    const frame = encodeWsTextFrame(JSON.stringify({ type, payload }));
    for (const sock of wsClients) {
      if (!sock.destroyed) sock.write(frame);
    }
  }

  function pushActivity(message: string) {
    broadcast('tasks:activity', {
      id: `act-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      message,
      at: new Date().toISOString()
    });
  }

  return {
    name: 'taskflow-mock-backend',
    configureServer(server) {
      // RFC 6455 WebSocket upgrade on /ws
      server.httpServer?.on('upgrade', (req, socket) => {
        if (!req.url?.startsWith('/ws')) return;
        const key = req.headers['sec-websocket-key'];
        if (!key) {
          socket.destroy();
          return;
        }
        const accept = crypto
          .createHash('sha1')
          .update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`)
          .digest('base64');
        socket.write(
          [
            'HTTP/1.1 101 Switching Protocols',
            'Upgrade: websocket',
            'Connection: Upgrade',
            `Sec-WebSocket-Accept: ${accept}`,
            '\r\n'
          ].join('\r\n')
        );

        wsClients.add(socket);
        let pending = Buffer.alloc(0);

        socket.on('data', (chunk: Buffer) => {
          pending = Buffer.concat([pending, chunk]);
          const { messages, rest } = decodeWsFrames(pending);
          pending = Buffer.from(rest);
          for (const raw of messages) {
            try {
              const env = JSON.parse(raw) as { type: string; payload?: unknown; id?: string };
              if (env.type === 'ping' && env.id) {
                socket.write(
                  encodeWsTextFrame(
                    JSON.stringify({
                      type: 'ping',
                      id: env.id,
                      payload: { pong: true, serverTime: new Date().toISOString() }
                    })
                  )
                );
              }
            } catch {
              // ignore malformed frames
            }
          }
        });

        socket.on('close', () => wsClients.delete(socket));
        socket.on('error', () => wsClients.delete(socket));
      });

      // REST API middleware on /api/*
      server.middlewares.use(async (req, res, next) => {
        const rawUrl = req.url || '';
        if (!rawUrl.startsWith('/api')) return next();

        const urlObj = new URL(rawUrl, 'http://localhost');
        const pathname = urlObj.pathname;
        const method = (req.method || 'GET').toUpperCase();

        // Serve OpenAPI spec at /api/openapi.json
        if (method === 'GET' && pathname === '/api/openapi.json') {
          const specPath = path.resolve(process.cwd(), 'openapi.json');
          res.statusCode = 200;
          res.setHeader('Content-Type', 'application/json');
          res.end(fs.readFileSync(specPath, 'utf-8'));
          return;
        }

        // GET /api/tasks/stats
        if (method === 'GET' && pathname === '/api/tasks/stats') {
          const todo = tasks.filter(t => t.status === 'todo').length;
          const inProgress = tasks.filter(t => t.status === 'in-progress').length;
          const done = tasks.filter(t => t.status === 'done').length;
          const totalBudget = tasks.reduce((sum, t) => sum + t.budget, 0);
          return sendJson(res, 200, {
            total: tasks.length,
            todo,
            inProgress,
            done,
            totalBudget
          });
        }

        // GET /api/tasks
        if (method === 'GET' && pathname === '/api/tasks') {
          return sendJson(res, 200, tasks);
        }

        // POST /api/tasks
        if (method === 'POST' && pathname === '/api/tasks') {
          const body = await readJsonBody(req);
          const created: TaskRecord = {
            id: `t-${nextId++}`,
            title: String(body.title ?? '').trim(),
            description: String(body.description ?? ''),
            status: 'todo',
            priority: (body.priority as TaskRecord['priority']) || 'medium',
            assignee: String(body.assignee ?? 'Unassigned'),
            tags: Array.isArray(body.tags) ? body.tags.map(String) : [],
            budget: typeof body.budget === 'number' ? body.budget : 1000,
            createdAt: new Date().toISOString()
          };
          tasks.unshift(created);
          broadcast('tasks:created', created);
          pushActivity(`Created task "${created.title}"`);
          return sendJson(res, 201, created);
        }

        // /api/tasks/:id/comments
        const commentsMatch = pathname.match(/^\/api\/tasks\/([^/]+)\/comments$/);
        if (commentsMatch) {
          const taskId = decodeURIComponent(commentsMatch[1]);
          if (method === 'GET') {
            return sendJson(res, 200, comments[taskId] ?? []);
          }
          if (method === 'POST') {
            const body = await readJsonBody(req);
            const created: CommentRecord = {
              id: `c-${nextCommentId++}`,
              taskId,
              author: String(body.author ?? 'Anonymous'),
              body: String(body.body ?? ''),
              createdAt: new Date().toISOString()
            };
            comments[taskId] = [...(comments[taskId] ?? []), created];
            pushActivity(`${created.author} commented on ${taskId}`);
            return sendJson(res, 201, created);
          }
        }

        // /api/tasks/:id
        const taskMatch = pathname.match(/^\/api\/tasks\/([^/]+)$/);
        if (taskMatch) {
          const id = decodeURIComponent(taskMatch[1]);
          const idx = tasks.findIndex(t => t.id === id);
          if (idx === -1) return sendJson(res, 404, { message: `Task ${id} not found` });

          if (method === 'GET') {
            return sendJson(res, 200, tasks[idx]);
          }
          if (method === 'PATCH') {
            const body = await readJsonBody(req);
            const updated: TaskRecord = { ...tasks[idx], ...(body as Partial<TaskRecord>) };
            tasks[idx] = updated;
            broadcast('tasks:updated', updated);
            pushActivity(`Updated "${updated.title}" → ${updated.status}`);
            return sendJson(res, 200, updated);
          }
          if (method === 'DELETE') {
            const [removed] = tasks.splice(idx, 1);
            broadcast('tasks:deleted', { id });
            pushActivity(`Deleted task "${removed.title}"`);
            res.statusCode = 204;
            res.end();
            return;
          }
        }

        sendJson(res, 404, { message: `Not found: ${method} ${pathname}` });
      });
    }
  };
}
