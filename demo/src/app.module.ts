import { Module } from '@leroidespoissons/yaffa/core';
import { TaskApiService } from './core/api.service';
import { AppComponent } from './app.component';
import { TasksModule } from './tasks/tasks.module';
import { TaskListComponent } from './tasks/components';
import { UiCardComponent } from './shared/ui-card/ui-card.component';
import { ShowcaseComponent } from './showcase/showcase.component';

@Module({
  declarations: [AppComponent, UiCardComponent, ShowcaseComponent],
  imports: [TasksModule.forChild('/tasks')],
  providers: [TaskApiService],
  routes: [
    { path: '/', component: TaskListComponent },
    { path: '/showcase', component: ShowcaseComponent },
    { path: '*', redirectTo: '/' }
  ],
  bootstrap: AppComponent
})
export class AppModule {}
