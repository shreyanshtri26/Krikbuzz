import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { createFanUser, findUserByEmail } from '../../infra/repos/users.js';
import { withTx } from '../../infra/db/tx.js';
import { authenticate, signToken } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';
import { rateLimitMiddleware } from '../middleware/rateLimit.js';
import { AppError } from '../middleware/errorHandler.js';
import { findUserById } from '../../infra/repos/users.js';

export const authRouter = Router();

const signupSchema = z.object({
  email: z.string().email().max(255),
  password: z.string().min(6).max(128),
  name: z.string().min(1).max(80),
});

const loginSchema = z.object({
  email: z.string().email().max(255),
  password: z.string().min(1).max(128),
});

const loginRateLimit = rateLimitMiddleware({
  prefix: 'auth:rl',
  maxRequests: 10,
  windowMs: 60_000,
  keyFn: (req) => req.ip ?? 'unknown',
});

authRouter.post('/auth/signup', validateBody(signupSchema), async (req, res, next) => {
  try {
    const { email, password, name } = req.body as z.infer<typeof signupSchema>;
    const existing = await findUserByEmail(email);
    if (existing) {
      next(new AppError(409, 'email_taken', 'An account with this email already exists.'));
      return;
    }

    const passwordHash = await bcrypt.hash(password, 12);
    const user = await withTx((client) =>
      createFanUser({ email, passwordHash, name: name.trim() }, client),
    );
    const token = signToken({ id: user.id, role: user.role });

    res.status(201).json({
      token,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
      },
    });
  } catch (err: unknown) {
    const pgCode = (err as { code?: string })?.code;
    if (pgCode === '23505') {
      next(new AppError(409, 'email_taken', 'An account with this email already exists.'));
      return;
    }
    next(err);
  }
});

authRouter.post('/auth/login', loginRateLimit, validateBody(loginSchema), async (req, res, next) => {
  try {
    const { email, password } = req.body as z.infer<typeof loginSchema>;
    const user = await findUserByEmail(email);
    if (!user) {
      next(new AppError(401, 'invalid_credentials', 'Invalid email or password.'));
      return;
    }
    const ok = await bcrypt.compare(password, user.password_hash);
    if (!ok) {
      next(new AppError(401, 'invalid_credentials', 'Invalid email or password.'));
      return;
    }

    const token = signToken({ id: user.id, role: user.role });
    res.json({
      token,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
      },
    });
  } catch (err) {
    next(err);
  }
});

authRouter.get('/auth/me', authenticate, async (req, res, next) => {
  try {
    const user = await findUserById(req.user!.id);
    if (!user) {
      next(new AppError(404, 'not_found', 'User not found'));
      return;
    }
    res.json({ user: { id: user.id, email: user.email, name: user.name, role: user.role } });
  } catch (err) {
    next(err);
  }
});
