import { Component, Emit, Emitter } from '@leroidespoissons/yaffa/core';
import { Form, FormArray, FormField, Validators } from '@leroidespoissons/yaffa/forms';
import type { CreateTaskInput, TaskPriority } from '../../shared/models';

@Component({
  selector: 'task-form',
  templateUrl: './task-form.component.html',
  styleUrl: './task-form.component.scss'
})
export class TaskFormComponent {
  @Emit() submitted = new Emitter<CreateTaskInput>();
  @Emit() cancelled = new Emitter<void>();

  form = new Form({
    title: new FormField('', [Validators.required, Validators.minLength(3)]),
    description: new FormField(''),
    priority: new FormField<TaskPriority>('medium', [Validators.required]),
    assignee: new FormField('Ada Lovelace', [Validators.required]),
    budget: new FormField(1500, [Validators.min(0), Validators.max(100_000)]),
    tags: new FormArray([new FormField('feature', [Validators.required])])
  });

  addTag() {
    this.form.controls.tags.push(new FormField('', [Validators.required]));
  }

  removeTag(index: number) {
    this.form.controls.tags.removeAt(index);
  }

  async onSubmit(e: Event) {
    e.preventDefault();
    this.form.markAsSubmitted();
    const ok = await this.form.validateAsync();
    if (!ok || !this.form.valid) return;

    const val = this.form.value;
    this.submitted.emit({
      title: val.title.trim(),
      description: val.description.trim(),
      priority: val.priority,
      assignee: val.assignee.trim(),
      budget: Number(val.budget) || 0,
      tags: val.tags.map(t => t.trim()).filter(Boolean)
    });
    this.form.reset({
      title: '',
      description: '',
      priority: 'medium',
      assignee: 'Ada Lovelace',
      budget: 1500
    });
  }

  onCancel() {
    this.cancelled.emit();
  }
}
