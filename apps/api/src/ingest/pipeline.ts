import { embedTexts, toVectorLiteral } from '../ai/embeddings.js';
import { visionToMarkdown } from '../ai/llm.js';
import { query, withTransaction } from '../db.js';
import { chunkMarkdown, type PageMarkdown } from './chunk.js';
import { extractTextPerPage, renderPages } from './pdf.js';

const VISION_CONCURRENCY = 3;

/** Run async mapper over items with a bounded concurrency limit. */
async function mapLimit<T, R>(
  items: T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let cursor = 0;
  async function worker() {
    while (cursor < items.length) {
      const i = cursor++;
      results[i] = await fn(items[i], i);
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, () => worker()),
  );
  return results;
}

/** Extract page markdown: vision first, falling back to plain text per page
 *  so a single failing page never aborts the whole ingest. */
async function extractPages(pdf: Buffer): Promise<PageMarkdown[]> {
  const [images, textFallback] = await Promise.all([
    renderPages(pdf),
    extractTextPerPage(pdf),
  ]);

  const markdowns = await mapLimit(images, VISION_CONCURRENCY, async (png, i) => {
    try {
      const md = await visionToMarkdown(png);
      if (md.trim()) return md;
      return textFallback[i] ?? '';
    } catch {
      return textFallback[i] ?? '';
    }
  });

  return markdowns.map((markdown, i) => ({ page: i + 1, markdown }));
}

/** Ingest one document version: render → extract → chunk → embed → store.
 *  Updates the version's status throughout. The PDF buffer is passed in
 *  (raw bytes are not persisted). */
export async function ingestVersion(versionId: string, pdf: Buffer): Promise<void> {
  // Look up ownership context for the chunks.
  const v = await query<{ document_id: string; user_id: string }>(
    'SELECT document_id, user_id FROM document_versions WHERE id = $1',
    [versionId],
  );
  if (v.rowCount === 0) throw new Error(`version ${versionId} not found`);
  const { document_id, user_id } = v.rows[0];

  try {
    const pages = await extractPages(pdf);
    const chunks = chunkMarkdown(pages);

    if (chunks.length === 0) {
      throw new Error('No extractable text found in document');
    }

    const vectors = await embedTexts(
      chunks.map((c) => c.text),
      'document',
    );

    await withTransaction(async (client) => {
      for (let i = 0; i < chunks.length; i++) {
        const c = chunks[i];
        await client.query(
          `INSERT INTO chunks (version_id, document_id, user_id, page, chunk_index, text, embedding)
           VALUES ($1,$2,$3,$4,$5,$6,$7)`,
          [
            versionId,
            document_id,
            user_id,
            c.page,
            c.chunkIndex,
            c.text,
            toVectorLiteral(vectors[i]),
          ],
        );
      }
      await client.query(
        `UPDATE document_versions SET status = 'ready', page_count = $2, error = NULL WHERE id = $1`,
        [versionId, pages.length],
      );
      // Promote this version to current now that it is fully ingested.
      await client.query(
        'UPDATE documents SET current_version_id = $2 WHERE id = $1',
        [document_id, versionId],
      );
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await query(
      `UPDATE document_versions SET status = 'error', error = $2 WHERE id = $1`,
      [versionId, message.slice(0, 1000)],
    );
    throw err;
  }
}
