import { config } from '../config.js';
import { withRetry } from './http.js';

const GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions';
const CHAT_MODEL = 'llama-3.3-70b-versatile';
const VISION_MODEL = 'meta-llama/llama-4-scout-17b-16e-instruct';

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

async function groqChat(body: Record<string, unknown>): Promise<string> {
  if (!config.GROQ_API_KEY) {
    throw new Error('GROQ_API_KEY is not set');
  }
  const res = await withRetry(() =>
    fetch(GROQ_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${config.GROQ_API_KEY}`,
      },
      body: JSON.stringify(body),
    }),
  );
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Groq request failed (${res.status}): ${text}`);
  }
  const json = (await res.json()) as {
    choices: { message: { content: string } }[];
  };
  return json.choices[0]?.message?.content ?? '';
}

/** Chat completion for grounded answering. Low temperature for faithfulness. */
export async function chat(
  messages: ChatMessage[],
  opts: { temperature?: number; maxTokens?: number } = {},
): Promise<string> {
  return groqChat({
    model: CHAT_MODEL,
    messages,
    temperature: opts.temperature ?? 0.1,
    max_tokens: opts.maxTokens ?? 1024,
  });
}

/** Convert a rendered PDF page image to faithful markdown (tables preserved). */
export async function visionToMarkdown(pngBuffer: Buffer): Promise<string> {
  const dataUrl = `data:image/png;base64,${pngBuffer.toString('base64')}`;
  return groqChat({
    model: VISION_MODEL,
    temperature: 0,
    max_tokens: 4096,
    messages: [
      {
        role: 'user',
        content: [
          {
            type: 'text',
            text:
              'Transcribe this document page into clean GitHub-flavored Markdown. ' +
              'Reproduce tables as Markdown tables, preserving every row and column. ' +
              'Keep headings and lists. Transcribe ONLY what is visible — never invent, ' +
              'summarize, or add content. If the page is blank, return an empty string.',
          },
          { type: 'image_url', image_url: { url: dataUrl } },
        ],
      },
    ],
  });
}
