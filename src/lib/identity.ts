import { BASE_FACE_COUNT, isAvatarId } from '../../shared/game';

const KEYS = {
  playerId: 'bwc_player_id',
  playerSecret: 'bwc_player_secret',
  playerName: 'bwc_player_name',
  avatar: 'bwc_avatar',
  theme: 'bwc_theme',
  lastRoom: 'bwc_last_room',
  browsedHand: 'bwc_browsed_hand',
} as const;

const memoryStore = new Map<string, string>();

function readStorage(key: string): string | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage.getItem(key);
    }
  } catch {
    // Ignore storage errors (e.g. private browsing)
  }
  return memoryStore.get(key) ?? null;
}

function writeStorage(key: string, value: string | null): void {
  if (value === null) {
    memoryStore.delete(key);
  } else {
    memoryStore.set(key, value);
  }
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      if (value === null) {
        window.localStorage.removeItem(key);
      } else {
        window.localStorage.setItem(key, value);
      }
    }
  } catch {
    // Ignore storage errors
  }
}

function generateUuid(): string {
  const c = typeof globalThis !== 'undefined' ? globalThis.crypto : undefined;
  if (c && typeof c.randomUUID === 'function') {
    return c.randomUUID();
  }
  if (c && typeof c.getRandomValues === 'function') {
    const bytes = new Uint8Array(16);
    c.getRandomValues(bytes);
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0'));
    return `${hex.slice(0, 4).join('')}-${hex.slice(4, 6).join('')}-${hex.slice(6, 8).join('')}-${hex.slice(8, 10).join('')}-${hex.slice(10, 16).join('')}`;
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (ch) => {
    const r = (Math.random() * 16) | 0;
    const v = ch === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export function getPlayerId(): string {
  const existing = readStorage(KEYS.playerId);
  if (existing && existing.trim().length > 0) {
    return existing;
  }
  const id = generateUuid();
  writeStorage(KEYS.playerId, id);
  return id;
}

export function getPlayerSecret(): string {
  const existing = readStorage(KEYS.playerSecret);
  if (existing && existing.trim().length > 0) {
    return existing;
  }
  const secret = generateUuid();
  writeStorage(KEYS.playerSecret, secret);
  return secret;
}

export function getSavedName(): string {
  return readStorage(KEYS.playerName) ?? '';
}

export function saveName(name: string): void {
  writeStorage(KEYS.playerName, name.trim());
}

export function getSavedAvatar(): number {
  const stored = readStorage(KEYS.avatar);
  const id = stored?.trim() ? Number(stored) : null;
  return isAvatarId(id) ? id : Math.floor(Math.random() * BASE_FACE_COUNT);
}

export function saveAvatar(id: number): void {
  writeStorage(KEYS.avatar, String(id));
}

export type Theme = 'dark' | 'light' | 'auto';

export function getSavedTheme(): Theme {
  const raw = readStorage(KEYS.theme);
  return raw === 'dark' || raw === 'light' ? raw : 'auto';
}

export function saveTheme(theme: Theme): void {
  writeStorage(KEYS.theme, theme);
}

export function hasBrowsedHand(): boolean {
  return readStorage(KEYS.browsedHand) === '1';
}

export function markHandBrowsed(): void {
  writeStorage(KEYS.browsedHand, '1');
}

export function getSavedRoom(): string | null {
  const raw = readStorage(KEYS.lastRoom);
  return raw && raw.trim().length > 0 ? raw.trim().toUpperCase() : null;
}

export function saveRoom(code: string | null): void {
  writeStorage(KEYS.lastRoom, code ? code.trim().toUpperCase() : null);
}
