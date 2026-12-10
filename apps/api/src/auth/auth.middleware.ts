import type { NextFunction, Request, Response } from 'express';
import { COOKIE_NAME, verifyToken } from './auth.service.js';

/** Gate: resolves req.userId from the auth cookie or returns 401.
 *  This is the single choke point that makes every downstream query
 *  user-scoped — no handler runs without a verified userId. */
export function authRequired(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  const token = req.cookies?.[COOKIE_NAME];
  if (typeof token !== 'string') {
    res.status(401).json({ error: 'Not authenticated' });
    return;
  }
  const payload = verifyToken(token);
  if (!payload) {
    res.status(401).json({ error: 'Invalid session' });
    return;
  }
  req.userId = payload.userId;
  next();
}
