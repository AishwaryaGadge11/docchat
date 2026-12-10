import PDFDocument from 'pdfkit';

/** Build a small multi-page PDF in memory for tests. Page 1 has prose,
 *  page 2 has a simple table drawn as text. Returns the PDF bytes. */
export function makeTestPdf(): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'LETTER', margin: 50 });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    doc.fontSize(18).text('Employee Handbook', { underline: true });
    doc.moveDown();
    doc
      .fontSize(12)
      .text(
        'The standard vacation allowance is 20 days per year. Remote work is permitted on Fridays.',
      );

    doc.addPage();
    doc.fontSize(14).text('Reimbursement Rates', { underline: true });
    doc.moveDown();
    doc.fontSize(12).text('Category        Rate');
    doc.text('Mileage         0.65 per mile');
    doc.text('Meals           75 per day');
    doc.text('Lodging         200 per night');

    doc.end();
  });
}
