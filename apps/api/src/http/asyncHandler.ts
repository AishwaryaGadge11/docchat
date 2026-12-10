import type { NextFunction, Request, RequestHandler, Response } from 'express';

/** Wrap an async route handler so rejected promises reach Express's error
 *  middleware instead of becoming unhandled rejections (Express 4 behaviour). */
export function ah(
  fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>,
): RequestHandler {
  return (req, res, next) => {
    fn(req, res, next).catch(next);
  };
}
