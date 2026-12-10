import { afterAll, describe, expect, it } from 'vitest';
import { EMBEDDING_DIM } from './config.js';
import { initSchema, pool, query } from './db.js';

describe('db + schema', () => {
  afterAll(async () => {
    await pool.end();
  });

  it('initSchema is idempotent (runs twice without error)', async () => {
    await initSchema();
    await initSchema();
  });

  it('can insert and select a user', async () => {
    const email = `test-${Date.now()}@example.com`;
    const inserted = await query<{ id: string; email: string }>(
      'INSERT INTO users (email, password_hash) VALUES ($1, $2) RETURNING id, email',
      [email, 'hash'],
    );
    expect(inserted.rows[0].email).toBe(email);

    const found = await query<{ email: string }>(
      'SELECT email FROM users WHERE id = $1',
      [inserted.rows[0].id],
    );
    expect(found.rows[0].email).toBe(email);

    // cleanup
    await query('DELETE FROM users WHERE id = $1', [inserted.rows[0].id]);
  });

  it('chunks table accepts an EMBEDDING_DIM embedding', async () => {
    // Confirms the pgvector column dimension matches EMBEDDING_DIM.
    const vec = `[${Array(EMBEDDING_DIM).fill(0).join(',')}]`;
    const u = await query<{ id: string }>(
      'INSERT INTO users (email, password_hash) VALUES ($1, $2) RETURNING id',
      [`vec-${Date.now()}@example.com`, 'h'],
    );
    const d = await query<{ id: string }>(
      'INSERT INTO documents (user_id, name) VALUES ($1, $2) RETURNING id',
      [u.rows[0].id, 'doc'],
    );
    const v = await query<{ id: string }>(
      'INSERT INTO document_versions (document_id, user_id, version_no) VALUES ($1, $2, 1) RETURNING id',
      [d.rows[0].id, u.rows[0].id],
    );
    await query(
      'INSERT INTO chunks (version_id, document_id, user_id, page, chunk_index, text, embedding) VALUES ($1,$2,$3,1,0,$4,$5)',
      [v.rows[0].id, d.rows[0].id, u.rows[0].id, 'hello', vec],
    );
    const count = await query<{ n: string }>(
      'SELECT count(*)::text AS n FROM chunks WHERE user_id = $1',
      [u.rows[0].id],
    );
    expect(count.rows[0].n).toBe('1');

    await query('DELETE FROM users WHERE id = $1', [u.rows[0].id]); // cascades
  });
});
