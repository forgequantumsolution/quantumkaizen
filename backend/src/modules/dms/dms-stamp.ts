/**
 * DMS — stamping a PDF: header and footer on every page and the status or copy
 * mark across it. Uses pdf-lib, which edits the stored PDF in place, so the
 * pages themselves are the approved file and not a re-rendering of it.
 */
import { PDFDocument, StandardFonts, degrees, rgb, type PDFFont, type PDFPage, type RGB } from 'pdf-lib';
import { refuse } from '../../lib/lims-kit';
import type { Stamp } from './dms-control.rules';

const GREY = rgb(0.35, 0.35, 0.35);
const RED = rgb(0.78, 0.1, 0.1);
const BLUE = rgb(0.1, 0.3, 0.65);

/** Controlled copies in blue, status warnings in red, plain uncontrolled prints in grey. */
const markColour = (s: Stamp): RGB => (s.controlled ? BLUE : s.diagonal === 'UNCONTROLLED WHEN PRINTED' ? GREY : RED);

/** The standard PDF fonts cover Western European characters only; anything else is shown as "?". */
const printable = (font: PDFFont, text: string): string => {
  const known = new Set(font.getCharacterSet());
  return [...text.replace(/\s+/g, ' ')].map((ch) => (known.has(ch.codePointAt(0) ?? 0) ? ch : '?')).join('');
};

/** Fit one line into `width`: shrink to `min` points, then cut with an ellipsis. */
const fitLine = (font: PDFFont, text: string, width: number, max: number, min: number): { text: string; size: number } => {
  let size = max;
  while (size > min && font.widthOfTextAtSize(text, size) > width) size -= 0.25;
  let out = text;
  while (out.length > 4 && font.widthOfTextAtSize(out, size) > width) out = `${out.slice(0, -4)}...`;
  return { text: out, size };
};

const stampPage = (page: PDFPage, stamp: Stamp, font: PDFFont, bold: PDFFont) => {
  // The crop box is what a viewer shows and a printer prints; its origin is not always 0,0.
  const { x, y, width, height } = page.getCropBox();
  const margin = 18;
  const colour = markColour(stamp);

  const header = fitLine(font, printable(font, stamp.header), width - margin * 2, 7.5, 5.5);
  page.drawText(header.text, { x: x + margin, y: y + height - 12, size: header.size, font, color: GREY });

  const footer = fitLine(bold, printable(bold, stamp.footer), width - margin * 2, 7.5, 5.5);
  page.drawText(footer.text, { x: x + margin, y: y + 7, size: footer.size, font: bold, color: colour });

  // Diagonal mark: as large as fits corner to corner, drawn faintly over the content.
  const mark = printable(bold, stamp.diagonal);
  const diagonal = Math.sqrt(width * width + height * height);
  const angle = Math.atan2(height, width);
  let size = 64;
  while (size > 14 && bold.widthOfTextAtSize(mark, size) > diagonal * 0.72) size -= 2;
  const textWidth = bold.widthOfTextAtSize(mark, size);
  page.drawText(mark, {
    x: x + width / 2 - (textWidth / 2) * Math.cos(angle) + (size / 3) * Math.sin(angle),
    y: y + height / 2 - (textWidth / 2) * Math.sin(angle) - (size / 3) * Math.cos(angle),
    size,
    font: bold,
    color: colour,
    opacity: 0.16,
    rotate: degrees((angle * 180) / Math.PI),
  });
};

/** Stamp every page of a stored PDF. Refuses a file that is not a readable PDF rather than handing it out unstamped. */
export const stampPdf = async (bytes: Uint8Array, stamp: Stamp, meta: { title: string }): Promise<Uint8Array> => {
  let pdf: PDFDocument;
  try {
    pdf = await PDFDocument.load(bytes);
  } catch {
    throw refuse(
      'PRINT_PDF_UNREADABLE',
      'This PDF cannot be stamped: it is password-protected or damaged. Upload a PDF without a password to print or download it.',
      422,
    );
  }
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  for (const page of pdf.getPages()) stampPage(page, stamp, font, bold);
  pdf.setTitle(printable(font, meta.title));
  return pdf.save();
};

/** Place a PNG or JPEG on one A4 page and stamp it. */
export const stampImage = async (bytes: Uint8Array, kind: 'png' | 'jpg', stamp: Stamp, meta: { title: string }): Promise<Uint8Array> => {
  const pdf = await PDFDocument.create();
  let image;
  try {
    image = kind === 'png' ? await pdf.embedPng(bytes) : await pdf.embedJpg(bytes);
  } catch {
    throw refuse('PRINT_IMAGE_UNREADABLE', 'This image cannot be read, so it cannot be stamped. Upload it again as a PDF.', 422);
  }
  const [w, h] = image.width > image.height ? [841.89, 595.28] : [595.28, 841.89];
  const page = pdf.addPage([w, h]);
  const box = { w: w - 72, h: h - 72 };
  const scale = Math.min(box.w / image.width, box.h / image.height, 1);
  page.drawImage(image, { x: (w - image.width * scale) / 2, y: (h - image.height * scale) / 2, width: image.width * scale, height: image.height * scale });
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  stampPage(page, stamp, font, bold);
  pdf.setTitle(printable(font, meta.title));
  return pdf.save();
};
