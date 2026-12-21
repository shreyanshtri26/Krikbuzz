import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../../infra/db/pool.js';
import { authenticate } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';
import { config } from '../../config.js';

export const pushRouter = Router();

const subSchema = z.object({
  endpoint: z.string().url(),
  keys: z.object({
    p256dh: z.string().min(1),
    auth: z.string().min(1),
  }),
  matchId: z.string().optional(),
});

pushRouter.get('/push/public-key', (_req, res) => {
  res.json({ publicKey: config.vapidPublicKey || null });
});

pushRouter.post(
  '/push/subscribe',
  authenticate,
  validateBody(subSchema),
  async (req, res, next) => {
    try {
      const { endpoint, keys, matchId } = req.body as z.infer<typeof subSchema>;
      await pool.query(
        `INSERT INTO push_subscriptions (user_id, endpoint, keys, match_id)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (endpoint) DO UPDATE
           SET user_id = EXCLUDED.user_id, keys = EXCLUDED.keys, match_id = EXCLUDED.match_id`,
        [req.user!.id, endpoint, JSON.stringify(keys), matchId ?? config.demoMatchId],
      );
      res.status(201).json({ subscribed: true });
    } catch (err) {
      next(err);
    }
  },
);
