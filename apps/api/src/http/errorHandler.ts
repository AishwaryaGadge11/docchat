import type { NextFunction, Request, Response } from 'express';
import multer from 'multer';

/** Final error middleware: turns thrown errors into clean JSON responses. */
export function errorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  _next: NextFunction,
): void {
  if (err instanceof multer.MulterError) {
    const msg =
      err.code === 'LIMIT_FILE_SIZE' ? 'File exceeds the 25MB limit' : err.message;
    res.status(400).json({ error: msg });
    return;
  }
  if (err instanceof Error && err.message === 'Only PDF files are supported') {
    res.status(400).json({ error: err.message });
    return;
  }
  // eslint-disable-next-line no-console
  console.error('Unhandled error:', err);
  res.status(500).json({ error: 'Internal server error' });
}
