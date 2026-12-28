import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import type { ClientRoomState, DeckData } from '../shared/types';
import { sanitizeName, validateDeck } from '../shared/game';
import {
  getPlayerId,
  getPlayerSecret,
  getSavedAvatar,
  getSavedName,
  getSavedRoom,
  getSavedTheme,
  saveAvatar,
  saveName,
  saveRoom,
  saveTheme,
} from './lib/identity';
import {
  createRoom,
  fetchRoomMeta,
  RoomSocket,
  type SocketStatus,
} from './lib/roomClient';
import { importCardsFromPdf, type PdfImportProgress } from './lib/pdfImporter';
import { loadPacks, MAX_PACKS, OFFICIAL_PDFS, savePacks } from './lib/packs';
import { Squircle } from './components/Squircle';
import { QrCode } from './components/QrCode';
import { BlackCard } from './components/BlackCard';
import { ShinePaused } from './components/CardShine';
import { HandRail } from './components/HandRail';
import { WhiteCard } from './components/WhiteCard';
import { ProfileField } from './components/ProfileField';
import { PlayerAvatar } from './components/PlayerAvatar';
import { RoundBoard } from './components/RoundBoard';
import { SettingsDialog } from './components/SettingsDialog';
import { ConfirmDialog, type ConfirmAction } from './components/ConfirmDialog';

type View = 'home' | 'join' | 'create' | 'room';

const SCREEN_TRANSITION = {
  duration: 0.24,
  ease: [0.32, 0.72, 0, 1] as const,
};

function sanitizeCodeInput(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
}

