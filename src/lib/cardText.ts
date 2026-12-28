// The parts of the PDF importer that don't need a browser, so they can be tested in Node.

/** Edges of the card columns and rows, in pixels. */
export interface Grid {
  cols: number[];
  rows: number[];
}

interface Pixels {
  data: ArrayLike<number>;
  width: number;
  height: number;
}

/** Turn detected lines into evenly spaced card edges, adding outer edges that were too faint to see. */
export function evenEdges(lines: number[], length: number): number[] | null {
  if (lines.length < 2) return null;
  const gaps = lines.slice(1).map((line, i) => line - lines[i]);
  const step = (lines[lines.length - 1] - lines[0]) / gaps.length;
  if (step < length * 0.1 || gaps.some((gap) => Math.abs(gap - step) > step * 0.04)) return null;
  const edges = [...lines];
  while (edges[0] - step >= -step * 0.02) edges.unshift(Math.max(0, edges[0] - step));
  while (edges[edges.length - 1] + step <= length + step * 0.02) {
    edges.push(Math.min(length, edges[edges.length - 1] + step));
  }
  return edges.length >= 3 && edges.length <= 9 ? edges : null;
}

/** Find cut lines: thin strokes that differ from the pixels on both sides all the way across the page. */
export function findGrid({ data, width, height }: Pixels, fallback = false): Grid | null {
  const luma = (x: number, y: number) => {
    const i = (y * width + x) * 4;
    return 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
  };
  const reach = Math.max(4, Math.round(Math.max(width, height) / 400));
  const scan = (length: number, across: number, at: (along: number, cross: number) => number) => {
    const lines: number[] = [];
    let run: number[] = [];
    const from = Math.floor(across * 0.06);
    const to = Math.floor(across * 0.88);
    for (let i = reach; i <= length - reach; i++) {
      let hits = 0;
      let total = 0;
      if (i < length - reach) {
        for (let c = from; c < to; c += 3) {
          const here = at(i, c);
          const before = here - at(i - reach, c);
          const after = here - at(i + reach, c);
          if (Math.abs(before) > 14 && Math.abs(after) > 14 && before > 0 === after > 0) hits++;
          total++;
        }
      }
      if (total && hits / total > 0.85) run.push(i);
      else if (run.length) {
        lines.push((run[0] + run[run.length - 1]) / 2);
        run = [];
      }
    }
    return lines;
  };
  const cols = evenEdges(scan(width, height, (x, y) => luma(x, y)), width);
  const rows = evenEdges(scan(height, width, (y, x) => luma(x, y)), height);
  if (cols && rows) return { cols, rows };
  if (!fallback) return null;
  const left = width * 0.032;
  const top = height * 0.023;
  const size = (width - left * 2) / 4;
  return {
    cols: [0, 1, 2, 3, 4].map((i) => left + size * i),
    rows: [0, 1, 2, 3, 4, 5].map((i) => top + size * i),
  };
}

export function isFooterLine(line: string): boolean {
  const text = line.trim().toLowerCase();
  return !text || /^(pick|draw)\s*[23]$/.test(text) || /^©|^www\.|^v\d+(\.\d+)?$/.test(text);
}

export function pickMarker(text: string): 1 | 2 | 3 {
  const match = text.match(/\bpick\s*([23])\b/i);
  return match ? (Number(match[1]) as 2 | 3) : 1;
}

/** Tidy card text from a PDF or OCR: one line, straight quotes, `____` for each blank. */
export function finishCardText(raw: string): string {
  let text = raw
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u2014/g, '-')
    .replace(/_{2,}/g, '____')
    // OCR reads a capital I on its own as a bar.
    .replace(/(^|[\s"'])\|(?=[\s'])/g, '$1I')
    // A word split at a hyphen, and an apostrophe OCR saw twice.
    .replace(/(\p{L})-[ \t]*\n\s*(?=\p{Ll})/gu, '$1-')
    .replace(/'{2,}/g, "'")
    .replace(/\s+/g, ' ')
    .replace(/____ (?=[.,!?;:)%/-]|'s\b)/g, '____')
    .replace(/(#\p{L}+|\/) (?=____)/gu, '$1')
    .trim();
  // Close up the space between a blank and the quotes around it.
  let open = false;
  text = text.replace(/ ?" ?/g, (match, at: number) => {
    open = !open;
    const before = text.slice(0, at).endsWith('____');
    const after = text.slice(at + match.length).startsWith('____');
    if (open) return after ? match.trimEnd() : match;
    return before ? match.trimStart() : match;
  });
  return text;
}
