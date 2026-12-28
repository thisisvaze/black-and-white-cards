/// <reference types="vite/client" />
import type { PDFPageProxy } from 'pdfjs-dist';
import type { BlackCard, DeckData, WhiteCard } from '../../shared/types';
import { finishCardText, findGrid, isFooterLine, pickMarker, type Grid } from './cardText';

// Everything here runs in the browser. The PDF is never uploaded: only the
// card text goes to the room when the host creates it.

export interface PdfImportProgress {
  current: number;
  total: number;
}

interface Cell {
  x: number;
  y: number;
  w: number;
  h: number;
}

const MIN_BLACK_CARDS = 5;
const MIN_WHITE_CARDS = 25;
const MAX_PDF_BYTES = 25 * 1024 * 1024;
const MAX_PDF_PAGES = 60;
// Big enough for thin cut lines and small type, small enough for a phone's canvas limit.
const MAX_RENDER_DIMENSION = 2376;
// Card text sits above this line. Logos and "pick 2" badges sit below it.
const TEXT_BOTTOM = 0.855;
// Drawn over a card's blank line so OCR reads it, and the punctuation after it, as a word.
const BLANK_WORD = 'BLANK';

function luma(data: Uint8ClampedArray, i: number): number {
  return 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
}

/** Share of pixels in a region that differ clearly from the card's own background. */
function inkRatio(image: ImageData, cell: Cell, isBlack: boolean, box: [number, number, number, number]): number {
  const x0 = Math.floor(cell.x + cell.w * box[0]);
  const x1 = Math.floor(cell.x + cell.w * box[1]);
  const y0 = Math.floor(cell.y + cell.h * box[2]);
  const y1 = Math.floor(cell.y + cell.h * box[3]);
  let ink = 0;
  let total = 0;
  for (let y = y0; y < y1; y += 2) {
    for (let x = x0; x < x1; x += 2) {
      const value = luma(image.data, (y * image.width + x) * 4);
      if (isBlack ? value > 150 : value < 128) ink++;
      total++;
    }
  }
  return total ? ink / total : 0;
}

function averageLuma(image: ImageData, cell: Cell): number {
  let sum = 0;
  let count = 0;
  for (let y = Math.floor(cell.y + cell.h * 0.05); y < cell.y + cell.h * 0.95; y += 4) {
    for (let x = Math.floor(cell.x + cell.w * 0.05); x < cell.x + cell.w * 0.95; x += 4) {
      sum += luma(image.data, (y * image.width + x) * 4);
      count++;
    }
  }
  return count ? sum / count : 255;
}

function toCells({ cols, rows }: Grid): Cell[] {
  return rows.slice(1).flatMap((bottom, r) => cols.slice(1).map((right, c) => ({
    x: cols[c], y: rows[r], w: right - cols[c], h: bottom - rows[r],
  })));
}

/** Find the long horizontal bars that stand for blanks on a (dark on light) card. */
function findBlankBars(image: ImageData, cellH: number): Array<{ x0: number; x1: number; y: number; bottom: number }> {
  const { data, width, height } = image;
  const dark = (x: number, y: number) => luma(data, (y * width + x) * 4) < 110;
  const bars: Array<{ x0: number; x1: number; y: number; bottom: number }> = [];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!dark(x, y)) continue;
      const x0 = x;
      while (x < width && dark(x, y)) x++;
      const x1 = x - 1;
      if (x1 - x0 < width * 0.13) continue;
      const same = bars.find((bar) => y - bar.bottom <= 2 && Math.abs(bar.x0 - x0) < cellH * 0.04);
      if (same) {
        same.bottom = y;
        continue;
      }
      // Letters never leave the space just above a long stroke empty.
      let above = 0;
      let total = 0;
      for (let ay = Math.max(0, Math.round(y - cellH * 0.04)); ay < y - cellH * 0.012; ay++) {
        for (let ax = x0 + 2; ax < x1 - 2; ax += 2) {
          if (dark(ax, ay)) above++;
          total++;
        }
      }
      if (!total || above / total < 0.05) bars.push({ x0, x1, y, bottom: y });
    }
  }
  return bars;
}

/** Copy part of a black card to its own canvas, enlarged, as black on white. */
function cropInverted(page: HTMLCanvasElement, cell: Cell, box: [number, number, number, number]): HTMLCanvasElement {
  const w = cell.w * (box[1] - box[0]);
  const h = cell.h * (box[3] - box[2]);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(w * 2);
  canvas.height = Math.round(h * 2);
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(page, cell.x + cell.w * box[0], cell.y + cell.h * box[2], w, h, 0, 0, canvas.width, canvas.height);
  invert(ctx, canvas);
  return canvas;
}

