import { embedTexts, toVectorLiteral } from '../ai/embeddings.js';
import { query } from '../db.js';

const TOP_K = 10;

export interface RetrievedChunk {
  documentId: string;
  documentName: string;
  page: number;
  text: string;
  distance: number; // cosine distance: 0 = identical, 2 = opposite
}

export interface RetrievalResult {
  chunks: RetrievedChunk[];
  /** Lowest distance among results (best match). Infinity if no results. */
  bestDistance: number;
}

/** Retrieve the most relevant chunks for a question, scoped to the user and
 *  to CURRENT document versions only (old versions can never surface). */
export async function retrieve(
  userId: string,
  question: string,
  documentId?: string,
): Promise<RetrievalResult> {
  const [queryVec] = await embedTexts([question], 'query');
  const literal = toVectorLiteral(queryVec);

  const params: unknown[] = [userId, literal];
  let docFilter = '';
  if (documentId) {
    params.push(documentId);
    docFilter = `AND c.document_id = $${params.length}`;
  }

  const res = await query<{
    document_id: string;
    document_name: string;
    page: number;
    text: string;
    distance: number;
  }>(
    `SELECT c.document_id, d.name AS document_name, c.page, c.text,
            (c.embedding <=> $2::vector) AS distance
     FROM chunks c
     JOIN documents d ON d.id = c.document_id
     WHERE c.user_id = $1
       AND c.version_id = d.current_version_id
       ${docFilter}
     ORDER BY c.embedding <=> $2::vector
     LIMIT ${TOP_K}`,
    params,
  );

  const chunks: RetrievedChunk[] = res.rows.map((r) => ({
    documentId: r.document_id,
    documentName: r.document_name,
    page: r.page,
    text: r.text,
    distance: Number(r.distance),
  }));

  return {
    chunks,
    bestDistance: chunks.length > 0 ? chunks[0].distance : Infinity,
  };
}
