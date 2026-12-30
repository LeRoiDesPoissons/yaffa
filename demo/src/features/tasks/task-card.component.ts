import { Component, Emit, Emitter, Prop, Reflect } from '@leroidespoissons/yaffa/core';
import type { Task, TaskStatus } from '../../shared/models';

@Component({
  selector: 'task-card',
  templateUrl: './task-card.component.html',
  styleUrl: './task-card.component.scss'
})
export class TaskCardComponent {
  @Prop() task!: Task;
  @Emit() statusChange = new Emitter<{ id: string; status: TaskStatus }>();
  @Emit() remove = new Emitter<string>();

  @Reflect('class.is-done')
  get isDone(): boolean {
    return this.task?.status === 'done';
  }

  get accentColor(): string {
    if (!this.task) return '';
    if (this.task.priority === 'high') return '#f87171';
    if (this.task.priority === 'medium') return '#fbbf24';
    return '#34d399';
  }

  cycleStatus() {
    const order: TaskStatus[] = ['todo', 'in-progress', 'done'];
    const next = order[(order.indexOf(this.task.status) + 1) % order.length];
    this.statusChange.emit({ id: this.task.id, status: next });
  }

  onRemove() {
    this.remove.emit(this.task.id);
  }
}
