import { afterAll, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { EMBEDDING_DIM } from '../config.js';

// Mock the AI seam so upload→ingest runs without real API keys.
vi.mock('../ai/llm.js', () => ({
  visionToMarkdown: vi.fn(async () => '# Doc\n\nThe vacation allowance is 20 days.'),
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

const { createApp } = await import('../app.js');
const { makeTestPdf } = await import('../ingest/fixture.js');
const { query, pool } = await import('../db.js');

const app = createApp();

async function signup(email: string): Promise<string[]> {
  const res = await request(app).post('/auth/signup').send({ email, password: 'password123' });
  return res.headers['set-cookie'];
}

async function uploadPdf(cookie: string[], filename: string) {
  const pdf = await makeTestPdf();
  return request(app)
    .post('/documents')
    .set('Cookie', cookie)
    .attach('file', pdf, { filename, contentType: 'application/pdf' });
}

async function waitReady(cookie: string[], id: string): Promise<string> {
  for (let i = 0; i < 50; i++) {
    const res = await request(app).get(`/documents/${id}/status`).set('Cookie', cookie);
    if (res.body.status === 'ready' || res.body.status === 'error') return res.body.status;
    await new Promise((r) => setTimeout(r, 100));
  }
  return 'timeout';
}

describe('documents API', () => {
  const emailA = `docA-${Date.now()}@e.com`;
  const emailB = `docB-${Date.now()}@e.com`;

  afterAll(async () => {
    await query('DELETE FROM users WHERE email IN ($1,$2)', [emailA, emailB]);
    await pool.end();
  });

  it('rejects non-PDF uploads', async () => {
    const cookie = await signup(`docC-${Date.now()}@e.com`);
    const res = await request(app)
      .post('/documents')
      .set('Cookie', cookie)
      .attach('file', Buffer.from('hello'), { filename: 'a.txt', contentType: 'text/plain' });
    expect(res.status).toBe(400);
  });

  it('isolation: user B cannot see or delete user A\'s document', async () => {
    const cookieA = await signup(emailA);
    const cookieB = await signup(emailB);

    const up = await uploadPdf(cookieA, 'private.pdf');
    expect(up.status).toBe(202);
    const docId = up.body.documentId;

    // B sees nothing in their list
    const listB = await request(app).get('/documents').set('Cookie', cookieB);
    expect(listB.body.documents).toHaveLength(0);

    // B cannot read A's status or delete A's doc
    const statusB = await request(app).get(`/documents/${docId}/status`).set('Cookie', cookieB);
    expect(statusB.status).toBe(404);
    const delB = await request(app).delete(`/documents/${docId}`).set('Cookie', cookieB);
    expect(delB.status).toBe(404);

    // A still has it
    const listA = await request(app).get('/documents').set('Cookie', cookieA);
    expect(listA.body.documents).toHaveLength(1);
  });

  it('versioning: same filename creates version 2 under the same document', async () => {
    const cookie = await signup(`docV-${Date.now()}@e.com`);
    const up1 = await uploadPdf(cookie, 'report.pdf');
    expect(up1.body.replacedExisting).toBe(false);
    await waitReady(cookie, up1.body.documentId);

    const up2 = await uploadPdf(cookie, 'report.pdf');
    expect(up2.body.replacedExisting).toBe(true);
    expect(up2.body.documentId).toBe(up1.body.documentId); // same logical doc
    const status = await waitReady(cookie, up2.body.documentId);
    expect(status).toBe('ready');

    const list = await request(app).get('/documents').set('Cookie', cookie);
    expect(list.body.documents).toHaveLength(1); // one logical document
    expect(list.body.documents[0].versionNo).toBe(2);
  });

  it('delete: removes the document and all its chunks', async () => {
    const cookie = await signup(`docD-${Date.now()}@e.com`);
    const up = await uploadPdf(cookie, 'todelete.pdf');
    const ready = await waitReady(cookie, up.body.documentId);
    expect(ready).toBe('ready');

    const before = await query<{ n: string }>(
      'SELECT count(*)::text AS n FROM chunks WHERE document_id = $1',
      [up.body.documentId],
    );
    expect(Number(before.rows[0].n)).toBeGreaterThan(0);

    const del = await request(app).delete(`/documents/${up.body.documentId}`).set('Cookie', cookie);
    expect(del.status).toBe(200);

    const after = await query<{ n: string }>(
      'SELECT count(*)::text AS n FROM chunks WHERE document_id = $1',
      [up.body.documentId],
    );
    expect(after.rows[0].n).toBe('0'); // gone means gone
  });
});
