import type { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { config } from '../../config.js';
import { findUserById } from '../../infra/repos/users.js';
import { AppError } from './errorHandler.js';

export interface AuthUser {
  id: string;
  role: 'fan' | 'admin';
  email?: string;
  name?: string;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

export function signToken(user: { id: string; role: 'fan' | 'admin' }): string {
  return jwt.sign({ sub: user.id, role: user.role }, config.jwtSecret, {
    algorithm: 'HS256',
    expiresIn: config.jwtExpiresIn as jwt.SignOptions['expiresIn'],
  });
}

export function verifyToken(token: string): { sub: string; role: 'fan' | 'admin' } | null {
  try {
    const payload = jwt.verify(token, config.jwtSecret, { algorithms: ['HS256'] }) as {
      sub?: string;
      role?: 'fan' | 'admin';
    };
    if (!payload.sub || (payload.role !== 'fan' && payload.role !== 'admin')) {
      return null;
    }
    return { sub: payload.sub, role: payload.role };
  } catch {
    return null;
  }
}

export function authenticate(req: Request, _res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    next(new AppError(401, 'unauthorized', 'Missing bearer token'));
    return;
  }
  const token = header.slice('Bearer '.length).trim();
  const payload = verifyToken(token);
  if (!payload) {
    next(new AppError(401, 'unauthorized', 'Invalid or expired token'));
    return;
  }
  req.user = { id: payload.sub, role: payload.role };
  next();
}

export function requireRole(role: 'admin' | 'fan') {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.user) {
        next(new AppError(401, 'unauthorized', 'Authentication required'));
        return;
      }
      // For admin routes, re-read role from DB (ARCHITECTURE.md §11)
      if (role === 'admin') {
        const dbUser = await findUserById(req.user.id);
        if (!dbUser || dbUser.role !== 'admin') {
          next(new AppError(403, 'forbidden', 'Admin access required'));
          return;
        }
        req.user.role = dbUser.role;
        req.user.name = dbUser.name;
        req.user.email = dbUser.email;
      }
      next();
    } catch (err) {
      next(err);
    }
  };
}
