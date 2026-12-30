import { InjectionToken } from '@leroidespoissons/yaffa/core';

export interface AppConfig {
  appName: string;
  version: string;
}

export const APP_CONFIG = new InjectionToken<AppConfig>('APP_CONFIG');
