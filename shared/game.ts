import type {
  BlackCard,
  ClientRoomState,
  DeckData,
  Player,
  PublicSubmission,
  RoomSettings,
  RoomState,
  WhiteCard,
} from './types';

export const DEFAULT_HAND_SIZE = 7;
const SHUFFLES_PER_GAME = 2;
export const BOT_ID = '__bot__';
export const MAX_PLAYERS = 12;
export const MAX_BLACK_CARDS = 500;
export const MAX_WHITE_CARDS = 2000;
export const MAX_CARD_TEXT_LEN = 300;
export const AVATAR_STYLES = 32;
export const AVATAR_EXPRESSIONS = 12;
// The first 384 IDs are the original portraits. Each new block adds a layer
// to the same set of faces so old saves and room snapshots still look the same.
export const BASE_FACE_COUNT = AVATAR_STYLES * AVATAR_EXPRESSIONS;
export const ACCESSORY_COUNT = 8;
export const AVATAR_COUNT = BASE_FACE_COUNT * (1 + ACCESSORY_COUNT);

export function baseFace(id: number): number {
  return id % BASE_FACE_COUNT;
}

export function accessoryId(id: number): number {
  return Math.floor(id / BASE_FACE_COUNT);
}

export function shuffleAccessory(id: number, rng: Rng = Math.random): number {
  const current = accessoryId(id);
  const roll = 1 + Math.floor(rng() * (current === 0 ? ACCESSORY_COUNT : ACCESSORY_COUNT - 1));
  const next = current && roll >= current ? roll + 1 : roll;
  return baseFace(id) + BASE_FACE_COUNT * next;
}

export function isAvatarId(id: unknown): id is number {
  return typeof id === 'number' && Number.isInteger(id) && id >= 0 && id < AVATAR_COUNT;
}

export type Rng = () => number;

export function shuffle<T>(items: readonly T[], rng: Rng = Math.random): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export function sanitizeName(raw: string): string {
  const trimmed = raw.replace(/\s+/g, ' ').trim();
  return trimmed.slice(0, 20);
}

export function generateRoomCode(rng: Rng = Math.random): string {
  const alphabet = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 4; i++) {
    code += alphabet[Math.floor(rng() * alphabet.length)];
  }
  return code;
}

export function validateDeck(deck: DeckData): string | null {
  if (!deck || typeof deck !== 'object' || typeof deck.name !== 'string' || !deck.name.trim()) {
    return 'Deck needs a name.';
  }
  if (!Array.isArray(deck.black) || deck.black.length < 5) {
    return 'Deck needs at least 5 black cards.';
  }
  if (deck.black.length > MAX_BLACK_CARDS) {
    return `Deck has too many black cards (max ${MAX_BLACK_CARDS}).`;
  }
  if (!Array.isArray(deck.white) || deck.white.length < 25) {
    return 'Deck needs at least 25 white cards.';
  }
  if (deck.white.length > MAX_WHITE_CARDS) {
    return `Deck has too many white cards (max ${MAX_WHITE_CARDS}).`;
  }

  for (const c of deck.black) {
    if (!c || typeof c.text !== 'string' || !c.text.trim()) {
      return 'Deck contains an invalid black card.';
    }
    if (c.text.trim().length > MAX_CARD_TEXT_LEN) {
      return 'A black card is too long.';
    }
  }
  for (const c of deck.white) {
    if (!c || typeof c.text !== 'string' || !c.text.trim()) {
      return 'Deck contains an invalid white card.';
    }
    if (c.text.trim().length > MAX_CARD_TEXT_LEN) {
      return 'A white card is too long.';
    }
  }
  return null;
}

