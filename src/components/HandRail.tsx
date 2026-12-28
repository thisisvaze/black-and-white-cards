import { useRef, useState, type ReactNode } from 'react';
import { hasBrowsedHand, markHandBrowsed } from '../lib/identity';

function snapPositions(rail: HTMLDivElement) {
  const cards = rail.querySelectorAll<HTMLElement>('.white-card-slot');
  // The last card stops at the right edge, short of a full card-width step.
  const end = rail.scrollWidth - rail.clientWidth;
  return Array.from(cards, (card) => Math.min(end, card.offsetLeft - cards[0].offsetLeft));
}

export function HandRail({ children }: { children: ReactNode[] }) {
  const railRef = useRef<HTMLDivElement>(null);
  const [current, setCurrent] = useState(0);
  const [browsed, setBrowsed] = useState(hasBrowsedHand);
  const last = children.length - 1;

  function trackPosition(rail: HTMLDivElement) {
    const stops = snapPositions(rail);
    const index = stops.findIndex((left, i) => i === last || rail.scrollLeft < (left + stops[i + 1]) / 2);
    setCurrent(index);
    if (!browsed && index > 0) {
      markHandBrowsed();
      setBrowsed(true);
    }
  }

  function moveTo(index: number) {
    const rail = railRef.current;
    if (rail) rail.scrollTo({ left: snapPositions(rail)[index] });
  }

  return (
    <>
      <div
        ref={railRef}
        className="hand-rail"
        role="group"
        aria-label="Your hand"
        onScroll={(event) => trackPosition(event.currentTarget)}
      >
        {children}
      </div>
      {last > 0 && (
        <div className="hand-nav" role="group" aria-label="Browse your hand">
          <button type="button" aria-label="Previous card" disabled={current === 0} onClick={() => moveTo(current - 1)}>
            <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
              <path d="M12.5 4 6.5 10l6 6" />
            </svg>
          </button>
          {browsed ? (
            <span className="hand-dots" role="img" aria-label={`Card ${current + 1} of ${children.length}`}>
              {children.map((_, i) => <span key={i} className={i === current ? 'current' : undefined} />)}
            </span>
          ) : (
            <span>Swipe for more cards</span>
          )}
          <button type="button" aria-label="Next card" disabled={current === last} onClick={() => moveTo(current + 1)}>
            <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
              <path d="M7.5 4l6 6-6 6" />
            </svg>
          </button>
        </div>
      )}
    </>
  );
}
