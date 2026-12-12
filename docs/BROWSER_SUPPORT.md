# Browser & Device Support Policy

## Supported Browsers

Cineverse targets modern evergreen and widely deployed mobile/desktop browsers as declared in `package.json` (`browserslist`):

- **Chrome (Desktop & Android):** last 2 versions and Chrome >= 100
- **Microsoft Edge:** last 2 versions
- **Firefox (Desktop & Android):** last 2 versions and Firefox >= 100
- **Safari (macOS) & iOS/iPadOS Safari (and WebKit-based iOS browsers):** last 2 versions and >= 15.4
- **Samsung Internet:** last 2 versions
- **Opera:** last 2 versions

## Explicitly Unsupported Browsers

- **Internet Explorer (all versions)**
- **Opera Mini**

Unsupported browsers without ES module support receive a static compatibility notice via `<script nomodule defer src="/legacy-fallback.js"></script>` (external to preserve the strict `script-src 'self'` CSP). Browsers with JavaScript disabled receive a `<noscript>` notice.

## Build Alignment

- **JavaScript target:** `es2020`, `chrome100`, `edge100`, `firefox100`, `safari15.4` in `vite.config.ts`.
- **CSS prefixing & lowering:** Vite LightningCSS transformer configured directly from `package.json` `browserslist` via `browserslistToTargets`.
