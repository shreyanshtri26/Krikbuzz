import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { config } from '../config.js';
import { healthRouter } from './routes/health.js';
import { authRouter } from './routes/auth.js';
import { matchesRouter } from './routes/matches.js';
import { predictionsRouter } from './routes/predictions.js';
import { chatRouter } from './routes/chat.js';
import { askRouter } from './routes/ask.js';
import { pushRouter } from './routes/push.js';
import { adminRouter } from './routes/admin.js';
import { errorHandler } from './middleware/errorHandler.js';

export function createApp() {
  const app = express();

  app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
  app.use(
    cors({
      origin: (origin, cb) => {
        if (!origin || config.corsOrigins.includes(origin) || config.nodeEnv !== 'production') {
          cb(null, true);
        } else {
          cb(new Error('Not allowed by CORS'));
        }
      },
      credentials: true,
    }),
  );
  app.use(express.json({ limit: '100kb' }));

  app.use('/api', healthRouter);
  app.use('/api', authRouter);
  app.use('/api', matchesRouter);
  app.use('/api', predictionsRouter);
  app.use('/api', chatRouter);
  app.use('/api', askRouter);
  app.use('/api', pushRouter);
  app.use('/api', adminRouter);

  app.use((_req, res) => {
    res.status(404).json({ error: 'not_found' });
  });

  app.use(errorHandler);
  return app;
}
