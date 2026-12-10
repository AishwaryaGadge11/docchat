import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { config, EMBEDDING_DIM } from '../config.js';
import { embedTexts, toVectorLiteral } from './embeddings.js';
import { chat, visionToMarkdown } from './llm.js';

beforeAll(() => {
  config.VOYAGE_API_KEY = 'test-voyage-key';
  config.GROQ_API_KEY = 'test-groq-key';
  // These tests exercise the Voyage HTTP path specifically.
  config.EMBEDDING_PROVIDER = 'voyage';
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function mockFetchOnce(json: unknown, status = 200) {
  return vi.fn().mockResolvedValue({
    ok: status >= 200 && status < 300,
    status,
    json: async () => json,
    text: async () => JSON.stringify(json),
  } as Response);
}

describe('embeddings (Voyage)', () => {
  it('returns one 1024-dim vector per input, in order', async () => {
    const fakeVec = (seed: number) => Array(EMBEDDING_DIM).fill(seed);
    vi.stubGlobal(
      'fetch',
      mockFetchOnce({
        data: [
          { embedding: fakeVec(2), index: 1 },
          { embedding: fakeVec(1), index: 0 },
        ],
      }),
    );
    const vecs = await embedTexts(['a', 'b'], 'document');
    expect(vecs).toHaveLength(2);
    expect(vecs[0][0]).toBe(1); // reordered by index
    expect(vecs[1][0]).toBe(2);
    expect(vecs[0]).toHaveLength(EMBEDDING_DIM);
  });

  it('rejects a wrong-dimension embedding', async () => {
    vi.stubGlobal(
      'fetch',
      mockFetchOnce({ data: [{ embedding: [1, 2, 3], index: 0 }] }),
    );
    await expect(embedTexts(['a'], 'query')).rejects.toThrow(/dimension/);
  });

  it('returns [] for empty input without calling fetch', async () => {
    const f = vi.fn();
    vi.stubGlobal('fetch', f);
    expect(await embedTexts([], 'document')).toEqual([]);
    expect(f).not.toHaveBeenCalled();
  });

  it('toVectorLiteral formats a pgvector literal', () => {
    expect(toVectorLiteral([0.1, 0.2])).toBe('[0.1,0.2]');
  });
});

describe('llm (Groq)', () => {
  it('chat returns the assistant content', async () => {
    vi.stubGlobal(
      'fetch',
      mockFetchOnce({ choices: [{ message: { content: 'hello world' } }] }),
    );
    const out = await chat([{ role: 'user', content: 'hi' }]);
    expect(out).toBe('hello world');
  });

  it('retries on 429 then succeeds', async () => {
    const f = vi
      .fn()
      .mockResolvedValueOnce({
        ok: false,
        status: 429,
        json: async () => ({}),
        text: async () => 'rate limited',
      } as Response)
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ choices: [{ message: { content: 'ok' } }] }),
        text: async () => '',
      } as Response);
    vi.stubGlobal('fetch', f);
    const out = await chat([{ role: 'user', content: 'hi' }]);
    expect(out).toBe('ok');
    expect(f).toHaveBeenCalledTimes(2);
  });

  it('visionToMarkdown sends an image data URL and returns markdown', async () => {
    const f = mockFetchOnce({
      choices: [{ message: { content: '| a | b |\n|---|---|' } }],
    });
    vi.stubGlobal('fetch', f);
    const md = await visionToMarkdown(Buffer.from('fakepng'));
    expect(md).toContain('| a | b |');
    const body = JSON.parse((f.mock.calls[0][1] as RequestInit).body as string);
    expect(body.messages[0].content[1].image_url.url).toMatch(/^data:image\/png;base64,/);
  });
});
