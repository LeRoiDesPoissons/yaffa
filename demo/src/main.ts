import { bootstrapModule, configureDevTools, createStyleSheet, registerSharedStyles, registerTranslations } from '@leroidespoissons/yaffa/core';
import { AppModule } from './app.module';

// Shared Constructable Stylesheet adopted by every Shadow DOM component
registerSharedStyles(
  createStyleSheet(`
    :host { box-sizing: border-box; }
    button { cursor: pointer; }
  `)
);

// Built-in i18n translations
registerTranslations('en-US', {
  'app.title': 'Yaffa Task Manager',
  'nav.tasks': 'Tasks',
  'nav.sample': 'Sample #1',
  'nav.showcase': '2.0 Showcase',
  'showcase.heading': 'Yaffa 2.0 Feature Showcase',
  'showcase.greeting': 'Hello {name}!'
});

registerTranslations('nl-NL', {
  'app.title': 'Yaffa Takenbeheer',
  'nav.tasks': 'Taken',
  'nav.sample': 'Voorbeeld #1',
  'nav.showcase': '2.0 Overzicht',
  'showcase.heading': 'Yaffa 2.0 Functie-overzicht',
  'showcase.greeting': 'Hallo {name}!'
});

// Configurable in-page DevTools overlay (automatically disabled in production builds)
configureDevTools({
  enabled: true,
  modules: 'all',
  maxHistory: 200
});

bootstrapModule(AppModule);
