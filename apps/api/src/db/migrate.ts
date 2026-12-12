import { resolve } from 'node:path';
import { migrate } from 'drizzle-orm/mysql2/migrator';
import { getEnv } from '../config/env.js';
import { createDbClient } from './client.js';

async function main() {
  const env = getEnv();
  const { pool, db } = createDbClient(env.DATABASE_URL);
  try {
    await migrate(db, {
      migrationsFolder: resolve(process.cwd(), 'src/db/migrations'),
    });
    console.log('MySQL migrations applied successfully.');
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error('Migration failed:', err);
  process.exit(1);
});
