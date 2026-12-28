import { motion } from 'motion/react';
import type { WhiteCard as WhiteCardType } from '../../shared/types';
import { CardShine } from './CardShine';
import { Squircle } from './Squircle';

export interface WhiteCardProps {
  card: WhiteCardType;
  index: number;
  total: number;
  newlyDrawn: boolean;
  selectionOrder: number | null;
  showOrderNumber?: boolean;
  disabled?: boolean;
  onToggle: (cardId: string) => void;
}

export function WhiteCard({
  card,
  index,
  total,
  newlyDrawn,
  selectionOrder,
  showOrderNumber = false,
  disabled = false,
  onToggle,
}: WhiteCardProps) {
  const isSelected = selectionOrder !== null;

  return (
    <motion.button
      type="button"
      className="white-card-slot"
      disabled={disabled}
      onClick={() => onToggle(card.id)}
      aria-pressed={isSelected}
      animate={{ y: isSelected ? -14 : 0 }}
      whileTap={disabled ? undefined : { scale: 0.965 }}
      transition={{ type: 'spring', stiffness: 440, damping: 30 }}
    >
      <Squircle
        radius={22}
        borderWidth={2}
        borderColor="var(--card-white-border)"
        className={`white-card${isSelected ? ' selected' : ''}`}
      >
        {newlyDrawn && <CardShine />}
        <span className="white-card-text">{card.text}</span>
        <span className="white-card-foot">
          <span>
            {index + 1} / {total}
          </span>
          {isSelected && (
            <motion.span
              className="order-dot"
              initial={{ scale: 0.6, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ type: 'spring', stiffness: 500, damping: 28 }}
            >
              {showOrderNumber ? selectionOrder : '✓'}
            </motion.span>
          )}
        </span>
      </Squircle>
    </motion.button>
  );
}
