import { Component, Prop, resource } from '@leroidespoissons/yaffa/core';
import { CurrentNavigation } from '@leroidespoissons/yaffa/router';
import { TasksApiService } from '../../services/tasks-api.service';
import { AuthStore } from '../../store/auth.store';
import type { Task } from '../../shared/models';

@Component({
  selector: 'task-detail',
  templateUrl: './task-detail.component.html',
  styleUrl: './task-detail.component.scss'
})
export class TaskDetailComponent {
  @Prop() task?: Task;

  readonly comments = resource(signal => {
    const id = this.taskId;
    if (!id) return Promise.resolve([]);
    return this.api.getComments(id, signal);
  });

  commentBody = '';
  submitting = false;

  constructor(
    private api: TasksApiService,
    private authStore: AuthStore,
    private nav: CurrentNavigation
  ) {}

  get taskId(): string {
    return this.task?.id ?? this.nav.getParam('id') ?? '';
  }

  get activeTask(): Task | undefined {
    return this.task ?? (this.nav.data.task as Task | undefined);
  }

  async postComment(e: Event) {
    e.preventDefault();
    const body = this.commentBody.trim();
    if (!body || !this.taskId) return;
    this.submitting = true;
    try {
      const author = this.authStore.getState().user?.name ?? 'Guest';
      await this.api.addComment(this.taskId, author, body);
      this.commentBody = '';
      await this.comments.reload();
    } finally {
      this.submitting = false;
    }
  }
}
