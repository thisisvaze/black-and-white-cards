import { DurableObject } from 'cloudflare:workers';
import {
  createRoomState,
  joinPlayer,
  kickPlayer,
  nextRound,
  pickWinner,
  playAgain,
  playCards,
  renamePlayer,
  setPlayerConnected,
  shuffleHand,
  startGame,
  swapDeck,
  toClientState,
  updateSettings,
  validateDeck,
} from '../shared/game';
import type { ClientMessage, DeckData, RoomSettings, RoomState, ServerMessage } from '../shared/types';

interface SocketMeta {
  playerId: string;
}

const ROOM_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_INIT_BYTES = 512 * 1024;
const MAX_WS_BYTES = 512 * 1024;
const MAX_STATE_BYTES = 1024 * 1024;

export class RoomDO extends DurableObject<Record<string, unknown>> {
  private stateCache: RoomState | null = null;
  private tableReady = false;

  constructor(ctx: DurableObjectState, env: Record<string, unknown>) {
    super(ctx, env);
    this.ctx.setWebSocketAutoResponse(
      new WebSocketRequestResponsePair(JSON.stringify({ type: 'ping' }), JSON.stringify({ type: 'pong' }))
    );
  }

  private ensureTable(): void {
    if (this.tableReady) return;
    this.ctx.storage.sql.exec(
      `CREATE TABLE IF NOT EXISTS room_state (id INTEGER PRIMARY KEY CHECK (id = 1), json TEXT NOT NULL)`
    );
    this.tableReady = true;
  }

  private hasTable(): boolean {
    if (this.tableReady) return true;
    const rows = this.ctx.storage.sql
      .exec<{ name: string }>(`SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'room_state'`)
      .toArray();
    if (rows.length > 0) {
      this.tableReady = true;
      return true;
    }
    return false;
  }

  private loadState(): RoomState | null {
    if (this.stateCache) return this.stateCache;
    if (!this.hasTable()) return null;
    const rows = this.ctx.storage.sql.exec<{ json: string }>(`SELECT json FROM room_state WHERE id = 1`).toArray();
    if (rows.length === 0) return null;
    try {
      this.stateCache = JSON.parse(rows[0].json) as RoomState;
      return this.stateCache;
    } catch {
      return null;
    }
  }

  private saveState(state: RoomState): boolean {
    const serialized = JSON.stringify(state);
    if (serialized.length > MAX_STATE_BYTES) {
      return false;
    }
    try {
      this.ensureTable();
      this.ctx.storage.sql.exec(`INSERT OR REPLACE INTO room_state (id, json) VALUES (1, ?)`, serialized);
      // Only update in-memory cache after storage write succeeds
      this.stateCache = state;
      void this.ctx.storage.setAlarm(Date.now() + ROOM_TTL_MS);
      return true;
    } catch {
      this.stateCache = null;
      return false;
    }
  }

  async alarm(): Promise<void> {
    const state = this.loadState();
    if (!state) return;
    if (Date.now() - state.updatedAt >= ROOM_TTL_MS && this.ctx.getWebSockets().length === 0) {
      this.ensureTable();
      this.ctx.storage.sql.exec(`DELETE FROM room_state`);
      this.stateCache = null;
    } else {
      await this.ctx.storage.setAlarm(Date.now() + ROOM_TTL_MS);
    }
  }

  private send(ws: WebSocket, msg: ServerMessage): void {
    try {
      ws.send(JSON.stringify(msg));
    } catch {
      // Socket already closed
    }
  }

