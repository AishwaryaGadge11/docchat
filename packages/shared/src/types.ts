// Shared API contracts between the Express API (apps/api) and Next.js web (apps/web).
// This is the single source of truth for request/response shapes.

export interface User {
  id: string;
  email: string;
  createdAt: string;
}

export type VersionStatus = 'processing' | 'ready' | 'error';

/** A document as shown in the user's library. Reflects the current version. */
export interface DocumentDTO {
  id: string;
  name: string;
  versionNo: number;
  status: VersionStatus;
  pageCount: number | null;
  error: string | null;
  createdAt: string;
}

/** A single source backing an answer. Shown as a citation chip in the UI. */
export interface Citation {
  documentId: string;
  documentName: string;
  page: number;
  snippet: string;
}

/** The response to a chat question. `refused` is true when the documents
 *  do not support an answer — in that case `citations` is empty. */
export interface ChatResponse {
  answer: string;
  citations: Citation[];
  refused: boolean;
}

export interface ChatMessageDTO {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  citations: Citation[];
  createdAt: string;
}

// ── Request bodies ───────────────────────────────────────────────

export interface AuthCredentials {
  email: string;
  password: string;
}

export interface ChatRequest {
  question: string;
  /** When set, retrieval is scoped to this single document. */
  documentId?: string;
}

// ── Upload response ──────────────────────────────────────────────

export interface UploadResponse {
  documentId: string;
  versionId: string;
  status: VersionStatus;
  /** True when this upload replaced an existing same-named document. */
  replacedExisting: boolean;
}
