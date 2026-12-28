import { generateRoomCode, prepareRoomDeck, validateDeck } from '../shared/game';
import type { DeckData, RoomSettings } from '../shared/types';
import { avatarMatch } from './avatarMatch';

export { RoomDO } from './RoomDO';

export interface Env {
  ROOMS: DurableObjectNamespace;
  ASSETS: Fetcher;
  AVATAR_GEMINI_KEY?: string;
  AVATAR_LIMITER: RateLimit;
}

const MAX_PACKS = 8;
const MAX_CREATE_BYTES = 512 * 1024;

function normalizeCode(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const { pathname } = url;

    if (pathname === '/api/health') {
      return Response.json({ ok: true });
    }

    if (pathname === '/api/avatar-match') {
      return avatarMatch(request, env.AVATAR_GEMINI_KEY, env.AVATAR_LIMITER);
    }

    if (pathname === '/api/rooms' && request.method === 'POST') {
      const contentLength = Number(request.headers.get('content-length') || '0');
      if (Number.isFinite(contentLength) && contentLength > MAX_CREATE_BYTES) {
        return Response.json({ error: 'Deck payload is too large (max 512 KB).' }, { status: 413 });
      }

      const rawText = await request.text();
      if (rawText.length > MAX_CREATE_BYTES) {
        return Response.json({ error: 'Deck payload is too large (max 512 KB).' }, { status: 413 });
      }

      let body: {
        hostId?: string;
        hostSecret?: string;
        hostName?: string;
        packs?: DeckData[];
        settings?: Partial<RoomSettings>;
      };

      try {
        body = JSON.parse(rawText) as typeof body;
      } catch {
        return Response.json({ error: 'Invalid request body.' }, { status: 400 });
      }

      const hostId = typeof body.hostId === 'string' ? body.hostId.trim() : '';
      const hostSecret = typeof body.hostSecret === 'string' ? body.hostSecret.trim() : undefined;
      const hostName = typeof body.hostName === 'string' ? body.hostName.trim() : '';
      if (!hostId || !hostName) {
        return Response.json({ error: 'Enter your name.' }, { status: 400 });
      }

      const packs = body.packs;
      if (!Array.isArray(packs) || !packs.length) {
        return Response.json({ error: 'Choose at least one pack.' }, { status: 400 });
      }
      if (packs.length > MAX_PACKS) {
        return Response.json({ error: `Choose up to ${MAX_PACKS} packs.` }, { status: 400 });
      }
      for (const pack of packs) {
        const err = validateDeck(pack);
        if (err) return Response.json({ error: err }, { status: 400 });
      }
      const selection = prepareRoomDeck(packs);

      for (let attempt = 0; attempt < 5; attempt++) {
        const code = generateRoomCode();
        const stub = env.ROOMS.get(env.ROOMS.idFromName(code));
        const initRes = await stub.fetch('https://room.internal/init', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            code,
            hostId,
            hostSecret,
            hostName,
            ...selection,
            settings: body.settings,
          }),
        });

        if (initRes.status === 409) continue;
        return initRes;
      }

      return Response.json({ error: 'Could not allocate room code. Try again.' }, { status: 503 });
    }

    const metaMatch = pathname.match(/^\/api\/rooms\/([A-Za-z0-9]{4,6})$/);
    if (metaMatch && request.method === 'GET') {
      const code = normalizeCode(metaMatch[1]);
      const stub = env.ROOMS.get(env.ROOMS.idFromName(code));
      return stub.fetch('https://room.internal/meta');
    }

    const wsMatch = pathname.match(/^\/ws\/([A-Za-z0-9]{4,6})$/);
    if (wsMatch) {
      const code = normalizeCode(wsMatch[1]);
      const stub = env.ROOMS.get(env.ROOMS.idFromName(code));
      const doUrl = new URL(request.url);
      doUrl.hostname = 'room.internal';
      doUrl.pathname = '/ws';
      return stub.fetch(new Request(doUrl.toString(), request));
    }

    return env.ASSETS.fetch(request);
  },
};
