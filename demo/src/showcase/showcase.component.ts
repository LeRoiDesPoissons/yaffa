import { Component, ViewChild, ref, derived, resource } from '@leroidespoissons/yaffa/core';
import { FormArray, FormField } from '@leroidespoissons/yaffa/forms';

@Component({
  selector: 'app-showcase',
  templateUrl: './showcase.component.html',
  styleUrl: './showcase.component.scss'
})
export class ShowcaseComponent {
  @ViewChild('nameInput') nameInput!: HTMLInputElement;

  // Two-way binding
  userName = 'Yaffa';

  // Control flow (*else-if, *switch, *for/*empty)
  status: 'idle' | 'loading' | 'ready' = 'ready';
  userRole: 'admin' | 'editor' | 'viewer' = 'admin';
  tags = new FormArray([new FormField('web-components'), new FormField('signals')]);
  newTag = '';

  // Fine-grained signals (direct text updaters)
  count = ref(1);
  doubled = derived(() => this.count() * 2);

  // Modal & Suspense
  showModal = false;
  demoResource = resource(async () => {
    await new Promise(r => setTimeout(r, 150));
    return { items: 1234.5 };
  });

  focusInput() {
    this.nameInput?.focus();
  }

  increment() {
    this.count.update(n => n + 1);
  }

  addTag() {
    const trimmed = this.newTag.trim();
    if (!trimmed) return;
    this.tags.push(new FormField(trimmed));
    this.newTag = '';
  }

  removeTag(idx: number) {
    this.tags.removeAt(idx);
  }

  cycleStatus() {
    this.status = this.status === 'idle' ? 'loading' : this.status === 'loading' ? 'ready' : 'idle';
  }

  cycleRole() {
    this.userRole = this.userRole === 'admin' ? 'editor' : this.userRole === 'editor' ? 'viewer' : 'admin';
  }

  openModal() {
    this.showModal = true;
  }

  closeModal() {
    this.showModal = false;
  }
}
