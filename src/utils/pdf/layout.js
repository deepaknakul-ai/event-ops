/**
 * Layout helpers shared by the PDF documents.
 *
 * Names, addresses and venues can be any length. Printing them with doc.text()
 * and then placing the next field at a fixed position is what made long text run
 * into other fields. These helpers wrap the text and return where the next line
 * goes, so everything after it moves down.
 */

const lineHeightFor = (size) => size * 0.45; // mm for a font size in points

/** Print wrapped text from baseline y. Returns the baseline for the next line. */
export const drawText = (doc, text, x, y, width, { align = 'left', lineHeight = lineHeightFor(doc.getFontSize()) } = {}) => {
  const value = String(text ?? '').trim();
  if (!value) return y;
  const lines = doc.splitTextToSize(value, width);
  lines.forEach((line, i) => doc.text(line, x, y + i * lineHeight, { align }));
  return y + lines.length * lineHeight;
};

// Rows of one column: { text, size, style, color, width, gap }. Empty rows are skipped.
const layColumn = (doc, rows, x, y, width, align, draw) => {
  let at = y;
  rows.filter((row) => row && String(row.text ?? '').trim()).forEach((row) => {
    const size = row.size || 8;
    doc.setFont('helvetica', row.style || 'normal');
    doc.setFontSize(size);
    const rowWidth = Math.min(row.width || width, width);
    at += row.gap || 0;
    if (draw) {
      doc.setTextColor(...(row.color || [0, 0, 0]));
      at = drawText(doc, row.text, x, at, rowWidth, { align });
    } else {
      at += doc.splitTextToSize(String(row.text).trim(), rowWidth).length * lineHeightFor(size);
    }
  });
  return at;
};

/** Print rows one under the other. Returns the baseline for the next line. */
export const drawColumn = (doc, rows, x, y, width, { align = 'left' } = {}) => {
  const next = layColumn(doc, rows, x, y, width, align, true);
  doc.setTextColor(0, 0, 0);
  doc.setFont('helvetica', 'normal');
  return next;
};

/**
 * A box holding one or more columns of rows, as tall as its longest column.
 * makeRoom(height, y) may start a new page; it returns the y to draw at.
 * Returns the y of the bottom edge.
 */
export const drawPanel = (doc, { x, y, width, columns, fill, border = [200, 200, 200], dividers = false, minHeight = 0, makeRoom }) => {
  const colWidth = width / columns.length;
  const inner = colWidth - 5;
  const height = Math.max(minHeight, ...columns.map((rows) => layColumn(doc, rows, 0, 5, inner, 'left', false))) + 0.5;
  const top = makeRoom ? makeRoom(height, y) : y;
  doc.setDrawColor(...border);
  doc.setLineWidth(0.3);
  if (fill) doc.setFillColor(...fill);
  doc.rect(x, top, width, height, fill ? 'FD' : 'S');
  columns.forEach((rows, i) => {
    if (dividers && i > 0) doc.line(x + colWidth * i, top, x + colWidth * i, top + height);
    drawColumn(doc, rows, x + colWidth * i + 2.5, top + 5, inner);
  });
  return top + height;
};

/** "Label: value" rows with bold labels. Returns the baseline for the next line. */
export const drawPairs = (doc, pairs, x, y, labelWidth, width, { lineHeight = 5 } = {}) => pairs.reduce((at, [label, value]) => {
  doc.setFont('helvetica', 'bold');
  doc.text(`${label}:`, x, at);
  doc.setFont('helvetica', 'normal');
  return Math.max(at + lineHeight, drawText(doc, value || '—', x + labelWidth, at, width - labelWidth) + 1);
}, y);

/** Shorten text to one line, for repeated page headers and footers. */
export const clipText = (doc, text, width) => {
  const value = String(text ?? '');
  if (doc.getTextWidth(value) <= width) return value;
  let end = value.length;
  while (end > 0 && doc.getTextWidth(`${value.slice(0, end).trimEnd()}...`) > width) end -= 1;
  return `${value.slice(0, end).trimEnd()}...`;
};

