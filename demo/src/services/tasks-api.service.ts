import { Injectable } from '@leroidespoissons/yaffa/core';
import { HttpClient } from '@leroidespoissons/yaffa/http';
import type { CreateTaskInput, Task, TaskComment, TaskStats } from '../shared/models';

@Injectable()
export class TasksApiService {
  private api = this.http.scope('/tasks');

  constructor(private http: HttpClient) {}

  list(signal?: AbortSignal): Promise<Task[]> {
    return this.api.get<Task[]>('', {
      signal,
      cacheKey: ['tasks', 'list'],
      cacheTtlMs: 15_000,
      retry: { count: 2, delayMs: 200, backoffFactor: 2 }
    });
  }

  getStats(signal?: AbortSignal): Promise<TaskStats> {
    return this.api.get<TaskStats>('/stats', {
      signal,
      cacheKey: ['tasks', 'stats'],
      cacheTtlMs: 10_000
    });
  }

  getById(id: string, signal?: AbortSignal): Promise<Task> {
    return this.api.get<Task>(`/${encodeURIComponent(id)}`, {
      signal,
      cacheKey: ['tasks', 'detail', id],
      cacheTtlMs: 15_000
    });
  }

  async create(input: CreateTaskInput): Promise<Task> {
    const created = await this.api.post<Task>('', input);
    this.api.invalidateCache(['tasks']);
    return created;
  }

  async update(id: string, patch: Partial<Task>): Promise<Task> {
    const updated = await this.api.patch<Task>(`/${encodeURIComponent(id)}`, patch);
    this.api.invalidateCache(['tasks']);
    return updated;
  }

  async remove(id: string): Promise<void> {
    await this.api.delete(`/${encodeURIComponent(id)}`);
    this.api.invalidateCache(['tasks']);
  }

  getComments(id: string, signal?: AbortSignal): Promise<TaskComment[]> {
    return this.api.get<TaskComment[]>(`/${encodeURIComponent(id)}/comments`, { signal });
  }

  addComment(id: string, author: string, body: string): Promise<TaskComment> {
    return this.api.post<TaskComment>(`/${encodeURIComponent(id)}/comments`, { author, body });
  }
}
