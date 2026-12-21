import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { createApp } from '../../src/http/app.js';
import { signToken } from '../../src/http/middleware/auth.js';

const app = createApp();

describe('API contract (stateless routes)', () => {
  it('GET /api/health returns {"status":"ok"}', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok' });
  });

  it('POST /api/matches/demo/predictions requires auth (401)', async () => {
    const res = await request(app)
      .post('/api/matches/demo/predictions')
      .send({ innings: 1, over: 4, bucket: '6-10' });
    expect(res.status).toBe(401);
  });

  it('POST /api/matches/demo/predictions validates body schema (400)', async () => {
    const token = signToken({ id: '00000000-0000-0000-0000-000000000001', role: 'fan' });
    const res = await request(app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${token}`)
      .send({ innings: 1, over: 4, bucket: 'invalid-bucket' });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('validation_error');
  });

  it('POST /api/matches/demo/chat rejects empty text (400)', async () => {
    const token = signToken({ id: '00000000-0000-0000-0000-000000000001', role: 'fan' });
    const res = await request(app)
      .post('/api/matches/demo/chat')
      .set('Authorization', `Bearer ${token}`)
      .send({ text: '   ' });
    expect(res.status).toBe(400);
  });

  it('POST /api/matches/demo/simulate rejects unauthenticated requests (401)', async () => {
    const res = await request(app).post('/api/matches/demo/simulate');
    expect(res.status).toBe(401);
  });

  it('unknown route returns 404', async () => {
    const res = await request(app).get('/api/does-not-exist');
    expect(res.status).toBe(404);
  });
});
