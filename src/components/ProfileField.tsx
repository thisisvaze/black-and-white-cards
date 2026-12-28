import { useEffect, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { BASE_FACE_COUNT, baseFace, shuffle, shuffleAccessory } from '../../shared/game';
import { Modal } from './Modal';
import { PlayerAvatar } from './PlayerAvatar';
import { SelfieMatch } from './SelfieMatch';
import { Squircle } from './Squircle';

interface ProfileFieldProps {
  id: string;
  name: string;
  avatar: number;
  onNameChange: (name: string) => void;
  onAvatarChange: (avatar: number) => void;
  canChooseFace?: boolean;
  disabled?: boolean;
  enterKeyHint?: 'done' | 'go';
}

function FacePicker({ onPick, onClose }: { onPick: (face: number) => void; onClose: () => void }) {
  const [faces] = useState(() => shuffle(Array.from({ length: BASE_FACE_COUNT }, (_, i) => i)));
  const [start, setStart] = useState(0);
  const [available, setAvailable] = useState(false);
  const [selfie, setSelfie] = useState(false);
  useEffect(() => {
    fetch('/api/avatar-match').then((response) => response.json())
      .then((data) => setAvailable(data.enabled === true)).catch(() => {});
  }, []);
  const pageSize = 12;
  return (
    <Modal className="face-dialog" titleId="face-title" onClose={onClose}>
      <header>
        <h2 id="face-title">{selfie ? 'Selfie match' : 'Choose a face'}</h2>
        <button className="p-nav-btn" type="button" onClick={onClose}>Cancel</button>
      </header>
      {selfie ? <SelfieMatch onPick={onPick} onBack={() => setSelfie(false)} /> : (
        <>
          <div className="face-grid">
            {faces.slice(start, start + pageSize).map((face) => (
              <button key={face} type="button" aria-label={`Choose face ${face + 1}`} onClick={() => onPick(face)}>
                <PlayerAvatar player={{ avatar: face }} />
              </button>
            ))}
          </div>
          {available && (
            <button type="button" className="p-pill p-pill--solid selfie-button" onClick={() => setSelfie(true)}>
              <svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" stroke="currentColor" strokeWidth="2" fill="none">
                <path d="M3 7h4l2-3h6l2 3h4a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1Z" />
                <circle cx="12" cy="13" r="4" />
              </svg>
              Use a selfie
            </button>
          )}
          <button type="button" className="p-pill p-pill--outline" onClick={() => setStart((start + pageSize) % faces.length)}>
            More faces
          </button>
        </>
      )}
    </Modal>
  );
}

export function ProfileField({
  id, name, avatar, onNameChange, onAvatarChange, canChooseFace, disabled, enterKeyHint = 'done',
}: ProfileFieldProps) {
  const [history, setHistory] = useState<number[]>([]);
  const [choosingFace, setChoosingFace] = useState(false);
  const reduced = useReducedMotion();
  const base = baseFace(avatar);
  const previous = history[history.length - 1];
  const canUndo = previous !== undefined && baseFace(previous) === base;

  function changeAccessory(next: number) {
    setHistory((past) => [...(canUndo ? past.slice(-19) : []), avatar]);
    onAvatarChange(next);
  }

  return (
    <div className="profile-field">
      <motion.button
        className="avatar-picker"
        type="button"
        aria-label="Shuffle accessories"
        title="Shuffle accessories"
        disabled={disabled}
        whileTap={{ scale: 0.94 }}
        onClick={() => changeAccessory(shuffleAccessory(avatar))}
      >
        <motion.span
          key={avatar}
          initial={reduced ? false : { scale: 0.84, rotate: -10 }}
          animate={{ scale: 1, rotate: 0 }}
          transition={{ type: 'spring', duration: 0.36, bounce: 0.35 }}
        >
          <PlayerAvatar player={{ avatar }} />
        </motion.span>
        <svg className="avatar-die" aria-hidden="true" viewBox="0 0 24 24">
          <rect x="1" y="1" width="22" height="22" rx="6" fill="var(--fg)" stroke="var(--bg)" strokeWidth="2" />
          <g fill="var(--bg)">
            <circle cx="7.5" cy="7.5" r="1.6" />
            <circle cx="16.5" cy="7.5" r="1.6" />
            <circle cx="12" cy="12" r="1.6" />
            <circle cx="7.5" cy="16.5" r="1.6" />
            <circle cx="16.5" cy="16.5" r="1.6" />
          </g>
        </svg>
      </motion.button>
      <div className="profile-name">
        <div className="profile-label field-label">
          <label htmlFor={id}>Your name</label>
          <div className="avatar-actions">
            {canChooseFace && (
              <button type="button" aria-label="Choose face" aria-haspopup="dialog" disabled={disabled} onClick={() => setChoosingFace(true)}>
                {avatar !== base ? 'Face' : 'Choose face'}
              </button>
            )}
            {avatar !== base && (
              <button type="button" aria-label="Remove accessory" disabled={disabled} onClick={() => changeAccessory(base)}>
                Clear
              </button>
            )}
            {canUndo && (
              <button
                type="button"
                aria-label="Undo accessory change"
                disabled={disabled}
                onClick={() => {
                  onAvatarChange(previous);
                  setHistory((past) => past.slice(0, -1));
                }}
              >
                <svg width="14" height="14" aria-hidden="true" viewBox="0 0 16 16" fill="none"
                  stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M5 2 2 5l3 3M2 5h8a4 4 0 0 1 0 8H7" />
                </svg>
                {(!canChooseFace || avatar === base) && 'Undo'}
              </button>
            )}
          </div>
        </div>
        <Squircle radius={16} borderWidth={2} className="p-input-wrap">
          <input
            className="p-input"
            id={id}
            value={name}
            onChange={(event) => onNameChange(event.target.value)}
            maxLength={20}
            placeholder="Name"
            enterKeyHint={enterKeyHint}
            readOnly={disabled}
          />
        </Squircle>
      </div>
      {canChooseFace && choosingFace && (
        <FacePicker
          onClose={() => setChoosingFace(false)}
          onPick={(face) => {
            setHistory([]);
            onAvatarChange(face);
            setChoosingFace(false);
          }}
        />
      )}
    </div>
  );
}
