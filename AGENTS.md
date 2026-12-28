# Black and White Cards - notes for AI agents

A phone party card game. React + Vite in `src/`, a Cloudflare Worker in `worker/`, and the game rules shared by both in `shared/`.

## Ground rules

- **No cards in this repo.** No card text, no packs, no PDFs, including in tests, docs and screenshots. People bring their own PDF, or download a free one from the publisher's site. Make up your own lines for tests.
- PDFs are read in the browser and never uploaded. Only the card text goes to the room. Keep it that way.
- Don't copy the publisher's name, logo or design into the app.
- No keys in the repo. The only one is `AVATAR_GEMINI_KEY`, which is optional.

## Where things are

- `shared/game.ts`: every rule (dealing, judging, scoring, shuffles). Pure functions, tested in `shared/game.test.ts`.
- `worker/RoomDO.ts`: one Durable Object per room. It holds the state and sends each player only what they may see.
- `worker/index.ts`: creates rooms and routes sockets.
- `src/lib/pdfImporter.ts`: finds the cut lines on each page, then reads each card from the PDF's own text or with Tesseract.
- `src/lib/cardText.ts`: the parts of the importer that don't need a browser, tested in `src/lib/cardText.test.ts`.
- `src/lib/packs.ts`: imported packs saved on the phone, and the links to free PDFs.
- `src/App.tsx`: the screens.

## Run and check

- `pnpm start` builds and serves the whole game on http://localhost:8787.
- For live reload, run `pnpm dev:worker` and `pnpm dev`, then open http://localhost:5173.
- Before you finish: `pnpm typecheck && pnpm test && pnpm build`.
- To play two people on one computer, open one tab on `localhost` and one on `127.0.0.1`. Tabs on the same address share a player.
- After changing the importer, import a real PDF and compare the card counts and a few cards. Unit tests won't catch bad OCR.
