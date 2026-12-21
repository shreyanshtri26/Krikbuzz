import { Router } from 'express';
import { z } from 'zod';
import { withTx } from '../../infra/db/tx.js';
import { getLeaderboardCache } from '../../infra/cache.js';
import {
  getLeaderboard,
  getRecentOverResults,
  getUserPredictions,
} from '../../infra/repos/predictions.js';
import { getMatchById } from '../../infra/repos/balls.js';
import { authenticate } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';
import { AppError } from '../middleware/errorHandler.js';

export const predictionsRouter = Router();

const predictionSchema = z.object({
  innings: z.number().int().min(1).max(2),
  over: z.number().int().min(1).max(90),
  bucket: z.enum(['0-5', '6-10', '11+']),
});

predictionsRouter.post(
  '/matches/:id/predictions',
  authenticate,
  validateBody(predictionSchema),
  async (req, res, next) => {
    try {
      const matchId = String(req.params.id);
      const userId = req.user!.id;
      const { innings, over, bucket } = req.body as z.infer<typeof predictionSchema>;

      const match = await getMatchById(matchId);
      if (!match) {
        next(new AppError(404, 'match_not_found', 'Match not found'));
        return;
      }

      const created = await withTx(async (client) => {
        // Ensure over row exists as 'open' if predicting an upcoming over
        await client.query(
          `INSERT INTO overs (match_id, innings, over_no, status)
           VALUES ($1, $2, $3, 'open')
           ON CONFLICT (match_id, innings, over_no) DO NOTHING`,
          [matchId, innings, over],
        );

        // FOR SHARE lock prevents simulator from locking the over mid-submit (ARCHITECTURE.md §4.3)
        const overRes = await client.query<{ status: string }>(
          `SELECT status FROM overs
           WHERE match_id = $1 AND innings = $2 AND over_no = $3
           FOR SHARE`,
          [matchId, innings, over],
        );

        const status = overRes.rows[0]?.status ?? 'open';
        if (status !== 'open') {
          throw new AppError(409, 'over_locked', `Over ${over} is already ${status}.`);
        }

        const insertRes = await client.query<{ id: string }>(
          `INSERT INTO predictions (user_id, match_id, innings, over_no, bucket)
           VALUES ($1, $2, $3, $4, $5)
           ON CONFLICT (match_id, user_id, innings, over_no) DO NOTHING
           RETURNING id`,
          [userId, matchId, innings, over, bucket],
        );

        if (insertRes.rowCount === 0) {
          throw new AppError(
            409,
            'already_predicted',
            `You already predicted over ${over}.`,
          );
        }

        return { id: insertRes.rows[0].id, innings, over, bucket };
      });

      res.status(201).json({ prediction: created });
    } catch (err) {
      next(err);
    }
  },
);

predictionsRouter.get('/matches/:id/predictions/me', authenticate, async (req, res, next) => {
  try {
    const matchId = String(req.params.id);
    const [predictions, results] = await Promise.all([
      getUserPredictions(matchId, req.user!.id),
      getRecentOverResults(matchId),
    ]);
    res.json({ predictions, results });
  } catch (err) {
    next(err);
  }
});

predictionsRouter.get('/matches/:id/leaderboard', async (req, res, next) => {
  try {
    const matchId = String(req.params.id);
    const cached = await getLeaderboardCache(matchId, 50);
    if (cached && cached.length > 0) {
      res.json({ entries: cached });
      return;
    }
    const entries = await getLeaderboard(matchId, 50);
    res.json({
      entries: entries.map((e) => ({ user: e.user, points: e.points })),
    });
  } catch (err) {
    next(err);
  }
});
