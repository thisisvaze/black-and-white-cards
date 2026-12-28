import type {
  ClientMessage,
  ClientRoomState,
  DeckData,
  RoomSettings,
  ServerMessage,
} from '../../shared/types';

export async function createRoom(params: {
  hostId: string;
  hostSecret?: string;
  hostName: string;
  packs: DeckData[];
  settings?: Partial<RoomSettings>;
}): Promise<{ code: string; deckName: string; blackCount: number; whiteCount: number }> {
  const res = await fetch('/api/rooms', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });

  let payload: unknown = null;
  try {
    payload = await res.json();
  } catch {
    // Non-JSON response
  }

  if (!res.ok) {
    const msg =
      payload && typeof payload === 'object' && 'error' in payload && typeof (payload as { error: unknown }).error === 'string'
        ? (payload as { error: string }).error
        : `Failed to create room (${res.status})`;
    throw new Error(msg);
  }

  return payload as { code: string; deckName: string; blackCount: number; whiteCount: number };
}

export async function fetchRoomMeta(
  code: string
): Promise<{ code: string; deckName: string; phase: string; playerCount: number }> {
  const normalized = code.trim().toUpperCase();
  const res = await fetch(`/api/rooms/${encodeURIComponent(normalized)}`);

  let payload: unknown = null;
  try {
    payload = await res.json();
  } catch {
    // Non-JSON response
  }

  if (!res.ok) {
    if (res.status === 404) {
      const msg =
        payload && typeof payload === 'object' && 'error' in payload && typeof (payload as { error: unknown }).error === 'string'
          ? (payload as { error: string }).error
          : `Room "${normalized}" not found. Check the code and try again.`;
      throw new Error(msg);
    }
    const msg =
      payload && typeof payload === 'object' && 'error' in payload && typeof (payload as { error: unknown }).error === 'string'
        ? (payload as { error: string }).error
        : `Failed to check room (${res.status})`;
    throw new Error(msg);
  }

  return payload as { code: string; deckName: string; phase: string; playerCount: number };
}

export type SocketStatus = 'connecting' | 'open' | 'reconnecting' | 'closed';

export class RoomSocket {
  private readonly code: string;
  private readonly playerId: string;
  private readonly secret?: string;
  private name: string;
  private avatar: number;
  private readonly onState: (state: ClientRoomState) => void;
  private readonly onError: (msg: string) => void;
  private readonly onKicked: () => void;
  private readonly onStatus: (status: SocketStatus) => void;

  private ws: WebSocket | null = null;
  private pingTimer: number | null = null;
  private reconnectTimer: number | null = null;
  private attempt = 0;
  private closedByClient = false;

  private readonly handleVisibility = () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
      this.reconnectNow();
    }
  };

  private readonly handleOnline = () => {
    this.reconnectNow();
  };

  constructor(opts: {
    code: string;
    playerId: string;
    secret?: string;
    name: string;
    avatar: number;
    onState: (state: ClientRoomState) => void;
    onError: (msg: string) => void;
    onKicked: () => void;
    onStatus: (status: SocketStatus) => void;
  }) {
    this.code = opts.code.trim().toUpperCase();
    this.playerId = opts.playerId;
    this.secret = opts.secret;
    this.name = opts.name;
    this.avatar = opts.avatar;
    this.onState = opts.onState;
    this.onError = opts.onError;
    this.onKicked = opts.onKicked;
    this.onStatus = opts.onStatus;

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.handleVisibility);
    }
    if (typeof window !== 'undefined') {
      window.addEventListener('online', this.handleOnline);
    }

    this.connect(false);
  }

  private connect(isReconnect: boolean): void {
    if (this.closedByClient) return;
    this.clearReconnectTimer();
    this.clearPingTimer();

    if (this.ws) {
      try {
        this.ws.onopen = null;
        this.ws.onmessage = null;
        this.ws.onerror = null;
        this.ws.onclose = null;
        this.ws.close();
      } catch {
        // Ignore
      }
      this.ws = null;
    }

    this.onStatus(isReconnect ? 'reconnecting' : 'connecting');

    const proto = typeof location !== 'undefined' && location.protocol === 'https:' ? 'wss:' : 'ws:';
    const host = typeof location !== 'undefined' ? location.host : 'localhost';
    const secretParam = this.secret ? `&secret=${encodeURIComponent(this.secret)}` : '';
    const url = `${proto}//${host}/ws/${encodeURIComponent(this.code)}?playerId=${encodeURIComponent(this.playerId)}&name=${encodeURIComponent(this.name)}&avatar=${this.avatar}${secretParam}`;

    const ws = new WebSocket(url);
    this.ws = ws;

    ws.onopen = () => {
      if (this.ws !== ws || this.closedByClient) return;
      this.attempt = 0;
      this.onStatus('open');
      this.startPing();
    };

    ws.onmessage = (event) => {
      if (this.ws !== ws || this.closedByClient) return;
      try {
        const msg = JSON.parse(String(event.data)) as ServerMessage;
        if (msg.type === 'state') {
          if (msg.state.you) {
            this.name = msg.state.you.name;
            this.avatar = msg.state.you.avatar ?? this.avatar;
          }
          this.onState(msg.state);
        } else if (msg.type === 'error') {
          this.onError(msg.message);
        } else if (msg.type === 'kicked') {
          this.closedByClient = true;
          this.cleanupListeners();
          this.clearPingTimer();
          this.clearReconnectTimer();
          try {
            ws.close(1000, 'Kicked');
          } catch {
            // Ignore
          }
          this.onStatus('closed');
          this.onKicked();
        }
      } catch {
        // Ignore malformed server message
      }
    };

    ws.onerror = () => {
      // Close event will handle reconnection
    };

    ws.onclose = (event) => {
      if (this.ws !== ws) return;
      this.clearPingTimer();
      this.ws = null;

      if (this.closedByClient || event.code === 4001 || event.code === 4003) {
        this.closedByClient = true;
        this.cleanupListeners();
        this.onStatus('closed');
        return;
      }

      this.onStatus('reconnecting');
      const delay = Math.min(4000, 500 * Math.pow(2, this.attempt));
      this.attempt += 1;
      this.reconnectTimer = window.setTimeout(() => {
        this.connect(true);
      }, delay);
    };
  }

  private reconnectNow(): void {
    if (this.closedByClient) return;
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }
    this.attempt = 0;
    this.connect(true);
  }

  private startPing(): void {
    this.clearPingTimer();
    this.pingTimer = window.setInterval(() => {
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        this.send({ type: 'ping' });
      }
    }, 25_000);
  }

  private clearPingTimer(): void {
    if (this.pingTimer !== null) {
      window.clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private cleanupListeners(): void {
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.handleVisibility);
    }
    if (typeof window !== 'undefined') {
      window.removeEventListener('online', this.handleOnline);
    }
  }

  send(msg: ClientMessage): boolean {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
      return true;
    }
    return false;
  }

  close(): void {
    this.closedByClient = true;
    this.cleanupListeners();
    this.clearPingTimer();
    this.clearReconnectTimer();
    if (this.ws) {
      try {
        this.ws.onopen = null;
        this.ws.onmessage = null;
        this.ws.onerror = null;
        this.ws.onclose = null;
        this.ws.close(1000, 'Client closed');
      } catch {
        // Ignore
      }
      this.ws = null;
    }
    this.onStatus('closed');
  }
}
