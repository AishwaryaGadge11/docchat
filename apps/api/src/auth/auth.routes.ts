import { Router } from 'express';
import { z } from 'zod';
import { query } from '../db.js';
import { ah } from '../http/asyncHandler.js';
import { authRequired } from './auth.middleware.js';
import {
  COOKIE_NAME,
  cookieOptions,
  hashPassword,
  signToken,
  verifyPassword,
} from './auth.service.js';

export const authRouter = Router();

const credsSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8, 'Password must be at least 8 characters'),
});

authRouter.post('/signup', ah(async (req, res) => {
  const parsed = credsSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0].message });
    return;
  }
  const email = parsed.data.email.toLowerCase().trim();
  const existing = await query('SELECT 1 FROM users WHERE email = $1', [email]);
  if (existing.rowCount && existing.rowCount > 0) {
    res.status(409).json({ error: 'An account with this email already exists' });
    return;
  }
  const passwordHash = await hashPassword(parsed.data.password);
  const inserted = await query<{ id: string; email: string; created_at: string }>(
    'INSERT INTO users (email, password_hash) VALUES ($1, $2) RETURNING id, email, created_at',
    [email, passwordHash],
  );
  const user = inserted.rows[0];
  res
    .cookie(COOKIE_NAME, signToken(user.id), cookieOptions())
    .status(201)
    .json({ user: { id: user.id, email: user.email, createdAt: user.created_at } });
}));

authRouter.post('/login', ah(async (req, res) => {
  const parsed = credsSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid email or password' });
    return;
  }
  const email = parsed.data.email.toLowerCase().trim();
  const found = await query<{ id: string; email: string; password_hash: string; created_at: string }>(
    'SELECT id, email, password_hash, created_at FROM users WHERE email = $1',
    [email],
  );
  const user = found.rows[0];
  if (!user || !(await verifyPassword(parsed.data.password, user.password_hash))) {
    res.status(401).json({ error: 'Invalid email or password' });
    return;
  }
  res
    .cookie(COOKIE_NAME, signToken(user.id), cookieOptions())
    .json({ user: { id: user.id, email: user.email, createdAt: user.created_at } });
}));

authRouter.post('/logout', (_req, res) => {
  res.clearCookie(COOKIE_NAME, { ...cookieOptions(), maxAge: undefined }).json({ ok: true });
});

authRouter.get('/me', authRequired, ah(async (req, res) => {
  const found = await query<{ id: string; email: string; created_at: string }>(
    'SELECT id, email, created_at FROM users WHERE id = $1',
    [req.userId],
  );
  const user = found.rows[0];
  if (!user) {
    res.status(401).json({ error: 'Not authenticated' });
    return;
  }
  res.json({ user: { id: user.id, email: user.email, createdAt: user.created_at } });
}));
