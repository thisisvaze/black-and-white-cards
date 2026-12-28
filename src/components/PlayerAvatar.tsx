import { ACCESSORY_COUNT, AVATAR_EXPRESSIONS, AVATAR_STYLES, accessoryId, baseFace, isAvatarId } from '../../shared/game';
import type { Player } from '../../shared/types';

// Indexes are saved on the player. Keep these in order when updating the artwork.
// Each style pairs a haircut with a face shape and optional facial hair.
const styles = [
  [1, 0], [2, 2], [3, 0], [4, 8], [7, 0], [8, 2], [9, 0], [11, 5],
  [12, 0, 1], [15, 0, 6], [18, 2], [19, 0], [20, 2], [22, 0], [24, 2], [26, 0],
  [28, 0], [31, 2], [34, 0, 10], [36, 8], [37, 0], [40, 0, 13], [41, 2], [45, 5],
  [49, 0], [51, 2], [52, 0], [53, 0], [54, 2], [55, 5], [57, 0], [0, 0],
] as const satisfies { length: typeof AVATAR_STYLES };

// Brows, eyes, nose, mouth, optional glasses.
const expressions = [
  [1, 1, 1, 1], [3, 2, 3, 11], [5, 9, 4, 5], [7, 3, 8, 10],
  [9, 4, 9, 4], [0, 0, 3, 3], [10, 8, 10, 15], [15, 6, 1, 7],
  [3, 1, 4, 9, 1], [1, 0, 1, 2, 6], [7, 1, 8, 0, 8], [0, 1, 3, 1, 10],
] as const satisfies { length: typeof AVATAR_EXPRESSIONS };

const accessories = [
  'party', 'bow', 'headphones', 'lightning', 'horns', 'flower', 'halo', 'stars',
] as const satisfies { length: typeof ACCESSORY_COUNT };

export function PlayerAvatar({ player }: { player: Pick<Player, 'avatar' | 'isBot'> }) {
  if (player.isBot) {
    return (
      <svg className="player-avatar" data-avatar="bot" aria-hidden="true" viewBox="0 0 32 32"
        fill="none" stroke="#000" strokeWidth="2" strokeLinecap="round">
        <path d="M16 9V5M4 16v4m24-4v4" />
        <circle cx="16" cy="5" r="1.5" fill="#000" />
        <rect x="6" y="9" width="20" height="17" rx="6" />
        <path d="M12 15v2m8-2v2m-7 4q3 2 6 0" />
      </svg>
    );
  }

  const id = isAvatarId(player.avatar) ? player.avatar : 0;
  const base = baseFace(id);
  const [hair, face, beard] = styles[base % AVATAR_STYLES];
  const [brows, eyes, nose, mouth, glasses] = expressions[Math.floor(base / AVATAR_STYLES)];
  const accessory = accessories[accessoryId(id) - 1];
  const lowHairline = hair === 0 || hair === 15;
  const headwearFit = accessory === 'headphones'
    ? lowHairline ? 'translate(0 190) scale(1 .71)' : hair === 12 || hair === 37 ? 'translate(0 100) scale(1 .85)' : undefined
    : accessory !== 'lightning' && lowHairline ? 'translate(0 120)' : undefined;
  return (
    <svg className="player-avatar" data-avatar={id} data-face={base} data-accessory={accessory}
      aria-hidden="true" fill="none"
      viewBox={accessory ? '0 -10 1000 1000' : lowHairline ? '130 230 740 740' : '65 100 870 870'}>
      <use href={`/avatar-parts.svg#face-${face}`} />
      {hair !== 0 && <use href={`/avatar-parts.svg#hair-${hair}`} />}
      <use href={`/avatar-parts.svg#eyebrows-${brows}`} />
      <use href={`/avatar-parts.svg#eyes-${eyes}`} />
      <use href={`/avatar-parts.svg#nose-${nose}`} />
      {beard && <use href={`/avatar-parts.svg#beard-${beard}`} />}
      <use href={`/avatar-parts.svg#mouth-${mouth}`} />
      {glasses && <use href={`/avatar-parts.svg#glasses-${glasses}`} />}
      {accessory && (
        <use href={`/avatar-extras.svg#${accessory}`} transform={headwearFit} />
      )}
    </svg>
  );
}
