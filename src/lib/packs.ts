import type { DeckData } from '../../shared/types';
import { validateDeck } from '../../shared/game';

const KEY = 'bwc_packs';
export const MAX_PACKS = 8;

/** Packs this phone has already read, so a PDF only needs importing once. */
export function loadPacks(): DeckData[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(saved) ? saved.filter((pack: DeckData) => validateDeck(pack) === null) : [];
  } catch {
    return [];
  }
}

export function savePacks(packs: DeckData[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(packs));
  } catch {
    // Storage is full or blocked. The packs still work until the page closes.
  }
}

/** Free print-and-play PDFs, linked on their publisher's own site. The file name becomes the pack name. */
const pdf = (name: string, id: string) => ({
  name,
  url: `https://cdn.sanity.io/files/vc07edlh/production/${id}.pdf?dl=${encodeURIComponent(name)}.pdf`,
});

export const OFFICIAL_PDFS = [
  pdf('US', '024751665e12163130085836650f4f7387e2de0a'),
  pdf('UK', '65522db9232bae6a68736d6fa3090fba80608866'),
  pdf('Canada', 'aebe179f48647d7326e34e400bca8226b9df1028'),
  pdf('Australia', 'c11c33502bd66301b7baf9dda668a10676a3cbf2'),
  pdf('International', '122b1be2aa8a77f625e07277e4a7f247fa853889'),
  pdf('Family', 'aae064add091655a7bca35a9df27e57d6a7ccfc7'),
];
