import type { DocumentDTO, VersionStatus } from '@pdf-ai/shared';
import { query, withTransaction } from '../db.js';

interface DocRow {
  id: string;
  name: string;
  created_at: string;
  version_no: number;
  status: VersionStatus;
  page_count: number | null;
  error: string | null;
}

function toDTO(r: DocRow): DocumentDTO {
  return {
    id: r.id,
    name: r.name,
    versionNo: r.version_no,
    status: r.status,
    pageCount: r.page_count,
    error: r.error,
    createdAt: r.created_at,
  };
}

// Latest version per document (what the user most recently uploaded).
const LATEST_VERSION_JOIN = `
  JOIN LATERAL (
    SELECT version_no, status, page_count, error
    FROM document_versions
    WHERE document_id = d.id
    ORDER BY version_no DESC
    LIMIT 1
  ) v ON true`;

/** All of a user's documents, newest first. Scoped by user_id. */
export async function listDocuments(userId: string): Promise<DocumentDTO[]> {
  const res = await query<DocRow>(
    `SELECT d.id, d.name, d.created_at, v.version_no, v.status, v.page_count, v.error
     FROM documents d ${LATEST_VERSION_JOIN}
     WHERE d.user_id = $1
     ORDER BY d.created_at DESC`,
    [userId],
  );
  return res.rows.map(toDTO);
}

/** Status of a single document (latest version). Null if not found/owned. */
export async function getDocumentStatus(
  userId: string,
  documentId: string,
): Promise<DocumentDTO | null> {
  const res = await query<DocRow>(
    `SELECT d.id, d.name, d.created_at, v.version_no, v.status, v.page_count, v.error
     FROM documents d ${LATEST_VERSION_JOIN}
     WHERE d.id = $1 AND d.user_id = $2`,
    [documentId, userId],
  );
  return res.rows[0] ? toDTO(res.rows[0]) : null;
}

export interface CreateUploadResult {
  documentId: string;
  versionId: string;
  versionNo: number;
  replacedExisting: boolean;
}

/** Create a new version for `name`, reusing the document if it already exists
 *  for this user (same-name upload = new version). Status starts 'processing'. */
export async function createUpload(
  userId: string,
  name: string,
): Promise<CreateUploadResult> {
  return withTransaction(async (client) => {
    const existing = await client.query<{ id: string }>(
      'SELECT id FROM documents WHERE user_id = $1 AND name = $2',
      [userId, name],
    );

    let documentId: string;
    let versionNo: number;
    let replacedExisting: boolean;

    if (existing.rows[0]) {
      documentId = existing.rows[0].id;
      replacedExisting = true;
      const maxv = await client.query<{ max: number | null }>(
        'SELECT max(version_no) AS max FROM document_versions WHERE document_id = $1',
        [documentId],
      );
      versionNo = (maxv.rows[0].max ?? 0) + 1;
    } else {
      const doc = await client.query<{ id: string }>(
        'INSERT INTO documents (user_id, name) VALUES ($1, $2) RETURNING id',
        [userId, name],
      );
      documentId = doc.rows[0].id;
      replacedExisting = false;
      versionNo = 1;
    }

    const version = await client.query<{ id: string }>(
      `INSERT INTO document_versions (document_id, user_id, version_no, status)
       VALUES ($1, $2, $3, 'processing') RETURNING id`,
      [documentId, userId, versionNo],
    );

    return { documentId, versionId: version.rows[0].id, versionNo, replacedExisting };
  });
}

/** Hard-delete a document and everything under it. Returns true if it existed
 *  and was owned by the user. Cascades remove versions, chunks, embeddings. */
export async function deleteDocument(
  userId: string,
  documentId: string,
): Promise<boolean> {
  const res = await query(
    'DELETE FROM documents WHERE id = $1 AND user_id = $2',
    [documentId, userId],
  );
  return (res.rowCount ?? 0) > 0;
}
