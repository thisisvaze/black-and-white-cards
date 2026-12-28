<p align="center">
  <img src="public/icon.svg" width="96" alt="">
</p>

<h1 align="center">Black and White Cards</h1>

<p align="center"><b>A free party card game for your phones. Bring your own cards as a PDF.</b></p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/screens-dark.png">
    <img src="docs/screens-light.png" alt="The home screen, a hand of cards and the winning answer" width="820">
  </picture>
</p>

One person makes a room, everyone else scans the code. Each round someone is
the judge: a black card asks something, everyone else answers with a white card
from their hand, and the judge picks the best one. First to 5, 7 or 10 wins.

- Everyone plays on their own phone. No app, no accounts, no ads
- 2 to 12 players. With two, a bot joins so there's something to judge
- Mix up to 8 packs in one room, repeats are removed
- Bad hand? You get two full shuffles a game
- Lock your phone or lose signal and you come back to the same seat

## Cards

There are no cards in this repo, you add a PDF. Any print-and-play PDF with
black and white cards in a grid with cut lines should work.

If you don't have one, the New room screen links to the free PDFs that Cards
Against Humanity puts on
[its own site](https://www.cardsagainsthumanity.com/#downloads): US, UK,
Canada, Australia, International and Family. Download one, then tap **Add PDF**.
Use the full-ink version - the low-ink one prints black cards on white, so the
importer can't tell them apart.

The PDF is read on your phone and never uploaded. Only the card text goes to
your room, and rooms are deleted about a day after the last game.

Most of these PDFs store cards as shapes instead of text, so they have to be
read with OCR. That gets a word wrong on the odd card. Packs stay saved on your
phone, so you only do this once.

## Run it yourself

### With a coding agent

Paste this into Claude Code, Codex or any coding agent:

```text
Clone https://github.com/thisisvaze/black-and-white-cards and run it for me.
Install with pnpm (enable it with corepack if it's missing), run `pnpm start`,
and give me the address to open on my phone on the same Wi-Fi.
```

### By hand

You need Node 22 or newer and pnpm.

```bash
git clone https://github.com/thisisvaze/black-and-white-cards && cd black-and-white-cards
pnpm install
pnpm start
```

Open `http://<your computer's IP>:8787` on your phone. Use the IP and not
`localhost`, since the room's QR code uses whatever address you opened.

### Put it online

It runs on Cloudflare Workers, and the free plan is enough for playing with
friends:

```bash
pnpm exec wrangler login
pnpm run deploy
```

### Selfie avatars (optional, off by default)

Players pick a cartoon face. If you add your own Gemini key, they can also take
a selfie and get three faces that look like them. The photo is sent to Google
only when they ask for a match, and the game doesn't keep it.

```bash
pnpm exec wrangler secret put AVATAR_GEMINI_KEY
```

## Working on it

React and Vite on the phone, one Cloudflare Durable Object per room, pdf.js and
Tesseract for reading PDFs. [AGENTS.md](AGENTS.md) says where everything is.

```bash
pnpm typecheck && pnpm test && pnpm build
```

## License

The code is [MIT](LICENSE). Avatars are
[Noto Avatar](https://github.com/mayandev/notion-avatar) by Felix Wong, CC0.

This is not made by, affiliated with or endorsed by Cards Against Humanity.
Their cards are theirs, shared under
[CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/), which
means you can't make money from them. Same goes for any other PDF you add:
whoever made it sets the rules.