function uniqueCards<T extends { text: string }>(cards: T[]): T[] {
  const seen = new Set<string>();
  return cards.filter(({ text }) => {
    const key = text.trim().replace(/\s+/g, ' ').toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

// Regional packs overlap significantly. Merge before assigning room-wide IDs and shuffling.
export function prepareRoomDeck(packs: DeckData[]): { deck: DeckData; packNames?: string[] } {
  if (!packs.length) throw new Error('Choose at least one pack.');
  if (packs.length === 1) return { deck: packs[0] };
  return {
    deck: {
      id: 'mixed',
      name: `${packs.length} packs`,
      black: uniqueCards(packs.flatMap((pack) => pack.black)),
      white: uniqueCards(packs.flatMap((pack) => pack.white)),
    },
    packNames: packs.map((pack) => pack.name.trim().slice(0, 40)),
  };
}

function normalizeDeckCards(deck: DeckData): { black: BlackCard[]; white: WhiteCard[] } {
  // Always generate guaranteed-unique IDs per deck load
  const black: BlackCard[] = deck.black.map((c, idx) => ({
    id: `b-${idx + 1}`,
    text: c.text.trim().slice(0, MAX_CARD_TEXT_LEN),
    pick: c.pick === 3 ? 3 : c.pick === 2 ? 2 : 1,
  }));
  const white: WhiteCard[] = deck.white.map((c, idx) => ({
    id: `w-${idx + 1}`,
    text: c.text.trim().slice(0, MAX_CARD_TEXT_LEN),
  }));
  return { black, white };
}

export function createRoomState(params: {
  code: string;
  hostId: string;
  hostSecret?: string;
  hostName: string;
  deck: DeckData;
  packNames?: string[];
  settings?: Partial<RoomSettings>;
  now?: number;
  rng?: Rng;
}): RoomState {
  const now = params.now ?? Date.now();
  const rng = params.rng ?? Math.random;
  const hostName = sanitizeName(params.hostName) || 'Host';
  const { black: blackCards, white: whiteCards } = normalizeDeckCards(params.deck);

  const settings: RoomSettings = {
    pointsToWin: params.settings?.pointsToWin ?? 7,
    useBot: params.settings?.useBot ?? false,
  };

  const playerSecrets: Record<string, string> = {};
  if (params.hostSecret) {
    playerSecrets[params.hostId] = params.hostSecret;
  }

  return {
    code: params.code.toUpperCase(),
    createdAt: now,
    updatedAt: now,
    phase: 'lobby',
    hostId: params.hostId,
    deckId: (params.deck.id || 'custom').slice(0, 40),
    deckName: params.deck.name.trim().slice(0, 40),
    packNames: params.packNames,
    blackDeckSize: blackCards.length,
    whiteDeckSize: whiteCards.length,
    settings,
    players: [
      {
        id: params.hostId,
        name: hostName,
        score: 0,
        connected: true,
        joinedAt: now,
      },
    ],
    round: 0,
    judgeId: null,
    playerSecrets,
    currentBlackCard: null,
    hands: {},
    submissions: [],
    lastResult: null,
    winnerPlayerId: null,
    blackPile: shuffle(blackCards, rng),
    blackDiscard: [],
    whitePile: shuffle(whiteCards, rng),
    whiteDiscard: [],
  };
}

function humanPlayers(state: RoomState): Player[] {
  return state.players.filter((p) => !p.isBot);
}

function targetHandSize(state: RoomState): number {
  const humans = Math.max(1, humanPlayers(state).length);
  const reserve = state.players.some((p) => p.isBot) ? 4 : 1;
  const perPlayerMax = Math.floor((state.whiteDeckSize - reserve) / humans);
  return Math.max(3, Math.min(DEFAULT_HAND_SIZE, perPlayerMax));
}

export function getJudge(state: RoomState): Player | null {
  if (state.phase === 'lobby' || !state.judgeId) return null;
  return state.players.find((p) => !p.isBot && p.id === state.judgeId) ?? null;
}

function drawWhiteCards(state: RoomState, count: number, rng: Rng): WhiteCard[] {
  const drawn: WhiteCard[] = [];
  for (let i = 0; i < count; i++) {
    if (state.whitePile.length === 0) {
      if (state.whiteDiscard.length === 0) break;
      state.whitePile = shuffle(state.whiteDiscard, rng);
      state.whiteDiscard = [];
    }
    const card = state.whitePile.pop();
    if (card) drawn.push(card);
  }
  return drawn;
}

function drawBlackCard(state: RoomState, rng: Rng): BlackCard | null {
  if (state.blackPile.length === 0) {
    if (state.blackDiscard.length === 0) return null;
    state.blackPile = shuffle(state.blackDiscard, rng);
    state.blackDiscard = [];
  }
  return state.blackPile.pop() ?? null;
}

function topUpHand(state: RoomState, playerId: string, rng: Rng): void {
  const hand = state.hands[playerId] ?? [];
  const needed = Math.max(0, targetHandSize(state) - hand.length);
  if (needed > 0) {
    const drawn = drawWhiteCards(state, needed, rng);
    // An initial deal is never a replacement, even for a late join or the first Judge.
    if (state.round > 1 && state.hands[playerId] && drawn.length) {
      const counts = (state.replacementCounts ??= {});
      counts[playerId] = (counts[playerId] ?? 0) + drawn.length;
    }
    hand.unshift(...drawn);
  }
  state.hands[playerId] = hand;
}

function recycleCardsToLobby(state: RoomState, now: number, rng: Rng): void {
  if (state.currentBlackCard) {
    state.blackDiscard.push(state.currentBlackCard);
    state.currentBlackCard = null;
  }
  for (const sub of state.submissions) {
    state.whiteDiscard.push(...sub.cards);
  }
  for (const hand of Object.values(state.hands)) {
    state.whiteDiscard.push(...hand);
  }

  state.blackPile = shuffle([...state.blackPile, ...state.blackDiscard], rng);
  state.blackDiscard = [];
  state.whitePile = shuffle([...state.whitePile, ...state.whiteDiscard], rng);
  state.whiteDiscard = [];

  state.submissions = [];
  state.hands = {};
  state.replacementCounts = {};
  state.shufflesLeft = {};
  state.lastResult = null;
  state.winnerPlayerId = null;
  state.judgeId = null;
  state.round = 0;
  state.phase = 'lobby';

  for (const p of state.players) {
    p.score = 0;
  }
  state.players = state.players.filter((p) => !p.isBot);
  state.updatedAt = now;
}

export function joinPlayer(
  state: RoomState,
  playerId: string,
  rawName: string,
  now = Date.now(),
  rng: Rng = Math.random,
  secret?: string,
  avatar?: number
): { error?: string } {
  if (avatar !== undefined && !isAvatarId(avatar)) return { error: 'Invalid avatar.' };
  const existing = state.players.find((p) => p.id === playerId && !p.isBot);
  if (existing) {
    const expectedSecret = state.playerSecrets[playerId];
    if (expectedSecret && secret !== expectedSecret) {
      return { error: 'Session mismatch for player.' };
    }
    if (!expectedSecret && secret) {
      state.playerSecrets[playerId] = secret;
    }
    existing.connected = true;
    if (avatar !== undefined) existing.avatar = avatar;
    const cleaned = sanitizeName(rawName);
    if (cleaned && state.phase === 'lobby') {
      existing.name = cleaned;
    }
    state.updatedAt = now;
    return {};
  }

  const humans = humanPlayers(state);
  if (humans.length >= MAX_PLAYERS) {
    return { error: 'Room is full.' };
  }

  // Ensure enough white cards exist for a late-joining player to get a playable hand
  if (state.phase !== 'lobby') {
    const availableWhite = state.whitePile.length + state.whiteDiscard.length;
    if (availableWhite < 3) {
      return { error: 'Not enough cards left in this deck for another player.' };
    }
  }

  const cleaned = sanitizeName(rawName);
  if (!cleaned) {
    return { error: 'Enter your name.' };
  }

  let finalName = cleaned;
  let suffix = 2;
  const taken = new Set(state.players.map((p) => p.name.toLowerCase()));
  while (taken.has(finalName.toLowerCase())) {
    finalName = `${cleaned.slice(0, 17)} ${suffix++}`;
  }

  const newPlayer: Player = {
    id: playerId,
    name: finalName,
    avatar,
    score: 0,
    connected: true,
    joinedAt: now,
  };

  if (secret) {
    state.playerSecrets[playerId] = secret;
  }

  const botIdx = state.players.findIndex((p) => p.isBot);
  if (botIdx >= 0) {
    state.players.splice(botIdx, 0, newPlayer);
  } else {
    state.players.push(newPlayer);
  }

  if (state.phase !== 'lobby') {
    topUpHand(state, playerId, rng);
  }

  state.updatedAt = now;
  return {};
}

export function renamePlayer(
  state: RoomState,
  playerId: string,
  rawName: string,
  now = Date.now(),
  avatar?: number
): { error?: string } {
  const player = state.players.find((p) => p.id === playerId && !p.isBot);
  if (!player) return { error: 'Player not found.' };
  if (avatar !== undefined && !isAvatarId(avatar)) return { error: 'Invalid avatar.' };
  if (avatar !== undefined && player.avatar !== undefined && baseFace(avatar) !== baseFace(player.avatar)) {
    return { error: 'Choose your face before joining the room.' };
  }
  const name = sanitizeName(rawName);
  if (!name) return { error: 'Enter your name.' };
  if (state.players.some((p) => p.id !== playerId && p.name.toLowerCase() === name.toLowerCase())) {
    return { error: 'That name is taken. Try another.' };
  }
  player.name = name;
  if (avatar !== undefined) player.avatar = avatar;
  if (state.lastResult?.winnerId === playerId) state.lastResult.winnerName = name;
  if (state.lastResult?.judgeId === playerId) state.lastResult.judgeName = name;
  state.updatedAt = now;
  return {};
}

export function setPlayerConnected(state: RoomState, playerId: string, connected: boolean, now = Date.now()): void {
  const p = state.players.find((pl) => pl.id === playerId);
  if (p) {
    p.connected = connected;
    state.updatedAt = now;
  }
}

export function kickPlayer(
  state: RoomState,
  actorId: string,
  targetPlayerId: string,
  now = Date.now(),
  rng: Rng = Math.random
): { error?: string } {
  if (actorId !== state.hostId) return { error: 'Only the host can remove players.' };
  if (targetPlayerId === state.hostId) return { error: 'Host cannot remove themselves.' };

  const idx = state.players.findIndex((p) => p.id === targetPlayerId && !p.isBot);
  if (idx === -1) return { error: 'Player not found.' };

  const humansBefore = humanPlayers(state);
  const oldJudgePos = humansBefore.findIndex((p) => p.id === state.judgeId);
  const wasJudge = state.judgeId === targetPlayerId;

  const hand = state.hands[targetPlayerId];
  if (hand?.length) {
    state.whiteDiscard.push(...hand);
    delete state.hands[targetPlayerId];
  }
  delete state.playerSecrets[targetPlayerId];
  if (state.replacementCounts) delete state.replacementCounts[targetPlayerId];

  state.submissions = state.submissions.filter((s) => {
    if (s.playerId === targetPlayerId) {
      state.whiteDiscard.push(...s.cards);
      return false;
    }
    return true;
  });

  state.players.splice(idx, 1);

  if (state.phase !== 'lobby' && state.phase !== 'game_over') {
    const humansAfter = humanPlayers(state);
    if (humansAfter.length < 2) {
      recycleCardsToLobby(state, now, rng);
      return {};
    } else if (wasJudge) {
      // Pick the next human player in turn order as the new Judge and deal a fresh round
      const nextIdx = oldJudgePos >= 0 ? oldJudgePos % humansAfter.length : 0;
      state.judgeId = humansAfter[nextIdx].id;
      beginRound(state, now, rng);
    } else if (state.phase === 'playing') {
      maybeAdvanceToJudging(state, rng);
    }
  }

  state.updatedAt = now;
  return {};
}

export function updateSettings(
  state: RoomState,
  actorId: string,
  patch: Partial<RoomSettings>,
  now = Date.now()
): { error?: string } {
  if (actorId !== state.hostId) return { error: 'Only the host can change settings.' };
  if (state.phase !== 'lobby') return { error: 'Settings can only be changed in the lobby.' };

  if (patch.pointsToWin === 5 || patch.pointsToWin === 7 || patch.pointsToWin === 10) {
    state.settings.pointsToWin = patch.pointsToWin;
  }
  if (typeof patch.useBot === 'boolean') {
    state.settings.useBot = patch.useBot;
  }
  state.updatedAt = now;
  return {};
}

export function swapDeck(
  state: RoomState,
  actorId: string,
  deck: DeckData,
  now = Date.now(),
  rng: Rng = Math.random
): { error?: string } {
  if (actorId !== state.hostId) return { error: 'Only the host can change the deck.' };
  if (state.phase !== 'lobby') return { error: 'Deck can only be changed in the lobby.' };

  const validationError = validateDeck(deck);
  if (validationError) return { error: validationError };

  const { black: blackCards, white: whiteCards } = normalizeDeckCards(deck);

  state.deckId = (deck.id || 'custom').slice(0, 40);
  state.deckName = deck.name.trim().slice(0, 40);
  delete state.packNames;
  state.blackDeckSize = blackCards.length;
  state.whiteDeckSize = whiteCards.length;
  state.blackPile = shuffle(blackCards, rng);
  state.blackDiscard = [];
  state.whitePile = shuffle(whiteCards, rng);
  state.whiteDiscard = [];
  state.updatedAt = now;
  return {};
}

export function startGame(
  state: RoomState,
  actorId: string,
  now = Date.now(),
  rng: Rng = Math.random
): { error?: string } {
  if (actorId !== state.hostId) return { error: 'Only the host can start the game.' };
  if (state.phase !== 'lobby') return { error: 'Game already started.' };

  const humans = humanPlayers(state);
  if (humans.length < 2) {
    return { error: 'Need at least 2 players to start.' };
  }

  const needsBot = humans.length === 2 || state.settings.useBot;
  const minRequiredWhite = humans.length * 3 + (needsBot ? 3 : 0);
  if (state.whiteDeckSize < minRequiredWhite) {
    return { error: `Deck needs at least ${minRequiredWhite} white cards for ${humans.length} players.` };
  }

  state.players = state.players.filter((p) => !p.isBot);
  if (needsBot) {
    state.settings.useBot = true;
    state.players.push({
      id: BOT_ID,
      name: 'Bot',
      score: 0,
      connected: true,
      isBot: true,
      joinedAt: now,
    });
  }

  for (const p of state.players) {
    p.score = 0;
  }

  state.hands = {};
  state.replacementCounts = {};
  state.shufflesLeft = {};
  for (const p of humans) {
    topUpHand(state, p.id, rng);
  }

  state.round = 0;
  state.judgeId = humans[Math.floor(rng() * humans.length)].id;
  state.lastResult = null;
  state.winnerPlayerId = null;

  beginRound(state, now, rng);
  return {};
}

function beginRound(state: RoomState, now: number, rng: Rng): void {
  if (state.currentBlackCard) {
    state.blackDiscard.push(state.currentBlackCard);
  }
  for (const sub of state.submissions) {
    state.whiteDiscard.push(...sub.cards);
  }

  const nextBlack = drawBlackCard(state, rng);
  if (!nextBlack) {
    state.phase = 'game_over';
    state.updatedAt = now;
    return;
  }

  state.round += 1;
  state.currentBlackCard = nextBlack;
  state.submissions = [];
  state.lastResult = null;
  state.phase = 'playing';

  for (const p of humanPlayers(state)) {
    topUpHand(state, p.id, rng);
  }

  const bot = state.players.find((p) => p.isBot);
  if (bot) {
    const botCards = drawWhiteCards(state, nextBlack.pick, rng);
    if (botCards.length === nextBlack.pick) {
      state.submissions.push({
        submissionId: `sub-${state.round}-bot`,
        playerId: BOT_ID,
        cards: botCards,
      });
    } else if (botCards.length > 0) {
      // Return incomplete draw so cards stay in circulation
      state.whiteDiscard.push(...botCards);
    }
  }

  state.updatedAt = now;
}

function expectedSubmitterIds(state: RoomState): string[] {
  const judge = getJudge(state);
  // Count every non-Judge player consistently with judging advancement
  return state.players.filter((p) => p.id !== judge?.id).map((p) => p.id);
}

function maybeAdvanceToJudging(state: RoomState, rng: Rng): void {
  if (state.phase !== 'playing') return;
  const judge = getJudge(state);
  const nonJudgeHumans = humanPlayers(state).filter((p) => p.id !== judge?.id);
  const submittedIds = new Set(state.submissions.map((s) => s.playerId));

  const allNonJudgeSubmitted =
    nonJudgeHumans.length > 0 && nonJudgeHumans.every((p) => submittedIds.has(p.id));

  if (allNonJudgeSubmitted) {
    state.submissions = shuffle(state.submissions, rng);
    // Use only the shuffled position in judging IDs, never the bot name or submission order.
    state.submissions.forEach((submission, index) => {
      submission.submissionId = `answer-${state.round}-${index}`;
    });
    state.phase = 'judging';
  }
}

function shufflesLeft(state: RoomState, playerId: string): number {
  return state.shufflesLeft?.[playerId] ?? SHUFFLES_PER_GAME;
}

function shuffleHandError(state: RoomState, playerId: string): string | null {
  if (state.phase !== 'playing' || !state.currentBlackCard || playerId === state.judgeId) {
    return 'You can only shuffle when choosing cards.';
  }
  if (state.submissions.some((s) => s.playerId === playerId)) return 'You already played this round.';
  const hand = state.hands[playerId];
  if (!Array.isArray(hand) || !hand.length) return 'No hand to shuffle.';
  if (shufflesLeft(state, playerId) <= 0) return 'No shuffles left this game.';
  if (state.whitePile.length + state.whiteDiscard.length < hand.length) {
    return 'Not enough cards to replace your whole hand.';
  }
  return null;
}

export function shuffleHand(
  state: RoomState,
  playerId: string,
  expected: { round: number; shufflesLeft: number },
  now = Date.now(),
  rng: Rng = Math.random
): { error?: string } {
  const error = shuffleHandError(state, playerId);
  if (error) return { error };
  const remaining = shufflesLeft(state, playerId);
  // A duplicate confirmation or a stale tab must not spend another shuffle.
  if (expected.round !== state.round || expected.shufflesLeft !== remaining) {
    return { error: 'Your hand has changed. Check your cards and try again.' };
  }

  // Draw first so even a recycled pile cannot return any of the current hand.
  const hand = state.hands[playerId];
  state.hands[playerId] = drawWhiteCards(state, hand.length, rng);
  state.whiteDiscard.push(...hand);
  (state.shufflesLeft ??= {})[playerId] = remaining - 1;
  (state.replacementCounts ??= {})[playerId] = state.round > 1 ? hand.length : 0;
  state.updatedAt = now;
  return {};
}

export function playCards(
  state: RoomState,
  playerId: string,
  cardIds: string[],
  now = Date.now(),
  rng: Rng = Math.random
): { error?: string } {
  if (state.phase !== 'playing' || !state.currentBlackCard) {
    return { error: 'Not accepting cards right now.' };
  }
  const judge = getJudge(state);
  if (judge?.id === playerId) {
    return { error: 'The Judge does not play cards.' };
  }
  if (state.submissions.some((s) => s.playerId === playerId)) {
    return { error: 'You already played this round.' };
  }
  if (!Array.isArray(cardIds) || cardIds.some((id) => typeof id !== 'string')) {
    return { error: 'Invalid card selection.' };
  }

  const required = state.currentBlackCard.pick;
  const uniqueIds = [...new Set(cardIds)];
  if (uniqueIds.length !== required || cardIds.length !== required) {
    return { error: `Pick ${required} ${required === 1 ? 'card' : 'cards'}.` };
  }

  const hand = state.hands[playerId] ?? [];
  const chosenCards: WhiteCard[] = [];
  for (const id of cardIds) {
    const found = hand.find((c) => c.id === id);
    if (!found) return { error: 'Card not in your hand.' };
    chosenCards.push(found);
  }

  const chosenSet = new Set(cardIds);
  state.hands[playerId] = hand.filter((c) => !chosenSet.has(c.id));
  if (state.replacementCounts) delete state.replacementCounts[playerId];

  state.submissions.push({
    submissionId: `sub-${state.round}-${state.submissions.length + 1}-${Math.floor(rng() * 1e6)}`,
    playerId,
    cards: chosenCards,
  });

  maybeAdvanceToJudging(state, rng);
  state.updatedAt = now;
  return {};
}

export function pickWinner(
  state: RoomState,
  actorId: string,
  submissionId: string,
  now = Date.now()
): { error?: string } {
  if (state.phase !== 'judging' || !state.currentBlackCard) {
    return { error: 'Not in judging phase.' };
  }
  const judge = getJudge(state);
  if (judge?.id !== actorId) return { error: 'Only the Judge picks the winner.' };

  const sub = state.submissions.find((s) => s.submissionId === submissionId);
  if (!sub) return { error: 'Submission not found.' };

  const winner = state.players.find((p) => p.id === sub.playerId);
  if (!winner) return { error: 'Winning player not found.' };

  winner.score += 1;

  state.lastResult = {
    round: state.round,
    blackCard: state.currentBlackCard,
    winningCards: sub.cards,
    winnerId: winner.id,
    winnerName: winner.name,
    judgeId: judge.id,
    judgeName: judge.name,
  };

  if (winner.score >= state.settings.pointsToWin) {
    state.winnerPlayerId = winner.id;
    state.phase = 'game_over';
  } else {
    state.phase = 'round_end';
  }

  state.updatedAt = now;
  return {};
}

export function nextRound(
  state: RoomState,
  actorId: string,
  now = Date.now(),
  rng: Rng = Math.random
): { error?: string } {
  if (state.phase !== 'round_end') return { error: 'Round is not over.' };
  const judge = getJudge(state);
  if (actorId !== judge?.id && actorId !== state.hostId) {
    return { error: 'Only the Judge or Host can start the next round.' };
  }

  const humans = humanPlayers(state);
  if (humans.length < 2) {
    recycleCardsToLobby(state, now, rng);
    return {};
  }

  const currentIdx = humans.findIndex((p) => p.id === state.judgeId);
  const nextIdx = currentIdx >= 0 ? (currentIdx + 1) % humans.length : 0;
  state.judgeId = humans[nextIdx].id;
  beginRound(state, now, rng);
  return {};
}

export function playAgain(
  state: RoomState,
  actorId: string,
  now = Date.now(),
  rng: Rng = Math.random
): { error?: string } {
  if (actorId !== state.hostId) return { error: 'Only the host can restart.' };
  recycleCardsToLobby(state, now, rng);
  return {};
}

export function toClientState(state: RoomState, viewerId: string | null): ClientRoomState {
  const judge = getJudge(state);
  const viewer = viewerId ? state.players.find((p) => p.id === viewerId && !p.isBot) ?? null : null;
  const viewerSub = viewer ? state.submissions.find((s) => s.playerId === viewer.id) ?? null : null;

  const showAuthors = state.phase === 'round_end' || state.phase === 'game_over';
  const showAnswers = state.phase === 'judging' || showAuthors;
  const expected = expectedSubmitterIds(state).length;

  const publicSubmissions: PublicSubmission[] = state.submissions.map((s) => ({
    submissionId: s.submissionId,
    cards: showAnswers ? s.cards : null,
    cardCount: s.cards.length,
    revealed: showAnswers,
    ...(showAuthors && {
      playerId: s.playerId,
      playerName: state.players.find((p) => p.id === s.playerId)?.name,
      isWinner: state.lastResult?.winnerId === s.playerId,
    }),
  }));

  return {
    code: state.code,
    phase: state.phase,
    hostId: state.hostId,
    deckId: state.deckId,
    deckName: state.deckName,
    packNames: state.packNames,
    blackDeckSize: state.blackDeckSize,
    whiteDeckSize: state.whiteDeckSize,
    settings: state.settings,
    players: state.players,
    round: state.round,
    judgeId: judge?.id ?? null,
    currentBlackCard: state.currentBlackCard,
    you: viewer
      ? {
          id: viewer.id,
          name: viewer.name,
          avatar: viewer.avatar,
          isHost: viewer.id === state.hostId,
          isJudge: judge?.id === viewer.id,
          hand: state.hands[viewer.id] ?? [],
          newCardCount: state.replacementCounts?.[viewer.id] ?? 0,
          shufflesLeft: shufflesLeft(state, viewer.id),
          canShuffle: shuffleHandError(state, viewer.id) === null,
          hasSubmitted: Boolean(viewerSub),
          submittedCards: viewerSub ? viewerSub.cards : null,
        }
      : null,
    submittedCount: state.submissions.length,
    expectedSubmissions: Math.max(expected, state.submissions.length),
    submissions: publicSubmissions,
    lastResult: state.lastResult,
    winnerPlayerId: state.winnerPlayerId,
  };
}
