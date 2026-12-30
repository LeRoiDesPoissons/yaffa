import { Module, createFeatureModule } from '@leroidespoissons/yaffa/core';
import { AnalyticsPageComponent } from './analytics-page.component';

@Module({
  declarations: [AnalyticsPageComponent],
  routes: [{ path: '/', title: 'Analytics — TaskFlow', component: AnalyticsPageComponent }]
})
export class AnalyticsModule {
  static forChild(basePath: string) {
    return createFeatureModule(AnalyticsModule, basePath);
  }
}
