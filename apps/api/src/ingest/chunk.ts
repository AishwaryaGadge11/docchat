// Table-aware markdown chunker.
//
// Guarantees:
//  - A chunk never spans more than one page (precise citations).
//  - A markdown table is never split across chunks (its rows stay together).
//  - Chunks target ~600 tokens with ~80 tokens of overlap for retrieval recall.

const CHARS_PER_TOKEN = 4; // rough heuristic, good enough for sizing
const MAX_CHARS = 600 * CHARS_PER_TOKEN; // ~2400
const OVERLAP_CHARS = 80 * CHARS_PER_TOKEN; // ~320

export interface PageMarkdown {
  page: number;
  markdown: string;
}

export interface Chunk {
  page: number;
  chunkIndex: number;
  text: string;
}

/** True for a line that is part of a markdown table row (starts with `|`). */
function isTableLine(line: string): boolean {
  return /^\s*\|/.test(line);
}

/** Split page markdown into blocks: whole tables, or blank-line paragraphs. */
export function splitIntoBlocks(md: string): string[] {
  const lines = md.split('\n');
  const blocks: string[] = [];
  let buf: string[] = [];
  let inTable = false;

  const flush = () => {
    const text = buf.join('\n').trim();
    if (text) blocks.push(text);
    buf = [];
  };

  for (const line of lines) {
    const table = isTableLine(line);
    if (table && !inTable) {
      flush();
      inTable = true;
      buf.push(line);
    } else if (table) {
      buf.push(line);
    } else if (inTable) {
      // table ended
      flush();
      inTable = false;
      if (line.trim()) buf.push(line);
    } else if (line.trim() === '') {
      flush();
    } else {
      buf.push(line);
    }
  }
  flush();
  return blocks;
}

/** Last ~OVERLAP_CHARS of text, trimmed to a word boundary.
 *  Table rows are excluded so a table is never duplicated into the next chunk —
 *  overlap exists only to preserve prose continuity for retrieval. */
function tailOverlap(text: string): string {
  const prose = text
    .split('\n')
    .filter((l) => !isTableLine(l))
    .join('\n')
    .trim();
  if (prose.length <= OVERLAP_CHARS) return prose;
  const slice = prose.slice(prose.length - OVERLAP_CHARS);
  const space = slice.indexOf(' ');
  return space > 0 ? slice.slice(space + 1) : slice;
}

export function chunkMarkdown(pages: PageMarkdown[]): Chunk[] {
  const chunks: Chunk[] = [];
  let chunkIndex = 0;

  for (const { page, markdown } of pages) {
    const blocks = splitIntoBlocks(markdown);
    let current = '';

    const flush = () => {
      const text = current.trim();
      if (text) chunks.push({ page, chunkIndex: chunkIndex++, text });
      current = '';
    };

    for (const block of blocks) {
      if (!current) {
        current = block;
        continue;
      }
      if (current.length + block.length + 2 <= MAX_CHARS) {
        current += `\n\n${block}`;
      } else {
        const prev = current;
        flush();
        const overlap = tailOverlap(prev);
        current = overlap ? `${overlap}\n\n${block}` : block;
      }
    }
    flush();
  }

  return chunks;
}
