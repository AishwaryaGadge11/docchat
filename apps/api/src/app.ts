import express, { type Express } from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import { config } from './config.js';
import { authRouter } from './auth/auth.routes.js';
import { documentsRouter } from './documents/documents.routes.js';
import { chatRouter } from './chat/chat.routes.js';
import { errorHandler } from './http/errorHandler.js';

/** Build the Express app. Routes are registered by callers/feature modules. */
export function createApp(): Express {
  const app = express();

  app.use(
    cors({
      origin: config.WEB_ORIGIN,
      credentials: true,
    }),
  );
  app.use(express.json());
  app.use(cookieParser());

  app.get('/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.use('/auth', authRouter);
  app.use('/documents', documentsRouter);
  app.use('/chat', chatRouter);

  app.use(errorHandler);

  return app;
}
