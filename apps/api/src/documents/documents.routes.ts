import type { UploadResponse } from '@pdf-ai/shared';
import { Router } from 'express';
import multer from 'multer';
import { authRequired } from '../auth/auth.middleware.js';
import { ah } from '../http/asyncHandler.js';
import { ingestVersion } from '../ingest/pipeline.js';
import {
  createUpload,
  deleteDocument,
  getDocumentStatus,
  listDocuments,
} from './documents.service.js';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 25 * 1024 * 1024 }, // 25MB
  fileFilter: (_req, file, cb) => {
    if (file.mimetype === 'application/pdf') cb(null, true);
    else cb(new Error('Only PDF files are supported'));
  },
});

export const documentsRouter = Router();
documentsRouter.use(authRequired);

documentsRouter.get(
  '/',
  ah(async (req, res) => {
    res.json({ documents: await listDocuments(req.userId!) });
  }),
);

documentsRouter.post(
  '/',
  upload.single('file'),
  ah(async (req, res) => {
  if (!req.file) {
    res.status(400).json({ error: 'No PDF file provided' });
    return;
  }
  const name = (req.file.originalname || 'document.pdf').trim();
  const { documentId, versionId, replacedExisting } = await createUpload(
    req.userId!,
    name,
  );

  // Kick off ingestion in the background. The pipeline sets status itself;
  // we only need to log an unexpected rejection.
  void ingestVersion(versionId, req.file.buffer).catch((err) => {
    // eslint-disable-next-line no-console
    console.error(`Ingestion failed for version ${versionId}:`, err);
  });

  const body: UploadResponse = {
    documentId,
    versionId,
    status: 'processing',
    replacedExisting,
  };
    res.status(202).json(body);
  }),
);

documentsRouter.get(
  '/:id/status',
  ah(async (req, res) => {
    const doc = await getDocumentStatus(req.userId!, req.params.id);
    if (!doc) {
      res.status(404).json({ error: 'Document not found' });
      return;
    }
    res.json(doc);
  }),
);

documentsRouter.delete(
  '/:id',
  ah(async (req, res) => {
    const deleted = await deleteDocument(req.userId!, req.params.id);
    if (!deleted) {
      res.status(404).json({ error: 'Document not found' });
      return;
    }
    res.json({ ok: true });
  }),
);
