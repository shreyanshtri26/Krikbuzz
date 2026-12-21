import { Router } from 'express';
import { z } from 'zod';
import { answerMatchQuestion } from '../../infra/llm/index.js';
import { getMatchById } from '../../infra/repos/balls.js';
import { scaleMetrics } from '../../infra/metrics.js';
import { authenticate } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';
import { checkSlidingWindow } from '../middleware/rateLimit.js';
import { AppError, RateLimitError } from '../middleware/errorHandler.js';

export const askRouter = Router();

const askSchema = z.object({
  question: z.string().trim().min(2).max(300),
});

askRouter.post(
  '/matches/:id/ask',
  authenticate,
  validateBody(askSchema),
  async (req, res, next) => {
    try {
      const rlKey = `ask:rl:${req.user?.id ?? req.ip ?? 'anon'}`;
      const rl = await checkSlidingWindow(rlKey, 10, 60_000);
      if (!rl.allowed) {
        scaleMetrics.askRateLimited += 1;
        next(new RateLimitError(rl.retryAfterSec));
        return;
      }

      const matchId = String(req.params.id);
      const { question } = req.body as z.infer<typeof askSchema>;

      const match = await getMatchById(matchId);
      if (!match) {
        next(new AppError(404, 'match_not_found', 'Match not found'));
        return;
      }

      const result = await answerMatchQuestion(matchId, question, match.next_seq);
      res.json({
        answer: result.answer,
        sources: result.sources,
        refused: result.refused,
      });
    } catch (err) {
      next(err);
    }
  },
);
