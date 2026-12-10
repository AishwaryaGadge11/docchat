import { describe, expect, it } from 'vitest';
import { makeTestPdf } from './fixture.js';
import { extractTextPerPage, pageCount, renderPages } from './pdf.js';

describe('pdf rendering + extraction', () => {
  it('reports the page count', async () => {
    const pdf = await makeTestPdf();
    expect(await pageCount(pdf)).toBe(2);
  });

  it('renders each page to a non-empty PNG buffer', async () => {
    const pdf = await makeTestPdf();
    const pages = await renderPages(pdf);
    expect(pages).toHaveLength(2);
    for (const png of pages) {
      expect(png.length).toBeGreaterThan(100);
      // PNG magic number
      expect(png.subarray(0, 4).toString('hex')).toBe('89504e47');
    }
  });

  it('extracts text per page (fallback path)', async () => {
    const pdf = await makeTestPdf();
    const texts = await extractTextPerPage(pdf);
    expect(texts).toHaveLength(2);
    expect(texts[0]).toContain('vacation allowance');
    expect(texts[1]).toContain('Mileage');
  });
});
