import { bootstrapModule, configureDevTools } from '@leroidespoissons/yaffa/core';
import { initTranslations } from './shared/i18n';
import { initSharedStyles } from './shared/styles';
import './shared/priority-badge.pipe';
import './shared/highlight.directive';
import { AppModule } from './app.module';

initTranslations();
initSharedStyles();
configureDevTools({ enabled: true });

bootstrapModule(AppModule, 'body');
