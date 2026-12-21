import { Router } from 'express';
import { getMatchById } from '../../infra/repos/balls.js';
import { publish } from '../../infra/bus.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { AppError } from '../middleware/errorHandler.js';

export const adminRouter = Router();

// Optional callback hook registered by simulator when running in ROLE=all
let triggerSimulateFn: ((matchId: string) => Promise<void>) | null = null;
export function registerSimulateHook(fn: (matchId: string) => Promise<void>): void {
  triggerSimulateFn = fn;
}

adminRouter.post(
  '/matches/:id/simulate',
  authenticate,
  requireRole('admin'),
  async (req, res, next) => {
    try {
      const matchId = String(req.params.id);
      const match = await getMatchById(matchId);
      if (!match) {
        next(new AppError(404, 'match_not_found', 'Match not found'));
        return;
      }

      if (triggerSimulateFn) {
        void triggerSimulateFn(matchId).catch((err) => {
          console.error('[admin] simulate hook error:', err);
        });
      } else {
        await publish(`match:${matchId}:control`, { type: 'simulate_burst', matchId });
      }

      res.status(202).json({ accepted: true, matchId, status: 'simulating' });
    } catch (err) {
      next(err);
    }
  },
);
