import { afterAll, describe, expect, it, vi } from 'vitest';
import { EMBEDDING_DIM } from '../config.js';

// Mock the AI seam so the pipeline runs without real API keys.
const visionMock = vi.fn();
vi.mock('../ai/llm.js', () => ({
  visionToMarkdown: (...args: unknown[]) => visionMock(...args),
}));
vi.mock('../ai/embeddings.js', async (importActual) => {
  const actual = await importActual<typeof import('../ai/embeddings.js')>();
  return {
    ...actual,
    embedTexts: vi.fn(async (texts: string[]) =>
      texts.map(() => Array(EMBEDDING_DIM).fill(0.1)),
    ),
  };
});

const { ingestVersion } = await import('./pipeline.js');
const { makeTestPdf } = await import('./fixture.js');
const { query, pool } = await import('../db.js');

async function seedVersion() {
  const u = await query<{ id: string }>(
    'INSERT INTO users (email, password_hash) VALUES ($1,$2) RETURNING id',
    [`ingest-${Date.now()}-${Math.round(performance.now())}@e.com`, 'h'],
  );
  const d = await query<{ id: string }>(
    'INSERT INTO documents (user_id, name) VALUES ($1,$2) RETURNING id',
    [u.rows[0].id, 'handbook.pdf'],
  );
  const v = await query<{ id: string }>(
    'INSERT INTO document_versions (document_id, user_id, version_no) VALUES ($1,$2,1) RETURNING id',
    [d.rows[0].id, u.rows[0].id],
  );
  return { userId: u.rows[0].id, documentId: d.rows[0].id, versionId: v.rows[0].id };
}

describe('ingestVersion', () => {
  afterAll(async () => {
    await query("DELETE FROM users WHERE email LIKE 'ingest-%@e.com'");
    await pool.end();
  });

  it('transitions processing → ready, writes chunks, sets current version', async () => {
    visionMock.mockResolvedValue('# Heading\n\nThe vacation allowance is 20 days.');
    const { documentId, versionId } = await seedVersion();
    const pdf = await makeTestPdf();

    await ingestVersion(versionId, pdf);

    const ver = await query<{ status: string; page_count: number }>(
      'SELECT status, page_count FROM document_versions WHERE id = $1',
      [versionId],
    );
    expect(ver.rows[0].status).toBe('ready');
    expect(ver.rows[0].page_count).toBe(2);

    const chunks = await query<{ n: string }>(
      'SELECT count(*)::text AS n FROM chunks WHERE version_id = $1',
      [versionId],
    );
    expect(Number(chunks.rows[0].n)).toBeGreaterThan(0);

    const doc = await query<{ current_version_id: string }>(
      'SELECT current_version_id FROM documents WHERE id = $1',
      [documentId],
    );
    expect(doc.rows[0].current_version_id).toBe(versionId);
  });

  it('falls back to text extraction when vision fails, still succeeds', async () => {
    visionMock.mockRejectedValue(new Error('vision down'));
    const { versionId } = await seedVersion();
    const pdf = await makeTestPdf();

    await ingestVersion(versionId, pdf);

    const ver = await query<{ status: string }>(
      'SELECT status FROM document_versions WHERE id = $1',
      [versionId],
    );
    expect(ver.rows[0].status).toBe('ready');
    const chunks = await query<{ n: string }>(
      'SELECT count(*)::text AS n FROM chunks WHERE version_id = $1',
      [versionId],
    );
    expect(Number(chunks.rows[0].n)).toBeGreaterThan(0);
  });

  it('marks the version as error when extraction yields nothing', async () => {
    visionMock.mockResolvedValue(''); // empty markdown, and text fallback also empty for a blank doc
    const { versionId } = await seedVersion();
    // a 1-byte buffer is not a valid PDF → renderPages/extract throw → error status
    await expect(ingestVersion(versionId, Buffer.from('not a pdf'))).rejects.toThrow();
    const ver = await query<{ status: string; error: string }>(
      'SELECT status, error FROM document_versions WHERE id = $1',
      [versionId],
    );
    expect(ver.rows[0].status).toBe('error');
    expect(ver.rows[0].error).toBeTruthy();
  });
});
