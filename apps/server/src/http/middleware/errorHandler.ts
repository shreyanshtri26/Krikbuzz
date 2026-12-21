import type { Request, Response, NextFunction } from 'express';
import { ZodError } from 'zod';

export class AppError extends Error {
  status: number;
  code: string;
  details?: unknown;

  constructor(status: number, code: string, message?: string, details?: unknown) {
    super(message ?? code);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export class ModerationError extends AppError {
  constructor(reason: string) {
    super(422, 'message_blocked', reason);
  }
}

export class RateLimitError extends AppError {
  retryAfterSec: number;
  constructor(retryAfterSec: number) {
    super(429, 'rate_limited', `Too many requests. Retry in ${retryAfterSec}s.`);
    this.retryAfterSec = retryAfterSec;
  }
}

export function errorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction,
): void {
  if (err instanceof ZodError) {
    res.status(400).json({
      error: 'validation_error',
      issues: err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
    });
    return;
  }

  if (err instanceof RateLimitError) {
    res.setHeader('Retry-After', String(err.retryAfterSec));
    res.status(429).json({
      error: err.code,
      message: err.message,
      retryAfter: err.retryAfterSec,
    });
    return;
  }

  if (err instanceof ModerationError) {
    res.status(422).json({
      error: 'message_blocked',
      reason: err.message,
    });
    return;
  }

  if (err instanceof AppError) {
    res.status(err.status).json({
      error: err.code,
      message: err.message,
      ...(err.details ? { details: err.details } : {}),
    });
    return;
  }

  console.error('[http] unhandled error:', err);
  res.status(500).json({ error: 'internal_error', message: 'Something went wrong.' });
}
