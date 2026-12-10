import 'dotenv/config';
import { z } from 'zod';

// Validate environment once at startup. In production every secret is required;
// in dev/test we fall back to local defaults so the app boots with zero config.
const isProd = process.env.NODE_ENV === 'production';

const schema = z.object({
  DATABASE_URL: z
    .string()
    .default('postgres://postgres:postgres@localhost:5432/pdfai'),
  JWT_SECRET: isProd
    ? z.string().min(16, 'JWT_SECRET must be set in production')
    : z.string().default('dev-insecure-secret-change-me'),
  GROQ_API_KEY: z.string().default(''),
  VOYAGE_API_KEY: z.string().default(''),
  // Models are configurable because Groq account catalogs differ. Defaults are
  // the broadly-available ones; override per account if needed.
  GROQ_CHAT_MODEL: z.string().default('openai/gpt-oss-120b'),
  GROQ_VISION_MODEL: z
    .string()
    .default('meta-llama/llama-4-scout-17b-16e-instruct'),
  // Embeddings: 'local' runs a model in-process (free, no API, no rate limits);
  // 'voyage' uses the Voyage API (set EMBEDDING_DIM=1024 and VOYAGE_API_KEY).
  EMBEDDING_PROVIDER: z.enum(['local', 'voyage']).default('local'),
  VOYAGE_MODEL: z.string().default('voyage-3.5-lite'),
  // Max cosine distance for a chunk to count as relevant (pre-LLM refusal gate).
  // Distance scales differ by embedding model, so this is provider-tuned.
  // Blank = use the per-provider default.
  RELEVANCE_MAX_DISTANCE: z.string().default(''),
  WEB_ORIGIN: z.string().default('http://localhost:3000'),
  PORT: z.coerce.number().default(4000),
  NODE_ENV: z.string().default('development'),
  // Managed Postgres (e.g. Render) requires SSL; local Postgres cannot do it.
  DATABASE_SSL: z
    .string()
    .default('false')
    .transform((v) => v === 'true'),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  // eslint-disable-next-line no-console
  console.error('Invalid environment:', parsed.error.flatten().fieldErrors);
  throw new Error('Environment validation failed');
}

export const config = {
  ...parsed.data,
  isProd,
};

/** Embedding dimension. Must match the pgvector column (auto-migrated on boot).
 *  384 = all-MiniLM-L6-v2 (local default). Set to 1024 for voyage-3.5-lite. */
export const EMBEDDING_DIM = config.EMBEDDING_PROVIDER === 'voyage' ? 1024 : 384;

/** Relevance gate threshold, tuned per embedding model (local distances run
 *  higher than Voyage's). Overridable via RELEVANCE_MAX_DISTANCE. */
export const RELEVANCE_MAX_DISTANCE = config.RELEVANCE_MAX_DISTANCE
  ? Number(config.RELEVANCE_MAX_DISTANCE)
  : config.EMBEDDING_PROVIDER === 'voyage'
    ? 0.78
    : 0.95;
