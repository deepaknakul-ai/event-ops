/**
 * Finds layout faults in a jsPDF document by reading back what was drawn:
 * text printed over other text, over a logo, across a box edge or line, or
 * off the page. Test helper only.
 */
const PT = 72 / 25.4; // points per mm
const GAP = 0.3; // mm of overlap that is not visible

const unescape = (s) => s.replace(/\\([()\\])/g, '$1').replace(/\\(\d{3})/g, (_, o) => String.fromCharCode(parseInt(o, 8)));

const readPage = (doc, commands, pageHeight) => {
  const fonts = {};
  ['normal', 'bold', 'italic', 'bolditalic'].forEach((style) => {
    const f = doc.internal.getFont('helvetica', style);
    fonts[f.id] = style;
  });
  const texts = []; const edges = []; const images = [];
  let font = 'normal'; let size = 10; let leading = 11.5; let x = 0; let y = 0; let from = null;
  const toY = (pt) => pageHeight - pt / PT;
  const N = '(-?[\\d.]+)';
  commands.join('\n').split('\n').forEach((raw) => {
    let line = raw.trim(); let m;
    if (line === 'BT') { x = 0; y = 0; return; }
    if ((m = line.match(/^\/(F\d+) ([\d.]+) Tf$/))) { font = fonts[m[1]] || 'normal'; size = +m[2]; return; }
    if ((m = line.match(/^([\d.]+) TL$/))) { leading = +m[1]; return; }
    if ((m = line.match(new RegExp(`^${N} ${N} Td$`)))) { x += +m[1]; y += +m[2]; return; }
    if (line.startsWith('T* ')) { y -= leading; line = line.slice(3); }
    if ((m = line.match(/^\((.*)\) Tj$/))) {
      const text = unescape(m[1]);
      if (!text.trim()) return;
      doc.setFont('helvetica', font); doc.setFontSize(size);
      const left = x / PT; const base = toY(y);
      texts.push({ text, left, right: left + doc.getTextWidth(text), top: base - (size * 0.7) / PT, bottom: base + (size * 0.08) / PT });
      return;
    }
    if ((m = line.match(new RegExp(`^${N} ${N} ${N} ${N} re$`)))) {
      const [l, b, w, h] = m.slice(1).map(Number);
      const r = { l: Math.min(l, l + w) / PT, r: Math.max(l, l + w) / PT, t: toY(Math.max(b, b + h)), b: toY(Math.min(b, b + h)) };
      edges.push({ l: r.l, r: r.r, t: r.t, b: r.t }, { l: r.l, r: r.r, t: r.b, b: r.b }, { l: r.l, r: r.l, t: r.t, b: r.b }, { l: r.r, r: r.r, t: r.t, b: r.b });
      return;
    }
    if ((m = line.match(new RegExp(`^${N} ${N} m$`)))) { from = [+m[1], +m[2]]; return; }
    if ((m = line.match(new RegExp(`^${N} ${N} l$`))) && from) {
      const to = [+m[1], +m[2]];
      edges.push({ l: Math.min(from[0], to[0]) / PT, r: Math.max(from[0], to[0]) / PT, t: toY(Math.max(from[1], to[1])), b: toY(Math.min(from[1], to[1])) });
      from = to; return;
    }
    if ((m = line.match(new RegExp(`(?:^|q )${N} 0 0 ${N} ${N} ${N} cm`))) && +m[1] > 5) {
      const [w, h, l, b] = m.slice(1).map(Number);
      images.push({ text: '[image]', left: l / PT, right: (l + w) / PT, top: toY(b + h), bottom: toY(b) });
    }
  });
  return { texts, edges, images };
};

// The same words at the same place are one page header drawn twice, not a fault.
const isSame = (a, b) => a.text === b.text && Math.abs(a.left - b.left) < 0.01 && Math.abs(a.top - b.top) < 0.01;
const overlaps = (a, b) => !isSame(a, b) && Math.min(a.right, b.right) - Math.max(a.left, b.left) > GAP
  && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > GAP;

/** Every layout fault, as readable text. An empty list means the document is clean. */
export const findLayoutFaults = (doc) => {
  const { width, height } = doc.internal.pageSize;
  const faults = [];
  doc.internal.pages.slice(1).forEach((commands, i) => {
    const { texts, edges, images } = readPage(doc, commands, height);
    const say = (what) => faults.push(`page ${i + 1}: ${what}`);
    texts.forEach((t, n) => {
      const name = `"${t.text.slice(0, 50)}"`;
      if (t.right > width - 5 || t.left < 5 || t.bottom > height - 2) say(`${name} runs off the page`);
      texts.slice(n + 1).forEach((u) => { if (overlaps(t, u)) say(`${name} over "${u.text.slice(0, 50)}"`); });
      images.forEach((im) => { if (overlaps(t, im)) say(`${name} over a logo or picture`); });
      if (edges.some((e) => (e.t === e.b
        ? e.t > t.top + GAP && e.t < t.bottom - GAP && Math.min(e.r, t.right) - Math.max(e.l, t.left) > GAP
        : e.l > t.left + GAP && e.l < t.right - GAP && Math.min(e.b, t.bottom) - Math.max(e.t, t.top) > GAP))) say(`${name} crosses a line or box edge`);
    });
  });
  return [...new Set(faults)];
};

/** All printed text, one printed line per row. */
export const printedText = (doc) => doc.internal.pages.slice(1)
  .flatMap((commands) => readPage(doc, commands, doc.internal.pageSize.height).texts.map((t) => t.text)).join('\n');