/** Coloured strip repeated at the top of pages 2 onwards. */
export const drawPageBanner = (doc, { margin, color, left, center, right, sub }) => {
  const pageWidth = doc.internal.pageSize.width;
  doc.setFillColor(...color);
  doc.rect(margin, 5, pageWidth - margin * 2, 16, 'F');
  doc.setFontSize(10);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(255, 255, 255);
  const side = (pageWidth - margin * 2 - doc.getTextWidth(center)) / 2 - 7;
  doc.text(clipText(doc, left, side), margin + 3, 12);
  doc.text(center, pageWidth / 2, 12, { align: 'center' });
  doc.text(clipText(doc, right, side), pageWidth - margin - 2, 12, { align: 'right' });
  if (sub) {
    doc.setFontSize(8);
    doc.setFont('helvetica', 'normal');
    doc.text(clipText(doc, sub, pageWidth - margin * 2 - 6), pageWidth / 2, 18, { align: 'center' });
  }
  doc.setTextColor(0, 0, 0);
  doc.setFont('helvetica', 'normal');
};
/** Where content starts below that strip; also the table top margin on new pages. */
export const BELOW_BANNER = 26;

/**
 * Company name, address, GSTIN and phone on the right, logo on the left.
 * Returns the y below both.
 */
export const drawLetterhead = (doc, org, { margin, y = 18, nameSize = 15, nameColor, textColor }) => {
  const pageWidth = doc.internal.pageSize.width;
  if (org?.logo) {
    try { doc.addImage(org.logo, 'JPEG', margin, y - 8, 25, 25); } catch (e) { console.warn('Logo failed', e); }
  }
  const bottom = drawColumn(doc, [
    { text: org?.name || 'Company', size: nameSize, style: 'bold', color: nameColor },
    { text: org?.address, size: 8, width: 80, color: textColor },
    { text: gstinLine(org?.gstin), size: 8, color: textColor },
    org?.phone && { text: `Ph: ${org.phone}`, size: 8, color: textColor },
  ], pageWidth - margin, y, pageWidth - margin * 2 - 31, { align: 'right' });
  return Math.max(bottom, org?.logo ? y + 19 : 0);
};

/** GSTIN is always printed, so a missing one is easy to notice. */
export const gstinLine = (gstin) => `GSTIN: ${String(gstin || '').trim() || 'Not provided'}`;

/** What to tell the user when a document goes out without a GSTIN, or ''. */
export const missingGstinNote = (org, client) => {
  const missing = [
    !org?.gstin && 'your own GSTIN (add it in Admin Tools)',
    !client?.gstin && 'the client’s GSTIN (add it on the client)',
  ].filter(Boolean);
  return missing.length ? `This document is missing ${missing.join(' and ')}.` : '';
};

/** The company bank account to print, or null. */
export const getDefaultBank = (org) => {
  const banks = org?.bank_accounts || [];
  return banks.find((b) => b.id === org?.default_bank_id) || banks[0] || null;
};

/** Bank details box. Returns the y below it. */
export const drawBankPanel = (doc, bank, { title, margin, y, fallbackName, makeRoom }) => drawPanel(doc, {
  x: margin, y, width: doc.internal.pageSize.width - margin * 2, fill: [240, 245, 255], border: [180, 200, 240], makeRoom,
  columns: [
    [
      { text: title, size: 9, style: 'bold', color: [30, 60, 120] },
      { text: `Bank: ${bank.bank_name || ''}`, gap: 1 },
      { text: `A/C Name: ${bank.account_name || fallbackName || ''}` },
      { text: `A/C No: ${bank.account_no || bank.account_number || ''}` },
    ],
    [
      { text: `IFSC: ${bank.ifsc || ''}`, gap: 5.05 }, // level with "Bank:"
      bank.branch && { text: `Branch: ${bank.branch}` },
      bank.upi_id && { text: `UPI: ${bank.upi_id}` },
    ],
  ],
}) + 5;
