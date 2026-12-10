import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { createCanvas, type Canvas } from '@napi-rs/canvas';
// Legacy build is the Node-friendly entry point for pdfjs.
import {
  getDocument,
  type PDFDocumentProxy,
} from 'pdfjs-dist/legacy/build/pdf.mjs';

const require = createRequire(import.meta.url);
const PDFJS_DIR = dirname(require.resolve('pdfjs-dist/package.json'));
// pdfjs reads these from the filesystem in Node so text renders with real glyphs.
const STANDARD_FONT_DATA_URL = `${join(PDFJS_DIR, 'standard_fonts')}/`;

const RENDER_SCALE = 2.0; // ~144 DPI — enough for the vision model to read tables

/** Canvas factory backed by @napi-rs/canvas so pdfjs can rasterise in Node. */
class NodeCanvasFactory {
  create(width: number, height: number) {
    const canvas = createCanvas(width, height);
    const context = canvas.getContext('2d');
    return { canvas, context };
  }
  reset(
    canvasAndContext: { canvas: Canvas; context: unknown },
    width: number,
    height: number,
  ) {
    canvasAndContext.canvas.width = width;
    canvasAndContext.canvas.height = height;
  }
  destroy(canvasAndContext: { canvas: Canvas | null; context: unknown }) {
    canvasAndContext.canvas = null;
  }
}

async function loadDocument(
  pdf: Buffer,
  extra: Record<string, unknown> = {},
): Promise<PDFDocumentProxy> {
  const data = new Uint8Array(pdf);
  return getDocument({
    data,
    // No eval, no worker thread — simplest/safest in a server process.
    isEvalSupported: false,
    useWorkerFetch: false,
    standardFontDataUrl: STANDARD_FONT_DATA_URL,
    ...extra,
  } as Parameters<typeof getDocument>[0]).promise;
}

/** Render every page to a PNG buffer (for table-aware vision extraction). */
export async function renderPages(pdf: Buffer): Promise<Buffer[]> {
  const factory = new NodeCanvasFactory();
  // Provide the Node canvas factory so pdfjs can create auxiliary canvases.
  const doc = await loadDocument(pdf, { canvasFactory: factory });
  const buffers: Buffer[] = [];
  try {
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i);
      const viewport = page.getViewport({ scale: RENDER_SCALE });
      const { canvas, context } = factory.create(viewport.width, viewport.height);
      await page.render({
        canvasContext: context,
        viewport,
      } as unknown as Parameters<typeof page.render>[0]).promise;
      buffers.push((canvas as Canvas).toBuffer('image/png'));
      page.cleanup();
    }
  } finally {
    await doc.destroy();
  }
  return buffers;
}

/** Plain per-page text extraction. Fallback when vision extraction fails. */
export async function extractTextPerPage(pdf: Buffer): Promise<string[]> {
  const doc = await loadDocument(pdf);
  const pages: string[] = [];
  try {
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i);
      const content = await page.getTextContent();
      const text = content.items
        .map((item) => ('str' in item ? item.str : ''))
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim();
      pages.push(text);
      page.cleanup();
    }
  } finally {
    await doc.destroy();
  }
  return pages;
}

/** Number of pages in a PDF, without rendering. */
export async function pageCount(pdf: Buffer): Promise<number> {
  const doc = await loadDocument(pdf);
  const n = doc.numPages;
  await doc.destroy();
  return n;
}
