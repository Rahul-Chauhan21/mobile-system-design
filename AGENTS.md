# AGENTS.md

Guidance for coding agents working on this repo. See `README.md` for what the app is.

## Stack
- Static site, no build. Three.js r170 via importmap (CDN), ES modules, hash routing.
- Run: `python3 -m http.server 8732`, open http://localhost:8732.
- Routes: `#/`, `#/t/:id/:step` (1-based), `#/t/:id/quiz`, `#/mock`, `#/mock/:id`, `#/mix`.

## Content
- Lessons live in `topics.js`, `topics-more.js`, `topics-extra.js` (phases, step-phase codes, extra steps).
- Flows: `"from>to:kind:label"`; `kind*3` repeats. Kinds: `req res push sync hs miss fail`.
- Every node used in a flow must exist in the topic's `nodes`; the app warns in the console otherwise.
- Write original, general explanations. Never copy text from books, courses or articles, and leave no trace of sources in names, labels, files or commits.
- Clear US English, plain labels. Quizzes draw at most 10 questions.

## Layout rules learned the hard way
- Node and flow labels are CSS2D elements whose inline `transform` is rewritten every frame. Never put a `transform` transition or hover transform on them; offset them with `translate` (see `layoutLabels` in `scene.js`).
- `fit()` must account for label widths, not just geometry, or labels clip at the stage edge.
- `.scene-host` is absolutely positioned, so the stage has no content width. Any flex or grid parent must stretch it (`align-items: stretch`), or the 3D scene collapses to 0 px.
- Inline chips after a title: glue the last word and chip in a `nowrap` span so the chip never sits alone on a line.
- Avoid ellipsis truncation; let text wrap instead.
- Dark mode: text on pastel fills must be dark (`#2b2420`); check contrast of muted text on tinted boxes.

## Performance
- Never import `scene.js` (and so Three.js) statically from `app.js`. It loads after the first paint through the queued `stage` proxy; shared helpers live in `flows.js`. Lighthouse mobile is 96+ with this, about 60 without.
- Load fonts and other third-party code without blocking paint. Check with Lighthouse (mobile) before shipping layout or loading changes.

## Verify before shipping
- Check phone (375), tablet (768) and desktop (1280) widths: no overlapping or clipped labels, no horizontal overflow, no console errors.
- Wait about 2 s after navigation before measuring; the scene settles first.
- Synthetic key events must be dispatched on an element (e.g. `document.body`), not `window`.
- Don't touch the `msd-v1` localStorage key (real user progress); back it up and restore it if a test changes it.

## Git and deploy
- Conventional Commits: `type(scope): summary`.
- Push to `main` deploys to Vercel production (https://mobilesystemdesign.vercel.app) automatically.
- Confirm the current branch before pushing; pull first.
- Never commit or deploy `.env*` or `.vercel/` (excluded by `.gitignore` and `.vercelignore`).
- Force-pushes and deleting deployments need explicit owner approval.
