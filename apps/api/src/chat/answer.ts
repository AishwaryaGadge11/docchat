import type { ChatResponse, Citation } from '@pdf-ai/shared';
import { chat } from '../ai/llm.js';
import type { RetrievalResult, RetrievedChunk } from './retrieve.js';

// Relevance gate: if the best match is worse (larger cosine distance) than this,
// we refuse rather than feed weak context to the model. Tunable; see README.
const RELEVANCE_MAX_DISTANCE = 0.75;

const REFUSAL_TEXT =
  "I couldn't find anything about that in your documents.";
const INSUFFICIENT = 'INSUFFICIENT_CONTEXT';

const SYSTEM_PROMPT = `You are a careful assistant that answers questions strictly from the provided document sources.

Rules:
- Use ONLY the information in the sources below. Do not use outside knowledge.
- A wrong answer is worse than no answer. If the sources do not clearly contain the answer, reply with exactly: ${INSUFFICIENT}
- When you do answer, cite the sources you used inline with their numbers, like [1] or [2].
- Be concise and factual. Quote figures and terms exactly as written.`;

function buildContext(chunks: RetrievedChunk[]): string {
  return chunks
    .map(
      (c, i) =>
        `[${i + 1}] (${c.documentName}, page ${c.page})\n${c.text}`,
    )
    .join('\n\n---\n\n');
}

function snippet(text: string): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length > 240 ? `${clean.slice(0, 240)}…` : clean;
}

// Models cite sources with varied bracket styles: ASCII [1], CJK 【1】,
// sometimes with suffixes like 【2†L1-L2】. Match a source number after any
// opening bracket we've seen in practice.
const CITE_MARKER = /[[【](\d+)/g;

/** Rewrite every citation marker to a clean ASCII [n] for consistent display. */
export function normalizeMarkers(text: string): string {
  return text.replace(/【(\d+)(?:†[^】]*)?】/g, '[$1]');
}

/** Collect citations for the markers the model actually used, deduped by
 *  (document, page). */
function citationsFromAnswer(
  answer: string,
  chunks: RetrievedChunk[],
): Citation[] {
  const used = new Set<number>();
  for (const m of answer.matchAll(CITE_MARKER)) {
    const n = Number(m[1]);
    if (n >= 1 && n <= chunks.length) used.add(n);
  }
  const seen = new Set<string>();
  const citations: Citation[] = [];
  for (const n of [...used].sort((a, b) => a - b)) {
    const c = chunks[n - 1];
    const key = `${c.documentId}:${c.page}`;
    if (seen.has(key)) continue;
    seen.add(key);
    citations.push({
      documentId: c.documentId,
      documentName: c.documentName,
      page: c.page,
      snippet: snippet(c.text),
    });
  }
  return citations;
}

/** Turn retrieval into a grounded, cited answer — or an honest refusal. */
export async function answer(
  question: string,
  retrieval: RetrievalResult,
): Promise<ChatResponse> {
  // Pre-LLM gate: nothing relevant enough → refuse without calling the model.
  if (
    retrieval.chunks.length === 0 ||
    retrieval.bestDistance > RELEVANCE_MAX_DISTANCE
  ) {
    return { answer: REFUSAL_TEXT, citations: [], refused: true };
  }

  const context = buildContext(retrieval.chunks);
  const raw = await chat([
    { role: 'system', content: SYSTEM_PROMPT },
    {
      role: 'user',
      content: `Sources:\n\n${context}\n\n---\n\nQuestion: ${question}`,
    },
  ]);

  const text = raw.trim();
  // Post-LLM gate: the model itself judged the context insufficient.
  if (text.includes(INSUFFICIENT)) {
    return { answer: REFUSAL_TEXT, citations: [], refused: true };
  }

  const citations = citationsFromAnswer(text, retrieval.chunks);
  return { answer: normalizeMarkers(text), citations, refused: false };
}
