import { useState } from 'react';
import type { ClientRoomState } from '../../shared/types';
import type { Theme } from '../lib/identity';
import { Modal } from './Modal';
import { PlayerAvatar } from './PlayerAvatar';
import { ProfileField } from './ProfileField';
import { ThemePicker } from './ThemePicker';

interface SettingsProps {
  state: ClientRoomState | null;
  theme: Theme;
  name: string;
  avatar: number;
  saving: boolean;
  connected: boolean;
  error: string | null;
  copied: boolean;
  onThemeChange: (theme: Theme) => void;
  onDone: (name: string, avatar: number) => void;
  onClose: () => void;
  onCopy: (code: string) => void;
  onKick: (playerId: string) => void;
  onLeave: () => void;
}

export function SettingsDialog({
  state, theme, name, avatar, saving, connected, error, copied,
  onThemeChange, onDone, onClose, onCopy, onKick, onLeave,
}: SettingsProps) {
  const [draft, setDraft] = useState(name);
  const [draftAvatar, setDraftAvatar] = useState(avatar);
  const players = state ? [...state.players].sort((a, b) => b.score - a.score) : [];
  const emptyName = Boolean(state && !draft.trim());
  const edited = draft !== name || draftAvatar !== avatar;
  const offlineEdit = !connected && edited;
  const canSave = !saving && !emptyName && !offlineEdit;

  return (
    <Modal className="settings-dialog" titleId="settings-title" onClose={onClose}>
      <form
        className="settings-form"
        onSubmit={(event) => {
          event.preventDefault();
          if (canSave) onDone(draft, draftAvatar);
        }}
      >
        <header className="settings-heading">
          <h1 id="settings-title">Settings</h1>
          {state && (
            <button type="button" className="p-pill p-pill--outline p-pill--sm" onClick={onLeave}>
              Leave
            </button>
          )}
        </header>
        <div className="settings-content">
          <ProfileField
            name={draft}
            canChooseFace={!state}
            avatar={draftAvatar}
            onNameChange={setDraft}
            onAvatarChange={setDraftAvatar}
            disabled={saving}
            id="profile-name"
          />
          {(emptyName || offlineEdit || error) && (
            <div className="error-line" role="alert">
              {emptyName ? 'Enter your name.' : offlineEdit ? 'Reconnect to change your profile.' : error}
            </div>
          )}
          <div className="settings-theme">
            <span>Theme</span>
            <ThemePicker theme={theme} onChange={onThemeChange} />
          </div>
          {state && (
            <>
              <section aria-label="Room">
                <div className="settings-room">
                  <h2>Room {state.code}</h2>
                  <button type="button" className="p-pill p-pill--outline p-pill--sm" onClick={() => onCopy(state.code)}>
                    {copied ? 'Copied' : 'Copy link'}
                  </button>
                </div>
                <div className="settings-details">
                  {state.phase === 'lobby' ? 'Lobby' : `Round ${state.round}`}
                  {state.phase === 'game_over' && ' · Game over'}
                  {' · '}First to {state.settings.pointsToWin}
                  <div>{state.packNames?.join(' · ') ?? state.deckName}</div>
                </div>
              </section>
              <section aria-label="Players">
                <div className="settings-roster-heading">
                  <span>Players ({players.length})</span>
                  <span>Points</span>
                </div>
                {players.map((player) => {
                  const me = player.id === state.you?.id;
                  const canRemove = state.you?.isHost && !me && !player.isBot;
                  return (
                    <div key={player.id} className="player-row">
                      <div className="player-name-wrap">
                        <PlayerAvatar player={player} />
                        <div className="settings-player">
                          <span>{player.name}</span>
                          <small>
                            {[
                              me && 'You',
                              player.id === state.hostId && 'Host',
                              player.id === state.judgeId && 'Judge',
                              player.isBot && 'Bot',
                              !player.connected && 'Offline',
                            ].filter(Boolean).join(' · ')}
                          </small>
                        </div>
                        {canRemove && (
                          <button
                            type="button"
                            className="kick-btn"
                            aria-label={`Remove ${player.name}`}
                            onClick={() => onKick(player.id)}
                          >
                            ×
                          </button>
                        )}
                      </div>
                      <strong>{player.score}</strong>
                    </div>
                  );
                })}
              </section>
            </>
          )}
        </div>
        <footer className="settings-actions">
          {edited && (
            <button type="button" className="p-nav-btn" onClick={onClose} disabled={saving}>Cancel</button>
          )}
          <button type="submit" className="p-pill p-pill--solid" disabled={!canSave}>
            {saving ? 'Saving…' : 'Done'}
          </button>
        </footer>
      </form>
    </Modal>
  );
}
