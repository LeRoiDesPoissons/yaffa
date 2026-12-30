import { Component, ViewChild, resource, t } from '@leroidespoissons/yaffa/core';
import { CurrentNavigation, Router, parseQueryParams } from '@leroidespoissons/yaffa/router';
import { shallowEqual } from '@leroidespoissons/yaffa/store';
import { TasksApiService } from '../../services/tasks-api.service';
import { LiveUpdatesService } from '../../services/live-updates.service';
import {
  TasksStore,
  selectCounts,
  selectFilteredTasks,
  setFilter,
  setSearch
} from '../../store/tasks.store';
import type { CreateTaskInput, TaskFilter, TaskStatus } from '../../shared/models';

const QUERY_SCHEMA = {
  filter: {
    parse: (raw: string | undefined): TaskFilter =>
      raw === 'todo' || raw === 'in-progress' || raw === 'done' ? raw : 'all'
  }
};

@Component({
  selector: 'tasks-page',
  templateUrl: './tasks-page.component.html',
  styleUrl: './tasks-page.component.scss'
})
export class TasksPageComponent {
  @ViewChild('searchInput') searchInput!: HTMLInputElement;

  readonly tasks = this.store.select(selectFilteredTasks);
  readonly counts = this.store.select(selectCounts, { equal: shallowEqual });
  readonly filter = this.store.select('filter');
  readonly loading = this.store.select('loading');
  readonly stats = resource(signal => this.api.getStats(signal));
  readonly activity = this.live.watchActivity(this);

  searchDraft = '';
  showCreateModal = false;

  constructor(
    private store: TasksStore,
    private api: TasksApiService,
    private live: LiveUpdatesService,
    private nav: CurrentNavigation
  ) {}

  onMount() {
    this.live.joinBoard();
    const parsed = parseQueryParams(this.nav.query, QUERY_SCHEMA);
    if (this.nav.getQuery('filter')) {
      this.store.dispatch(setFilter(parsed.filter));
    }
    this.searchDraft = this.store.getState().search;
  }

  onUnmount() {
    this.live.leaveBoard();
  }

  tr(key: string): string {
    return t(key);
  }

  applyFilter(next: TaskFilter) {
    this.store.dispatch(setFilter(next));
    Router.navigate('/tasks', {
      query: { filter: next === 'all' ? null : next },
      mergeQuery: true,
      replace: true
    });
  }

  onSearchInput(e: Event) {
    const val = (e.target as HTMLInputElement).value;
    this.searchDraft = val;
    this.store.dispatch(setSearch(val));
  }

  clearSearch() {
    this.searchDraft = '';
    this.store.dispatch(setSearch(''));
    this.searchInput?.focus();
  }

  async onCreateTask(input: CreateTaskInput) {
    this.showCreateModal = false;
    await this.store.dispatch(this.store.createTask(input));
    this.stats.reload();
  }

  async onStatusChange(detail: { id: string; status: TaskStatus }) {
    await this.store.dispatch(this.store.updateTask({ id: detail.id, patch: { status: detail.status } }));
    this.stats.reload();
  }

  async onRemoveTask(id: string) {
    await this.store.dispatch(this.store.deleteTask(id));
    this.stats.reload();
  }
}
