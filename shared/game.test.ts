import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ACCESSORY_COUNT,
  AVATAR_COUNT,
  BASE_FACE_COUNT,
  DEFAULT_HAND_SIZE,
  BOT_ID,
  accessoryId,
  baseFace,
  createRoomState,
  getJudge,
  joinPlayer,
  kickPlayer,
  nextRound,
  pickWinner,
  playAgain,
  playCards,
  prepareRoomDeck,
  renamePlayer,
  shuffleAccessory,
  shuffleHand,
  startGame,
  swapDeck,
  toClientState,
  validateDeck,
} from './game.ts';
import type { DeckData } from './types.ts';
import { avatarMatch, matchedFaces } from '../worker/avatarMatch.ts';

function makeDeck(blackCount = 10, whiteCount = 60): DeckData {
  return {
    id: 'test',
    name: 'Test Deck',
    black: Array.from({ length: blackCount }, (_, i) => ({
      id: `b-${i + 1}`,
      text: i % 3 === 0 ? `Step 1: ____. Step 2: ____.` : `Prompt ${i + 1}: ____.`,
      pick: i % 3 === 0 ? 2 : 1,
    })),
    white: Array.from({ length: whiteCount }, (_, i) => ({
      id: `w-${i + 1}`,
      text: `Answer ${i + 1}.`,
    })),
  };
}

