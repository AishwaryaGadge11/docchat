// Manual end-to-end check against LIVE Groq + Voyage. Not part of the test suite.
// Run from apps/api:  npx tsx scripts/e2e.ts <path-to-pdf>
import { readFileSync } from 'node:fs';
import { pool, query, waitForDb, initSchema } from '../src/db.js';
import { ingestVersion } from '../src/ingest/pipeline.js';
import { retrieve } from '../src/chat/retrieve.js';
import { answer } from '../src/chat/answer.js';

const pdfPath = process.argv[2];
if (!pdfPath) throw new Error('usage: tsx scripts/e2e.ts <pdf>');

function log(label: string, value: unknown) {
  console.log(`\n=== ${label} ===`);
  console.log(value);
}

async function main() {
  await waitForDb();
  await initSchema();

  const email = `e2e-${Date.now()}@example.com`;
  const u = await query<{ id: string }>(
    'INSERT INTO users (email, password_hash) VALUES ($1,$2) RETURNING id',
    [email, 'x'],
  );
  const userId = u.rows[0].id;
  const d = await query<{ id: string }>(
    'INSERT INTO documents (user_id, name) VALUES ($1,$2) RETURNING id',
    [userId, 'brief.pdf'],
  );
  const v = await query<{ id: string }>(
    'INSERT INTO document_versions (document_id, user_id, version_no) VALUES ($1,$2,1) RETURNING id',
    [d.rows[0].id, userId],
  );

  const pdf = readFileSync(pdfPath);
  console.log(`Ingesting ${pdfPath} (${pdf.length} bytes)…`);
  const t0 = Date.now();
  await ingestVersion(v.rows[0].id, pdf);
  console.log(`Ingested in ${((Date.now() - t0) / 1000).toFixed(1)}s`);

  const ver = await query<{ status: string; page_count: number }>(
    'SELECT status, page_count FROM document_versions WHERE id=$1',
    [v.rows[0].id],
  );
  const chunkCount = await query<{ n: string }>(
    'SELECT count(*)::text n FROM chunks WHERE version_id=$1',
    [v.rows[0].id],
  );
  log('ingestion result', { ...ver.rows[0], chunks: chunkCount.rows[0].n });

  // Grounded question (answerable from the brief).
  for (const q of [
    'What is the deadline for this take-home?',
    'What stack is required for the frontend and backend?',
  ]) {
    const r = await retrieve(userId, q);
    const a = await answer(q, r);
    log(`Q: ${q}`, {
      refused: a.refused,
      answer: a.answer,
      citations: a.citations.map((c) => `${c.documentName} p.${c.page}`),
      bestDistance: r.bestDistance.toFixed(3),
    });
  }

  // Unsupported question → should refuse.
  const badQ = 'What is the current stock price of Apple?';
  const rBad = await retrieve(userId, badQ);
  const aBad = await answer(badQ, rBad);
  log(`Q (should refuse): ${badQ}`, {
    refused: aBad.refused,
    answer: aBad.answer,
    bestDistance: rBad.bestDistance === Infinity ? 'inf' : rBad.bestDistance.toFixed(3),
  });

  // Cleanup
  await query('DELETE FROM users WHERE id=$1', [userId]);
  await pool.end();
  console.log('\nDone.');
}

main().catch(async (err) => {
  console.error('E2E failed:', err);
  await pool.end();
  process.exit(1);
});
