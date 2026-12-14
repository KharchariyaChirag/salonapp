import { getEnv } from '../config/env.js';
import { createDbClient } from '../db/client.js';
import { releaseExpiredPickupOrdersForScope } from '../modules/commerce/orders.js';

/**
 * Operator / cron script to release expired CONFIRMED/READY pickup holds back into available stock.
 */
async function main() {
  const env = getEnv();
  const dbClient = createDbClient(env.DATABASE_URL);
  try {
    const result = await releaseExpiredPickupOrdersForScope(dbClient);
    console.log(JSON.stringify(result));
  } finally {
    await dbClient.pool.end();
  }
}

main().catch((err) => {
  console.error('Expired pickup order cleanup failed:', err);
  process.exit(1);
});