  private broadcast(state: RoomState): void {
    for (const ws of this.ctx.getWebSockets()) {
      const meta = ws.deserializeAttachment() as SocketMeta | null;
      const clientState = toClientState(state, meta?.playerId ?? null);
      this.send(ws, { type: 'state', state: clientState });
    }
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    // Internal init from Worker POST /api/rooms
    if (url.pathname === '/init' && request.method === 'POST') {
      const text = await request.text();
      if (text.length > MAX_INIT_BYTES) {
        return Response.json({ error: 'Deck payload is too large.' }, { status: 413 });
      }

      let body: {
        code?: string;
        hostId?: string;
        hostSecret?: string;
        hostName?: string;
        deck?: DeckData;
        packNames?: string[];
        settings?: Partial<RoomSettings>;
      };
      try {
        body = JSON.parse(text) as typeof body;
      } catch {
        return Response.json({ error: 'Invalid room payload.' }, { status: 400 });
      }

      if (!body.code || !body.hostId || !body.hostName || !body.deck) {
        return Response.json({ error: 'Missing required room fields.' }, { status: 400 });
      }

      const deckError = validateDeck(body.deck);
      if (deckError) {
        return Response.json({ error: deckError }, { status: 400 });
      }

      // Synchronous check-and-insert after all awaits to avoid concurrent init overwrite
      if (this.loadState()) {
        return Response.json({ error: 'Room code already exists.' }, { status: 409 });
      }

      const state = createRoomState({
        code: body.code,
        hostId: body.hostId,
        hostSecret: body.hostSecret,
        hostName: body.hostName,
        deck: body.deck,
        packNames: body.packNames,
        settings: body.settings,
      });

      if (!this.saveState(state)) {
        return Response.json({ error: 'Deck is too large to store.' }, { status: 413 });
      }

      return Response.json({
        code: state.code,
        deckName: state.deckName,
        blackCount: state.blackDeckSize,
        whiteCount: state.whiteDeckSize,
      });
    }

    // Room existence + metadata check (does NOT create SQLite table for missing rooms)
    if (url.pathname === '/meta' && request.method === 'GET') {
      const state = this.loadState();
      if (!state) {
        return Response.json({ error: 'Room not found.' }, { status: 404 });
      }
      return Response.json({
        code: state.code,
        deckName: state.deckName,
        phase: state.phase,
        playerCount: state.players.filter((p) => !p.isBot).length,
      });
    }

    // WebSocket upgrade
    if (request.headers.get('Upgrade')?.toLowerCase() === 'websocket') {
      const state = this.loadState();
      if (!state) {
        return new Response('Room not found', { status: 404 });
      }

      const playerId = url.searchParams.get('playerId')?.trim() || '';
      const secret = url.searchParams.get('secret')?.trim() || undefined;
      const name = url.searchParams.get('name')?.trim() || '';
      const avatar = url.searchParams.get('avatar');

      if (!playerId) {
        return new Response('Missing playerId', { status: 400 });
      }

      const draft = structuredClone(state);
      const result = joinPlayer(draft, playerId, name, Date.now(), Math.random, secret,
        avatar === null ? undefined : Number(avatar));

      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);

      this.ctx.acceptWebSocket(server);
      server.serializeAttachment({ playerId } satisfies SocketMeta);

      if (result.error) {
        this.send(server, { type: 'error', message: result.error });
        server.close(4001, result.error);
        return new Response(null, { status: 101, webSocket: client });
      }

      if (!this.saveState(draft)) {
        this.send(server, { type: 'error', message: 'Failed to save room state.' });
        server.close(1011, 'Storage error');
        return new Response(null, { status: 101, webSocket: client });
      }
      this.broadcast(draft);

      return new Response(null, { status: 101, webSocket: client });
    }

