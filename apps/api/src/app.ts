import Fastify, { type FastifyInstance } from 'fastify';
import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import rateLimit from '@fastify/rate-limit';
import swagger from '@fastify/swagger';
import websocket from '@fastify/websocket';
import type { HealthResponse } from '@salonlive/shared';
import type { AppEnv } from './config/env.js';
import { checkDbHealth, createDbClient, type DbClient } from './db/client.js';
import { registerErrorHandler } from './plugins/error-handler.js';
import { registerBusinessesModule } from './modules/businesses/index.js';
import { registerIdentityModule } from './modules/identity/index.js';
import { registerSalonManagementModule } from './modules/salon-management/index.js';
import { registerEarningsModule } from './modules/earnings/index.js';
import { registerTrafficModule } from './modules/traffic/index.js';
import { registerCommerceModule } from './modules/commerce/index.js';
import { registerPublicUploadsRoute } from './modules/commerce/uploads.js';
import { flushTrafficOutbox } from './modules/traffic/snapshot.js';
import { registerTrafficWebsocket, TrafficWsHub } from './realtime/traffic-ws.js';

export interface BuildAppOptions {
  env: AppEnv;
  checkDb?: () => Promise<boolean>;
  skipDbPool?: boolean;
  dbClient?: DbClient;
}

export async function buildApp(options: BuildAppOptions): Promise<{
  app: FastifyInstance;
  dbClient: DbClient | null;
  trafficHub: TrafficWsHub;
  flushOutbox: () => Promise<number>;
}> {
  const { env } = options;
  const isProduction = env.NODE_ENV === 'production';

  const app = Fastify({
    logger: {
      level: env.NODE_ENV === 'test' ? 'silent' : env.LOG_LEVEL,
      redact: [
        'req.headers.cookie',
        'req.headers.authorization',
        'res.headers["set-cookie"]',
        '*.password',
        '*.passwordHash',
        '*.token',
        '*.csrfToken',
      ],
    },
    trustProxy: isProduction ? 'loopback, linklocal, uniquelocal' : false,
  });

  app.addHook('onSend', async (_request, reply, payload) => {
    void reply.header('X-Content-Type-Options', 'nosniff');
    void reply.header('X-Frame-Options', 'DENY');
    void reply.header('Referrer-Policy', 'strict-origin-when-cross-origin');
    void reply.header('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    return payload;
  });

  const ownsDbPool = !options.skipDbPool && !options.dbClient;
  const dbClient = options.skipDbPool
    ? null
    : (options.dbClient ?? createDbClient(env.DATABASE_URL));
  const verifyDb =
    options.checkDb ?? (async () => (dbClient ? checkDbHealth(dbClient.pool) : false));

  const trafficHub = new TrafficWsHub();

  registerErrorHandler(app, isProduction);

  await app.register(cookie, {
    secret: env.SESSION_SECRET,
  });

  const allowedOrigins = new Set([env.APP_ORIGIN, env.SHOP_ORIGIN]);
  await app.register(cors, {
    origin: (origin, cb) => {
      if (!origin || allowedOrigins.has(origin)) {
        cb(null, true);
        return;
      }
      cb(null, false);
    },
    credentials: true,
  });

  await app.register(rateLimit, {
    max: 120,
    timeWindow: '1 minute',
  });

  await app.register(swagger, {
    openapi: {
      info: {
        title: 'SalonLive API',
        version: '0.1.0',
      },
    },
  });

  await app.register(websocket, {
    options: { maxPayload: 4096 },
  });

  app.get('/api/v1/health', async (_request, reply) => {
    const dbOk = await verifyDb();
    const payload: HealthResponse = {
      status: dbOk ? 'ok' : 'degraded',
      service: 'salonlive-api',
      db: dbOk ? 'connected' : 'disconnected',
      timestampUtc: new Date().toISOString(),
    };
    return reply.code(dbOk ? 200 : 503).send(payload);
  });

  await app.register(
    async (api) => {
      if (dbClient) {
        await registerBusinessesModule(api, {
          dbClient,
          env,
          onLocationPublicDisabled: (locationId, slug) => {
            trafficHub.notifyLocationUnavailable(locationId, slug);
          },
        });
        await registerIdentityModule(api, { dbClient, env });
        await registerSalonManagementModule(api, { dbClient, env });
        await registerEarningsModule(api, { dbClient, env });
        await registerTrafficModule(api, { dbClient, env, broadcaster: trafficHub });
        await registerCommerceModule(api, { dbClient, env });
      }
    },
    { prefix: '/api/v1' },
  );

  await registerPublicUploadsRoute(app, env);
  await registerTrafficWebsocket(app, { dbClient, env, hub: trafficHub });

  app.addHook('onClose', async () => {
    if (ownsDbPool && dbClient) {
      await dbClient.pool.end();
    }
  });

  const flushOutbox = async () => {
    if (!dbClient) return 0;
    return flushTrafficOutbox(dbClient, trafficHub);
  };

  return { app, dbClient, trafficHub, flushOutbox };
}
