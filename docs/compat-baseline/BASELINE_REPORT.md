# Cross-Browser & Device Compatibility Baseline (Phase 0.4) Report

- **Generated:** 2026-12-12T10:35:28.701Z
- **Summary:** 0 / 31 profiles passed (31 failed)
- **Engines Executed:** Chromium, Firefox, WebKit (local production `dist/` via `vercelEmulator.mjs` + mocked TMDB/OMDb)

| Profile | Engine | Status | Overflow | Reels | Axe Severe | Small Touch Targets | Key Issues / Notes |
|---|---|---|---|---|---|---|---|
| iPhone SE (WebKit) | webkit | FAIL | 320/320 | 72 | 3 | 6 | window scrolled sideways by 6px; axe serious/critical (3): aria-allowed-attr[critical], label-content-name-mismatch[serious], nested-interactive[serious]; console.error (1): Viewpo |
| iPhone 13 (WebKit) | webkit | FAIL | 390/390 | 72 | 3 | 6 | window scrolled sideways by 6px; axe serious/critical (3): aria-allowed-attr[critical], label-content-name-mismatch[serious], nested-interactive[serious]; console.error (1): Viewpo |
| iPhone 15 Pro Max (WebKit) | webkit | FAIL | 430/430 | 72 | 3 | 1 | window scrolled sideways by 6px; hero failed to render (neither canvas nor WebGL fallback); search trigger not visible after scroll; axe serious/critical (3): aria-allowed-attr[cri |
| Phone Landscape 844x390 (WebKit) | webkit | FAIL | 844/844 | 72 | 3 | 0 | window scrolled sideways by 6px; hero failed to render (neither canvas nor WebGL fallback); search trigger not visible after scroll; axe serious/critical (3): aria-allowed-attr[cri |
| iPad Mini Portrait (WebKit) | webkit | FAIL | 768/768 | 72 | 3 | 0 | window scrolled sideways by 6px; hero failed to render (neither canvas nor WebGL fallback); search trigger not visible after scroll; axe serious/critical (3): aria-allowed-attr[cri |
| iPad Mini Landscape (WebKit) | webkit | FAIL | 1024/1024 | 72 | 3 | 4 | window scrolled sideways by 6px; axe serious/critical (3): aria-allowed-attr[critical], label-content-name-mismatch[serious], nested-interactive[serious]; console.error (1): Viewpo |
| iPad Pro Portrait (WebKit) | webkit | FAIL | 834/834 | 72 | 3 | 2 | window scrolled sideways by 6px; axe serious/critical (3): aria-allowed-attr[critical], label-content-name-mismatch[serious], nested-interactive[serious]; console.error (1): Viewpo |
| iPad Pro Landscape (WebKit) | webkit | FAIL | 1194/1194 | 72 | 3 | 0 | window scrolled sideways by 6px; hero failed to render (neither canvas nor WebGL fallback); search trigger not visible after scroll; axe serious/critical (3): aria-allowed-attr[cri |
| Desktop Safari/WebKit 1440x900 | webkit | FAIL | 1434/1440 | 72 | 3 | 0 | hero failed to render (neither canvas nor WebGL fallback); search trigger not visible after scroll; axe serious/critical (3): aria-allowed-attr[critical], label-content-name-mismat |
| Desktop Safari/WebKit 1920x1080 | webkit | FAIL | 1914/1920 | 72 | 3 | 0 | hero failed to render (neither canvas nor WebGL fallback); search flow failed: locator.waitFor: Timeout 4000ms exceeded.; axe serious/critical (3): aria-allowed-attr[critical], lab |
| Blocked Storage (WebKit) | webkit | FAIL | 390/390 | 72 | 4 | 1 | window scrolled sideways by 6px; hero failed to render (neither canvas nor WebGL fallback); search flow failed: locator.waitFor: Timeout 4000ms exceeded.; axe serious/critical (4): |
| WebGL Disabled (WebKit) | webkit | FAIL | 390/390 | 72 | 3 | 1 | window scrolled sideways by 6px; hero failed to render (neither canvas nor WebGL fallback); WebGL disabled but .a24-webgl-fallback notice not shown; search flow failed: locator.wai |
| Pixel 7 (Chromium) | chromium | FAIL | 412/412 | 72 | 3 | 6 | axe serious/critical (3): aria-allowed-attr[critical], label-content-name-mismatch[serious], nested-interactive[serious]; CSP violation (2): Connecting to 'https://fonts.googleapis |
| Galaxy S9+ (Chromium) | chromium | FAIL | 320/320 | 72 | 3 | 6 | axe serious/critical (3): aria-allowed-attr[critical], label-content-name-mismatch[serious], nested-interactive[serious]; CSP violation (2): Connecting to 'https://fonts.googleapis |
| Galaxy Fold 280x653 (Chromium) | chromium | FAIL | 280/280 | 72 | 3 | 6 | axe serious/critical (3): aria-allowed-attr[critical], label-content-name-mismatch[serious], nested-interactive[serious]; CSP violation (2): Connecting to 'https://fonts.googleapis |
| Galaxy Tab S4 (Chromium) | chromium | FAIL | 712/712 | 72 | 3 | 2 | axe serious/critical (3): aria-allowed-attr[critical], label-content-name-mismatch[serious], nested-interactive[serious]; CSP violation (2): Connecting to 'https://fonts.googleapis |
| Desktop Chromium 1366x768 | chromium | FAIL | 1366/1366 | 72 | 3 | 0 | axe serious/critical (3): aria-allowed-attr[critical], label-content-name-mismatch[serious], nested-interactive[serious]; CSP violation (2): Connecting to 'https://fonts.googleapis |
| Desktop Chromium 1536x730 (125%) | chromium | FAIL | 1536/1536 | 72 | 3 | 0 | axe serious/critical (3): aria-allowed-attr[critical], label-content-name-mismatch[serious], nested-interactive[serious]; CSP violation (2): Connecting to 'https://fonts.googleapis |
| Desktop Chromium 1920x1080 | chromium | FAIL | 1920/1920 | 72 | 3 | 0 | intro-loader did not finish within 25s; axe serious/critical (3): aria-allowed-attr[critical], label-content-name-mismatch[serious], nested-interactive[serious]; CSP violation (2): |
| Desktop Chromium 2560x1440 | chromium | FAIL | 2560/2560 | 72 | 3 | 0 | intro-loader did not finish within 25s; search trigger not visible after scroll; axe serious/critical (3): aria-allowed-attr[critical], label-content-name-mismatch[serious], nested |
| Desktop Chromium 3440x1440 (21:9) | chromium | FAIL | 3440/3440 | 72 | 3 | 0 | axe serious/critical (3): aria-allowed-attr[critical], label-content-name-mismatch[serious], nested-interactive[serious]; CSP violation (2): Connecting to 'https://fonts.googleapis |
| Desktop Chromium 3840x2160 (4K) | chromium | FAIL | 3840/3840 | 72 | 3 | 0 | intro-loader did not finish within 25s; movie modal flow failed: locator.click: Timeout 4000ms exceeded.; axe serious/critical (3): aria-allowed-attr[critical], label-content-name- |
| Reduced Motion (Chromium) | chromium | FAIL | 1366/1366 | 72 | 3 | 0 | axe serious/critical (3): aria-allowed-attr[critical], label-content-name-mismatch[serious], nested-interactive[serious]; CSP violation (2): Connecting to 'https://fonts.googleapis |
| Forced Colors / High Contrast (Chromium) | chromium | FAIL | 1366/1366 | 72 | 4 | 0 | axe serious/critical (4): aria-allowed-attr[critical], color-contrast[serious], label-content-name-mismatch[serious], nested-interactive[serious]; CSP violation (2): Connecting to  |
| Zoom 200% (683x384 @ DPR2) | chromium | FAIL | 683/683 | 72 | 3 | 0 | axe serious/critical (3): aria-allowed-attr[critical], label-content-name-mismatch[serious], nested-interactive[serious]; CSP violation (2): Connecting to 'https://fonts.googleapis |
| Blocked Storage (Chromium) | chromium | FAIL | 1366/1366 | 72 | 3 | 0 | axe serious/critical (3): aria-allowed-attr[critical], label-content-name-mismatch[serious], nested-interactive[serious]; console.error (1): Failed to save tastes SecurityError: St |
| WebGL Disabled (Chromium) | chromium | FAIL | 1366/1366 | 72 | 3 | 0 | intro-loader did not finish within 25s; axe serious/critical (3): aria-allowed-attr[critical], label-content-name-mismatch[serious], nested-interactive[serious]; console.error (1): |
| Desktop Firefox 1366x768 | firefox | FAIL | 1366/1366 | 72 | 3 | 0 | movie modal flow failed: locator.click: Timeout 4000ms exceeded.; axe serious/critical (3): aria-allowed-attr[critical], label-content-name-mismatch[serious], nested-interactive[se |
| Desktop Firefox 1920x1080 | firefox | FAIL | 1920/1920 | 72 | 4 | 0 | axe serious/critical (4): aria-allowed-attr[critical], aria-dialog-name[serious], label-content-name-mismatch[serious], nested-interactive[serious]; console.error (2): [JavaScript  |
| Classic Scrollbars (Chromium) | chromium | FAIL | 1366/1366 | 72 | 3 | 0 | axe serious/critical (3): aria-allowed-attr[critical], label-content-name-mismatch[serious], nested-interactive[serious]; CSP violation (2): Connecting to 'https://fonts.googleapis |
| Classic Scrollbars (Firefox) | firefox | FAIL | 1366/1366 | 72 | 3 | 0 | axe serious/critical (3): aria-allowed-attr[critical], label-content-name-mismatch[serious], nested-interactive[serious]; console.error (2): [JavaScript Error: "Content-Security-Po |

## Detailed Findings by Profile

### iPhone SE (WebKit) (FAIL)
- **ISSUE:** window scrolled sideways by 6px
- **ISSUE:** axe serious/critical (3): aria-allowed-attr[critical], label-content-name-mismatch[serious], nested-interactive[serious]
- **ISSUE:** console.error (1): Viewport argument key "interactive-widget" not recognized and ignored.
- **ISSUE:** CSP violation (2): Refused to connect to https://fonts.googleapis.com/css2?family=Bebas+Neue&family=Inter:wght@300;400;500;600;700&family=JetBrains+Mono:wght@400;500&display=swap because it does not 
- **NOTE:** dock hidden at scrollY=0 on touch device
- **NOTE:** 2/74 imgs missing width/height/aspect-ratio
- **NOTE:** 2/74 imgs missing loading/decoding
- **NOTE:** 6 touch targets <44px: Movies Gallery Home (231x38), INDEX (19) (136x28), View Fixture Movie 1 on IMDb (43x21), TRAILER (133x38)
- **NOTE:** feedback modal did not open on trigger click

### iPhone 13 (WebKit) (FAIL)
- **ISSUE:** window scrolled sideways by 6px
- **ISSUE:** axe serious/critical (3): aria-allowed-attr[critical], label-content-name-mismatch[serious], nested-interactive[serious]
- **ISSUE:** console.error (1): Viewport argument key "interactive-widget" not recognized and ignored.
- **ISSUE:** CSP violation (2): Refused to connect to https://fonts.googleapis.com/css2?family=Bebas+Neue&family=Inter:wght@300;400;500;600;700&family=JetBrains+Mono:wght@400;500&display=swap because it does not 
- **NOTE:** dock hidden at scrollY=0 on touch device
- **NOTE:** 2/74 imgs missing width/height/aspect-ratio
- **NOTE:** 2/74 imgs missing loading/decoding
- **NOTE:** 6 touch targets <44px: Movies Gallery Home (231x38), INDEX (19) (136x28), View Fixture Movie 1 on IMDb (43x21), TRAILER (172x33)
- **NOTE:** feedback modal did not open on trigger click

### iPhone 15 Pro Max (WebKit) (FAIL)
- **ISSUE:** window scrolled sideways by 6px
- **ISSUE:** hero failed to render (neither canvas nor WebGL fallback)
- **ISSUE:** search trigger not visible after scroll
- **ISSUE:** axe serious/critical (3): aria-allowed-attr[critical], label-content-name-mismatch[serious], nested-interactive[serious]
- **ISSUE:** console.error (1): Viewport argument key "interactive-widget" not recognized and ignored.
- **ISSUE:** CSP violation (2): Refused to connect to https://fonts.googleapis.com/css2?family=Bebas+Neue&family=Inter:wght@300;400;500;600;700&family=JetBrains+Mono:wght@400;500&display=swap because it does not 
- **NOTE:** dock hidden at scrollY=0 on touch device
- **NOTE:** 2/74 imgs missing width/height/aspect-ratio
- **NOTE:** 2/74 imgs missing loading/decoding
- **NOTE:** 1 touch targets <44px: Movies Gallery Home (231x38)
- **NOTE:** feedback modal did not open on trigger click

### Phone Landscape 844x390 (WebKit) (FAIL)
- **ISSUE:** window scrolled sideways by 6px
- **ISSUE:** hero failed to render (neither canvas nor WebGL fallback)
- **ISSUE:** search trigger not visible after scroll
- **ISSUE:** axe serious/critical (3): aria-allowed-attr[critical], label-content-name-mismatch[serious], nested-interactive[serious]
- **ISSUE:** console.error (1): Viewport argument key "interactive-widget" not recognized and ignored.
- **ISSUE:** CSP violation (2): Refused to connect to https://fonts.googleapis.com/css2?family=Bebas+Neue&family=Inter:wght@300;400;500;600;700&family=JetBrains+Mono:wght@400;500&display=swap because it does not 
- **NOTE:** dock hidden at scrollY=0 on touch device
- **NOTE:** 2/74 imgs missing width/height/aspect-ratio
- **NOTE:** 2/74 imgs missing loading/decoding
- **NOTE:** feedback modal did not open on trigger click

### iPad Mini Portrait (WebKit) (FAIL)
- **ISSUE:** window scrolled sideways by 6px
- **ISSUE:** hero failed to render (neither canvas nor WebGL fallback)
- **ISSUE:** search trigger not visible after scroll
- **ISSUE:** axe serious/critical (3): aria-allowed-attr[critical], label-content-name-mismatch[serious], nested-interactive[serious]
- **ISSUE:** console.error (1): Viewport argument key "interactive-widget" not recognized and ignored.
- **ISSUE:** CSP violation (2): Refused to connect to https://fonts.googleapis.com/css2?family=Bebas+Neue&family=Inter:wght@300;400;500;600;700&family=JetBrains+Mono:wght@400;500&display=swap because it does not 
- **NOTE:** dock hidden at scrollY=0 on touch device
- **NOTE:** 2/74 imgs missing width/height/aspect-ratio
- **NOTE:** 2/74 imgs missing loading/decoding
- **NOTE:** feedback modal did not open on trigger click

### iPad Mini Landscape (WebKit) (FAIL)
- **ISSUE:** window scrolled sideways by 6px
- **ISSUE:** axe serious/critical (3): aria-allowed-attr[critical], label-content-name-mismatch[serious], nested-interactive[serious]
- **ISSUE:** console.error (1): Viewport argument key "interactive-widget" not recognized and ignored.
- **ISSUE:** CSP violation (2): Refused to connect to https://fonts.googleapis.com/css2?family=Bebas+Neue&family=Inter:wght@300;400;500;600;700&family=JetBrains+Mono:wght@400;500&display=swap because it does not 
- **NOTE:** dock hidden at scrollY=0 on touch device
- **NOTE:** 2/74 imgs missing width/height/aspect-ratio
- **NOTE:** 2/74 imgs missing loading/decoding
- **NOTE:** 4 touch targets <44px: INDEX (19) (136x28), View Fixture Movie 1 on IMDb (43x21), BUTTON (42x42), BUTTON (42x42)
- **NOTE:** feedback modal did not open on trigger click

### iPad Pro Portrait (WebKit) (FAIL)
- **ISSUE:** window scrolled sideways by 6px
- **ISSUE:** axe serious/critical (3): aria-allowed-attr[critical], label-content-name-mismatch[serious], nested-interactive[serious]
- **ISSUE:** console.error (1): Viewport argument key "interactive-widget" not recognized and ignored.
- **ISSUE:** CSP violation (2): Refused to connect to https://fonts.googleapis.com/css2?family=Bebas+Neue&family=Inter:wght@300;400;500;600;700&family=JetBrains+Mono:wght@400;500&display=swap because it does not 
- **NOTE:** dock hidden at scrollY=0 on touch device
- **NOTE:** 2/74 imgs missing width/height/aspect-ratio
- **NOTE:** 2/74 imgs missing loading/decoding
- **NOTE:** 2 touch targets <44px: INDEX (19) (136x28), View Fixture Movie 1 on IMDb (43x21)
- **NOTE:** feedback modal did not open on trigger click

### iPad Pro Landscape (WebKit) (FAIL)
- **ISSUE:** window scrolled sideways by 6px
- **ISSUE:** hero failed to render (neither canvas nor WebGL fallback)
- **ISSUE:** search trigger not visible after scroll
- **ISSUE:** axe serious/critical (3): aria-allowed-attr[critical], label-content-name-mismatch[serious], nested-interactive[serious]
- **ISSUE:** console.error (1): Viewport argument key "interactive-widget" not recognized and ignored.
- **ISSUE:** CSP violation (2): Refused to connect to https://fonts.googleapis.com/css2?family=Bebas+Neue&family=Inter:wght@300;400;500;600;700&family=JetBrains+Mono:wght@400;500&display=swap because it does not 
- **NOTE:** dock hidden at scrollY=0 on touch device
- **NOTE:** 2/74 imgs missing width/height/aspect-ratio
- **NOTE:** 2/74 imgs missing loading/decoding
- **NOTE:** feedback modal did not open on trigger click

### Desktop Safari/WebKit 1440x900 (FAIL)
- **ISSUE:** hero failed to render (neither canvas nor WebGL fallback)
- **ISSUE:** search trigger not visible after scroll
- **ISSUE:** axe serious/critical (3): aria-allowed-attr[critical], label-content-name-mismatch[serious], nested-interactive[serious]
- **ISSUE:** console.error (1): Viewport argument key "interactive-widget" not recognized and ignored.
- **ISSUE:** CSP violation (2): Refused to connect to https://fonts.googleapis.com/css2?family=Bebas+Neue&family=Inter:wght@300;400;500;600;700&family=JetBrains+Mono:wght@400;500&display=swap because it does not 
- **NOTE:** 2/74 imgs missing width/height/aspect-ratio
- **NOTE:** 2/74 imgs missing loading/decoding
- **NOTE:** feedback modal did not open on trigger click

### Desktop Safari/WebKit 1920x1080 (FAIL)
- **ISSUE:** hero failed to render (neither canvas nor WebGL fallback)
- **ISSUE:** search flow failed: locator.waitFor: Timeout 4000ms exceeded.
- **ISSUE:** axe serious/critical (3): aria-allowed-attr[critical], label-content-name-mismatch[serious], nested-interactive[serious]
- **ISSUE:** console.error (1): Viewport argument key "interactive-widget" not recognized and ignored.
- **ISSUE:** CSP violation (2): Refused to connect to https://fonts.googleapis.com/css2?family=Bebas+Neue&family=Inter:wght@300;400;500;600;700&family=JetBrains+Mono:wght@400;500&display=swap because it does not 
- **NOTE:** 2/74 imgs missing width/height/aspect-ratio
- **NOTE:** 2/74 imgs missing loading/decoding
- **NOTE:** feedback modal did not open on trigger click

### Blocked Storage (WebKit) (FAIL)
- **ISSUE:** window scrolled sideways by 6px
- **ISSUE:** hero failed to render (neither canvas nor WebGL fallback)
- **ISSUE:** search flow failed: locator.waitFor: Timeout 4000ms exceeded.
- **ISSUE:** axe serious/critical (4): aria-allowed-attr[critical], aria-dialog-name[serious], label-content-name-mismatch[serious], nested-interactive[serious]
- **ISSUE:** console.error (2): Viewport argument key "interactive-widget" not recognized and ignored.
- **ISSUE:** CSP violation (2): Refused to connect to https://fonts.googleapis.com/css2?family=Bebas+Neue&family=Inter:wght@300;400;500;600;700&family=JetBrains+Mono:wght@400;500&display=swap because it does not 
- **NOTE:** dock hidden at scrollY=0 on touch device
- **NOTE:** 2/74 imgs missing width/height/aspect-ratio
- **NOTE:** 2/74 imgs missing loading/decoding
- **NOTE:** 1 touch targets <44px: Movies Gallery Home (231x38)
- **NOTE:** feedback modal did not open on trigger click

### WebGL Disabled (WebKit) (FAIL)
- **ISSUE:** window scrolled sideways by 6px
- **ISSUE:** hero failed to render (neither canvas nor WebGL fallback)
- **ISSUE:** WebGL disabled but .a24-webgl-fallback notice not shown
- **ISSUE:** search flow failed: locator.waitFor: Timeout 4000ms exceeded.
- **ISSUE:** axe serious/critical (3): aria-allowed-attr[critical], label-content-name-mismatch[serious], nested-interactive[serious]
- **ISSUE:** console.error (2): Viewport argument key "interactive-widget" not recognized and ignored.
- **ISSUE:** CSP violation (2): Refused to connect to https://fonts.googleapis.com/css2?family=Bebas+Neue&family=Inter:wght@300;400;500;600;700&family=JetBrains+Mono:wght@400;500&display=swap because it does not 
- **NOTE:** dock hidden at scrollY=0 on touch device
- **NOTE:** 2/74 imgs missing width/height/aspect-ratio
- **NOTE:** 2/74 imgs missing loading/decoding
- **NOTE:** 1 touch targets <44px: Movies Gallery Home (231x38)
- **NOTE:** feedback modal did not open on trigger click

### Pixel 7 (Chromium) (FAIL)
- **ISSUE:** axe serious/critical (3): aria-allowed-attr[critical], label-content-name-mismatch[serious], nested-interactive[serious]
- **ISSUE:** CSP violation (2): Connecting to 'https://fonts.googleapis.com/css2?family=Bebas+Neue&family=Inter:wght@300;400;500;600;700&family=JetBrains+Mono:wght@400;500&display=swap' violates the following Con
- **NOTE:** dock hidden at scrollY=0 on touch device
- **NOTE:** 2/74 imgs missing width/height/aspect-ratio
- **NOTE:** 2/74 imgs missing loading/decoding
- **NOTE:** 6 touch targets <44px: Movies Gallery Home (231x38), INDEX (19) (130x28), View Fixture Movie 1 on IMDb (43x21), TRAILER (201x33)
- **NOTE:** feedback modal did not open on trigger click

### Galaxy S9+ (Chromium) (FAIL)
- **ISSUE:** axe serious/critical (3): aria-allowed-attr[critical], label-content-name-mismatch[serious], nested-interactive[serious]
- **ISSUE:** CSP violation (2): Connecting to 'https://fonts.googleapis.com/css2?family=Bebas+Neue&family=Inter:wght@300;400;500;600;700&family=JetBrains+Mono:wght@400;500&display=swap' violates the following Con
- **NOTE:** dock hidden at scrollY=0 on touch device
- **NOTE:** 2/74 imgs missing width/height/aspect-ratio
- **NOTE:** 2/74 imgs missing loading/decoding
- **NOTE:** 6 touch targets <44px: Movies Gallery Home (231x38), INDEX (19) (130x28), View Fixture Movie 1 on IMDb (43x21), TRAILER (138x38)
- **NOTE:** feedback modal did not open on trigger click

### Galaxy Fold 280x653 (Chromium) (FAIL)
- **ISSUE:** axe serious/critical (3): aria-allowed-attr[critical], label-content-name-mismatch[serious], nested-interactive[serious]
- **ISSUE:** CSP violation (2): Connecting to 'https://fonts.googleapis.com/css2?family=Bebas+Neue&family=Inter:wght@300;400;500;600;700&family=JetBrains+Mono:wght@400;500&display=swap' violates the following Con
- **NOTE:** dock hidden at scrollY=0 on touch device
- **NOTE:** 2/74 imgs missing width/height/aspect-ratio
- **NOTE:** 2/74 imgs missing loading/decoding
- **NOTE:** 6 touch targets <44px: Movies Gallery Home (231x38), INDEX (19) (130x28), View Fixture Movie 1 on IMDb (43x21), TRAILER (98x38)
- **NOTE:** feedback modal did not open on trigger click

### Galaxy Tab S4 (Chromium) (FAIL)
- **ISSUE:** axe serious/critical (3): aria-allowed-attr[critical], label-content-name-mismatch[serious], nested-interactive[serious]
- **ISSUE:** CSP violation (2): Connecting to 'https://fonts.googleapis.com/css2?family=Bebas+Neue&family=Inter:wght@300;400;500;600;700&family=JetBrains+Mono:wght@400;500&display=swap' violates the following Con
- **NOTE:** dock hidden at scrollY=0 on touch device
- **NOTE:** 2/74 imgs missing width/height/aspect-ratio
- **NOTE:** 2/74 imgs missing loading/decoding
- **NOTE:** 2 touch targets <44px: INDEX (19) (130x28), View Fixture Movie 1 on IMDb (43x21)
- **NOTE:** feedback modal did not open on trigger click

### Desktop Chromium 1366x768 (FAIL)
- **ISSUE:** axe serious/critical (3): aria-allowed-attr[critical], label-content-name-mismatch[serious], nested-interactive[serious]
- **ISSUE:** CSP violation (2): Connecting to 'https://fonts.googleapis.com/css2?family=Bebas+Neue&family=Inter:wght@300;400;500;600;700&family=JetBrains+Mono:wght@400;500&display=swap' violates the following Con
- **NOTE:** 2/74 imgs missing width/height/aspect-ratio
- **NOTE:** 2/74 imgs missing loading/decoding
- **NOTE:** feedback modal did not open on trigger click

### Desktop Chromium 1536x730 (125%) (FAIL)
- **ISSUE:** axe serious/critical (3): aria-allowed-attr[critical], label-content-name-mismatch[serious], nested-interactive[serious]
- **ISSUE:** CSP violation (2): Connecting to 'https://fonts.googleapis.com/css2?family=Bebas+Neue&family=Inter:wght@300;400;500;600;700&family=JetBrains+Mono:wght@400;500&display=swap' violates the following Con
- **NOTE:** 2/74 imgs missing width/height/aspect-ratio
- **NOTE:** 2/74 imgs missing loading/decoding
- **NOTE:** feedback modal did not open on trigger click

### Desktop Chromium 1920x1080 (FAIL)
- **ISSUE:** intro-loader did not finish within 25s
- **ISSUE:** axe serious/critical (3): aria-allowed-attr[critical], label-content-name-mismatch[serious], nested-interactive[serious]
- **ISSUE:** CSP violation (2): Connecting to 'https://fonts.googleapis.com/css2?family=Bebas+Neue&family=Inter:wght@300;400;500;600;700&family=JetBrains+Mono:wght@400;500&display=swap' violates the following Con
- **NOTE:** 2/74 imgs missing width/height/aspect-ratio
- **NOTE:** 2/74 imgs missing loading/decoding
- **NOTE:** feedback modal did not open on trigger click

### Desktop Chromium 2560x1440 (FAIL)
- **ISSUE:** intro-loader did not finish within 25s
- **ISSUE:** search trigger not visible after scroll
- **ISSUE:** axe serious/critical (3): aria-allowed-attr[critical], label-content-name-mismatch[serious], nested-interactive[serious]
- **ISSUE:** CSP violation (2): Connecting to 'https://fonts.googleapis.com/css2?family=Bebas+Neue&family=Inter:wght@300;400;500;600;700&family=JetBrains+Mono:wght@400;500&display=swap' violates the following Con
- **NOTE:** 2/74 imgs missing width/height/aspect-ratio
- **NOTE:** 2/74 imgs missing loading/decoding
- **NOTE:** feedback modal did not open on trigger click

### Desktop Chromium 3440x1440 (21:9) (FAIL)
- **ISSUE:** axe serious/critical (3): aria-allowed-attr[critical], label-content-name-mismatch[serious], nested-interactive[serious]
- **ISSUE:** CSP violation (2): Connecting to 'https://fonts.googleapis.com/css2?family=Bebas+Neue&family=Inter:wght@300;400;500;600;700&family=JetBrains+Mono:wght@400;500&display=swap' violates the following Con
- **NOTE:** 2/74 imgs missing width/height/aspect-ratio
- **NOTE:** 2/74 imgs missing loading/decoding
- **NOTE:** feedback modal did not open on trigger click

### Desktop Chromium 3840x2160 (4K) (FAIL)
- **ISSUE:** intro-loader did not finish within 25s
- **ISSUE:** movie modal flow failed: locator.click: Timeout 4000ms exceeded.
- **ISSUE:** axe serious/critical (3): aria-allowed-attr[critical], label-content-name-mismatch[serious], nested-interactive[serious]
- **ISSUE:** CSP violation (2): Connecting to 'https://fonts.googleapis.com/css2?family=Bebas+Neue&family=Inter:wght@300;400;500;600;700&family=JetBrains+Mono:wght@400;500&display=swap' violates the following Con
- **NOTE:** 2/74 imgs missing width/height/aspect-ratio
- **NOTE:** 2/74 imgs missing loading/decoding
- **NOTE:** feedback modal did not open on trigger click

### Reduced Motion (Chromium) (FAIL)
- **ISSUE:** axe serious/critical (3): aria-allowed-attr[critical], label-content-name-mismatch[serious], nested-interactive[serious]
- **ISSUE:** CSP violation (2): Connecting to 'https://fonts.googleapis.com/css2?family=Bebas+Neue&family=Inter:wght@300;400;500;600;700&family=JetBrains+Mono:wght@400;500&display=swap' violates the following Con
- **NOTE:** 2/74 imgs missing width/height/aspect-ratio
- **NOTE:** 2/74 imgs missing loading/decoding
- **NOTE:** feedback modal did not open on trigger click

### Forced Colors / High Contrast (Chromium) (FAIL)
- **ISSUE:** axe serious/critical (4): aria-allowed-attr[critical], color-contrast[serious], label-content-name-mismatch[serious], nested-interactive[serious]
- **ISSUE:** CSP violation (2): Connecting to 'https://fonts.googleapis.com/css2?family=Bebas+Neue&family=Inter:wght@300;400;500;600;700&family=JetBrains+Mono:wght@400;500&display=swap' violates the following Con
- **NOTE:** 2/74 imgs missing width/height/aspect-ratio
- **NOTE:** 2/74 imgs missing loading/decoding
- **NOTE:** feedback modal did not open on trigger click

### Zoom 200% (683x384 @ DPR2) (FAIL)
- **ISSUE:** axe serious/critical (3): aria-allowed-attr[critical], label-content-name-mismatch[serious], nested-interactive[serious]
- **ISSUE:** CSP violation (2): Connecting to 'https://fonts.googleapis.com/css2?family=Bebas+Neue&family=Inter:wght@300;400;500;600;700&family=JetBrains+Mono:wght@400;500&display=swap' violates the following Con
- **NOTE:** 2/74 imgs missing width/height/aspect-ratio
- **NOTE:** 2/74 imgs missing loading/decoding
- **NOTE:** feedback modal did not open on trigger click

### Blocked Storage (Chromium) (FAIL)
- **ISSUE:** axe serious/critical (3): aria-allowed-attr[critical], label-content-name-mismatch[serious], nested-interactive[serious]
- **ISSUE:** console.error (1): Failed to save tastes SecurityError: Storage blocked by test profile
- **ISSUE:** CSP violation (2): Connecting to 'https://fonts.googleapis.com/css2?family=Bebas+Neue&family=Inter:wght@300;400;500;600;700&family=JetBrains+Mono:wght@400;500&display=swap' violates the following Con
- **NOTE:** 2/74 imgs missing width/height/aspect-ratio
- **NOTE:** 2/74 imgs missing loading/decoding
- **NOTE:** feedback modal did not open on trigger click

### WebGL Disabled (Chromium) (FAIL)
- **ISSUE:** intro-loader did not finish within 25s
- **ISSUE:** axe serious/critical (3): aria-allowed-attr[critical], label-content-name-mismatch[serious], nested-interactive[serious]
- **ISSUE:** console.error (1): THREE.WebGLRenderer: THREE.WebGLRenderer: Error creating WebGL context.
- **ISSUE:** CSP violation (2): Connecting to 'https://fonts.googleapis.com/css2?family=Bebas+Neue&family=Inter:wght@300;400;500;600;700&family=JetBrains+Mono:wght@400;500&display=swap' violates the following Con
- **NOTE:** 3/75 imgs missing width/height/aspect-ratio
- **NOTE:** 3/75 imgs missing loading/decoding
- **NOTE:** feedback modal did not open on trigger click

### Desktop Firefox 1366x768 (FAIL)
- **ISSUE:** movie modal flow failed: locator.click: Timeout 4000ms exceeded.
- **ISSUE:** axe serious/critical (3): aria-allowed-attr[critical], label-content-name-mismatch[serious], nested-interactive[serious]
- **ISSUE:** console.error (2): [JavaScript Error: "Content-Security-Policy: The page’s settings blocked the loading of a resource (connect-src) at https://fonts.googleapis.com/css2?family=Bebas+Neue&family=Inter
- **NOTE:** 2/74 imgs missing width/height/aspect-ratio
- **NOTE:** 2/74 imgs missing loading/decoding
- **NOTE:** feedback modal did not open on trigger click

### Desktop Firefox 1920x1080 (FAIL)
- **ISSUE:** axe serious/critical (4): aria-allowed-attr[critical], aria-dialog-name[serious], label-content-name-mismatch[serious], nested-interactive[serious]
- **ISSUE:** console.error (2): [JavaScript Error: "Content-Security-Policy: The page’s settings blocked the loading of a resource (connect-src) at https://fonts.googleapis.com/css2?family=Bebas+Neue&family=Inter
- **NOTE:** 2/74 imgs missing width/height/aspect-ratio
- **NOTE:** 2/74 imgs missing loading/decoding
- **NOTE:** feedback modal did not open on trigger click

### Classic Scrollbars (Chromium) (FAIL)
- **ISSUE:** axe serious/critical (3): aria-allowed-attr[critical], label-content-name-mismatch[serious], nested-interactive[serious]
- **ISSUE:** CSP violation (2): Connecting to 'https://fonts.googleapis.com/css2?family=Bebas+Neue&family=Inter:wght@300;400;500;600;700&family=JetBrains+Mono:wght@400;500&display=swap' violates the following Con
- **NOTE:** 2/74 imgs missing width/height/aspect-ratio
- **NOTE:** 2/74 imgs missing loading/decoding
- **NOTE:** feedback modal did not open on trigger click

### Classic Scrollbars (Firefox) (FAIL)
- **ISSUE:** axe serious/critical (3): aria-allowed-attr[critical], label-content-name-mismatch[serious], nested-interactive[serious]
- **ISSUE:** console.error (2): [JavaScript Error: "Content-Security-Policy: The page’s settings blocked the loading of a resource (connect-src) at https://fonts.googleapis.com/css2?family=Bebas+Neue&family=Inter
- **NOTE:** 2/74 imgs missing width/height/aspect-ratio
- **NOTE:** 2/74 imgs missing loading/decoding
- **NOTE:** feedback modal did not open on trigger click

