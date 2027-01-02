# React + TypeScript + Vite

This template provides a minimal setup to get React working in Vite with HMR and some Oxlint rules.

Currently, two official plugins are available:

- [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react) uses [Oxc](https://oxc.rs)
- [@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react-swc) uses [SWC](https://swc.rs/)

## React Compiler

The React Compiler is not enabled on this template because of its impact on dev & build performances. To add it, see [this documentation](https://react.dev/learn/react-compiler/installation).

## Expanding the Oxlint configuration

If you are developing a production application, we recommend enabling type-aware lint rules by installing `oxlint-tsgolint` and editing `.oxlintrc.json`:

```json
{
  "$schema": "./node_modules/oxlint/configuration_schema.json",
  "plugins": ["react", "typescript", "oxc"],
  "options": {
    "typeAware": true
  },
  "rules": {
    "react/rules-of-hooks": "error",
    "react/only-export-components": ["warn", { "allowConstantExport": true }]
  }
}
```

See the [Oxlint rules documentation](https://oxc.rs/docs/guide/usage/linter/rules) for the full list of rules and categories.

## Running Live API Ground-Truth Tests

Default test runs (`npm test`) run completely offline with mocked network responses. To run live TMDB / localhost integration tests (`tests/liveGroundTruth.test.js`), start the backend server and run:

```bash
LIVE_TESTS=1 npm test
```

## CHANGELOG

### Phase 0 — Stop Credential & Data Leaks
- Deleted committed `data/cache/user_feedback.json` and `public/data/cache/user_feedback.json` and gitignored both paths.
- Deleted `encrypt-keys.js` and removed the fake client-side AES obfuscation (`SECRET` / `decryptKey` / `VITE_OMDB_API_KEY_ENC`) from `src/data/api.ts`.
- Added `SECURITY-TODO.md` documenting key rotation (the leaked OMDb key and prior `VITE_*` keys) and git history purge steps via `git filter-repo`.

### Phase 1 — Keys Off the Client
- Added Vercel serverless proxy endpoints `api/tmdb.js` and `api/omdb.js` (GET-only, strict path/query allowlists, client key stripping, `redirect: 'error'`, 6s timeout, zero URL secret logging), and mounted them in `server/index.js`.
- Migrated all TMDB/OMDb client calls in `src/data/api.ts` and `src/components/MoviesGallery.tsx` onto `/api/tmdb` and `/api/omdb`, removing direct upstream fetches, `VITE_*` API key env vars from `.env.example`/`server/.env.example`, and TMDB API preconnect hints from `index.html`.
- Added `tests/noClientKeys.test.js` proving `vite build` with dummy `VITE_TMDB_API_KEY` / `VITE_OMDB_API_KEY` leaves zero secret strings in built assets.

### Phase 2 — Missing Serverless Endpoints & Abuse Protection
- Added Vercel endpoints `api/feedback.js` (strict validation, Upstash/Vercel KV or HTTPS webhook sink, 503 when unconfigured, same-origin CORS), `api/trailer.js` (TMDB `videos` API only, removing YouTube HTML scraping & consent cookies), and `api/poster-proxy.js` (HTTPS `image.tmdb.org` allowlist, `redirect: 'error'`, `image/*` check, 2 MB limit, immutable caching).
- Added shared `lib/rateLimit.js` (trusting only `x-vercel-forwarded-for` / `x-real-ip`) and `lib/feedback.js`; applied limits across `/api/feedback` (5/min), `/api/trailer` (30/min), `/api/poster-proxy` (120/min), and `/api/movies` (30/min).
- Fixed `?cb=` cache-busting in `api/movies.js` with a 120s in-process cache keyed solely by `todayStr` plus in-flight request deduplication.
- Updated `FeedbackModal.tsx` to require `ok: true` before showing confirmation while retaining a local draft on failure.
- Hardened `server/cloudflareSecurity.js`, `server/index.js` (`trust proxy` hop count `1`, `ALLOWED_ORIGINS` CORS allowlist, minimal `/api/health`), `vercel.json` (HSTS, `X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, strict CSP), and removed ineffective `<meta http-equiv>` headers from `index.html`.

### Phase 3 — Correctness & Single Source of Truth
- Added `lib/releaseWindow.js` (plain ES module with strict calendar `parseYMD`, `toDayNumber`, `daysUntil`, `inWindow`, `statusLabel`, and IST `getIndiaToday()`) and wired `server/verifyMovie.js`, `api/movies.js`, `src/utils/releaseStatus.ts`, and `src/utils/deviceDate.ts` to it cleanly, eliminating `"Not currently showing"`.
- Stopped baking `status` and `releaseStatus` into JSON snapshots and `/api/movies` responses; labels derive dynamically on render.
- Collapsed duplicate `data/cache` and `public/data/cache` into `public/data/cache` only, updated `IntroLoader.tsx`, and moved shared discovery/verification/fallback into `lib/moviesPipeline.js` for parity across Vercel and Express (with cap-5 parallel Express IMDb lookups).
- Enforced OMDb-first ratings in `fetchLiveImdbRatingForMovie`, `loadStaticImdbCache`, and `MoviesGallery.tsx` so static JSON never overwrites live scores.
- Gated `tests/liveGroundTruth.test.js` behind `LIVE_TESTS=1`.

### Phase 4 — Code Hygiene, Splitting & CI
- Resolved all `oxlint` warnings (React hook/compiler rules, Fast Refresh component exports, unused vars) without introducing idle network loops.
- Typed `src/data/api.ts` TMDB/OMDb response shapes, removing `any` casts and `@ts-ignore`.
- Code-split `MoviesGallery` (Three.js carousel), `MovieModal`, `ActorModal`, and `FeedbackModalContent` via `React.lazy` plus Vite vendor chunks so no minified JS chunk exceeds 500 kB.
- Removed obsolete root debug/fix scratch scripts and PNG screenshots, added `.github/workflows/ci.yml`, and replaced Playwright scraping in `server/imdbLiveService.js` with OMDb/dataset lookups while removing `playwright` from `package.json`.

### Phase 5 — Final Hardening, Distributed Rate Limits & CSP Alignment
- Removed `crypto-js`, `@types/crypto-js`, and hardcoded `SECRET_KEY` watchlist encryption from `WatchlistContext.tsx` / `watchlistStore.ts`, replacing it with validated plain JSON persistence that safely ignores legacy AES ciphertexts, and removed unused `@smithy/*` packages.
- Upgraded `lib/rateLimit.js` with Upstash/Vercel KV distributed REST `/pipeline` enforcement (with in-memory fallback) and enforced `applyRateLimit`, explicit `400` client-key rejection, cache-buster suppression, concurrency bounds, and response caching/deduplication across all 7 Vercel functions (`api/movies.js`, `api/imdb-rating.js`, `api/tmdb.js`, `api/omdb.js`, `api/feedback.js`, `api/trailer.js`, `api/poster-proxy.js`).
- Replaced permanent `localStorage` feedback history in `FeedbackModal.tsx` with single-draft recovery cleared on delivery + 8s timeout handling, and serialized local Express feedback writes via async queuing in `server/index.js`.
- Eliminated bare silent `catch {}` blocks, fixed `MovieModal.tsx` trailer thumbnail origin to `https://i.ytimg.com` to match Vercel CSP `img-src`, deleted `public/preview.html` & `public/search-motion.html`, organized utility icon scripts into `scripts/dev/`, and expanded unit tests (`tests/watchlist.test.ts`, `tests/liveApi.test.js`).
