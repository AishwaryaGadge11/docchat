import { describe, expect, it } from 'vitest';
import { chunkMarkdown, splitIntoBlocks } from './chunk.js';

describe('splitIntoBlocks', () => {
  it('keeps a table as one block', () => {
    const md = [
      'Intro paragraph.',
      '',
      '| Col A | Col B |',
      '|-------|-------|',
      '| 1     | 2     |',
      '| 3     | 4     |',
      '',
      'Closing paragraph.',
    ].join('\n');
    const blocks = splitIntoBlocks(md);
    expect(blocks).toHaveLength(3);
    expect(blocks[1]).toContain('| Col A | Col B |');
    expect(blocks[1]).toContain('| 3     | 4     |');
  });
});

describe('chunkMarkdown', () => {
  it('never splits a table across chunks', () => {
    // Enough surrounding text to force multiple chunks, with a table in the middle.
    const para = 'Lorem ipsum dolor sit amet. '.repeat(120); // ~3300 chars > MAX
    const table = ['| A | B |', '|---|---|', '| 1 | 2 |', '| 3 | 4 |'].join('\n');
    const md = `${para}\n\n${table}\n\n${para}`;
    const chunks = chunkMarkdown([{ page: 1, markdown: md }]);
    expect(chunks.length).toBeGreaterThan(1);
    const withTable = chunks.filter((c) => c.text.includes('| A | B |'));
    expect(withTable).toHaveLength(1); // table lives in exactly one chunk
    expect(withTable[0].text).toContain('| 3 | 4 |'); // fully intact
  });

  it('preserves page numbers and assigns sequential indexes', () => {
    const chunks = chunkMarkdown([
      { page: 5, markdown: 'Page five content.' },
      { page: 6, markdown: 'Page six content.' },
    ]);
    expect(chunks[0].page).toBe(5);
    expect(chunks[1].page).toBe(6);
    expect(chunks[0].chunkIndex).toBe(0);
    expect(chunks[1].chunkIndex).toBe(1);
  });

  it('produces overlap between consecutive chunks on the same page', () => {
    const blockA = `AAA ${'alpha '.repeat(400)}`; // > MAX on its own after combine
    const blockB = 'BBB distinctive-tail-token';
    const md = `${blockA}\n\n${blockB}`;
    const chunks = chunkMarkdown([{ page: 1, markdown: md }]);
    expect(chunks.length).toBeGreaterThan(1);
    // the second chunk should carry overlap text from the first
    expect(chunks[1].text).toContain('alpha');
  });

  it('never exceeds the size cap except for an indivisible block', () => {
    const paras = Array.from({ length: 10 }, (_, i) => `Para ${i} ${'x '.repeat(300)}`);
    const chunks = chunkMarkdown([{ page: 1, markdown: paras.join('\n\n') }]);
    for (const c of chunks) {
      expect(c.text.length).toBeLessThanOrEqual(2400 + 400); // cap + overlap slack
    }
  });
});
