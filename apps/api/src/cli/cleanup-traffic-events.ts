import { and, isNotNull, lt } from 'drizzle-orm';
import { getEnv } from '../config/env.js';
import { createDbClient } from '../db/client.js';
import { trafficEvents } from '../db/schema.js';

/**
 * Deletes only published traffic_events older than N days (default 30).
 * Never touches audit_events or any financial records.
 */
async function main() {
  const daysArg = process.argv.find((a) => a.startsWith('--days='));
  const retentionDays = daysArg ? Number(daysArg.split('=')[1]) : 30;
  if (!Number.isInteger(retentionDays) || retentionDays < 1 || retentionDays > 3650) {
    throw new Error('--days must be an integer between 1 and 3650');
  }

  const cutoff = new Date(Date.now() - retentionDays * 24 * 60 * 60 * 1000);
  const env = getEnv();
  const { pool, db } = createDbClient(env.DATABASE_URL);

  try {
    const result = await db
      .delete(trafficEvents)
      .where(and(isNotNull(trafficEvents.publishedAt), lt(trafficEvents.changedAt, cutoff)));
    console.log(
      `Cleaned up published traffic_events older than ${retentionDays} days (affectedRows=${result[0]?.affectedRows ?? 0}).`,
    );
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error('Traffic cleanup failed:', err);
  process.exit(1);
});
