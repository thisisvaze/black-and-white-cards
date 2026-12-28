import { useEffect, useRef, useState } from 'react';
import { BASE_FACE_COUNT, isAvatarId } from '../../shared/game';
import { PlayerAvatar } from './PlayerAvatar';

function stopCamera(video: HTMLVideoElement) {
  const stream = video.srcObject;
  if (stream && 'getTracks' in stream) stream.getTracks().forEach((track) => track.stop());
  video.srcObject = null;
}

function Camera({ onCapture, onError }: {
  onCapture: (video: HTMLVideoElement) => void;
  onError: () => void;
}) {
  const preview = useRef<HTMLVideoElement>(null);
  const [ready, setReady] = useState(false);
  const reportError = useRef(onError);
  useEffect(() => {
    let closed = false;
    const video = preview.current!;
    async function start() {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' }, audio: false });
        if (closed) stream.getTracks().forEach((track) => track.stop());
        else video.srcObject = stream;
      } catch {
        if (!closed) reportError.current();
      }
    }
    void start();
    return () => {
      closed = true;
      stopCamera(video);
    };
  }, []);
  return (
    <>
      <video ref={preview} autoPlay playsInline muted onCanPlay={() => setReady(true)} />
      <button type="button" className="p-pill p-pill--solid" disabled={!ready} onClick={() => onCapture(preview.current!)}>
        {ready ? 'Take photo' : 'Opening camera…'}
      </button>
    </>
  );
}

export function SelfieMatch({ onPick, onBack }: { onPick: (id: number) => void; onBack: () => void }) {
  const [camera, setCamera] = useState(false);
  const [preview, setPreview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [matches, setMatches] = useState<number[]>([]);
  const canvas = useRef<HTMLCanvasElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const pending = useRef<AbortController | null>(null);

  useEffect(() => () => pending.current?.abort(), []);

  function capture(source: HTMLVideoElement | ImageBitmap) {
    const frame = canvas.current;
    if (!frame) return;
    const width = source instanceof HTMLVideoElement ? source.videoWidth : source.width;
    const height = source instanceof HTMLVideoElement ? source.videoHeight : source.height;
    const side = Math.min(width, height);
    frame.width = frame.height = Math.min(side, 448);
    const ctx = frame.getContext('2d');
    if (!ctx || !side) throw new Error('No image');
    // Keep just the visible square. Re-encoding strips metadata from uploaded photos.
    ctx.drawImage(source, (width - side) / 2, (height - side) / 2, side, side, 0, 0, frame.width, frame.height);
    setCamera(false);
    setError('');
    setPreview(true);
  }

  async function openPhoto(photo: File) {
    try {
      if (photo.size > 20 * 1024 * 1024) throw new Error('Too large');
      const image = await createImageBitmap(photo);
      try { capture(image); } finally { image.close(); }
    } catch {
      setError('Choose a JPG, PNG or WebP under 20 MB.');
    }
  }

  function reset() {
    if (canvas.current) canvas.current.width = 0;
    setCamera(false);
    setPreview(false);
    setError('');
    setMatches([]);
  }

  async function match() {
    if (pending.current || !canvas.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setError('');
    try {
      const frame = canvas.current;
      const jpeg = await new Promise<Blob | null>((resolve) => frame.toBlob(resolve, 'image/jpeg', 0.82));
      if (!jpeg || controller.signal.aborted) throw new Error('No photo');
      const response = await fetch('/api/avatar-match', {
        method: 'POST', body: jpeg, headers: { 'X-Avatar-Match': '1' }, signal: controller.signal,
      });
      const result = await response.json();
      if (!response.ok || !Array.isArray(result.faces) || result.faces.length !== 3 ||
          !result.faces.every((id: unknown) => isAvatarId(id) && id < BASE_FACE_COUNT)) {
        setError(result.error || 'Try another photo.');
        return;
      }
      reset();
      setMatches(result.faces);
    } catch {
      if (!controller.signal.aborted) setError('Couldn’t match this photo. Try again.');
    } finally {
      pending.current = null;
      setBusy(false);
    }
  }

  return (
    <div className="selfie">
      <canvas ref={canvas} hidden={!preview} aria-label="Photo preview" />
      {error && <div role="alert" className="error-line">{error}</div>}
      {matches.length > 0 ? (
        <>
          <p>Pick your closest match. You can shuffle accessories afterwards.</p>
          <div className="face-grid face-matches">
            {matches.map((avatar, index) => (
              <button key={avatar} type="button" aria-label={`Choose match ${index + 1}`} onClick={() => onPick(avatar)}>
                <PlayerAvatar player={{ avatar }} />
              </button>
            ))}
          </div>
          <button type="button" className="p-pill p-pill--outline" onClick={reset}>Try another photo</button>
        </>
      ) : preview ? (
        <>
          <p>18+ only. Google Gemini may retain this photo for safety review and, on the free tier, use it to improve its products. The game saves only your avatar.</p>
          <button type="button" className="p-pill p-pill--solid" disabled={busy} onClick={match}>
            {busy ? 'Matching…' : 'Send to Gemini & match'}
          </button>
          <button type="button" className="p-nav-btn" disabled={busy} onClick={reset}>Retake</button>
        </>
      ) : camera ? (
        <>
          <Camera onCapture={capture} onError={() => {
            setCamera(false);
            setError('Camera unavailable. Allow camera access or choose a photo.');
          }} />
          <button type="button" className="p-nav-btn" onClick={reset}>Back</button>
        </>
      ) : (
        <>
          <p>Use a photo of just you. You’ll see a preview before sending it to Google Gemini. For adults 18+.</p>
          <button type="button" className="p-pill p-pill--solid" onClick={() => { setError(''); setCamera(true); }}>
            Open camera
          </button>
          <button type="button" className="p-pill p-pill--outline" onClick={() => file.current?.click()}>Choose photo</button>
          <input ref={file} type="file" hidden accept="image/jpeg,image/png,image/webp" onChange={(event) => {
            const photo = event.target.files?.[0];
            event.target.value = '';
            if (photo) void openPhoto(photo);
          }} />
        </>
      )}
      {!preview && !camera && <button type="button" className="p-nav-btn" onClick={onBack}>Back to faces</button>}
    </div>
  );
}
