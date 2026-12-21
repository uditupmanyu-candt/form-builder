/*
 * A PDF copy of the answers (pdf-lib, inside the action: no extra service). A4, the form's
 * title, then each question and answer, wrapped, over as many pages as needed.
 * The standard PDF font (Helvetica) covers Western European text; other characters are shown
 * as "?" (a custom font can be embedded later if needed).
 */
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';

const A4 = [595.28, 841.89];
const MARGIN = 50;

/** Text the standard font can draw (WinAnsi); anything else becomes "?". */
const drawable = (s) => String(s).replace(/[^\x20-\x7E\xA0-\xFF\u2013\u2014\u2018\u2019\u201C\u201D\u2026\u20AC\n]/g, '?');

function wrap(textValue, font, size, width) {
  const out = [];
  String(textValue).split('\n').forEach((para) => {
    let line = '';
    para.split(/\s+/).forEach((word) => {
      const next = line ? `${line} ${word}` : word;
      if (font.widthOfTextAtSize(next, size) <= width) line = next;
      else {
        if (line) out.push(line);
        line = word; // a very long word stays on its own line
      }
    });
    out.push(line);
  });
  return out;
}

/** @returns {Promise<Buffer>} */
export async function answersPdf({
  title, lines, page, submittedAt, id,
}) {
  const doc = await PDFDocument.create();
  doc.setTitle(drawable(title));
  doc.setCreationDate(new Date(submittedAt));
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  let pdfPage = doc.addPage(A4);
  let y = A4[1] - MARGIN;
  const width = A4[0] - 2 * MARGIN;
  const write = (str, {
    f = font, size = 11, color = rgb(0, 0, 0), gap = 4,
  } = {}) => {
    wrap(drawable(str), f, size, width).forEach((l) => {
      if (y < MARGIN + size) {
        pdfPage = doc.addPage(A4);
        y = A4[1] - MARGIN;
      }
      pdfPage.drawText(l, {
        x: MARGIN, y: y - size, size, font: f, color,
      });
      y -= size + gap;
    });
  };
  write(title, { f: bold, size: 18, gap: 10 });
  write(`Sent ${submittedAt} from ${page}`, { size: 9, color: rgb(0.4, 0.4, 0.4), gap: 2 });
  write(`Reference ${id}`, { size: 9, color: rgb(0.4, 0.4, 0.4), gap: 14 });
  lines.forEach((l) => {
    write(l.label, { f: bold, size: 11, gap: 2 });
    write(l.value, { size: 11, gap: 10 });
  });
  return Buffer.from(await doc.save());
}
