import { useEffect, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import type { ClientRoomState, Player, PublicSubmission } from '../../shared/types';
import { BlackCard } from './BlackCard';
import { CardShine } from './CardShine';
import { PlayerAvatar } from './PlayerAvatar';
import { Squircle } from './Squircle';

interface RoundBoardProps {
  room: ClientRoomState;
  onPick: (id: string) => void;
  onNext: () => void;
  onPlayAgain: () => void;
  onLeave: () => void;
}

function CrownShape() {
  return (
    <g fill="currentColor">
      <path d="M2 7.5 7.6 12 12 4l4.4 8L22 7.5 20 18H4Z" stroke="currentColor" strokeLinejoin="round" />
      <path d="M5 21h14" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      <circle cx="2" cy="7" r="1.6" />
      <circle cx="12" cy="3" r="1.6" />
      <circle cx="22" cy="7" r="1.6" />
    </g>
  );
}

function AnswerOwner({ name, player, winner }: { name: string; player?: Player; winner: boolean }) {
  const reduced = useReducedMotion();
  return (
    <motion.span
      className="answer-owner"
      initial={reduced ? false : { opacity: 0, scale: 0.7, y: 6 }}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      transition={{ type: 'spring', duration: 0.42, bounce: 0.4 }}
    >
      <span className="owner-portrait">
        {player && <PlayerAvatar player={player} />}
        {winner && (
          <motion.svg
            className="winner-crown"
            aria-label="Winner"
            role="img"
            viewBox="0 0 24 24"
            width="21"
            height="21"
            initial={reduced ? false : { scale: 0, rotate: -36, y: -10 }}
            animate={{ scale: 1, rotate: -20, y: 0 }}
            transition={{ type: 'spring', duration: 0.56, bounce: 0.48, delay: 0.08 }}
          >
            <CrownShape />
          </motion.svg>
        )}
      </span>
      <span>{name}</span>
      {winner && (
        <motion.span
          className="winner-point"
          initial={reduced ? false : { scale: 0, y: 8 }}
          animate={{ scale: 1, y: 0 }}
          transition={{ type: 'spring', duration: 0.62, bounce: 0.55, delay: 0.2 }}
        >
          +1
        </motion.span>
      )}
    </motion.span>
  );
}

export function RoundBoard({ room, onPick, onNext, onPlayAgain, onLeave }: RoundBoardProps) {
  const [chosenId, setChosenId] = useState<string | null>(null);
  const [step, setStep] = useState(0);
  const winningCard = useRef<HTMLButtonElement>(null);
  const reduced = useReducedMotion();
  const gameOver = room.phase === 'game_over';
  const result = gameOver || room.phase === 'round_end' ? room.lastResult : null;
  const finished = Boolean(result);
  const prompt = result?.blackCard ?? room.currentBlackCard;
  const isJudge = Boolean(room.you?.isJudge);
  const canJudge = isJudge && !finished;
  const judge = room.players.find((p) => p.id === room.judgeId)?.name ?? 'Judge';

  // A host can remove the winner after scoring. Keep the winning answer in that case.
  const subs: PublicSubmission[] = room.submissions;
  const answers = result && !subs.some((s) => s.isWinner)
    ? [...subs, {
        submissionId: 'winning-answer',
        cards: result.winningCards,
        cardCount: result.winningCards.length,
        revealed: true,
        playerName: result.winnerName,
        isWinner: true,
      }]
    : subs;
  const others = answers.filter((s) => !s.isWinner);
  const showWinner = finished && (reduced || step > others.length);
  const ready = finished && (reduced || step > others.length + 1);

  // Reveal in place. Only the final beat is reserved for the winner, even in a large room.
  useEffect(() => {
    if (!finished || ready) return;
    const delay = showWinner ? 550
      : step === 0 ? 350
      : step === others.length ? 560
      : Math.min(330, 1500 / (others.length - 1));
    const timer = window.setTimeout(() => setStep((n) => n + 1), delay);
    return () => window.clearTimeout(timer);
  }, [finished, ready, showWinner, step, others.length]);

  useEffect(() => {
    if (showWinner) {
      winningCard.current?.scrollIntoView({ block: 'nearest', behavior: reduced ? 'instant' : 'smooth' });
    }
  }, [showWinner, reduced]);

  if (!prompt) return null;
  const selected = canJudge ? answers.find((s) => s.submissionId === chosenId) : null;
  const fills = showWinner ? result?.winningCards : selected?.cards;
  const canAdvance = isJudge || room.you?.isHost;
  const hint = isJudge ? 'Tap an answer to select it' : `${judge} is picking`;

  return (
    <>
      <BlackCard
        card={prompt}
        selectedCards={fills && /_{2,}/.test(prompt.text) ? fills : []}
        compact
      />
      <div className={`judge-grid${prompt.pick > 1 ? ' judge-grid--single' : ''}${finished ? ' round-results' : ''}`}>
        {answers.map((sub) => {
          const chosen = selected?.submissionId === sub.submissionId;
          const winner = Boolean(showWinner && sub.isWinner);
          const showName = finished && (showWinner || others.slice(0, step).includes(sub));
          return (
            <motion.button
              key={sub.submissionId}
              ref={winner ? winningCard : undefined}
              type="button"
              className={`answer-button${chosen ? ' is-chosen' : ''}${winner ? ' is-winner' : ''}`}
              disabled={!canJudge}
              aria-pressed={canJudge ? chosen : undefined}
              whileTap={canJudge ? { scale: 0.965 } : undefined}
              animate={{ y: chosen || winner ? -5 : 0 }}
              transition={{ type: 'spring', stiffness: 440, damping: 30 }}
              onClick={() => setChosenId(chosen ? null : sub.submissionId)}
            >
              <Squircle radius={16} borderWidth={2} borderColor="var(--card-white-border)" className="answer-card">
                {winner && !reduced && <CardShine />}
                <div className="answer-text">
                  {sub.cards?.map((card) => <div key={card.id}>{card.text}</div>)}
                </div>
                <div className="answer-byline">
                  {chosen && (
                    <svg className="selection-crown" aria-hidden="true" viewBox="0 0 24 24" width="24" height="24">
                      <CrownShape />
                    </svg>
                  )}
                  {showName && sub.playerName && (
                    <AnswerOwner
                      name={sub.playerName}
                      player={room.players.find((p) => p.id === sub.playerId)}
                      winner={winner}
                    />
                  )}
                </div>
              </Squircle>
            </motion.button>
          );
        })}
      </div>

      {finished ? (
        <>
          <div className="score-strip" role="status">
            {showWinner && result && (
              <motion.div initial={reduced ? false : { opacity: 0 }} animate={{ opacity: 1 }}>
                <h2 className="winner-banner">{result.winnerName} wins {gameOver ? 'the game' : 'the round'}!</h2>
                {[...room.players].sort((a, b) => b.score - a.score).map((p) => (
                  <div key={p.id} className="score-row">
                    <span className="player-name-wrap"><PlayerAvatar player={p} />{p.name}</span>
                    <strong>{p.score}</strong>
                  </div>
                ))}
              </motion.div>
            )}
          </div>
          {gameOver ? (
            <button
              type="button"
              className={`p-pill ${room.you?.isHost ? 'p-pill--solid' : 'p-pill--outline'}`}
              disabled={!ready}
              onClick={room.you?.isHost ? onPlayAgain : onLeave}
            >
              {room.you?.isHost ? 'Play again' : 'Leave'}
            </button>
          ) : canAdvance ? (
            <button type="button" className="p-pill p-pill--solid" disabled={!ready} onClick={onNext}>
              Next round
            </button>
          ) : (
            <button type="button" className="p-pill p-pill--outline" disabled>{judge}’s turn</button>
          )}
        </>
      ) : selected ? (
        <motion.button
          type="button"
          className="p-pill p-pill--solid"
          whileTap={{ scale: 0.965 }}
          onClick={() => onPick(selected.submissionId)}
        >
          Pick winner
        </motion.button>
      ) : (
        <div className="round-hint" role="status">{hint}</div>
      )}
    </>
  );
}
