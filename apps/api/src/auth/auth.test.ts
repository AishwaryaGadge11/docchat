import { afterAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../app.js';
import { pool, query } from '../db.js';
import {
  hashPassword,
  signToken,
  verifyPassword,
  verifyToken,
} from './auth.service.js';

const app = createApp();

describe('auth service (unit)', () => {
  it('verifyPassword matches a hashed password', async () => {
    const hash = await hashPassword('correct horse');
    expect(await verifyPassword('correct horse', hash)).toBe(true);
    expect(await verifyPassword('wrong', hash)).toBe(false);
  });

  it('verifyToken round-trips a signed token', () => {
    const token = signToken('user-123');
    expect(verifyToken(token)?.userId).toBe('user-123');
  });

  it('verifyToken rejects garbage', () => {
    expect(verifyToken('not-a-token')).toBeNull();
  });
});

describe('auth routes (integration)', () => {
  const email = `auth-${Date.now()}@example.com`;
  afterAll(async () => {
    await query('DELETE FROM users WHERE email = $1', [email]);
    await pool.end();
  });

  it('signup sets a cookie and returns the user', async () => {
    const res = await request(app)
      .post('/auth/signup')
      .send({ email, password: 'password123' });
    expect(res.status).toBe(201);
    expect(res.body.user.email).toBe(email.toLowerCase());
    expect(res.headers['set-cookie'][0]).toMatch(/token=/);
  });

  it('duplicate signup is rejected', async () => {
    const res = await request(app)
      .post('/auth/signup')
      .send({ email, password: 'password123' });
    expect(res.status).toBe(409);
  });

  it('/auth/me requires a cookie', async () => {
    const res = await request(app).get('/auth/me');
    expect(res.status).toBe(401);
  });

  it('login then /auth/me returns the user', async () => {
    const login = await request(app)
      .post('/auth/login')
      .send({ email, password: 'password123' });
    expect(login.status).toBe(200);
    const cookie = login.headers['set-cookie'];
    const me = await request(app).get('/auth/me').set('Cookie', cookie);
    expect(me.status).toBe(200);
    expect(me.body.user.email).toBe(email.toLowerCase());
  });

  it('login with wrong password fails', async () => {
    const res = await request(app)
      .post('/auth/login')
      .send({ email, password: 'wrongpass1' });
    expect(res.status).toBe(401);
  });
});
