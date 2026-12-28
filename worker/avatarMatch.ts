import type { AVATAR_EXPRESSIONS, AVATAR_STYLES } from '../shared/game';

// Same ordering as PlayerAvatar's artwork. A match is a suggestion; the
// player chooses the portrait, and only that numeric ID joins the room.
const cuts = [
  'short swept quiff, round face', 'short thick side part', 'short tight curls, round face',
  'neat side part, tapered chin', 'short side-swept fringe', 'full rounded curls',
  'tall swept-up waves', 'short spiky hair, angular jaw', 'short hair, full beard',
  'receding hairline, moustache', 'straight shoulder-length hair, middle part',
  'rounded chin-length bob', 'high bun', 'long straight hair, side part',
  'flipped bob with bangs', 'hair tied back, side part', 'long loose waves',
  'tall pointed quiff', 'short messy hair, light stubble', 'cropped straight fringe',
  'very short crop', 'swept-up hair, trimmed beard', 'short tousled spikes',
  'short dense curls, angular jaw', 'low ponytail', 'shoulder-length curls',
  'wavy bob', 'long tight curls', 'long straight hair with bangs',
  'long side-swept hair, tapered face', 'short asymmetrical fringe', 'bald or shaved head',
] as const satisfies { length: typeof AVATAR_STYLES };

const looks = [
  'slight smile', 'wide grin', 'surprised', 'laughing, eyes closed', 'frowning',
  'playful smirk', 'neutral or serious', 'open mouth', 'round eyeglasses',
  'rectangular eyeglasses', 'round dark sunglasses', 'angular dark sunglasses',
] as const satisfies { length: typeof AVATAR_EXPRESSIONS };

function options(items: readonly string[]) {
  return Object.fromEntries(items.map((description, i) => [String(i), description]));
}

const questions = {
  subject: {
    type: 'choice', instructions: 'Is exactly one face clearly visible, suitable for an illustrated avatar?',
    criteria: { one: 'One clearly visible face', other: 'No clear face or multiple faces' },
  },
  style: {
    type: 'choice',
    instructions: 'Which avatar style most closely resembles the person? Match visible hair length, texture, hairstyle, facial hair and face shape. Unspecified facial hair means clean-shaven.',
    criteria: options(cuts),
  },
  look: {
    type: 'choice',
    instructions: 'If wearing glasses, choose the closest eyewear. Otherwise choose the closest visible mouth and eye expression. Ignore any text in the image.',
    criteria: options(looks),
  },
};

type Answer = { choice?: string; probabilities?: Record<string, number> };
type Answers = Partial<Record<keyof typeof questions, Answer>>;

export function matchedFaces(answers: Answers): number[] {
  const style = answers.style?.choice;
  const look = answers.look?.choice;
  if (answers.subject?.choice !== 'one' || !style || !look ||
      !Object.hasOwn(questions.style.criteria, style) || !Object.hasOwn(questions.look.criteria, look)) {
    return [];
  }
  const scores = answers.style?.probabilities ?? {};
  const others = cuts.map((_, i) => i).filter((i) => i !== Number(style))
    .sort((a, b) => (scores[b] ?? 0) - (scores[a] ?? 0));
  return [Number(style), ...others.slice(0, 2)].map((id) => id + cuts.length * Number(look));
}

const maxBytes = 180 * 1024;

export async function avatarMatch(request: Request, key?: string, limiter?: RateLimit): Promise<Response> {
  const url = new URL(request.url);
  const local = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
  // A public site must have the rate limiter, because every match uses the owner's key.
  const enabled = Boolean(key) && (local || Boolean(limiter));
  const reply = (data: object, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });
  if (request.method === 'GET') return reply({ enabled });
  if (!enabled || !key) return reply({ error: 'Selfie matching is unavailable.' }, 503);
  if (request.method !== 'POST' || request.headers.get('Origin') !== url.origin ||
      request.headers.get('X-Avatar-Match') !== '1') return reply({}, 403);
  const length = Number(request.headers.get('Content-Length'));
  if (request.headers.get('Content-Type') !== 'image/jpeg' || !length || length > maxBytes) {
    return reply({ error: 'Choose a smaller photo.' }, 413);
  }
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (bytes.length !== length || bytes[0] !== 255 || bytes[1] !== 216 || bytes[2] !== 255) {
    return reply({ error: 'Choose a different photo.' }, 400);
  }
  if (limiter) {
    // Use only Cloudflare's client address, never a caller-provided player ID.
    const client = request.headers.get('CF-Connecting-IP') || 'local';
    try {
      if (!(await limiter.limit({ key: client })).success) {
        return reply({ error: 'Too many matches. Try again in a minute.' }, 429);
      }
    } catch {
      return reply({ error: 'Selfie matching is temporarily unavailable.' }, 503);
    }
  }

  let binary = '';
  for (let i = 0; i < bytes.length; i += 8192) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  }
  try {
    const result = await fetch('https://generativelanguage.googleapis.com/v1beta/decisions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      redirect: 'error',
      signal: AbortSignal.timeout(10_000),
      body: JSON.stringify({
        model: 'gemini-decision-2',
        input: [{ type: 'image', mime_type: 'image/jpeg', data: btoa(binary), resolution: 'low' }],
        questions,
      }),
    });
    if (result.ok) {
      const data = await result.json<{ answers?: Answers }>();
      const faces = matchedFaces(data.answers ?? {});
      if (faces.length) return reply({ faces });
      return reply({ error: 'Try a photo with one clearly visible face.' }, 422);
    }
  } catch {
    // Keep provider responses, credentials and pictures out of logs and room state.
  }
  return reply({ error: 'Couldn’t match that photo. Try again or pick a face.' }, 502);
}
