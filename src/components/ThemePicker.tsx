import { motion } from 'motion/react';
import type { Theme } from '../lib/identity';

const modes = [
  {
    value: 'dark',
    label: 'Dark',
    icon: (
      <>
        <path d="M10.4 2.7a9.45 9.45 0 1 0 10.9 10.9A8.5 8.5 0 0 1 10.4 2.7Z" />
        <path d="M6 11.3q1.5 1.9 3 0m.1 4.1q2.1 2.4 4.5.6" strokeWidth="1.5" />
        <path d="m17.6 2 .85 3.15L21.6 6l-3.15.85L17.6 10l-.85-3.15L13.6 6l3.15-.85Z" fill="currentColor" strokeWidth=".8" />
      </>
    ),
  },
  {
    value: 'light',
    label: 'Light',
    icon: (
      <>
        <circle cx="12" cy="12" r="6.6" />
        <path d="M12 1v1.6M12 21.4V23M1 12h1.6m18.8 0H23M4.2 4.2l1.2 1.2m13.2 13.2 1.2 1.2M4.2 19.8l1.2-1.2M18.6 5.4l1.2-1.2" />
        <path d="M5.6 9.6h12.8v1.2h-.9l-.3 1.1c-.5 1.9-3.8 1.9-4.2 0l-.3-1.1h-1.4l-.3 1.1c-.4 1.9-3.7 1.9-4.2 0l-.3-1.1h-.9Z" stroke="none" fill="currentColor" />
        <path d="M10.4 14.7q1.7 1.4 3.5-.3" strokeWidth="1.4" />
      </>
    ),
  },
  {
    value: 'auto',
    label: 'Auto',
    icon: (
      <>
        <circle cx="12" cy="12" r="9.25" />
        <path d="M12 2.75a9.25 9.25 0 0 1 0 18.5Z" fill="currentColor" stroke="none" />
        <path d="M8.3 9v1.5m-.6 3.3Q9.3 16 12 16" />
        <path d="M14.2 10.3q1.5-1.8 3 0M12 16q2.7 0 4.3-2.2" stroke="var(--icon-bg)" />
      </>
    ),
  },
] as const;

export function ThemePicker({ theme, onChange }: { theme: Theme; onChange: (theme: Theme) => void }) {
  return (
    <div className="seg" role="group" aria-label="Theme">
      {modes.map(({ value, label, icon }) => (
        <motion.button
          key={value}
          type="button"
          aria-label={label}
          aria-pressed={theme === value}
          title={value === 'auto' ? 'Auto (match device)' : label}
          onClick={() => onChange(value)}
          whileTap={{ scale: 0.94 }}
        >
          <svg
            aria-hidden="true"
            width="24"
            height="24"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.85"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            {icon}
          </svg>
        </motion.button>
      ))}
    </div>
  );
}
