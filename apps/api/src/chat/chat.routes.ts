import type { ChatMessageDTO, Citation } from '@pdf-ai/shared';
import { Router } from 'express';
import { z } from 'zod';
import { authRequired } from '../auth/auth.middleware.js';
import { query } from '../db.js';
import { ah } from '../http/asyncHandler.js';
import { answer } from './answer.js';
import { retrieve } from './retrieve.js';

export const chatRouter = Router();
chatRouter.use(authRequired);

const askSchema = z.object({
  question: z.string().min(1, 'Question is required').max(2000),
  documentId: z.string().uuid().optional(),
});

chatRouter.post(
  '/',
  ah(async (req, res) => {
    const parsed = askSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0].message });
      return;
    }
    const { question, documentId } = parsed.data;
    const userId = req.userId!;

    const retrieval = await retrieve(userId, question, documentId);
    const result = await answer(question, retrieval);

    // Persist the exchange (user turn, then assistant turn with citations).
    await query(
      'INSERT INTO chat_messages (user_id, document_id, role, content) VALUES ($1,$2,$3,$4)',
      [userId, documentId ?? null, 'user', question],
    );
    await query(
      'INSERT INTO chat_messages (user_id, document_id, role, content, citations) VALUES ($1,$2,$3,$4,$5)',
      [userId, documentId ?? null, 'assistant', result.answer, JSON.stringify(result.citations)],
    );

    res.json(result);
  }),
);

chatRouter.get(
  '/history',
  ah(async (req, res) => {
    const userId = req.userId!;
    const documentId =
      typeof req.query.documentId === 'string' ? req.query.documentId : null;

    const rows = await query<{
      id: string;
      role: 'user' | 'assistant';
      content: string;
      citations: Citation[];
      created_at: string;
    }>(
      `SELECT id, role, content, citations, created_at
       FROM chat_messages
       WHERE user_id = $1 AND ($2::uuid IS NULL OR document_id = $2)
       ORDER BY created_at ASC
       LIMIT 200`,
      [userId, documentId],
    );

    const messages: ChatMessageDTO[] = rows.rows.map((r) => ({
      id: r.id,
      role: r.role,
      content: r.content,
      citations: r.citations,
      createdAt: r.created_at,
    }));
    res.json({ messages });
  }),
);
