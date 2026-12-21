import webpush from 'web-push';
import { config } from '../config.js';
import { pool } from '../infra/db/pool.js';
import { startStreamConsumer, STREAM_BALLS } from '../infra/queue.js';

let configured = false;
if (config.vapidPublicKey && config.vapidPrivateKey) {
  try {
    webpush.setVapidDetails(config.vapidSubject, config.vapidPublicKey, config.vapidPrivateKey);
    configured = true;
  } catch (err) {
    console.warn('[push] VAPID setup failed:', (err as Error).message);
  }
}

export function startPushWorker(): () => void {
  return startStreamConsumer({
    stream: STREAM_BALLS,
    group: 'cg:push',
    consumer: `push-${process.pid}`,
    handler: async ({ payload }) => {
      if (!configured || !payload.wicket) return;
      const matchId = String(payload.matchId ?? 'demo');
      const res = await pool.query<{ endpoint: string; keys: { p256dh: string; auth: string } }>(
        `SELECT endpoint, keys FROM push_subscriptions WHERE match_id = $1 OR match_id IS NULL`,
        [matchId],
      );

      const notif = JSON.stringify({
        title: 'WICKET! Krikbuzz Live',
        body: `${payload.batter} dismissed (${payload.dismissal ?? 'out'}) off ${payload.bowler}`,
        matchId,
      });

      for (const row of res.rows) {
        try {
          await webpush.sendNotification({ endpoint: row.endpoint, keys: row.keys }, notif);
        } catch (err: unknown) {
          const statusCode = (err as { statusCode?: number })?.statusCode;
          if (statusCode === 410 || statusCode === 404) {
            await pool.query('DELETE FROM push_subscriptions WHERE endpoint = $1', [row.endpoint]);
          }
        }
      }
    },
  });
}
