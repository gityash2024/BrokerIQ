import { INestApplication } from '@nestjs/common';
import type { CorsOptionsDelegate } from '@nestjs/common/interfaces/external/cors-options.interface';
import { NestExpressApplication } from '@nestjs/platform-express';
import helmet from 'helmet';
import compression from 'compression';
import { json, urlencoded, type Request } from 'express';
import { env } from './config/env';

/** Shared app configuration for main.ts and e2e tests. */
export function configureApp(app: INestApplication) {
  const e = env();
  const exp = app as NestExpressApplication;
  exp.set('trust proxy', 1);
  app.setGlobalPrefix('api');
  // Production and integration tests must exercise the same request boundary,
  // including base64 chunk uploads and exact bytes for signed webhooks.
  app.use(json({ limit: '20mb', verify: (req: any, _res, buf) => (req.rawBody = buf) }));
  app.use(urlencoded({ extended: true, limit: '2mb' }));
  app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
  app.use(compression());
  const origins = e.CORS_ORIGINS.split(',')
    .map((o) => o.trim())
    .filter(Boolean);
  const corsOptions: CorsOptionsDelegate<Request> = (request, callback) => {
    if (/^\/api\/public\/personal-website-enquiries\/?$/.test(request.path)) {
      return callback(null, { origin: e.PERSONAL_WEBSITE_INBOX_ORIGIN ?? false, methods: ['POST', 'OPTIONS'], credentials: false });
    }
    callback(null, { origin: origins.includes('*') ? true : origins, credentials: true });
  };
  app.enableCors(corsOptions);
  app.enableShutdownHooks();
  return app;
}