function deterministicRng(seed = 42): () => number {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

test('mixed packs share one shuffled set of unique prompts and answers with fresh IDs', () => {
  const first = makeDeck();
  const second = makeDeck();
  second.name = 'Second pack';
  second.black[0] = { id: 'b-1', text: '____, ____ and ____.', pick: 3 };
  second.white[0].text = 'New answer.';
  second.white[1].text = '  ANSWER   2. ';
  const selection = prepareRoomDeck([first, second]);
  assert.equal(validateDeck(selection.deck), null);
  const state = createRoomState({
    code: 'MIXD', hostId: 'p1', hostName: 'Host', ...selection, rng: deterministicRng(),
  });
  assert.equal(state.blackDeckSize, new Set([...first.black.map((c) => c.text), second.black[0].text]).size);
  assert.equal(state.whiteDeckSize, first.white.length + 1);
  assert.equal(state.blackPile.find((c) => c.text === second.black[0].text)?.pick, 3);
  assert.ok(state.whitePile.some((c) => c.text === 'New answer.'));
  assert.ok(state.whitePile.some((c) => c.text === 'Answer 1.'));
  assert.equal(new Set(state.whitePile.map((c) => c.id)).size, state.whiteDeckSize);
  assert.equal(new Set(state.blackPile.map((c) => c.id)).size, state.blackDeckSize);
  joinPlayer(state, 'p2', 'Guest');
  const guest = toClientState(state, 'p2');
  assert.equal(guest.deckName, '2 packs');
  assert.deepEqual(guest.packNames, ['Test Deck', 'Second pack']);
  assert.equal(swapDeck(state, 'p1', first).error, undefined);
  assert.equal(toClientState(state, 'p2').packNames, undefined);
});

test('single pack selection preserves original cards, and empty or oversized mixes fail', () => {
  const first = makeDeck(10, 2000);
  assert.equal(prepareRoomDeck([first]).deck, first);
  assert.throws(() => prepareRoomDeck([]), /at least one pack/);
  const second = makeDeck();
  second.white[0].text = 'One more.';
  assert.match(validateDeck(prepareRoomDeck([first, second]).deck) ?? '', /too many white/);
});

test('3-player game keeps answers private until judging and authors private until scoring', () => {
  const rng = deterministicRng(7);
  const state = createRoomState({
    code: 'K7QM',
    hostId: 'p1',
    hostSecret: 'sec-1',
    hostName: 'Alex',
    deck: makeDeck(),
    settings: { pointsToWin: 5 },
    rng,
  });

  assert.equal(joinPlayer(state, 'p2', 'Robin', 100, rng, 'sec-2', 10).error, undefined);
  assert.equal(joinPlayer(state, 'p3', 'Sam', 101, rng, 'sec-3', 15).error, undefined);
  assert.equal(state.players.length, 3);

  assert.equal(startGame(state, 'p1', 200, rng).error, undefined);
  assert.equal(state.phase, 'playing');
  assert.equal(state.round, 1);

  for (const id of ['p1', 'p2', 'p3']) {
    assert.equal(state.hands[id].length, DEFAULT_HAND_SIZE);
    assert.equal(toClientState(state, id).you?.newCardCount, 0);
  }

  let safety = 0;
  while (state.phase !== 'game_over' && safety < 25) {
    safety++;
    const judge = getJudge(state)!;
    const pick = state.currentBlackCard!.pick;
    const nonJudges = state.players.filter((p) => p.id !== judge.id);

    assert.ok(playCards(state, judge.id, [state.hands[judge.id][0].id], 300, rng).error);

    for (const [index, p] of nonJudges.entries()) {
      const cardIds = state.hands[p.id].slice(0, pick).map((c) => c.id);
      assert.equal(playCards(state, p.id, cardIds, 300, rng).error, undefined);
      if (index === 0) {
        const waiting = toClientState(state, judge.id);
        assert.equal(waiting.phase, 'playing');
        assert.equal(waiting.submissions.length, 1);
        assert.equal(waiting.submissions[0].cards, null);
        assert.equal(waiting.submissions[0].revealed, false);
      }
    }

    assert.equal(state.phase, 'judging');
    assert.equal(state.submissions.length, 2);

    const answers = toClientState(state, judge.id).submissions;
    assert.deepEqual(answers.map((s) => s.cards), state.submissions.map((s) => s.cards));
    assert.ok(answers.every((s) => s.revealed && !s.playerId && !s.playerName && s.isWinner === undefined));
    assert.ok(answers.every((s) => !('avatar' in s)));
    for (const p of nonJudges) assert.deepEqual(toClientState(state, p.id).submissions, answers);

    const winningSub = state.submissions[0];
    assert.ok(pickWinner(state, nonJudges[0].id, winningSub.submissionId).error);
    assert.equal(pickWinner(state, judge.id, winningSub.submissionId, 320).error, undefined);

    for (const viewer of state.players) {
      const results = toClientState(state, viewer.id).submissions;
      assert.deepEqual(results.map((s) => s.submissionId), answers.map((s) => s.submissionId));
      assert.deepEqual(results.filter((s) => s.isWinner).map((s) => s.submissionId), [winningSub.submissionId]);
      for (const [index, sub] of results.entries()) {
        const played = state.submissions[index];
        assert.equal(sub.playerId, played.playerId);
        assert.equal(sub.playerName, state.players.find((p) => p.id === played.playerId)?.name);
        assert.deepEqual(sub.cards, played.cards);
      }
    }

    if (state.phase === 'round_end') {
      assert.ok(state.lastResult);
      const kept = structuredClone(state.hands);
      assert.equal(nextRound(state, judge.id, 330, rng).error, undefined);
      assert.deepEqual(state.hands[judge.id], kept[judge.id]);
      for (const { id } of nonJudges) {
        assert.equal(state.hands[id].length, DEFAULT_HAND_SIZE);
        assert.deepEqual(state.hands[id].slice(pick), kept[id], 'new draws precede kept cards');
        assert.equal(toClientState(state, id).you?.newCardCount, pick);
      }
    }
  }

  assert.equal(state.phase, 'game_over');
  assert.ok(state.winnerPlayerId);

  assert.equal(playAgain(state, 'p1', 400, rng).error, undefined);
  assert.equal(state.phase, 'lobby');
  assert.equal(toClientState(state, 'p1').you?.newCardCount, 0);
  assert.equal(state.blackPile.length, 10);
  assert.equal(state.whitePile.length, 60);
});

test('2-player game automatically adds a bot so judging works', () => {
  const rng = deterministicRng(11);
  const state = createRoomState({
    code: 'AB23',
    hostId: 'p1',
    hostSecret: 'sec-1',
    hostName: 'Alex',
    deck: makeDeck(),
    rng,
  });
  joinPlayer(state, 'p2', 'Robin', 100, rng, 'sec-2');
  assert.equal(startGame(state, 'p1', 200, rng).error, undefined);

  assert.ok(state.players.some((p) => p.id === BOT_ID && p.isBot));
  assert.equal(state.submissions.length, 1);

  const judge = getJudge(state)!;
  const other = state.players.find((p) => !p.isBot && p.id !== judge.id)!;
  const pick = state.currentBlackCard!.pick;
  playCards(state, other.id, state.hands[other.id].slice(0, pick).map((c) => c.id), 250, rng);

  assert.equal(state.phase, 'judging');
  assert.equal(state.submissions.length, 2);

  // Both answers are immediately selectable, with names withheld until scoring.
  const bot = state.submissions.find((s) => s.playerId === BOT_ID)!;
  assert.ok(!bot.submissionId.includes('bot'));
  assert.ok(toClientState(state, judge.id).submissions.every((s) => s.cards?.length === pick && !s.playerName));
  assert.equal(pickWinner(state, judge.id, bot.submissionId).error, undefined);
  const answers = toClientState(state, other.id).submissions;
  assert.ok(answers.every((s) => s.revealed && s.cards?.length === pick && s.playerName));
  assert.equal(answers.find((s) => s.isWinner)?.playerName, 'Bot');
  assert.equal(answers.find((s) => !s.isWinner)?.playerName, other.name);
});

test('two private full-hand shuffles persist across rounds and reconnects, then reset for a new game', () => {
  const rng = deterministicRng(23);
  const state = createRoomState({ code: 'SWAP', hostId: 'a', hostName: 'A', deck: makeDeck(), rng });
  joinPlayer(state, 'b', 'B', 10, rng);
  joinPlayer(state, 'c', 'C', 11, rng, 'secret');
  const first = { round: 1, shufflesLeft: 2 };
  assert.ok(shuffleHand(state, 'c', first).error);
  startGame(state, 'a', 20, () => 0); // A judges first, then B.
  delete state.shufflesLeft; // Simulate a room saved before shuffles were added.
  assert.equal(toClientState(state, 'a').you?.canShuffle, false);
  assert.ok(shuffleHand(state, 'a', first).error);
  assert.ok(shuffleHand(state, 'unknown', first).error);
  const original = state.hands.c;
  const otherView = structuredClone(toClientState(state, 'b'));
  assert.equal(toClientState(state, 'c').you?.shufflesLeft, 2);
  assert.deepEqual(shuffleHand(state, 'c', first, 30, rng), {});
  assert.equal(state.hands.c.length, DEFAULT_HAND_SIZE);
  assert.ok(state.hands.c.every((card) => !original.some((old) => old.id === card.id)));
  assert.deepEqual(state.whiteDiscard, original);
  assert.deepEqual(toClientState(state, 'b'), otherView);
  assert.equal(toClientState(state, 'c').you?.newCardCount, 0);
  const swapped = structuredClone(state);
  assert.ok(shuffleHand(state, 'c', first).error, 'duplicate confirmation');
  assert.deepEqual(state, swapped);

  const play = (id: string) => playCards(state, id,
    state.hands[id].slice(0, state.currentBlackCard!.pick).map((card) => card.id), 40, rng);
  assert.deepEqual(play('c'), {});
  const second = { round: 1, shufflesLeft: 1 };
  assert.ok(shuffleHand(state, 'c', second).error, 'already submitted');
  assert.deepEqual(play('b'), {});
  assert.ok(shuffleHand(state, 'c', second).error, 'judging');
  assert.deepEqual(pickWinner(state, 'a', state.submissions[0].submissionId), {});
  assert.deepEqual(nextRound(state, 'a', 50, rng), {});
  assert.deepEqual(joinPlayer(state, 'c', 'C', 60, rng, 'secret'), {});
  assert.equal(toClientState(state, 'c').you?.shufflesLeft, 1);
  assert.ok(shuffleHand(state, 'c', second).error, 'stale round');
  assert.deepEqual(shuffleHand(state, 'c', { round: 2, shufflesLeft: 1 }, 70, rng), {});
  assert.equal(toClientState(state, 'c').you?.newCardCount, DEFAULT_HAND_SIZE);
  assert.equal(toClientState(state, 'c').you?.shufflesLeft, 0);
  assert.equal(toClientState(state, 'c').you?.canShuffle, false);
  const exhausted = structuredClone(state);
  assert.ok(shuffleHand(state, 'c', { round: 2, shufflesLeft: 0 }).error);
  assert.deepEqual(state, exhausted);
  assert.deepEqual(shuffleHand(state, 'a', { round: 2, shufflesLeft: 2 }, 80, rng), {});
  assert.deepEqual(playAgain(state, 'a', 90, rng), {});
  assert.deepEqual(startGame(state, 'a', 100, () => 0), {});
  assert.equal(toClientState(state, 'c').you?.shufflesLeft, 2);
  assert.equal(toClientState(state, 'c').you?.canShuffle, true);
});

test('back-to-back shuffles recycle discards without returning the current hand or touching bot cards', () => {
  const rng = deterministicRng(44);
  const state = createRoomState({ code: 'DRAW', hostId: 'a', hostName: 'A', deck: makeDeck(8, 25), rng });
  joinPlayer(state, 'b', 'B');
  startGame(state, 'a', 10, () => 0);
  const bot = structuredClone(state.submissions);
  for (const shufflesLeft of [2, 1]) {
    const old = state.hands.b.map((card) => card.id);
    assert.deepEqual(shuffleHand(state, 'b', { round: 1, shufflesLeft }, 20, rng), {});
    assert.equal(state.hands.b.length, old.length);
    assert.ok(state.hands.b.every((card) => !old.includes(card.id)));
    assert.deepEqual(state.submissions, bot);
    const all = [...state.whitePile, ...state.whiteDiscard, ...state.hands.a, ...state.hands.b, ...bot[0].cards];
    assert.equal(all.length, 25);
    assert.equal(new Set(all.map((card) => card.id)).size, 25);
  }
});

test('opening hands never shine; replacements survive a hidden Judge turn and reconnect', () => {
  const rng = deterministicRng(17);
  const deck = makeDeck();
  deck.black.forEach((card) => { card.pick = 2; });
  const state = createRoomState({ code: 'DRAW', hostId: 'a', hostName: 'A', deck, rng });
  joinPlayer(state, 'b', 'B', 100, rng);
  startGame(state, 'a', 200, rng);
  const firstJudge = state.judgeId!;
  const firstPlayer = firstJudge === 'a' ? 'b' : 'a';
  const hiddenHand = [...state.hands[firstJudge]];
  const kept = state.hands[firstPlayer].slice(2);
  const finishRound = (id: string) => {
    const cards = state.hands[id].slice(0, 2).map((card) => card.id);
    assert.deepEqual(playCards(state, id, cards, 300, rng), {});
    assert.equal(toClientState(state, id).you?.newCardCount, 0);
    assert.deepEqual(pickWinner(state, state.judgeId!, state.submissions[0].submissionId), {});
    assert.deepEqual(nextRound(state, 'a', 400, rng), {});
  };
  assert.equal(toClientState(state, firstPlayer).you?.newCardCount, 0);
  finishRound(firstPlayer);
  assert.equal(state.round, 2);
  assert.deepEqual(state.hands[firstJudge], hiddenHand);
  assert.equal(toClientState(state, firstJudge).you?.newCardCount, 0);
  finishRound(firstJudge);
  assert.equal(state.round, 3);
  joinPlayer(state, firstPlayer, 'Returning', 500, rng);
  const returning = toClientState(state, firstPlayer).you!;
  assert.equal(returning.isJudge, false);
  assert.equal(returning.newCardCount, 2);
  assert.deepEqual(returning.hand.slice(returning.newCardCount), kept);
  finishRound(firstPlayer);
  assert.equal(toClientState(state, firstJudge).you?.newCardCount, 2);
});

test('renaming preserves game state and updates the roster and round result', () => {
  const rng = deterministicRng(34);
  const state = createRoomState({ code: 'NAME', hostId: 'a', hostName: 'Alex', deck: makeDeck(), rng });
  joinPlayer(state, 'b', 'Sam', 100, rng);
  assert.ok(renamePlayer(state, 'b', '  ALEX ').error);
  assert.ok(renamePlayer(state, 'b', '   ').error);
  assert.equal(toClientState(state, 'b').you?.name, 'Sam');
  assert.equal(renamePlayer(state, 'b', '  Jo   Lee ').error, undefined);
  assert.equal(toClientState(state, 'a').players[1].name, 'Jo Lee');
  startGame(state, 'a', 200, rng);
  assert.ok(renamePlayer(state, BOT_ID, 'New bot').error);
  const judge = state.judgeId!;
  const id = judge === 'a' ? 'b' : 'a';
  const hands = structuredClone(state.hands);
  assert.equal(renamePlayer(state, id, 'Pat').error, undefined);
  assert.deepEqual(state.hands, hands);
  assert.equal(state.judgeId, judge);
  const ids = state.hands[id].slice(0, state.currentBlackCard!.pick).map((c) => c.id);
  playCards(state, id, ids, 300, rng);
  const winning = state.submissions.find((s) => s.playerId === id)!;
  pickWinner(state, judge, winning.submissionId);
  assert.equal(state.lastResult?.winnerName, 'Pat');
  renamePlayer(state, id, 'Sunny');
  renamePlayer(state, judge, 'Moon');
  assert.equal(state.lastResult?.winnerName, 'Sunny');
  assert.equal(state.lastResult?.judgeName, 'Moon');
  assert.equal(state.players.find((p) => p.id === id)?.score, 1);
  assert.equal(state.hostId, 'a');
});

test('photo matching suggests three distinct presets with the same glasses and rejects missing faces', () => {
  const answers = {
    subject: { choice: 'one' },
    style: { choice: '5', probabilities: { 5: 0.6, 3: 0.15, 20: 0.25 } },
    look: { choice: '9' },
  };
  assert.deepEqual(matchedFaces(answers), [293, 308, 291]);
  assert.deepEqual(matchedFaces({ ...answers, subject: { choice: 'other' } }), []);
  assert.deepEqual(matchedFaces({ ...answers, look: { choice: '12' } }), []);
  assert.deepEqual(matchedFaces({}), []);
});

test('photo matching is off without a key and blocks cross-origin and invalid posts', async () => {
  const local = 'http://localhost:8787/api/avatar-match';
  assert.deepEqual(await (await avatarMatch(new Request(local))).json(), { enabled: false });
  assert.deepEqual(await (await avatarMatch(new Request(local), 'test')).json(), { enabled: true });
  const post = (origin: string) => new Request(local, {
    method: 'POST', body: 'invalid',
    headers: { Origin: origin, 'X-Avatar-Match': '1', 'Content-Type': 'image/jpeg', 'Content-Length': '7' },
  });
  assert.equal((await avatarMatch(post('https://example.com'), 'test')).status, 403);
  assert.equal((await avatarMatch(post('http://localhost:8787'), 'test')).status, 400);
});

test('production matching requires the secret and rate limiter, and fails closed before calling Gemini', async () => {
  const origin = 'https://cards.example.com';
  const endpoint = `${origin}/api/avatar-match`;
  const denied = { limit: async ({ key }: { key: string }) => ({ success: key !== '192.0.2.1' }) };
  const get = () => new Request(endpoint);
  assert.deepEqual(await (await avatarMatch(get(), undefined, denied)).json(), { enabled: false });
  assert.deepEqual(await (await avatarMatch(get(), 'test')).json(), { enabled: false });
  assert.deepEqual(await (await avatarMatch(get(), 'test', denied)).json(), { enabled: true });
  const post = () => new Request(endpoint, {
    method: 'POST', body: new Uint8Array([255, 216, 255]),
    headers: {
      Origin: origin, 'CF-Connecting-IP': '192.0.2.1', 'X-Avatar-Match': '1',
      'Content-Type': 'image/jpeg', 'Content-Length': '3',
    },
  });
  assert.equal((await avatarMatch(post(), 'test', denied)).status, 429);
  const unavailable = { limit: async () => { throw Error('unavailable'); } };
  assert.equal((await avatarMatch(post(), 'test', unavailable)).status, 503);
});

test('every accessory roll keeps the face and changes the accessory', () => {
  for (let id = 0; id < AVATAR_COUNT; id++) {
    const picked = new Set<number>();
    const choices = accessoryId(id) === 0 ? ACCESSORY_COUNT : ACCESSORY_COUNT - 1;
    for (let i = 0; i < choices; i++) {
      const next = shuffleAccessory(id, () => i / choices);
      assert.equal(baseFace(next), baseFace(id));
      assert.notEqual(next, id);
      assert.ok(next >= BASE_FACE_COUNT && next < AVATAR_COUNT);
      picked.add(next);
    }
    assert.equal(picked.size, choices);
  }
});

test('avatars sync for host and guest, survive reconnect, and change only with a valid profile', () => {
  const rng = deterministicRng();
  const state = createRoomState({
    code: 'FACE', hostId: 'a', hostName: 'Sam', hostSecret: 's1', deck: makeDeck(), rng,
  });
  assert.deepEqual(joinPlayer(state, 'a', 'Sam', 1, rng, 's1', 0), {});
  assert.deepEqual(joinPlayer(state, 'b', 'Pat', 2, rng, 's2', AVATAR_COUNT - 1), {});
  assert.equal(toClientState(state, 'b').players[0].avatar, 0);
  assert.equal(toClientState(state, 'a').players[1].avatar, AVATAR_COUNT - 1);
  for (const invalid of [-1, 1.5, AVATAR_COUNT, NaN]) {
    assert.ok(joinPlayer(state, 'c', 'Jo', 3, rng, 's3', invalid).error);
    assert.ok(renamePlayer(state, 'b', 'Toni', 4, invalid).error);
  }
  assert.equal(state.players.length, 2);
  assert.equal(state.players[1].name, 'Pat');
  const updated = shuffleAccessory(AVATAR_COUNT - 1, rng);
  assert.ok(renamePlayer(state, 'b', 'Sam', 5, updated).error);
  assert.ok(renamePlayer(state, 'b', 'Pat', 5, 42).error);
  assert.equal(state.players[1].avatar, AVATAR_COUNT - 1);
  assert.deepEqual(renamePlayer(state, 'b', 'Pat', 6, updated), {});
  assert.equal(toClientState(state, 'a').players[1].avatar, updated);
  assert.ok(joinPlayer(state, 'b', 'Pat', 7, rng, 'wrong', 0).error);
  assert.deepEqual(joinPlayer(state, 'b', 'Pat', 8, rng, 's2'), {});
  assert.equal(toClientState(state, 'b').you?.avatar, updated);
});

test('reconnect rejects impersonation when player secret does not match', () => {
  const rng = deterministicRng(19);
  const state = createRoomState({
    code: 'AUTH',
    hostId: 'p1',
    hostSecret: 'secret-host',
    hostName: 'Host',
    deck: makeDeck(),
    rng,
  });
  assert.ok(joinPlayer(state, 'p1', 'Attacker', 100, rng, 'wrong-secret').error);
  assert.equal(joinPlayer(state, 'p1', 'Host', 101, rng, 'secret-host').error, undefined);
});

test('kicking a non-Judge earlier in list preserves active Judge by ID and kicking to 1 player recycles all cards', () => {
  const rng = deterministicRng(99);
  const state = createRoomState({
    code: 'ZZ44',
    hostId: 'p1',
    hostSecret: 's1',
    hostName: 'Host',
    deck: makeDeck(10, 60),
    rng,
  });
  joinPlayer(state, 'p2', 'P2', 100, rng, 's2');
  joinPlayer(state, 'p3', 'P3', 101, rng, 's3');
  startGame(state, 'p1', 200, rng);

  // Force p3 to be Judge, kick p2 (earlier index!) -> p3 MUST remain Judge!
  state.judgeId = 'p3';
  assert.equal(kickPlayer(state, 'p1', 'p2', 300, rng).error, undefined);
  assert.equal(getJudge(state)?.id, 'p3');

  // Now kick p3 -> down to 1 player -> returns to lobby with ALL 10 black & 60 white cards recycled
  assert.equal(kickPlayer(state, 'p1', 'p3', 310, rng).error, undefined);
  assert.equal(state.phase, 'lobby');
  assert.equal(state.blackPile.length, 10);
  assert.equal(state.whitePile.length, 60);
});

test('small 25-card white deck deals playable hands to 6 players without empty hands', () => {
  const rng = deterministicRng(123);
  const state = createRoomState({
    code: 'SM25',
    hostId: 'p1',
    hostName: 'P1',
    deck: makeDeck(8, 25),
    rng,
  });
  for (let i = 2; i <= 6; i++) {
    joinPlayer(state, `p${i}`, `P${i}`, 100 + i, rng);
  }
  assert.equal(startGame(state, 'p1', 200, rng).error, undefined);
  for (let i = 1; i <= 6; i++) {
    assert.ok(state.hands[`p${i}`].length >= 3, `player p${i} should have playable hand`);
  }
  const player = state.players.find((p) => p.id !== state.judgeId)!;
  const before = structuredClone(state);
  assert.equal(toClientState(state, player.id).you?.canShuffle, false);
  assert.match(shuffleHand(state, player.id, { round: 1, shufflesLeft: 2 }).error ?? '', /Not enough cards/);
  assert.deepEqual(state, before);
});

test('validateDeck rejects malformed or oversized cards', () => {
  assert.ok(validateDeck({ id: 'bad', name: 'Bad', black: [], white: [] }));
  const bad = makeDeck();
  bad.white[0].text = 'x'.repeat(400);
  assert.ok(validateDeck(bad));
});
