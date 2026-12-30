import { Injector, Module } from '@leroidespoissons/yaffa/core';
import { HttpModule, bearerAuth } from '@leroidespoissons/yaffa/http';
import { WebSocketModule, wsBearerAuth } from '@leroidespoissons/yaffa/ws';
import { AppComponent } from './app.component';
import { UiCardComponent } from './shared/ui-card.component';
import { APP_CONFIG } from './shared/tokens';
import { AuthStore } from './store/auth.store';
import { TasksStore } from './store/tasks.store';
import { TasksApiService } from './services/tasks-api.service';
import { LiveUpdatesService } from './services/live-updates.service';
import { TasksModule } from './features/tasks/tasks.module';

function getAuthToken(): string | undefined {
  return Injector.resolve(AuthStore).getState().user?.token;
}

function resolveWsUrl(): string {
  if (typeof window === 'undefined') return 'ws://localhost:5173/ws';
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/ws`;
}

@Module({
  declarations: [AppComponent, UiCardComponent],
  imports: [
    HttpModule.forRoot({
      baseUrl: '/api',
      schemaUrl: '/api/openapi.json',
      schemaMode: 'strict',
      middlewares: [bearerAuth(getAuthToken)]
    }),
    WebSocketModule.forRoot({
      url: resolveWsUrl(),
      autoConnect: true,
      handshakeAuth: () => {
        const token = getAuthToken();
        return token ? { payload: { token } } : null;
      },
      middlewares: [wsBearerAuth(getAuthToken)]
    }),
    TasksModule.forChild('/tasks')
  ],
  providers: [
    { provide: APP_CONFIG, useValue: { appName: 'TaskFlow', version: '3.0.0' } },
    AuthStore,
    TasksApiService,
    LiveUpdatesService,
    TasksStore
  ],
  routes: [
    { path: '/', redirectTo: '/tasks', pathMatch: 'full' },
    {
      path: '/analytics',
      canActivate: () => Boolean(Injector.resolve(AuthStore).getState().user) || '/tasks',
      loadModule: () => import('./features/analytics/analytics.module')
    },
    { path: '*', redirectTo: '/tasks' }
  ],
  bootstrap: AppComponent
})
export class AppModule {}
