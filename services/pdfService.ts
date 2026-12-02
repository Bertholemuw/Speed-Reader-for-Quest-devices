import type { TextItem } from 'pdfjs-dist/types/src/display/api';

interface Line { text: string; y: number; x: number; right: number; height: number }

// PDF.js is large, so it is only loaded the first time someone imports a PDF.
const loadPdfJs = async () => {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const worker = await import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url');
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  return pdfjs;
};

// Hyphen (ASCII, Unicode hyphen or soft hyphen) left at the end of a line by word-wrapping.
const LINE_HYPHEN = /[a-z][-\u2010\u00AD]$/;

const median = (values: number[]) => {
  if (!values.length) return 0;
  const s = [...values].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
};

// Rebuild visual lines from PDF.js text runs (a run can be a single word or a whole line).
const pageLines = (items: TextItem[]): Line[] => {
  const lines: Line[] = [];
  let cur: Line | null = null;
  for (const it of items) {
    const x = it.transform[4], y = it.transform[5];
    const h = it.height || Math.abs(it.transform[3]) || 10;
    if (cur && Math.abs(y - cur.y) > h * 0.5) { lines.push(cur); cur = null; }
    if (it.str) {
      if (!cur) cur = { text: '', y, x, right: x, height: h };
      const gap = x - cur.right;
      if (cur.text && gap > h * 0.15 && !cur.text.endsWith(' ') && !it.str.startsWith(' ')) cur.text += ' ';
      cur.text += it.str;
      cur.right = Math.max(cur.right, x + it.width);
      cur.height = Math.max(cur.height, h);
    }
    if (it.hasEOL && cur) { lines.push(cur); cur = null; }
  }
  if (cur) lines.push(cur);
  return lines
    .map(l => ({ ...l, text: l.text.replace(/\s+/g, ' ').trim() }))
    // Drop empty lines and bare page numbers.
    .filter(l => l.text && !/^(page\s*)?\d{1,4}$/i.test(l.text));
};

// Join lines into paragraphs: a bigger vertical gap, an indented first line,
// or a short line ending a sentence all start a new paragraph.
const linesToParagraphs = (lines: Line[]): string[] => {
  if (!lines.length) return [];
  const gaps = lines.slice(1).map((l, i) => Math.abs(lines[i].y - l.y)).filter(g => g > 0);
  const lineGap = median(gaps) || 12;
  const left = median(lines.map(l => l.x));
  const right = Math.max(...lines.map(l => l.right));
  const width = right - left || 1;

  const paras: string[] = [];
  let buf = '';
  lines.forEach((l, i) => {
    const prev = lines[i - 1];
    const newPara = !prev
      || Math.abs(prev.y - l.y) > lineGap * 1.45
      || l.x - left > l.height * 1.2 && l.x - left < width * 0.3
      || (prev.right - left) < width * 0.7 && /[.!?:"'”’)]$/.test(prev.text);
    if (newPara && buf) { paras.push(buf); buf = ''; }
    if (!buf) buf = l.text;
    // Re-join words split across lines ("speed-" + "reading" -> "speedreading" only when lowercase follows).
    else if (LINE_HYPHEN.test(buf) && /^[a-z]/.test(l.text)) buf = buf.slice(0, -1) + l.text;
    else buf += ' ' + l.text;
  });
  if (buf) paras.push(buf);
  return paras;
};

export const extractTextFromPdf = async (
  file: File | Blob,
  onProgress?: (page: number, total: number) => void,
): Promise<{ title: string; content: string }> => {
  const pdfjs = await loadPdfJs();
  const data = new Uint8Array(await file.arrayBuffer());
  const doc = await pdfjs.getDocument({ data, isEvalSupported: false }).promise;
  try {
    const meta = await doc.getMetadata().catch(() => null);
    const metaTitle = (meta?.info as { Title?: string } | undefined)?.Title?.trim();

    const paragraphs: string[] = [];
    for (let p = 1; p <= doc.numPages; p++) {
      const page = await doc.getPage(p);
      const tc = await page.getTextContent();
      const items = tc.items.filter((i): i is TextItem => 'str' in i);
      const paras = linesToParagraphs(pageLines(items));
      // A paragraph that runs across a page break continues on the next page.
      if (paragraphs.length && paras.length && !/[.!?:"'”’)]$/.test(paragraphs[paragraphs.length - 1]) && /^[a-z]/.test(paras[0])) {
        const last = paragraphs.pop()!;
        paras[0] = LINE_HYPHEN.test(last) ? last.slice(0, -1) + paras[0] : `${last} ${paras[0]}`;
      }
      paragraphs.push(...paras);
      page.cleanup();
      onProgress?.(p, doc.numPages);
    }

    const content = paragraphs.join('\n\n').trim();
    if (content.split(/\s+/).length < 20) {
      throw new Error('This PDF has no readable text. It is probably scanned pages (images), which can\'t be speed read.');
    }
    const fileName = file instanceof File ? file.name.replace(/\.pdf$/i, '') : 'Untitled PDF';
    return { title: metaTitle && metaTitle.length > 1 && !/^untitled|^microsoft word/i.test(metaTitle) ? metaTitle : fileName, content };
  } finally {
    doc.destroy();
  }
};
