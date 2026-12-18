import { INestApplication } from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';
import helmet from 'helmet';
import compression from 'compression';
import { json, urlencoded } from 'express';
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
  // Inventory list responses already contain projected, access-filtered records.
  // Under a large authenticated CRM burst, compressing each response spends more
  // CPU than it saves on the private network path and queues unrelated requests.
  // Keep compression for every other endpoint and leave public responses unchanged.
  app.use(
    compression({
      filter: (req, res) => {
        if (req.path === '/api/inventory' || req.path.startsWith('/api/inventory/')) return false;
        return compression.filter(req, res);
      },
    }),
  );
  const origins = e.CORS_ORIGINS.split(',')
    .map((o) => o.trim())
    .filter(Boolean);
  app.enableCors({
    origin: origins.includes('*') ? true : origins,
    credentials: true,
  });
  app.enableShutdownHooks();
  return app;
}