function invert(ctx: CanvasRenderingContext2D, canvas: HTMLCanvasElement): ImageData {
  const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
  for (let i = 0; i < image.data.length; i += 4) {
    for (let k = 0; k < 3; k++) image.data[i + k] = 255 - image.data[i + k];
  }
  ctx.putImageData(image, 0, 0);
  return image;
}

/** Copy a card's text area to its own canvas as black on white, with blanks written out as a word. */
function prepareForOcr(page: HTMLCanvasElement, cell: Cell, isBlack: boolean) {
  const inset = cell.w * 0.03;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(cell.w - inset * 2);
  canvas.height = Math.round(cell.h * TEXT_BOTTOM - inset);
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(page, Math.round(cell.x + inset), Math.round(cell.y + inset), canvas.width, canvas.height,
    0, 0, canvas.width, canvas.height);
  if (!isBlack) return { canvas, blanks: 0 };

  const bars = findBlankBars(invert(ctx, canvas), cell.h);
  for (const { x0, x1, y, bottom } of bars) {
    ctx.fillStyle = '#fff';
    ctx.fillRect(x0 - 2, y - 3, x1 - x0 + 4, bottom - y + 6);
    ctx.fillStyle = '#000';
    ctx.font = `700 ${Math.round(cell.h * 0.084)}px Helvetica, Arial, sans-serif`;
    ctx.textAlign = 'right';
    // The line sits on the text baseline. Any gap makes the full stop after it read as a comma.
    ctx.fillText(BLANK_WORD, x1, bottom + 1, x1 - x0);
  }
  return { canvas, blanks: bars.length };
}

interface TextRun {
  text: string;
  x: number;
  y: number;
  width: number;
  size: number;
}

/** Text already stored in the PDF, joined back into reading order. */
function joinRuns(runs: TextRun[]): string {
  const lines: TextRun[][] = [];
  for (const run of [...runs].sort((a, b) => a.y - b.y)) {
    const line = lines[lines.length - 1];
    if (line && Math.abs(line[0].y - run.y) < run.size * 0.5) line.push(run);
    else lines.push([run]);
  }
  return lines.map((line) => {
    line.sort((a, b) => a.x - b.x);
    return line.map((run, i) => {
      const previous = line[i - 1];
      const gap = previous ? run.x - previous.x - previous.width : 0;
      return (gap > run.size * 0.12 ? ' ' : '') + run.text;
    }).join('');
  }).filter((line) => !isFooterLine(line)).join('\n');
}

async function renderPage(page: PDFPageProxy) {
  const base = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: MAX_RENDER_DIMENSION / Math.max(base.width, base.height) });
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(viewport.width);
  canvas.height = Math.round(viewport.height);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('This browser could not read the PDF. Try another browser.');
  await page.render({ canvas, viewport }).promise;
  return { canvas, viewport, image: ctx.getImageData(0, 0, canvas.width, canvas.height) };
}

function createOcr() {
  let ready: Promise<{ read: (canvas: HTMLCanvasElement) => Promise<string>; stop: () => Promise<unknown> }> | null = null;
  const start = async () => {
    const { createScheduler, createWorker, PSM } = await import('tesseract.js');
    const scheduler = createScheduler();
    const count = Math.max(1, Math.min(3, Math.floor((navigator.hardwareConcurrency || 2) / 2)));
    await Promise.all(Array.from({ length: count }, async () => {
      const worker = await createWorker('eng');
      await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_BLOCK });
      scheduler.addWorker(worker);
    }));
    return {
      read: async (canvas: HTMLCanvasElement) => (await scheduler.addJob('recognize', canvas)).data.text,
      stop: () => scheduler.terminate(),
    };
  };
  return {
    read: async (canvas: HTMLCanvasElement) => (await (ready ??= start())).read(canvas),
    stop: async () => {
      if (ready) await ready.then((ocr) => ocr.stop()).catch(() => {});
    },
  };
}

