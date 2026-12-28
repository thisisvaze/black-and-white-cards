import type { ClientMessage, ClientRoomState } from '../../shared/types';
import { Modal } from './Modal';

export type ConfirmAction =
  | Extract<ClientMessage, { type: 'kick' | 'start_game' | 'play_again' | 'pick_winner' | 'shuffle_hand' }>
  | { type: 'leave' };

function promptFor(action: ConfirmAction, room: ClientRoomState) {
  switch (action.type) {
    case 'kick': {
      const player = room.players.find((p) => p.id === action.targetPlayerId);
      if (!player) return null;
      const playing = room.phase !== 'lobby' && room.phase !== 'game_over';
      let message = `They’ll be disconnected from room ${room.code}.`;
      if (playing && room.players.filter((p) => !p.isBot).length === 2) {
        message = 'This will end the game and return you to the lobby.';
      } else if (playing && player.id === room.judgeId) {
        message = 'Removing the Judge will end this round and start a new one.';
      } else if (playing) {
        message = 'They’ll lose their hand and points.';
      }
      return { title: `Remove ${player.name}?`, message, label: 'Remove' };
    }
    case 'leave':
      return {
        title: 'Leave room?',
        message: `You’ll disconnect from the room. Use code ${room.code} to rejoin.`,
        label: 'Leave',
      };
    case 'start_game':
      return {
        title: 'Start game?',
        message: `${room.deckName} · First to ${room.settings.pointsToWin} points. ${
          room.players.length === 2 ? 'A bot will join as the third player.' : 'Everyone will be dealt a hand.'
        }`,
        label: 'Start',
      };
    case 'shuffle_hand':
      if (!room.you) return null;
      return {
        title: 'Shuffle your hand?',
        message: `You’ll get ${room.you.hand.length} new cards. ${
          action.shufflesLeft === 1
            ? 'This is your last shuffle this game.'
            : 'You’ll have one shuffle left this game.'
        }`,
        label: 'Shuffle',
      };
    case 'play_again':
      return {
        title: 'Play again?',
        message: 'Everyone will return to the lobby with their scores reset to zero.',
        label: 'Play again',
      };
    case 'pick_winner':
      return {
        title: 'Pick this winner?',
        message: 'Someone is one point from winning. This pick could end the game.',
        label: 'Pick winner',
      };
  }
}

interface ConfirmProps {
  action: ConfirmAction;
  room: ClientRoomState;
  onConfirm: () => void;
  onClose: () => void;
}

export function ConfirmDialog({ action, room, onConfirm, onClose }: ConfirmProps) {
  const prompt = promptFor(action, room);
  if (!prompt) return null;
  return (
    <Modal className="confirm-dialog" titleId="confirm-title" onClose={onClose}>
      <h2 id="confirm-title">{prompt.title}</h2>
      <p>{prompt.message}</p>
      <div className="confirm-actions">
        <button type="button" className="p-pill p-pill--outline" onClick={onClose}>Cancel</button>
        <button type="button" className="p-pill p-pill--solid" onClick={onConfirm}>{prompt.label}</button>
      </div>
    </Modal>
  );
}
