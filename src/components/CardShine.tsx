import { createContext, useContext, useRef, useState, useSyncExternalStore } from 'react';
import { motion, useInView, useReducedMotion } from 'motion/react';

export const ShinePaused = createContext(false);

function watchVisibility(onChange: () => void) {
  document.addEventListener('visibilitychange', onChange);
  return () => document.removeEventListener('visibilitychange', onChange);
}

export function CardShine() {
  const ref = useRef<HTMLSpanElement>(null);
  const visible = useInView(ref, { amount: 0.5 });
  const pageVisible = useSyncExternalStore(watchVisibility, () => !document.hidden);
  const paused = useContext(ShinePaused);
  const [finished, setFinished] = useState(false);
  const reduceMotion = useReducedMotion();
  const duration = reduceMotion ? 0.45 : 1.4;

  return (
    <span ref={ref} className="draw-shine" aria-hidden="true">
      {visible && pageVisible && !paused && !finished && (
        <motion.span
          onAnimationComplete={() => setFinished(true)}
          initial={{ x: reduceMotion ? '0%' : '-31%', opacity: 0 }}
          animate={{
            x: reduceMotion ? '0%' : '31%',
            opacity: reduceMotion ? [0, 0.55, 0] : [0, 1, 1, 0],
          }}
          transition={{
            duration, delay: 0.16, ease: 'linear',
            opacity: {
              duration, delay: 0.16, ease: 'easeInOut',
              times: reduceMotion ? [0, 0.5, 1] : [0, 0.24, 0.7, 1],
            },
          }}
        />
      )}
    </span>
  );
}