function unique<T extends { text: string }>(cards: T[]): T[] {
  const seen = new Set<string>();
  return cards.filter(({ text }) => {
    const key = text.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export async function importCardsFromPdf(
  file: File,
  onProgress?: (progress: PdfImportProgress) => void
): Promise<DeckData> {
  if (file.size > MAX_PDF_BYTES) throw new Error('This PDF is too large (max 25 MB).');

  const pdfjs = await import('pdfjs-dist');
  pdfjs.GlobalWorkerOptions.workerSrc = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
  const loading = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
  const ocr = createOcr();
  const black: Array<Omit<BlackCard, 'id'>> = [];
  const white: Array<Omit<WhiteCard, 'id'>> = [];

  try {
    const pdf = await loading.promise;
    const total = Math.min(pdf.numPages, MAX_PDF_PAGES);

    const readPage = async (pageNumber: number, fallback: boolean): Promise<boolean> => {
      const page = await pdf.getPage(pageNumber);
      const { canvas, viewport, image } = await renderPage(page);
      const grid = findGrid(image, fallback);
      if (!grid) return false;

      const runs: TextRun[] = [];
      for (const item of (await page.getTextContent()).items) {
        if (!('str' in item) || !item.str.trim()) continue;
        const [x, y] = viewport.convertToViewportPoint(item.transform[4], item.transform[5]);
        const size = Math.hypot(item.transform[2], item.transform[3]) * viewport.scale;
        runs.push({ text: item.str, x, y, width: item.width * viewport.scale, size });
      }

      const cards = await Promise.all(toCells(grid).map(async (cell) => {
        const average = averageLuma(image, cell);
        const isBlack = average < 110;
        if (!isBlack && average < 180) return null;
        // Skips the empty write-in cards some PDFs end with.
        if (inkRatio(image, cell, isBlack, [0.03, 0.97, 0.03, TEXT_BOTTOM]) < 0.0025) return null;

        const stored = joinRuns(runs.filter((run) =>
          run.x >= cell.x && run.x < cell.x + cell.w && run.y >= cell.y && run.y < cell.y + cell.h));
        const { canvas: area, blanks } = prepareForOcr(canvas, cell, isBlack);
        let raw = stored;
        // Some PDFs draw the blanks as lines, so stored text alone would lose them.
        if (!stored.trim() || (blanks > 0 && !stored.includes('__'))) raw = await ocr.read(area);
        const text = finishCardText(raw.replace(new RegExp(BLANK_WORD, 'g'), '____'));
        const printedBlanks = text.split('____').length - 1;
        if (!printedBlanks && text.replace(/[^\p{L}\p{N}]/gu, '').length < 2) return null;
        if (!isBlack) return { isBlack, text, pick: 1 as const };

        let pick = Math.max(pickMarker(stored), Math.min(3, printedBlanks), 1);
        // A "pick 2" or "pick 3" badge matters most on cards that print no blanks.
        if (pick === 1 && inkRatio(image, cell, true, [0.68, 0.94, TEXT_BOTTOM, 0.95]) > 0.05) {
          const badge = await ocr.read(cropInverted(canvas, cell, [0.5, 0.97, 0.78, 0.97]));
          // Longer logos reach this corner too, so the badge has to say what it is.
          if (/pick|draw/i.test(badge)) pick = /3/.test(badge) ? 3 : 2;
        }
        return { isBlack, text, pick: pick as 1 | 2 | 3 };
      }));
      for (const card of cards) {
        if (card?.isBlack) black.push({ text: card.text, pick: card.pick });
        else if (card) white.push({ text: card.text });
      }
      return true;
    };

    let found = false;
    for (let n = 1; n <= total; n++) {
      onProgress?.({ current: n, total });
      if (await readPage(n, false)) found = true;
    }
    // No cut lines anywhere: assume the usual 4 by 5 sheet.
    for (let n = 1; !found && n <= total; n++) {
      onProgress?.({ current: n, total });
      await readPage(n, true);
    }
  } finally {
    await ocr.stop();
    await loading.destroy().catch(() => {});
  }

  const blackCards = unique(black).map((card, i) => ({ id: `b-${i + 1}`, ...card }));
  const whiteCards = unique(white).map((card, i) => ({ id: `w-${i + 1}`, ...card }));
  if (blackCards.length < MIN_BLACK_CARDS || whiteCards.length < MIN_WHITE_CARDS) {
    throw new Error(
      !blackCards.length && whiteCards.length
        ? 'Found no black cards. If this is a low-ink PDF, use the full-ink version.'
        : `Found ${blackCards.length} black and ${whiteCards.length} white cards. A pack needs at least ${MIN_BLACK_CARDS} black and ${MIN_WHITE_CARDS} white, laid out in a grid with cut lines.`
    );
  }
  const name = file.name.replace(/(\s*\(\d+\))?\.pdf$/i, '').replace(/[_-]+/g, ' ').trim().slice(0, 40);
  return { id: crypto.randomUUID?.() ?? String(Date.now()), name: name || 'My pack', black: blackCards, white: whiteCards };
}
