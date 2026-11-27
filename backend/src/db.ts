import pg from 'pg';
import type { Config } from './config.js';

export type Db = pg.Pool;

/**
 * Creates a PostgreSQL pool from DATABASE_URL. SSL is configured through the
 * connection string itself, e.g. `?sslmode=require` or
 * `?sslmode=verify-full&sslrootcert=/etc/ssl/certs/db-ca.pem`.
 */
export function createPool(config: Pick<Config, 'databaseUrl' | 'databasePoolMax'>): Db {
  const pool = new pg.Pool({
    connectionString: config.databaseUrl,
    max: config.databasePoolMax,
  });
  // Idle clients can lose their connection (DB restart, network blip); without a
  // listener pg's 'error' event would crash the process.
  pool.on('error', (err) => console.error('PostgreSQL idle client error:', err.message));
  return pool;
}

export async function withTransaction<T>(db: Db, fn: (client: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}
