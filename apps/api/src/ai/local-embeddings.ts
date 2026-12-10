import { pipeline, env } from '@xenova/transformers';

// Cache models under node_modules so repeated runs don't re-download.
env.allowLocalModels = false;

const MODEL = 'Xenova/all-MiniLM-L6-v2'; // 384-dim, ~90MB, CPU-friendly

type Extractor = (
  texts: string | string[],
  opts: { pooling: 'mean'; normalize: boolean },
) => Promise<{ tolist: () => number[][] }>;

let extractorPromise: Promise<Extractor> | null = null;

function getExtractor(): Promise<Extractor> {
  if (!extractorPromise) {
    // Loaded once, lazily, on first use.
    extractorPromise = pipeline('feature-extraction', MODEL) as unknown as Promise<Extractor>;
  }
  return extractorPromise;
}

/** Embed texts locally (no network, no rate limits). Returns 384-dim vectors. */
export async function embedTextsLocal(texts: string[]): Promise<number[][]> {
  if (texts.length === 0) return [];
  const extractor = await getExtractor();
  const output = await extractor(texts, { pooling: 'mean', normalize: true });
  return output.tolist();
}