    return new Response('Not found', { status: 404 });
  }

  async webSocketMessage(ws: WebSocket, raw: ArrayBuffer | string): Promise<void> {
    if (typeof raw !== 'string') return;
    if (raw.length > MAX_WS_BYTES) {
      this.send(ws, { type: 'error', message: 'Message too large.' });
      return;
    }

    let msg: ClientMessage;
    try {
      msg = JSON.parse(raw) as ClientMessage;
    } catch {
      this.send(ws, { type: 'error', message: 'Invalid message.' });
      return;
    }

    if (!msg || typeof msg !== 'object' || typeof msg.type !== 'string') {
      this.send(ws, { type: 'error', message: 'Invalid message.' });
      return;
    }

    if (msg.type === 'ping') {
      this.send(ws, { type: 'pong' });
      return;
    }

    const state = this.loadState();
    if (!state) {
      this.send(ws, { type: 'error', message: 'Room expired.' });
      return;
    }

    const meta = ws.deserializeAttachment() as SocketMeta | null;
    const playerId = meta?.playerId;
    if (!playerId) {
      this.send(ws, { type: 'error', message: 'Not joined.' });
      return;
    }

    const draft = structuredClone(state);
    let result: { error?: string } = {};
    let kickedTargetId: string | null = null;

    switch (msg.type) {
      case 'rename':
        if (typeof msg.name !== 'string') {
          this.send(ws, { type: 'error', message: 'Invalid name.' });
          return;
        }
        result = renamePlayer(draft, playerId, msg.name, Date.now(), msg.avatar);
        break;
      case 'join':
        if (typeof msg.name !== 'string') {
          this.send(ws, { type: 'error', message: 'Invalid name.' });
          return;
        }
        result = joinPlayer(draft, playerId, msg.name, Date.now(), Math.random, draft.playerSecrets[playerId]);
        break;
      case 'update_settings':
        if (!msg.settings || typeof msg.settings !== 'object') {
          this.send(ws, { type: 'error', message: 'Invalid settings.' });
          return;
        }
        result = updateSettings(draft, playerId, msg.settings);
        break;
      case 'swap_deck':
        result = swapDeck(draft, playerId, msg.deck);
        break;
      case 'kick':
        if (typeof msg.targetPlayerId !== 'string') {
          this.send(ws, { type: 'error', message: 'Invalid player.' });
          return;
        }
        result = kickPlayer(draft, playerId, msg.targetPlayerId);
        if (!result.error) kickedTargetId = msg.targetPlayerId;
        break;
      case 'start_game':
        result = startGame(draft, playerId);
        break;
      case 'shuffle_hand':
        result = shuffleHand(draft, playerId, msg);
        break;
      case 'play_cards':
        result = playCards(draft, playerId, msg.cardIds);
        break;
      case 'pick_winner':
        if (typeof msg.submissionId !== 'string') {
          this.send(ws, { type: 'error', message: 'Invalid submission.' });
          return;
        }
        result = pickWinner(draft, playerId, msg.submissionId);
        break;
      case 'next_round':
        result = nextRound(draft, playerId);
        break;
      case 'play_again':
        result = playAgain(draft, playerId);
        break;
      default:
        this.send(ws, { type: 'error', message: 'Unknown action.' });
        return;
    }

    if (result.error) {
      this.send(ws, { type: 'error', message: result.error });
      return;
    }

    if (!this.saveState(draft)) {
      this.send(ws, { type: 'error', message: 'Failed to save state.' });
      return;
    }

    if (kickedTargetId) {
      for (const sock of this.ctx.getWebSockets()) {
        const sMeta = sock.deserializeAttachment() as SocketMeta | null;
        if (sMeta?.playerId === kickedTargetId) {
          this.send(sock, { type: 'kicked' });
          try {
            sock.close(4003, 'Kicked by host');
          } catch {
            // ignore
          }
        }
      }
    }

    this.broadcast(draft);
  }

  private handleDisconnect(ws: WebSocket): void {
    const meta = ws.deserializeAttachment() as SocketMeta | null;
    if (!meta?.playerId) return;

    const state = this.loadState();
    if (!state) return;

    const stillConnected = this.ctx.getWebSockets().some((other) => {
      if (other === ws) return false;
      const otherMeta = other.deserializeAttachment() as SocketMeta | null;
      return otherMeta?.playerId === meta.playerId;
    });

    if (!stillConnected) {
      const draft = structuredClone(state);
      setPlayerConnected(draft, meta.playerId, false);
      if (this.saveState(draft)) {
        this.broadcast(draft);
      }
    }
  }

  async webSocketClose(ws: WebSocket, code: number, reason: string): Promise<void> {
    try {
      ws.close(code, reason);
    } catch {
      // ignore
    }
    this.handleDisconnect(ws);
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    this.handleDisconnect(ws);
  }
}
