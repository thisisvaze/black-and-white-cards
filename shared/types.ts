export interface BlackCard {
  id: string;
  text: string;
  pick: 1 | 2 | 3;
}

export interface WhiteCard {
  id: string;
  text: string;
}

export interface DeckData {
  id: string;
  name: string;
  source?: string;
  black: BlackCard[];
  white: WhiteCard[];
}

export type GamePhase = 'lobby' | 'playing' | 'judging' | 'round_end' | 'game_over';

export interface Player {
  id: string;
  name: string;
  avatar?: number;
  score: number;
  connected: boolean;
  isBot?: boolean;
  joinedAt: number;
}

export interface Submission {
  submissionId: string;
  playerId: string;
  cards: WhiteCard[];
}

export interface PublicSubmission {
  submissionId: string;
  cards: WhiteCard[] | null;
  cardCount: number;
  revealed: boolean;
  /** Only populated once phase is round_end or game_over */
  playerId?: string;
  playerName?: string;
  isWinner?: boolean;
}

export interface RoundResult {
  round: number;
  blackCard: BlackCard;
  winningCards: WhiteCard[];
  winnerId: string;
  winnerName: string;
  judgeId: string;
  judgeName: string;
}

export interface RoomSettings {
  pointsToWin: 5 | 7 | 10;
  useBot: boolean;
}

/** Full authoritative state stored in the Durable Object */
export interface RoomState {
  code: string;
  createdAt: number;
  updatedAt: number;
  phase: GamePhase;
  hostId: string;
  deckId: string;
  deckName: string;
  packNames?: string[];
  blackDeckSize: number;
  whiteDeckSize: number;
  settings: RoomSettings;
  players: Player[];
  round: number;
  judgeId: string | null;
  /** Private per-player reconnect secrets (never broadcast to clients) */
  playerSecrets: Record<string, string>;
  currentBlackCard: BlackCard | null;
  /** Map of playerId -> hand of white cards */
  hands: Record<string, WhiteCard[]>;
  /** Replacement cards at the front of each hand, carried through a Judge turn. */
  replacementCounts?: Record<string, number>;
  /** Private per-game balance. Players without an entry have both shuffles. */
  shufflesLeft?: Record<string, number>;
  /** Current round submissions (shuffled on transition to judging) */
  submissions: Submission[];
  /** Selected winning submissionId during judging (optional preview) */
  lastResult: RoundResult | null;
  winnerPlayerId: string | null;
  /** Draw piles and discard piles */
  blackPile: BlackCard[];
  blackDiscard: BlackCard[];
  whitePile: WhiteCard[];
  whiteDiscard: WhiteCard[];
}

/** Sanitized state broadcast to a specific player */
export interface ClientRoomState {
  code: string;
  phase: GamePhase;
  hostId: string;
  deckId: string;
  deckName: string;
  packNames?: string[];
  blackDeckSize: number;
  whiteDeckSize: number;
  settings: RoomSettings;
  players: Player[];
  round: number;
  judgeId: string | null;
  currentBlackCard: BlackCard | null;
  you: {
    id: string;
    name: string;
    avatar?: number;
    isHost: boolean;
    isJudge: boolean;
    hand: WhiteCard[];
    newCardCount: number;
    shufflesLeft: number;
    canShuffle: boolean;
    hasSubmitted: boolean;
    submittedCards: WhiteCard[] | null;
  } | null;
  submittedCount: number;
  expectedSubmissions: number;
  submissions: PublicSubmission[];
  lastResult: RoundResult | null;
  winnerPlayerId: string | null;
}

export type ClientMessage =
  | { type: 'join'; playerId: string; name: string }
  | { type: 'rename'; name: string; avatar?: number }
  | { type: 'update_settings'; settings: Partial<RoomSettings> }
  | { type: 'swap_deck'; deck: DeckData }
  | { type: 'kick'; targetPlayerId: string }
  | { type: 'start_game' }
  | { type: 'shuffle_hand'; round: number; shufflesLeft: number }
  | { type: 'play_cards'; cardIds: string[] }
  | { type: 'pick_winner'; submissionId: string }
  | { type: 'next_round' }
  | { type: 'play_again' }
  | { type: 'ping' };

export type ServerMessage =
  | { type: 'state'; state: ClientRoomState }
  | { type: 'error'; message: string }
  | { type: 'kicked' }
  | { type: 'pong' };
