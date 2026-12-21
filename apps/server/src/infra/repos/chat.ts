import type { Queryable } from '../db/pool.js';
import { pool } from '../db/pool.js';

export interface ChatMessageDTO {
  id: string;
  matchId: string;
  user: string;
  text: string;
  moderation: 'ok' | 'flagged';
  createdAt: Date;
}

export async function insertChatMessage(
  input: {
    matchId: string;
    userId: string;
    text: string;
    moderation: 'ok' | 'flagged';
  },
  db: Queryable = pool,
): Promise<{ id: string; created_at: Date }> {
  const res = await db.query<{ id: string; created_at: Date }>(
    `INSERT INTO chat_messages (match_id, user_id, text, moderation)
     VALUES ($1, $2, $3, $4)
     RETURNING id, created_at`,
    [input.matchId, input.userId, input.text, input.moderation],
  );
  return res.rows[0];
}

export async function listRecentChat(
  matchId: string,
  limit = 50,
  db: Queryable = pool,
): Promise<ChatMessageDTO[]> {
  const res = await db.query<{
    id: string;
    match_id: string;
    name: string;
    text: string;
    moderation: 'ok' | 'flagged';
    created_at: Date;
  }>(
    `SELECT c.id, c.match_id, u.name, c.text, c.moderation, c.created_at
     FROM chat_messages c
     JOIN users u ON u.id = c.user_id
     WHERE c.match_id = $1
     ORDER BY c.id DESC
     LIMIT $2`,
    [matchId, limit],
  );
  return res.rows.reverse().map((r) => ({
    id: r.id,
    matchId: r.match_id,
    user: r.name,
    text: r.text,
    moderation: r.moderation,
    createdAt: r.created_at,
  }));
}
