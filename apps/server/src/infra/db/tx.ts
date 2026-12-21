import type pg from 'pg';
import { pool } from './pool.js';

const RETRYABLE_PG_CODES = new Set(['40001', '40P01']);

/**
 * Runs `fn` inside a Postgres transaction with retry on serialization failure (40001)
 * or deadlock (40P01), up to `maxRetries` attempts.
 */
export async function withTx<T>(
  fn: (client: pg.PoolClient) => Promise<T>,
  maxRetries = 3,
): Promise<T> {
  let attempt = 0;
  // eslint-disable-next-line no-constant-condition
  while (true) {
    attempt += 1;
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const result = await fn(client);
      await client.query('COMMIT');
      return result;
    } catch (err: unknown) {
      await client.query('ROLLBACK').catch(() => {});
      const pgCode = (err as { code?: string })?.code;
      if (pgCode && RETRYABLE_PG_CODES.has(pgCode) && attempt < maxRetries) {
        const backoffMs = 25 * Math.pow(2, attempt - 1) + Math.floor(Math.random() * 20);
        await new Promise((r) => setTimeout(r, backoffMs));
        continue;
      }
      throw err;
    } finally {
      client.release();
    }
  }
}
