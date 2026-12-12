import mysql from 'mysql2/promise';
import { drizzle } from 'drizzle-orm/mysql2';
import * as schema from './schema.js';

export function createDbClient(databaseUrl: string) {
  const pool = mysql.createPool({
    uri: databaseUrl,
    timezone: 'Z',
    waitForConnections: true,
    connectionLimit: 10,
    namedPlaceholders: false,
  });

  const db = drizzle(pool, { schema, mode: 'default' });
  return { pool, db };
}

export type DbClient = ReturnType<typeof createDbClient>;

export async function checkDbHealth(pool: mysql.Pool): Promise<boolean> {
  try {
    await pool.query('SELECT 1');
    return true;
  } catch {
    return false;
  }
}
