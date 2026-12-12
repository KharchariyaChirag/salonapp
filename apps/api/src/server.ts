import { getEnv } from './config/env.js';
import { buildApp } from './app.js';

async function start() {
  const env = getEnv();
  const { app, flushOutbox } = await buildApp({ env });

  const outboxTimer = setInterval(() => {
    void flushOutbox().catch((err) => {
      app.log.warn({ err }, 'Traffic outbox retry failed');
    });
  }, 5000);

  const shutdown = async (signal: string) => {
    app.log.info({ signal }, 'Shutting down API server');
    clearInterval(outboxTimer);
    await app.close();
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));

  await app.listen({
    host: env.API_HOST,
    port: env.API_PORT,
  });
}

start().catch((err) => {
  console.error('Failed to start API server:', err);
  process.exit(1);
});
