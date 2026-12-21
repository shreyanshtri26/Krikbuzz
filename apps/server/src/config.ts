import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// Support both tsx src/config.ts (../../../.env) and node dist/src/config.js (../../../../.env)
dotenv.config({ path: path.resolve(__dirname, '../../../.env') });
dotenv.config({ path: path.resolve(__dirname, '../../../../.env') });
dotenv.config();

export const config = {
  port: Number(process.env.PORT ?? 8080),
  nodeEnv: process.env.NODE_ENV ?? 'development',
  role: (process.env.ROLE ?? 'all') as 'api' | 'worker' | 'all',
  jwtSecret: process.env.JWT_SECRET ?? 'dev-krikbuzz-secret-change-me-in-production',
  jwtExpiresIn: process.env.JWT_EXPIRES_IN ?? '24h',
  corsOrigins: (process.env.CORS_ORIGINS ?? 'http://localhost:5173')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),

  databaseUrl: process.env.DATABASE_URL ?? 'postgres://krikbuzz:krikbuzz@localhost:5432/krikbuzz',
  dbPoolMax: Number(process.env.DB_POOL_MAX ?? 20),

  redisUrl: (process.env.REDIS_URL ?? '').trim(),
  redisShardedPubSub: (process.env.REDIS_SHARDED_PUBSUB ?? 'false').toLowerCase() === 'true',

  simulatorEnabled: (process.env.SIMULATOR_ENABLED ?? 'true').toLowerCase() === 'true',
  simulatorIntervalMs: Number(process.env.SIMULATOR_INTERVAL_MS ?? 2500),
  demoMatchId: process.env.DEMO_MATCH_ID ?? 'demo',

  llmProvider: (process.env.LLM_PROVIDER ?? 'groq').toLowerCase() as
    | 'groq'
    | 'gemini'
    | 'openrouter'
    | 'bedrock',
  llmModel: process.env.LLM_MODEL ?? 'openai/gpt-oss-20b',
  llmApiKey: (process.env.LLM_API_KEY ?? '').trim(),
  groqApiKey: (process.env.GROQ_API_KEY ?? '').trim(),
  geminiApiKey: (process.env.GEMINI_API_KEY ?? '').trim(),
  geminiModel: (process.env.GEMINI_MODEL ?? 'gemini-flash-lite-latest').trim(),
  llmTimeoutMs: Number(process.env.LLM_TIMEOUT_MS ?? 4000),

  vapidPublicKey: (process.env.VAPID_PUBLIC_KEY ?? '').trim(),
  vapidPrivateKey: (process.env.VAPID_PRIVATE_KEY ?? '').trim(),
  vapidSubject: process.env.VAPID_SUBJECT ?? 'mailto:admin@example.com',

  seedAdminEmail: process.env.SEED_ADMIN_EMAIL ?? 'admin@krikbuzz.dev',
  seedAdminPassword: process.env.SEED_ADMIN_PASSWORD ?? 'Admin@12345',
  seedFanEmail: process.env.SEED_FAN_EMAIL ?? 'fan@krikbuzz.dev',
  seedFanPassword: process.env.SEED_FAN_PASSWORD ?? 'Fan@12345',
};
