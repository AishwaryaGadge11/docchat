import { afterAll, describe, expect, it, vi } from 'vitest';
import { EMBEDDING_DIM } from '../config.js';

const chatMock = vi.fn();
vi.mock('../ai/llm.js', () => ({
  chat: (...args: unknown[]) => chatMock(...args),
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

const { answer } = await import('./answer.js');
const { retrieve } = await import('./retrieve.js');
const { query, pool } = await import('../db.js');
const { toVectorLiteral } = await import('../ai/embeddings.js');

const vecLiteral = toVectorLiteral(Array(EMBEDDING_DIM).fill(0.1));

function chunk(distance: number, text = 'The vacation allowance is 20 days.') {
  return {
    documentId: '00000000-0000-0000-0000-000000000001',
    documentName: 'handbook.pdf',
    page: 3,
    text,
    distance,
  };
}

describe('answer() grounding', () => {
  it('refuses (no LLM call) when there are no chunks', async () => {
    const res = await answer('anything', { chunks: [], bestDistance: Infinity });
    expect(res.refused).toBe(true);
    expect(res.citations).toHaveLength(0);
    expect(chatMock).not.toHaveBeenCalled();
  });

  it('refuses (no LLM call) when best match is below the relevance floor', async () => {
    const res = await answer('anything', {
      chunks: [chunk(1.2)],
      bestDistance: 1.2,
    });
    expect(res.refused).toBe(true);
    expect(chatMock).not.toHaveBeenCalled();
  });

  it('answers with citations when the model cites a source', async () => {
    chatMock.mockResolvedValueOnce('The vacation allowance is 20 days [1].');
    const res = await answer('How many vacation days?', {
      chunks: [chunk(0.2)],
      bestDistance: 0.2,
    });
    expect(res.refused).toBe(false);
    expect(res.citations).toHaveLength(1);
    expect(res.citations[0].page).toBe(3);
    expect(res.citations[0].documentName).toBe('handbook.pdf');
  });

  it('extracts citations from CJK-style 【n】 markers and normalizes them', async () => {
    // Regression: gpt-oss cites with 【1】 / 【2†L1-L2】, not ASCII [1].
    chatMock.mockResolvedValueOnce('The deadline is 48 hours 【1†L1-L2】.');
    const res = await answer('deadline?', { chunks: [chunk(0.3)], bestDistance: 0.3 });
    expect(res.refused).toBe(false);
    expect(res.citations).toHaveLength(1);
    expect(res.citations[0].page).toBe(3);
    expect(res.answer).toContain('[1]'); // normalized for display
    expect(res.answer).not.toContain('【');
  });

  it('refuses when the model returns INSUFFICIENT_CONTEXT', async () => {
    chatMock.mockResolvedValueOnce('INSUFFICIENT_CONTEXT');
    const res = await answer('unrelated', { chunks: [chunk(0.3)], bestDistance: 0.3 });
    expect(res.refused).toBe(true);
    expect(res.citations).toHaveLength(0);
  });
});

describe('retrieve() scoping', () => {
  const marker = `chat-${Date.now()}`;
  afterAll(async () => {
    await query(`DELETE FROM users WHERE email LIKE '${marker}%'`);
    await pool.end();
  });

  async function seedUserWithTwoVersions() {
    const u = await query<{ id: string }>(
      'INSERT INTO users (email, password_hash) VALUES ($1,$2) RETURNING id',
      [`${marker}-${Math.round(performance.now())}@e.com`, 'h'],
    );
    const userId = u.rows[0].id;
    const d = await query<{ id: string }>(
      'INSERT INTO documents (user_id, name) VALUES ($1,$2) RETURNING id',
      [userId, 'policy.pdf'],
    );
    const docId = d.rows[0].id;
    const v1 = await query<{ id: string }>(
      "INSERT INTO document_versions (document_id, user_id, version_no, status) VALUES ($1,$2,1,'ready') RETURNING id",
      [docId, userId],
    );
    const v2 = await query<{ id: string }>(
      "INSERT INTO document_versions (document_id, user_id, version_no, status) VALUES ($1,$2,2,'ready') RETURNING id",
      [docId, userId],
    );
    // v1 says OLD, v2 says NEW; current = v2
    await query(
      'INSERT INTO chunks (version_id, document_id, user_id, page, chunk_index, text, embedding) VALUES ($1,$2,$3,1,0,$4,$5)',
      [v1.rows[0].id, docId, userId, 'The fee is 10 dollars (OLD).', vecLiteral],
    );
    await query(
      'INSERT INTO chunks (version_id, document_id, user_id, page, chunk_index, text, embedding) VALUES ($1,$2,$3,1,0,$4,$5)',
      [v2.rows[0].id, docId, userId, 'The fee is 20 dollars (NEW).', vecLiteral],
    );
    await query('UPDATE documents SET current_version_id = $1 WHERE id = $2', [
      v2.rows[0].id,
      docId,
    ]);
    return userId;
  }

  it('returns only current-version chunks (old version never surfaces)', async () => {
    const userId = await seedUserWithTwoVersions();
    const { chunks } = await retrieve(userId, 'what is the fee?');
    expect(chunks.length).toBe(1);
    expect(chunks[0].text).toContain('NEW');
    expect(chunks[0].text).not.toContain('OLD');
  });

  it('isolation: another user retrieves none of it', async () => {
    const userId = await seedUserWithTwoVersions();
    const other = await query<{ id: string }>(
      'INSERT INTO users (email, password_hash) VALUES ($1,$2) RETURNING id',
      [`${marker}-other-${Math.round(performance.now())}@e.com`, 'h'],
    );
    const { chunks } = await retrieve(other.rows[0].id, 'what is the fee?');
    expect(chunks).toHaveLength(0);
    // sanity: the owner still gets results
    const owner = await retrieve(userId, 'what is the fee?');
    expect(owner.chunks.length).toBe(1);
  });
});