export function App() {
  const playerId = useMemo(() => getPlayerId(), []);
  const playerSecret = useMemo(() => getPlayerSecret(), []);

  const [theme, setTheme] = useState(getSavedTheme);
  const [view, setView] = useState<View>('home');
  const [name, setName] = useState<string>(() => getSavedName());
  const [avatar, setAvatar] = useState(getSavedAvatar);
  const [joinCode, setJoinCode] = useState<string>('');
  const [rejoinMeta, setRejoinMeta] = useState<{ code: string; deckName: string } | null>(null);

  // Create room state
  const [packs, setPacks] = useState<DeckData[]>(loadPacks);
  const [selectedPackIds, setSelectedPackIds] = useState<string[]>(() => packs.map((pack) => pack.id));
  const [pdfProgress, setPdfProgress] = useState<PdfImportProgress | null>(null);
  const [pointsToWin, setPointsToWin] = useState<5 | 7 | 10>(7);
  const [busy, setBusy] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Active room state
  const [roomState, setRoomState] = useState<ClientRoomState | null>(null);
  const [socketStatus, setSocketStatus] = useState<SocketStatus>('closed');
  const [selectedCardIds, setSelectedCardIds] = useState<string[]>([]);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [confirmation, setConfirmation] = useState<ConfirmAction | null>(null);
  const [pendingProfile, setPendingProfile] = useState<{ name: string; avatar: number } | null>(null);
  const [copiedLink, setCopiedLink] = useState<boolean>(false);

  const socketRef = useRef<RoomSocket | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => saveAvatar(avatar), [avatar]);

  useLayoutEffect(() => {
    saveTheme(theme);
    const systemDark = window.matchMedia('(prefers-color-scheme: dark)');
    const meta = document.querySelector('meta[name="theme-color"]');
    const applyTheme = () => {
      const dark = theme === 'auto' ? systemDark.matches : theme === 'dark';
      document.documentElement.dataset.theme = dark ? 'dark' : 'light';
      meta?.setAttribute('content', dark ? '#000000' : '#ffffff');
    };
    applyTheme();
    if (theme !== 'auto') return;
    systemDark.addEventListener('change', applyTheme);
    return () => systemDark.removeEventListener('change', applyTheme);
  }, [theme]);

  useEffect(() => savePacks(packs), [packs]);

  // Check URL ?room=XXXX or saved active room on initial load
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const urlRoom = params.get('room');
    if (urlRoom) {
      const cleaned = sanitizeCodeInput(urlRoom);
      if (cleaned.length > 0) {
        setJoinCode(cleaned);
        setView('join');
        return;
      }
    }

    const saved = getSavedRoom();
    if (saved) {
      let active = true;
      fetchRoomMeta(saved)
        .then((meta) => {
          if (active) {
            setRejoinMeta({ code: meta.code, deckName: meta.deckName });
          }
        })
        .catch(() => {
          if (active) {
            saveRoom(null);
            setRejoinMeta(null);
          }
        });
      return () => {
        active = false;
      };
    }
  }, []);

  // Cleanup socket on unmount
  useEffect(() => {
    return () => {
      socketRef.current?.close();
      socketRef.current = null;
    };
  }, []);

  // A shuffle can replace the hand mid-round, including from another tab.
  useEffect(() => {
    setSelectedCardIds([]);
    setConfirmation(null);
  }, [roomState?.round, roomState?.phase, roomState?.you?.shufflesLeft, roomState?.you?.hasSubmitted]);

  const disconnectRoom = (clearSaved = true) => {
    socketRef.current?.close();
    socketRef.current = null;
    setRoomState(null);
    setSettingsOpen(false);
    setPendingProfile(null);
    setSelectedCardIds([]);
    if (clearSaved) {
      saveRoom(null);
      setRejoinMeta(null);
    }
  };

  const connectToRoom = (code: string, playerName: string) => {
    disconnectRoom(false);
    const cleanCode = code.trim().toUpperCase();
    const cleanName = playerName.trim();
    saveName(cleanName);
    saveRoom(cleanCode);
    setErrorMsg(null);
    setView('room');

    // Clean ?room= from URL so refresh doesn't force join screen
    if (window.location.search.includes('room=')) {
      window.history.replaceState({}, '', window.location.pathname);
    }

    socketRef.current = new RoomSocket({
      code: cleanCode,
      playerId,
      secret: playerSecret,
      name: cleanName,
      avatar,
      onState: (next) => {
        setRoomState(next);
        setErrorMsg(null);
      },
      onError: (msg) => {
        setPendingProfile(null);
        setErrorMsg(msg);
      },
      onKicked: () => {
        disconnectRoom(true);
        setView('home');
        setErrorMsg('You were removed from the room.');
      },
      onStatus: (status) => {
        setSocketStatus(status);
        if (status !== 'open') setPendingProfile(null);
      },
    });
  };

  const handleJoinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanCode = sanitizeCodeInput(joinCode);
    const cleanName = name.trim();
    if (cleanCode.length < 4) {
      setErrorMsg('Enter a 4-letter room code.');
      return;
    }
    if (!cleanName) {
      setErrorMsg('Enter your name.');
      return;
    }

    setBusy(true);
    setErrorMsg(null);
    try {
      const meta = await fetchRoomMeta(cleanCode);
      connectToRoom(meta.code, cleanName);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Room not found.');
    } finally {
      setBusy(false);
    }
  };

  const handleRejoin = async () => {
    if (!rejoinMeta) return;
    const cleanName = name.trim();
    if (!cleanName) {
      setJoinCode(rejoinMeta.code);
      setView('join');
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    try {
      const meta = await fetchRoomMeta(rejoinMeta.code);
      connectToRoom(meta.code, cleanName);
    } catch {
      saveRoom(null);
      setRejoinMeta(null);
    } finally {
      setBusy(false);
    }
  };

  const setPackChecked = (id: string, checked: boolean) => {
    setSelectedPackIds((prev) => checked ? [...prev, id] : prev.filter((packId) => packId !== id));
    setErrorMsg(null);
  };

  const removePack = (id: string) => {
    setPacks((prev) => prev.filter((pack) => pack.id !== id));
    setPackChecked(id, false);
  };

  const handlePdfPick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []).slice(0, MAX_PACKS - packs.length);
    e.target.value = '';
    setErrorMsg(null);
    try {
      for (const file of files) {
        setPdfProgress({ current: 0, total: 1 });
        const pack = await importCardsFromPdf(file, setPdfProgress);
        const error = validateDeck(pack);
        if (error) throw new Error(error);
        setPacks((prev) => [...prev, pack]);
        setPackChecked(pack.id, true);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not read PDF.');
    } finally {
      setPdfProgress(null);
    }
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || pdfProgress) return;
    const cleanName = name.trim();
    if (!cleanName) {
      setErrorMsg('Enter your name.');
      return;
    }
    if (!selectedPackIds.length) {
      setErrorMsg('Choose at least one pack.');
      return;
    }

    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await createRoom({
        hostId: playerId,
        hostSecret: playerSecret,
        hostName: cleanName,
        packs: packs.filter((pack) => selectedPackIds.includes(pack.id)),
        settings: { pointsToWin },
      });
      connectToRoom(res.code, cleanName);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not create room.');
    } finally {
      setBusy(false);
    }
  };

  const handleLeaveRoom = () => {
    disconnectRoom(true);
    setView('home');
    setErrorMsg(null);
  };

  const requestLeave = () => setConfirmation({ type: 'leave' });
  const requestRemoval = (targetPlayerId: string) => setConfirmation({ type: 'kick', targetPlayerId });

  const handleConfirm = () => {
    if (!confirmation) return;
    setConfirmation(null);
    if (confirmation.type === 'leave') {
      handleLeaveRoom();
    } else if (!socketRef.current?.send(confirmation)) {
      setErrorMsg('Connection lost. Try again once you reconnect.');
    }
  };

  // Save the accepted profile, including any name suffix assigned on join.
  const roomName = roomState?.you?.name;
  const roomAvatar = roomState?.you?.avatar;
  useEffect(() => {
    if (!roomName) return;
    setName(roomName);
    saveName(roomName);
    if (roomAvatar !== undefined) setAvatar(roomAvatar);
    if (pendingProfile && roomName === pendingProfile.name && roomAvatar === pendingProfile.avatar) {
      setPendingProfile(null);
      setSettingsOpen(false);
    }
  }, [roomName, roomAvatar, pendingProfile]);

  const handleSettingsDone = (draft: string, nextAvatar: number) => {
    const nextName = sanitizeName(draft);
    if (view !== 'room') {
      setName(nextName);
      setAvatar(nextAvatar);
      saveName(nextName);
    } else if (roomName && (nextName !== roomName || nextAvatar !== roomAvatar)) {
      const profile = { name: nextName, avatar: nextAvatar };
      if (!socketRef.current?.send({ type: 'rename', ...profile })) {
        setErrorMsg('Reconnect to change your profile.');
        return;
      }
      setErrorMsg(null);
      setPendingProfile(profile);
      return;
    }
    setSettingsOpen(false);
  };

  const handleCopyInvite = async (code: string) => {
    const url = `${window.location.origin}/?room=${code}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 1200);
    } catch {
      if (navigator.share) {
        try {
          await navigator.share({ title: 'Black and White Cards', url });
        } catch {
          // User cancelled share
        }
      }
    }
  };

  const handleToggleWhiteCard = (cardId: string) => {
    const pick = roomState?.currentBlackCard?.pick ?? 1;
    setSelectedCardIds((prev) => {
      const existing = prev.indexOf(cardId);
      if (existing !== -1) {
        return prev.filter((id) => id !== cardId);
      }
      if (pick === 1) {
        return [cardId];
      }
      if (prev.length < pick) {
        return [...prev, cardId];
      }
      return [...prev.slice(1), cardId];
    });
  };

  const handlePlayCards = () => {
    if (!roomState?.currentBlackCard) return;
    if (selectedCardIds.length !== roomState.currentBlackCard.pick) return;
    socketRef.current?.send({ type: 'play_cards', cardIds: selectedCardIds });
  };

  // Preserve the grid, card positions and scroll offset through the results.
  const phase = roomState?.phase;
  const showingAnswers = phase === 'judging' || phase === 'round_end' || phase === 'game_over';
  const screenKey = view === 'room' ? `room-${showingAnswers ? 'answers' : phase ?? 'connecting'}` : view;

  const renderHeader = () => {
    if (view === 'home') {
      return rejoinMeta && (
        <motion.button
          type="button"
          className="p-pill p-pill--outline p-pill--sm"
          whileTap={{ scale: 0.965 }}
          disabled={busy}
          onClick={handleRejoin}
        >
          Rejoin {rejoinMeta.code}
        </motion.button>
      );
    }
    if (view === 'join' || view === 'create') {
      return (
        <>
          <button type="button" className="p-nav-btn" onClick={() => {
            setErrorMsg(null);
            setView('home');
          }}>
            Back
          </button>
          <span className="p-nav-title">{view === 'join' ? 'Join room' : 'New room'}</span>
        </>
      );
    }
    if (!roomState) return null;
    const { phase, players, you, settings } = roomState;
    if (phase === 'lobby') {
      return (
        <>
          <button type="button" className="p-nav-btn" onClick={requestLeave}>Leave</button>
          <span className="p-nav-title">{roomState.deckName}</span>
          <span className="p-chip">{players.length} {players.length === 1 ? 'player' : 'players'}</span>
        </>
      );
    }
    const finished = phase === 'round_end' || phase === 'game_over';
    const judge = players.find((p) => p.id === roomState.judgeId);
    const score = players.find((p) => p.id === you?.id)?.score ?? 0;
    return (
      <>
        <span>{phase === 'game_over' ? 'Game over' : `Round ${roomState.round}`}</span>
        {!finished && (you?.isJudge ? (
          <span className="p-chip p-chip--solid">You are Judge</span>
        ) : (
          <span className="p-nav-title">Judge · {judge?.name}</span>
        ))}
        <button type="button" className="p-chip" onClick={() => setSettingsOpen(true)}>
          {finished ? `First to ${settings.pointsToWin}` : `${score} / ${settings.pointsToWin}`}
        </button>
      </>
    );
  };

  const renderRoomContent = () => {
    if (!roomState) {
      return (
        <div className="home-wrap" style={{ justifyContent: 'center', alignItems: 'center', gap: 16 }}>
          <div style={{ fontSize: 16, fontWeight: 700, letterSpacing: '-0.015em' }}>
            Connecting...
          </div>
          {errorMsg && <div className="error-line">{errorMsg}</div>}
          <motion.button
            type="button"
            className="p-pill p-pill--outline p-pill--sm"
            whileTap={{ scale: 0.965 }}
            onClick={handleLeaveRoom}
          >
            Cancel
          </motion.button>
        </div>
      );
    }

    const you = roomState.you;
    const isHost = Boolean(you?.isHost);
    const isJudge = Boolean(you?.isJudge);

    // 4. Lobby
    if (roomState.phase === 'lobby') {
      const canStart = roomState.players.length >= 2;
      return (
        <>
          <Squircle radius={22} borderWidth={2} className="room-hero">
            <div>
              <div className="room-code">{roomState.code}</div>
              <motion.button
                type="button"
                className="p-pill p-pill--outline p-pill--sm"
                whileTap={{ scale: 0.965 }}
                onClick={() => handleCopyInvite(roomState.code)}
              >
                {copiedLink ? 'Copied' : 'Copy link'}
              </motion.button>
            </div>
            <QrCode value={`${window.location.origin}/?room=${roomState.code}`} />
          </Squircle>

          {errorMsg && <div className="error-line">{errorMsg}</div>}

          <div className="player-list">
            {roomState.players.map((p) => {
              const isPlayerHost = p.id === roomState.hostId;
              const canKick = isHost && p.id !== you?.id && !p.isBot;
              return (
                <div key={p.id} className="player-row">
                  <div className="player-name-wrap">
                    <PlayerAvatar player={p} />
                    {!p.connected && !p.isBot && <span className="conn-dot" title="Disconnected" />}
                    <span className="player-name-text">{p.name}</span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    {isPlayerHost && <span className="p-chip p-chip--solid">Host</span>}
                    {canKick && (
                      <button
                        type="button"
                        className="kick-btn"
                          aria-label={`Remove ${p.name}`}
                          onClick={() => requestRemoval(p.id)}
                      >
                        ×
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {isHost && roomState.players.length === 2 && (
            <div className="bot-note">A bot joins as the third player</div>
          )}

          {isHost ? (
            <motion.button
              type="button"
              className="p-pill p-pill--solid"
              disabled={!canStart}
              whileTap={canStart ? { scale: 0.965 } : undefined}
              onClick={() => setConfirmation({ type: 'start_game' })}
            >
              Start
            </motion.button>
          ) : (
            <button type="button" className="p-pill p-pill--outline" disabled>
              Waiting for host
            </button>
          )}
        </>
      );
    }

    // 5. Playing
    if (roomState.phase === 'playing' && roomState.currentBlackCard) {
      const blackCard = roomState.currentBlackCard;
      const hand = you?.hand ?? [];
      const drawnCount = roomState.round > 1 ? (you?.newCardCount ?? 0) : 0;
      const selectedCards = selectedCardIds
        .map((id) => hand.find((c) => c.id === id))
        .filter((c): c is NonNullable<typeof c> => Boolean(c));

      const showHand = you && !isJudge && !you.hasSubmitted;
      const pickCount = blackCard.pick;
      const readyToPlay = selectedCardIds.length === pickCount;

      const ctaLabel =
        pickCount === 1
          ? 'Play card'
          : readyToPlay
            ? `Play ${pickCount} cards`
            : selectedCardIds.length === 0
              ? `Select ${pickCount} cards`
              : `Select ${pickCount - selectedCardIds.length} more`;

      return (
        <>
          {errorMsg && <div className="error-line">{errorMsg}</div>}

          <BlackCard
            card={blackCard}
            selectedCards={showHand ? selectedCards : you?.submittedCards ?? []}
          />

          {showHand ? (
            <>
              <HandRail key={`${roomState.round}-${you.shufflesLeft}`}>
                {hand.map((card, idx) => {
                  const pos = selectedCardIds.indexOf(card.id);
                  return (
                    <WhiteCard
                      key={card.id}
                      card={card}
                      index={idx}
                      total={hand.length}
                      newlyDrawn={idx < drawnCount}
                      selectionOrder={pos !== -1 ? pos + 1 : null}
                      showOrderNumber={pickCount > 1}
                      onToggle={handleToggleWhiteCard}
                    />
                  );
                })}
              </HandRail>

              <div className="hand-actions">
                {you.canShuffle && (
                  <motion.button
                    type="button"
                    className="p-pill p-pill--outline hand-shuffle"
                    aria-label={`Shuffle hand, ${you.shufflesLeft} left this game`}
                    aria-haspopup="dialog"
                    disabled={socketStatus !== 'open'}
                    whileTap={{ scale: 0.965 }}
                    onClick={() => setConfirmation({
                      type: 'shuffle_hand', round: roomState.round, shufflesLeft: you.shufflesLeft,
                    })}
                  >
                    Shuffle <span>{you.shufflesLeft}</span>
                  </motion.button>
                )}
                {!readyToPlay && pickCount > 1 ? (
                  <div className="round-hint" role="status">{ctaLabel}</div>
                ) : (
                  <motion.button
                    type="button"
                    className="p-pill p-pill--solid"
                    disabled={!readyToPlay}
                    whileTap={readyToPlay ? { scale: 0.965 } : undefined}
                    onClick={handlePlayCards}
                  >
                    {ctaLabel}
                  </motion.button>
                )}
              </div>
            </>
          ) : (
            <div className="waiting-area">
              {you?.submittedCards && you.submittedCards.length > 0 && (
                <div className="submitted-preview">
                  {you.submittedCards.map((c) => (
                    <Squircle
                      key={c.id}
                      radius={16}
                      borderWidth={2}
                      borderColor="var(--card-white-border)"
                      className="submitted-card-mini"
                    >
                      {c.text}
                    </Squircle>
                  ))}
                </div>
              )}

              <div className="slot-grid">
                {Array.from({ length: Math.max(1, roomState.expectedSubmissions) }).map((_, i) => {
                  const filled = i < roomState.submittedCount;
                  return (
                    <Squircle
                      key={i}
                      radius={16}
                      borderWidth={2}
                      dashed={!filled}
                      borderColor="var(--fg)"
                      className={`facedown-slot${filled ? '' : ' empty'}`}
                    >
                      <span>{filled ? `Card ${i + 1}` : '—'}</span>
                    </Squircle>
                  );
                })}
              </div>

              <button type="button" className="p-pill p-pill--outline" disabled>
                {roomState.submittedCount} / {roomState.expectedSubmissions} cards in
              </button>
            </div>
          )}
        </>
      );
    }

    if (showingAnswers) {
      return (
        <>
          {errorMsg && <div className="error-line">{errorMsg}</div>}
          <RoundBoard
            key={roomState.round}
            room={roomState}
            onPick={(submissionId) => {
              const action = { type: 'pick_winner', submissionId } as const;
              // Give every submission the same prompt to keep the author anonymous.
              const matchPoint = roomState.players.some(
                (p) => p.id !== roomState.judgeId && p.score + 1 >= roomState.settings.pointsToWin
              );
              if (matchPoint) setConfirmation(action);
              else socketRef.current?.send(action);
            }}
            onNext={() => socketRef.current?.send({ type: 'next_round' })}
            onPlayAgain={() => setConfirmation({ type: 'play_again' })}
            onLeave={requestLeave}
          />
        </>
      );
    }

    return null;
  };

  return (
    <MotionConfig reducedMotion="user">
      <div className="app-shell">
        <header className={`p-nav${view === 'home' ? ' p-nav--home' : ''}`}>
          <div className="p-nav-content">{renderHeader()}</div>
          <motion.button
            type="button"
            className="settings-button"
            aria-label="Settings"
            aria-haspopup="dialog"
            whileTap={{ scale: 0.92 }}
            onClick={() => setSettingsOpen(true)}
          >
            <svg aria-hidden="true" viewBox="0 0 24 24" width="24" height="24" fill="none"
              stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M10 2h4l.6 2.5 2.2 1.3 2.5-.7 2 3.5-1.9 1.8v3.2l1.9 1.8-2 3.5-2.5-.7-2.2 1.3L14 22h-4l-.6-2.5-2.2-1.3-2.5.7-2-3.5 1.9-1.8v-3.2L2.7 8.6l2-3.5 2.5.7 2.2-1.3Z" />
              <circle cx="12" cy="12" r="3.5" />
            </svg>
          </motion.button>
        </header>
        <div className="screen-viewport">
          <AnimatePresence mode="wait">
            {view === 'home' && (
              <motion.div
                key={screenKey}
                className="screen"
                initial={{ opacity: 0, x: 14 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -14 }}
                transition={SCREEN_TRANSITION}
              >
                <div className="home-wrap">
                  <h1 className="home-title">
                    <span className="title-card black">Black</span> and
                    <br />
                    <span className="title-card white">White</span>
                    <br />
                    Cards
                  </h1>

                  <div className="home-stack" aria-hidden="true">
                    <Squircle
                      radius={16}
                      borderWidth={2}
                      borderColor="var(--card-black-border)"
                      className="mini-prop-card black"
                    >
                      <span>This meeting could have been ____.</span>
                    </Squircle>
                    <Squircle
                      radius={16}
                      borderWidth={2}
                      borderColor="var(--card-white-border)"
                      className="mini-prop-card white"
                    >
                      <span>A goose with a grudge.</span>
                    </Squircle>
                  </div>

                  {errorMsg && <div className="error-line">{errorMsg}</div>}

                  <div className="home-actions">
                    <motion.button
                      type="button"
                      className="p-pill p-pill--solid"
                      whileTap={{ scale: 0.965 }}
                      onClick={() => {
                        setErrorMsg(null);
                        setView('create');
                      }}
                    >
                      Create room
                    </motion.button>
                    <motion.button
                      type="button"
                      className="p-pill p-pill--outline"
                      whileTap={{ scale: 0.965 }}
                      onClick={() => {
                        setErrorMsg(null);
                        setView('join');
                      }}
                    >
                      Join room
                    </motion.button>
                  </div>
                </div>
              </motion.div>
            )}

            {view === 'join' && (
              <motion.form
                key={screenKey}
                className="screen"
                onSubmit={handleJoinSubmit}
                initial={{ opacity: 0, x: 18 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -14 }}
                transition={SCREEN_TRANSITION}
              >
                <div className="field-label">Room code</div>
                <Squircle radius={16} borderWidth={2} className="p-input-wrap">
                  <input
                    className="p-input p-input--code"
                    value={joinCode}
                    onChange={(e) => setJoinCode(sanitizeCodeInput(e.target.value))}
                    maxLength={4}
                    placeholder="K7QM"
                    autoCapitalize="characters"
                    autoCorrect="off"
                    spellCheck={false}
                    aria-label="Room code"
                  />
                </Squircle>

                <ProfileField
                  id="join-name"
                  canChooseFace
                  name={name}
                  avatar={avatar}
                  onNameChange={setName}
                  onAvatarChange={setAvatar}
                  enterKeyHint="go"
                  disabled={busy}
                />

                <div className="form-spacer" />

                {errorMsg && <div className="error-line">{errorMsg}</div>}

                <motion.button
                  type="submit"
                  className="p-pill p-pill--solid"
                  disabled={busy || joinCode.length < 4 || !name.trim()}
                  whileTap={{ scale: 0.965 }}
                >
                  {busy ? 'Joining...' : 'Join'}
                </motion.button>
              </motion.form>
            )}

            {view === 'create' && (
              <motion.form
                key={screenKey}
                className="screen"
                onSubmit={handleCreateSubmit}
                initial={{ opacity: 0, x: 18 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -14 }}
                transition={SCREEN_TRANSITION}
              >
                <ProfileField
                  id="create-name"
                  canChooseFace
                  name={name}
                  avatar={avatar}
                  onNameChange={setName}
                  onAvatarChange={setAvatar}
                  disabled={busy}
                />

                <div className="deck-list" role="group" aria-labelledby="packs-label">
                  <div className="field-label pack-heading">
                    <span id="packs-label">Card packs</span>
                    <span role="status">
                      {selectedPackIds.length ? `${selectedPackIds.length} selected` : packs.length ? 'Choose at least one' : ''}
                    </span>
                  </div>
                  <Squircle radius={16} borderWidth={2}>
                    {packs.map((pack) => (
                      <div key={pack.id} className="pack-item">
                        <label className="deck-row">
                          <input
                            type="checkbox"
                            checked={selectedPackIds.includes(pack.id)}
                            disabled={busy}
                            onChange={(event) => setPackChecked(pack.id, event.target.checked)}
                          />
                          <span className="pack-name">{pack.name}</span>
                          <span className="sub">{pack.black.length} black · {pack.white.length} white</span>
                        </label>
                        <button
                          type="button"
                          className="kick-btn"
                          aria-label={`Remove ${pack.name}`}
                          disabled={busy}
                          onClick={() => removePack(pack.id)}
                        >
                          ×
                        </button>
                      </div>
                    ))}
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="application/pdf,.pdf"
                      multiple
                      hidden
                      onChange={handlePdfPick}
                    />
                    {packs.length < MAX_PACKS && (
                      <button
                        type="button"
                        className="deck-row pack-upload"
                        disabled={busy || Boolean(pdfProgress)}
                        onClick={() => fileInputRef.current?.click()}
                      >
                        {pdfProgress ? (
                          <span className="pack-progress" role="status">
                            Reading PDF · {pdfProgress.current} / {pdfProgress.total}
                            <span className="pdf-progress-track">
                              <span
                                className="pdf-progress-fill"
                                style={{ width: `${Math.min(100, pdfProgress.current / Math.max(1, pdfProgress.total) * 100)}%` }}
                              />
                            </span>
                          </span>
                        ) : (
                          <>
                            <svg aria-hidden="true" width="20" height="20" viewBox="0 0 20 20" fill="none"
                              stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                              <path d="M3.5 10h13M10 3.5v13" />
                            </svg>
                            Add PDF
                          </>
                        )}
                      </button>
                    )}
                  </Squircle>

                  <div className="official">
                    <p>No PDF? Download a free one from Cards Against Humanity, then tap Add PDF.</p>
                    <div className="official-links">
                      {OFFICIAL_PDFS.map(({ name, url }) => (
                        <a key={name} className="p-chip" href={url} target="_blank" rel="noreferrer"
                          aria-label={`Download the ${name} PDF`}>
                          {name}
                        </a>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="field-label">Points to win</div>
                <div className="points-row">
                  {([5, 7, 10] as const).map((pts) => (
                    <motion.button
                      key={pts}
                      type="button"
                      className="pts-btn"
                      aria-pressed={pointsToWin === pts}
                      whileTap={{ scale: 0.95 }}
                      onClick={() => setPointsToWin(pts)}
                    >
                      {pts}
                    </motion.button>
                  ))}
                </div>

                {errorMsg && <div className="error-line">{errorMsg}</div>}

                <motion.button
                  type="submit"
                  className="p-pill p-pill--solid"
                  disabled={busy || Boolean(pdfProgress) || !name.trim() || !selectedPackIds.length}
                  whileTap={{ scale: 0.965 }}
                >
                  {busy ? 'Creating...' : 'Create'}
                </motion.button>
              </motion.form>
            )}

            {view === 'room' && (
              <motion.div
                key={screenKey}
                className="screen"
                initial={{ opacity: 0, x: 18 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -14 }}
                transition={SCREEN_TRANSITION}
              >
                <ShinePaused.Provider value={settingsOpen || confirmation !== null}>
                  {renderRoomContent()}
                </ShinePaused.Provider>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {settingsOpen && (
          <SettingsDialog
            onClose={() => setSettingsOpen(false)}
            onDone={handleSettingsDone}
            name={roomName ?? name}
            avatar={roomAvatar ?? avatar}
            saving={pendingProfile !== null}
            connected={view !== 'room' || (socketStatus === 'open' && Boolean(roomName))}
            error={roomState ? errorMsg : null}
            state={roomState}
            theme={theme}
            onThemeChange={setTheme}
            copied={copiedLink}
            onCopy={handleCopyInvite}
            onKick={requestRemoval}
            onLeave={requestLeave}
          />
        )}
        {confirmation && roomState && (
          <ConfirmDialog
            action={confirmation}
            room={roomState}
            onClose={() => setConfirmation(null)}
            onConfirm={handleConfirm}
          />
        )}
      </div>
    </MotionConfig>
  );
}

export default App;
