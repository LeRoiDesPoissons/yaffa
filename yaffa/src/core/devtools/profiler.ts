import { isProductionEnvironment } from './history';

export interface ComponentRenderStat {
  tag: string;
  renders: number;
  totalMs: number;
  avgMs: number;
  lastMs: number;
}

const statsMap = new Map<string, { renders: number; totalMs: number; lastMs: number }>();

export function recordRender(tag: string, durationMs: number): void {
  if (isProductionEnvironment()) return;
  const prev = statsMap.get(tag) ?? { renders: 0, totalMs: 0, lastMs: 0 };
  prev.renders += 1;
  prev.totalMs += durationMs;
  prev.lastMs = durationMs;
  statsMap.set(tag, prev);
}

export function getRenderStats(): ComponentRenderStat[] {
  return Array.from(statsMap.entries())
    .map(([tag, s]) => ({
      tag,
      renders: s.renders,
      totalMs: Number(s.totalMs.toFixed(2)),
      avgMs: Number((s.totalMs / Math.max(1, s.renders)).toFixed(2)),
      lastMs: Number(s.lastMs.toFixed(2))
    }))
    .sort((a, b) => b.totalMs - a.totalMs);
}

export function resetRenderStats(): void {
  statsMap.clear();
}
