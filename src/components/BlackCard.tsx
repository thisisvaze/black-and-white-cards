import { motion } from 'motion/react';
import type { BlackCard as BlackCardType, WhiteCard as WhiteCardType } from '../../shared/types';
import { Squircle } from './Squircle';

export interface BlackCardProps {
  card: BlackCardType;
  selectedCards?: WhiteCardType[];
  compact?: boolean;
}

function stripTrailingPeriod(text: string): string {
  return text.replace(/\.$/, '');
}

export function BlackCard({
  card,
  selectedCards = [],
  compact = false,
}: BlackCardProps) {
  const parts = card.text.split(/_{2,}/g);
  const hasBlanks = parts.length > 1;

  return (
    <Squircle
      radius={22}
      borderWidth={2}
      borderColor="var(--card-black-border)"
      className={`black-card${compact ? ' black-card--compact' : ''}`}
    >
      <div className="black-card-text">
        {hasBlanks ? (
          parts.map((part, idx) => {
            const fill = selectedCards[idx];
            const isLastPart = idx === parts.length - 1;
            const nextPart = parts[idx + 1] ?? '';
            const nextStartsWithPunct = /^[\s]*[.,!?;:]/.test(nextPart);
            const cleanFill = fill
              ? nextStartsWithPunct
                ? stripTrailingPeriod(fill.text)
                : fill.text
              : null;

            return (
              <span key={idx}>
                {part}
                {!isLastPart &&
                  (cleanFill ? (
                    <motion.span
                      key={fill.id}
                      initial={{ opacity: 0.35, scale: 0.96 }}
                      animate={{ opacity: 1, scale: 1 }}
                      transition={{ type: 'spring', stiffness: 440, damping: 30 }}
                      className="blank-fill"
                    >
                      {cleanFill}
                    </motion.span>
                  ) : (
                    <span className="blank-fill empty" aria-hidden="true" />
                  ))}
              </span>
            );
          })
        ) : (
          <>
            <span>{card.text}</span>
            {selectedCards.length > 0 && (
              <div className="blank-append">
                {selectedCards.map((c, idx) => (
                  <motion.span
                    key={c.id}
                    initial={{ opacity: 0.35, scale: 0.96 }}
                    animate={{ opacity: 1, scale: 1 }}
                    transition={{ type: 'spring', stiffness: 440, damping: 30 }}
                    className="blank-fill"
                    style={{ marginRight: idx < selectedCards.length - 1 ? 8 : 0 }}
                  >
                    {idx < selectedCards.length - 1 ? stripTrailingPeriod(c.text) : c.text}
                  </motion.span>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </Squircle>
  );
}
