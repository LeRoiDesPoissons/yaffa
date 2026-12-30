import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TestHarness } from '@leroidespoissons/yaffa/testing';
import { TaskFormComponent } from './task-form.component';

describe('TaskFormComponent', () => {
  beforeEach(() => {
    TestHarness.configureTestingModule({
      declarations: [TaskFormComponent]
    });
  });

  afterEach(() => {
    TestHarness.reset();
  });

  it('reactively adds and removes FormArray tag inputs in Shadow DOM', async () => {
    const fixture = TestHarness.createComponent(TaskFormComponent);
    await fixture.whenStable();

    expect(fixture.queryAll('.tag-row')).toHaveLength(1);

    fixture.componentInstance.addTag();
    await fixture.whenStable();
    expect(fixture.queryAll('.tag-row')).toHaveLength(2);

    fixture.componentInstance.removeTag(1);
    await fixture.whenStable();
    expect(fixture.queryAll('.tag-row')).toHaveLength(1);
  });
});
