import { Router } from 'express';
import { z } from 'zod';
import { insertChatMessage, listRecentChat } from '../../infra/repos/chat.js';
import { findUserById } from '../../infra/repos/users.js';
import { getMatchById } from '../../infra/repos/balls.js';
import { moderateMessage } from '../../infra/llm/index.js';
import { publish } from '../../infra/bus.js';
import { scaleMetrics } from '../../infra/metrics.js';
import { authenticate } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';
import { checkSlidingWindow, rateLimitMiddleware } from '../middleware/rateLimit.js';
import { AppError, ModerationError, RateLimitError } from '../middleware/errorHandler.js';

export const chatRouter = Router();

const chatSchema = z.object({
  text: z.string().trim().min(1).max(280),
});

const chatRateLimit = rateLimitMiddleware({
  prefix: 'chat:rl',
  maxRequests: 5,
  windowMs: 10_000,
  keyFn: (req) => req.user?.id ?? req.ip ?? 'anon',
});

chatRouter.get('/matches/:id/chat', async (req, res, next) => {
  try {
    const messages = await listRecentChat(String(req.params.id), 50);
    res.json({ messages });
  } catch (err) {
    next(err);
  }
});

chatRouter.post(
  '/matches/:id/chat',
  authenticate,
  chatRateLimit,
  validateBody(chatSchema),
  async (req, res, next) => {
    try {
      const matchId = String(req.params.id);
      const { text } = req.body as z.infer<typeof chatSchema>;

      const match = await getMatchById(matchId);
      if (!match) {
        next(new AppError(404, 'match_not_found', 'Match not found'));
        return;
      }

      // Room-level flood cap (30 msgs / 2s) protects WS broadcast & LLM moderation under viral spikes
      const roomRl = await checkSlidingWindow(`chat:room:${matchId}`, 30, 2_000);
      if (!roomRl.allowed) {
        scaleMetrics.chatRoomThrottled += 1;
        next(new RateLimitError(roomRl.retryAfterSec));
        return;
      }

      const mod = await moderateMessage(text);
      if (!mod.allowed) {
        next(new ModerationError(mod.reason ?? 'Message blocked by moderation.'));
        return;
      }

      const user = await findUserById(req.user!.id);
      const inserted = await insertChatMessage({
        matchId,
        userId: req.user!.id,
        text,
        moderation: mod.flaggedForReview ? 'flagged' : 'ok',
      });

      const wireMsg = {
        type: 'chat',
        id: inserted.id,
        matchId,
        user: user?.name ?? 'Fan',
        text,
        moderation: mod.flaggedForReview ? 'flagged' : 'ok',
        createdAt: inserted.created_at,
      };

      await publish(`match:${matchId}`, wireMsg);
      res.status(201).json({ message: wireMsg });
    } catch (err) {
      next(err);
    }
  },
);
