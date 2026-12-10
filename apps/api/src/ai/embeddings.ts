import { config, EMBEDDING_DIM } from '../config.js';
import { withRetry } from './http.js';

const VOYAGE_URL = 'https://api.voyageai.com/v1/embeddings';
const MODEL = config.VOYAGE_MODEL;

type InputType = 'document' | 'query';

/** Embed texts with Voyage. `document` for stored chunks, `query` for questions.
 *  Returns one 1024-dim vector per input, in input order. */
export async function embedTexts(
  texts: string[],
  inputType: InputType,
): Promise<number[][]> {
  if (texts.length === 0) return [];
  if (!config.VOYAGE_API_KEY) {
    throw new Error('VOYAGE_API_KEY is not set');
  }

  const res = await withRetry(() =>
    fetch(VOYAGE_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${config.VOYAGE_API_KEY}`,
      },
      body: JSON.stringify({
        input: texts,
        model: MODEL,
        input_type: inputType,
        output_dimension: EMBEDDING_DIM,
      }),
    }),
  );

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Voyage embeddings failed (${res.status}): ${body}`);
  }

  const json = (await res.json()) as {
    data: { embedding: number[]; index: number }[];
  };
  // Sort by index to guarantee input-order alignment.
  const ordered = [...json.data].sort((a, b) => a.index - b.index);
  const vectors = ordered.map((d) => d.embedding);

  for (const v of vectors) {
    if (v.length !== EMBEDDING_DIM) {
      throw new Error(
        `Embedding dimension mismatch: got ${v.length}, expected ${EMBEDDING_DIM}`,
      );
    }
  }
  return vectors;
}

/** Format a JS number[] as a pgvector literal: "[0.1,0.2,...]". */
export function toVectorLiteral(vec: number[]): string {
  return `[${vec.join(',')}]`;
}
