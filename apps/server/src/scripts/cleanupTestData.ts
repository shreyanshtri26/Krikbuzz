import { pool } from '../infra/db/pool.js';

/**
 * Removes synthetic test chat messages and temporary IT users created by `test:integration`.
 */
async function cleanup() {
  const delChat = await pool.query(
    `DELETE FROM chat_messages
     WHERE text LIKE 'Speed test%'
        OR text LIKE 'Fast test%'
        OR text LIKE 'Great match! Cheer #%'
        OR text LIKE 'Click here for free crypto%'`,
  );
  const delUsers = await pool.query(
    `DELETE FROM users WHERE email::text LIKE 'it-%@krikbuzz.dev'`,
  );
  console.log(
    `[cleanup] removed ${delChat.rowCount ?? 0} test chat message(s) and ${delUsers.rowCount ?? 0} test user(s)`,
  );
}

cleanup()
  .then(() => pool.end())
  .catch((err) => {
    console.error('[cleanup] failed:', err);
    process.exit(1);
  });
