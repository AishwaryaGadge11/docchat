import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { config, EMBEDDING_DIM } from './config.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

export const pool = new pg.Pool({
  connectionString: config.DATABASE_URL,
  // Managed Postgres (Render) requires SSL; local Postgres cannot do it.
  ssl: config.DATABASE_SSL ? { rejectUnauthorized: false } : undefined,
});

/** Thin typed query helper. All callers pass parameterised SQL. */
export async function query<T extends pg.QueryResultRow = pg.QueryResultRow>(
  sql: string,
  params: unknown[] = [],
): Promise<pg.QueryResult<T>> {
  return pool.query<T>(sql, params as any[]);
}

/** Wait until the database accepts connections (handles boot/cold-start lag). */
export async function waitForDb(
  { retries = 15, delayMs = 2000 } = {},
): Promise<void> {
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      await pool.query('SELECT 1');
      return;
    } catch (err) {
      if (attempt === retries) throw err;
      // eslint-disable-next-line no-console
      console.log(`Waiting for database (attempt ${attempt}/${retries})…`);
      await new Promise((r) => setTimeout(r, delayMs));
    }
  }
}

/** Drop the chunks table if its embedding dimension no longer matches
 *  EMBEDDING_DIM (e.g. after switching embedding provider). Chunks are
 *  re-derived from uploads, so this is safe. */
async function migrateEmbeddingDim(): Promise<void> {
  const res = await pool.query<{ type: string }>(
    `SELECT format_type(atttypid, atttypmod) AS type
     FROM pg_attribute
     WHERE attrelid = 'chunks'::regclass AND attname = 'embedding'`,
  );
  const current = res.rows[0]?.type; // e.g. "vector(1024)"
  if (!current) return; // table doesn't exist yet
  const match = current.match(/\((\d+)\)/);
  const currentDim = match ? Number(match[1]) : null;
  if (currentDim !== null && currentDim !== EMBEDDING_DIM) {
    // eslint-disable-next-line no-console
    console.log(
      `Embedding dimension changed (${currentDim} → ${EMBEDDING_DIM}); rebuilding chunks table.`,
    );
    await pool.query('DROP TABLE IF EXISTS chunks CASCADE');
  }
}

/** Apply the schema. Idempotent — safe to run on every boot. */
export async function initSchema(): Promise<void> {
  const schemaPath = join(__dirname, '..', 'schema.sql');
  const sql = readFileSync(schemaPath, 'utf8').replace(
    /__EMBDIM__/g,
    String(EMBEDDING_DIM),
  );
  // 'chunks'::regclass throws if the table is absent, so guard it.
  try {
    await migrateEmbeddingDim();
  } catch {
    /* chunks table not created yet — nothing to migrate */
  }
  await pool.query(sql);
}

/** Run fn inside a transaction, rolling back on error. */
export async function withTransaction<T>(
  fn: (client: pg.PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}
