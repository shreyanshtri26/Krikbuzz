import type { Queryable } from '../db/pool.js';
import { pool } from '../db/pool.js';

export interface UserRow {
  id: string;
  email: string;
  password_hash: string;
  name: string;
  role: 'fan' | 'admin';
  created_at: Date;
}

export async function findUserByEmail(
  email: string,
  db: Queryable = pool,
): Promise<UserRow | null> {
  const res = await db.query<UserRow>(
    'SELECT id, email, password_hash, name, role, created_at FROM users WHERE email = $1',
    [email],
  );
  return res.rows[0] ?? null;
}

export async function findUserById(
  id: string,
  db: Queryable = pool,
): Promise<Omit<UserRow, 'password_hash'> | null> {
  const res = await db.query<Omit<UserRow, 'password_hash'>>(
    'SELECT id, email, name, role, created_at FROM users WHERE id = $1',
    [id],
  );
  return res.rows[0] ?? null;
}

export async function createFanUser(
  input: { email: string; passwordHash: string; name: string },
  db: Queryable = pool,
): Promise<Omit<UserRow, 'password_hash'>> {
  const res = await db.query<Omit<UserRow, 'password_hash'>>(
    `INSERT INTO users (email, password_hash, name, role)
     VALUES ($1, $2, $3, 'fan')
     RETURNING id, email, name, role, created_at`,
    [input.email, input.passwordHash, input.name],
  );
  return res.rows[0];
}
