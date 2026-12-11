// Generates a realistic, table-heavy PDF for manual testing.
// Run from apps/api:  npx tsx scripts/make-sample-pdf.ts [outPath]
import { createWriteStream } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import PDFDocument from 'pdfkit';

const out = process.argv[2] || join(homedir(), 'Downloads', 'sample-tables.pdf');

const INK = '#19201c';
const PINE = '#1e4635';
const LINE = '#cfd2cb';

const doc = new PDFDocument({ size: 'LETTER', margin: 54 });
doc.pipe(createWriteStream(out));

const pageLeft = 54;
const pageRight = 612 - 54;
const contentWidth = pageRight - pageLeft;

function h1(text: string) {
  doc.fillColor(PINE).font('Helvetica-Bold').fontSize(20).text(text);
  doc.moveDown(0.3);
}
function h2(text: string) {
  doc.fillColor(INK).font('Helvetica-Bold').fontSize(13).text(text);
  doc.moveDown(0.4);
}
function para(text: string) {
  doc.fillColor(INK).font('Helvetica').fontSize(10.5).text(text, { lineGap: 2 });
  doc.moveDown(0.6);
}

/** Draw a simple grid table with a header row. cols = fractional widths. */
function table(headers: string[], rows: string[][], cols: number[]) {
  const rowH = 22;
  const widths = cols.map((c) => c * contentWidth);
  const xs = widths.reduce<number[]>((acc, w, i) => {
    acc.push(i === 0 ? pageLeft : acc[i - 1] + widths[i - 1]);
    return acc;
  }, []);
  let y = doc.y;

  const drawRow = (cells: string[], opts: { header?: boolean } = {}) => {
    if (y + rowH > 720) {
      doc.addPage();
      y = doc.y;
    }
    if (opts.header) {
      doc.rect(pageLeft, y, contentWidth, rowH).fill('#eef0ea');
    }
    doc.lineWidth(0.6).strokeColor(LINE);
    doc.rect(pageLeft, y, contentWidth, rowH).stroke();
    for (let i = 1; i < xs.length; i++) {
      doc.moveTo(xs[i], y).lineTo(xs[i], y + rowH).stroke();
    }
    cells.forEach((cell, i) => {
      doc
        .fillColor(opts.header ? PINE : INK)
        .font(opts.header ? 'Helvetica-Bold' : 'Helvetica')
        .fontSize(9.5)
        .text(cell, xs[i] + 6, y + 6, { width: widths[i] - 12 });
    });
    y += rowH;
  };

  drawRow(headers, { header: true });
  rows.forEach((r) => drawRow(r));
  doc.y = y + 14;
}

// ── Page 1 ────────────────────────────────────────────────────────────────
h1('Northwind Logistics — Employee & Operations Handbook');
para(
  'This handbook summarizes Northwind Logistics policies for the 2026 fiscal year. ' +
    'It covers travel reimbursement, paid time off, and the standard shipping rate card. ' +
    'Figures below are authoritative and supersede any earlier edition.',
);

h2('Travel reimbursement rates');
para('Employees are reimbursed at the following rates for approved business travel.');
table(
  ['Category', 'Rate', 'Cap / notes'],
  [
    ['Mileage (personal car)', '$0.67 per mile', 'No cap; log required'],
    ['Meals', '$75 per day', 'Receipts over $25'],
    ['Lodging', '$220 per night', 'Major metros: $300'],
    ['Air travel', 'Economy only', 'Director approval for upgrades'],
    ['Rail', 'Standard class', 'Business class over 4 hours'],
  ],
  [0.42, 0.28, 0.3],
);

// ── Page 2 ────────────────────────────────────────────────────────────────
doc.addPage();
h2('Paid time off by level');
para(
  'Annual paid time off accrues monthly and is granted by job level. ' +
    'Unused vacation rolls over up to a maximum of ten days.',
);
table(
  ['Level', 'Vacation days', 'Sick days', 'Personal days'],
  [
    ['Associate', '15', '8', '2'],
    ['Engineer', '18', '10', '3'],
    ['Senior Engineer', '22', '10', '3'],
    ['Staff', '25', '12', '4'],
    ['Principal', '28', '12', '5'],
  ],
  [0.34, 0.24, 0.21, 0.21],
);

h2('On-call compensation');
para(
  'Engineers on the on-call rotation receive a stipend of $500 per week on call, ' +
    'plus $120 for each incident resolved outside business hours.',
);

// ── Page 3 ────────────────────────────────────────────────────────────────
doc.addPage();
h2('Shipping rate card (per parcel)');
para('Rates are per parcel and vary by billable weight and destination zone.');
table(
  ['Billable weight', 'Domestic', 'International', 'Express (next-day)'],
  [
    ['Up to 1 kg', '$6.50', '$18.00', '$24.00'],
    ['1–5 kg', '$11.00', '$32.00', '$45.00'],
    ['5–10 kg', '$19.50', '$58.00', '$79.00'],
    ['10–20 kg', '$34.00', '$96.00', '$140.00'],
    ['Over 20 kg', 'Quote required', 'Quote required', 'Not available'],
  ],
  [0.28, 0.24, 0.24, 0.24],
);

h2('Fuel surcharge');
para(
  'A fuel surcharge of 7.5% applies to all international and express shipments. ' +
    'Domestic ground shipments are exempt from the fuel surcharge.',
);

doc.end();

doc.on('finish', () => {});
process.on('exit', () => console.log(`Wrote ${out}`));
