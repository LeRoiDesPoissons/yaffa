import { Injector, Module, createFeatureModule } from '@leroidespoissons/yaffa/core';
import { TasksApiService } from '../../services/tasks-api.service';
import { TasksPageComponent } from './tasks-page.component';
import { TaskCardComponent } from './task-card.component';
import { TaskFormComponent } from './task-form.component';
import { TaskDetailComponent } from './task-detail.component';

@Module({
  declarations: [
    TasksPageComponent,
    TaskCardComponent,
    TaskFormComponent,
    TaskDetailComponent
  ],
  routes: [
    { path: '/', title: 'Tasks — TaskFlow', component: TasksPageComponent },
    {
      path: '/:id',
      title: 'Task Detail — TaskFlow',
      component: TaskDetailComponent,
      resolve: {
        task: to => Injector.resolve(TasksApiService).getById(to.params.id)
      }
    }
  ]
})
export class TasksModule {
  static forChild(basePath: string) {
    return createFeatureModule(TasksModule, basePath);
  }
}
