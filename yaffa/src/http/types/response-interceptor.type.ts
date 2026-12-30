import type { HttpRequestConfig } from './http-request-config.interface';

export type ResponseInterceptor = (
  response: Response,
  config?: HttpRequestConfig,
  retry?: (overrideHeaders?: Record<string, string>) => Promise<Response>
) => Response | Promise<Response>;
