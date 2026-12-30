import { Component, derived, t } from '@leroidespoissons/yaffa/core';
import { TasksStore, selectAllTasks, selectCounts } from '../../store/tasks.store';
import { LiveUpdatesService } from '../../services/live-updates.service';
import { shallowEqual } from '@leroidespoissons/yaffa/store';

@Component({
  selector: 'analytics-page',
  templateUrl: './analytics-page.component.html',
  styleUrl: './analytics-page.component.scss'
})
export class AnalyticsPageComponent {
  readonly allTasks = this.store.select(selectAllTasks);
  readonly counts = this.store.select(selectCounts, { equal: shallowEqual });
  readonly totalBudget = derived(() =>
    this.allTasks().reduce((sum, item) => sum + item.budget, 0)
  );
  readonly completionRate = derived(() => {
    const c = this.counts();
    return c.all === 0 ? 0 : Math.round((c.done / c.all) * 100);
  });

  lastPing = '';
  pinging = false;

  constructor(
    private store: TasksStore,
    private live: LiveUpdatesService
  ) {}

  tr(key: string): string {
    return t(key);
  }

  async runPing() {
    this.pinging = true;
    try {
      const start = performance.now();
      const res = await this.live.ping();
      const ms = Math.round(performance.now() - start);
      this.lastPing = `Pong in ${ms}ms (${res.serverTime})`;
    } catch (err) {
      this.lastPing = `Ping failed: ${err instanceof Error ? err.message : String(err)}`;
    } finally {
      this.pinging = false;
    }
  }
}
