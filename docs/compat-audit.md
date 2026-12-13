# Static Compatibility Audit (Phase 1)

- **Generated:** 2026-12-12T10:40:37.132Z
- **Browserslist:** `last 2 Chrome versions, last 2 Edge versions, last 2 Firefox versions, last 2 Safari versions, last 2 iOS versions, last 2 Samsung versions, last 2 Opera versions, last 2 ChromeAndroid versions, Safari >= 15.4, iOS >= 15.4, Chrome >= 100, Firefox >= 100, not ie <= 11, not op_mini all`

## 1. Shipped JS Syntax Check (`es-check es2020 --module dist/assets/*.js`)

- **Exit Code:** 0
```text
info: ES-Check: checking 12 files...
info: ✓ ES-Check passed! All files are ES11 compatible.
```

## 2. CSS Compatibility Audit (`doiuse` across all 17 CSS files in `src/`)

### Summary & Disposition
- **`viewport-unit-variants` (`dvh`/`svh` in Firefox 100, Chrome 100-107):** Keep `vh` fallback lines immediately before every `dvh`/`svh` declaration (audited and enforced in Phase 3).
- **`css-backdrop-filter` (Firefox 100-102):** LightningCSS emits `-webkit-backdrop-filter` for Safari; solid-color `@supports not (backdrop-filter: blur(1px))` fallbacks added in Phase 4.
- **`css-masks` & `background-clip: text`:** Automatically vendor-prefixed by LightningCSS (`-webkit-mask-*`, `-webkit-background-clip`) using `package.json` `browserslist`.
- **`css-overflow` (`overflow: clip` / two-value `overflow` in Safari 15.4-15.6):** 2 hit(s) flagged below for fallback.
- **`css-scrollbar`, `css-overscroll-behavior`, `css-touch-action`, `css3-cursors-grab`:** Progressive enhancements; desktop Safari ignores `touch-action` harmlessly, touch devices ignore grab cursors, and iOS 15.4 scroll-lock is backed by JS modal locking in Phase 4.

### Raw `doiuse` Output (147 lines)
```text
src\components\A24TrailerLightbox.css:11:1: Small, Large, and Dynamic viewport units not supported by: Firefox (100), Chrome (100-107) (viewport-unit-variants)
src\components\A24TrailerLightbox.css:19:1: CSS overflow property only partially supported by: Safari (15.4,15.5,15.6), Safari on iOS (15.4,15.5,15.6-15.8) (css-overflow)
src\components\A24TrailerLightbox.css:20:1: CSS overflow property only partially supported by: Safari (15.4,15.5,15.6), Safari on iOS (15.4,15.5,15.6-15.8) (css-overflow)
src\components\A24TrailerLightbox.css:23:1: CSS scrollbar styling not supported by: Safari on iOS (15.4,15.5,15.6-15.8,16,16.1,16.2,16.3,16.4,16.5,16.6-16.7,17,17.1,17.2,17.3,17.4,17.5,17.6-17.7,18,18.1,18.2,18.3,18.4,18.5-18.7,26,26.1) and only partially supported by: Chrome (100-120), Safari (15.4,15.5,15.6,16,16.1,16.2,16.3,16.4,16.5,16.6,17,17.1,17.2,17.3,17.4,17.5,17.6,18,18.1,18.2,18.3,18.4,18.5-18.7,26,26.1) (css-scrollbar)
src\components\A24TrailerLightbox.css:24:1: CSS scrollbar styling not supported by: Safari on iOS (15.4,15.5,15.6-15.8,16,16.1,16.2,16.3,16.4,16.5,16.6-16.7,17,17.1,17.2,17.3,17.4,17.5,17.6-17.7,18,18.1,18.2,18.3,18.4,18.5-18.7,26,26.1) and only partially supported by: Chrome (100-120), Safari (15.4,15.5,15.6,16,16.1,16.2,16.3,16.4,16.5,16.6,17,17.1,17.2,17.3,17.4,17.5,17.6,18,18.1,18.2,18.3,18.4,18.5-18.7,26,26.1) (css-scrollbar)
src\components\A24TrailerLightbox.css:51:1: CSS overflow property only partially supported by: Safari (15.4,15.5,15.6), Safari on iOS (15.4,15.5,15.6-15.8) (css-overflow)
src\components\A24TrailerLightbox.css:93:1: CSS overflow property only partially supported by: Safari (15.4,15.5,15.6), Safari on iOS (15.4,15.5,15.6-15.8) (css-overflow)
src\components\A24TrailerLightbox.css:118:1: CSS overflow property only partially supported by: Safari (15.4,15.5,15.6), Safari on iOS (15.4,15.5,15.6-15.8) (css-overflow)
src\components\A24TrailerLightbox.css:128:1: CSS overflow property only partially supported by: Safari (15.4,15.5,15.6), Safari on iOS (15.4,15.5,15.6-15.8) (css-overflow)
src\components\A24TrailerLightbox.css:249:1: CSS overflow property only partially supported by: Safari (15.4,15.5,15.6), Safari on iOS (15.4,15.5,15.6-15.8) (css-overflow)
src\components\A24TrailerLightbox.css:356:1: CSS overflow property only partially supported by: Safari (15.4,15.5,15.6), Safari on iOS (15.4,15.5,15.6-15.8) (css-overflow)
src\components\A24TrailerLightbox.css:363:1: CSS overflow property only partially supported by: Safari (15.4,15.5,15.6), Safari on iOS (15.4,15.5,15.6-15.8) (css-overflow)
src\components\A24TrailerLightbox.css:393:1: CSS touch-action property not supported by: Safari (27,15.4,15.5,15.6,16,16.1,16.2,16.3,16.4,16.5,16.6,17,17.1,17.2,17.3,17.4,17.5,17.6,18,18.1,18.2,18.3,18.4,18.5-18.7,26,26.1,26.2,26.3,26.4,26.5,26.6,27.1,27.2) (css-touch-action)
src\components\A24TrailerLightbox.css:461:1: CSS touch-action property not supported by: Safari (27,15.4,15.5,15.6,16,16.1,16.2,16.3,16.4,16.5,16.6,17,17.1,17.2,17.3,17.4,17.5,17.6,18,18.1,18.2,18.3,18.4,18.5-18.7,26,26.1,26.2,26.3,26.4,26.5,26.6,27.1,27.2) (css-touch-action)
src\components\A24TrailerLightbox.css:481:1: Small, Large, and Dynamic viewport units not supported by: Firefox (100), Chrome (100-107) (viewport-unit-variants)
src\components\A24TrailerLightbox.css:491:1: Small, Large, and Dynamic viewport units not supported by: Firefox (100), Chrome (100-107) (viewport-unit-variants)
src\components\ActorModal.css:7:1: CSS Backdrop Filter not supported by: Firefox (100-102) (css-backdrop-filter)
src\components\ActorModal.css:23:1: Small, Large, and Dynamic viewport units not supported by: Firefox (100), Chrome (100-107) (viewport-unit-variants)
src\components\ActorModal.css:25:1: Small, Large, and Dynamic viewport units not supported by: Firefox (100), Chrome (100-107) (viewport-unit-variants)
src\components\ActorModal.css:31:1: CSS overflow property only partially supported by: Safari (15.4,15.5,15.6), Safari on iOS (15.4,15.5,15.6-15.8) (css-overflow)
src\components\ActorModal.css:57:1: CSS overflow property only partially supported by: Safari (15.4,15.5,15.6), Safari on iOS (15.4,15.5,15.6-15.8) (css-overflow)
src\components\ActorModal.css:177:1: CSS overflow property only partially supported by: Safari (15.4,15.5,15.6), Safari on iOS (15.4,15.5,15.6-15.8) (css-overflow)
src\components\ActorModal.css:200:1: CSS overflow property only partially supported by: Safari (15.4,15.5,15.6), Safari on iOS (15.4,15.5,15.6-15.8) (css-overflow)
src\components\ActorModal.css:201:1: CSS overflow property only partially supported by: Safari (15.4,15.5,15.6), Safari on iOS (15.4,15.5,15.6-15.8) (css-overflow)
src\components\ActorModal.css:204:1: CSS scrollbar styling not supported by: Safari on iOS (15.4,15.5,15.6-15.8,16,16.1,16.2,16.3,16.4,16.5,16.6-16.7,17,17.1,17.2,17.3,17.4,17.5,17.6-17.7,18,18.1,18.2,18.3,18.4,18.5-18.7,26,26.1) and only partially supported by: Chrome (100-120), Safari (15.4,15.5,15.6,16,16.1,16.2,16.3,16.4,16.5,16.6,17,17.1,17.2,17.3,17.4,17.5,17.6,18,18.1,18.2,18.3,18.4,18.5-18.7,26,26.1) (css-scrollbar)
src\components\ActorModal.css:205:1: CSS scrollbar styling not supported by: Safari on iOS (15.4,15.5,15.6-15.8,16,16.1,16.2,16.3,16.4,16.5,16.6-16.7,17,17.1,17.2,17.3,17.4,17.5,17.6-17.7,18,18.1,18.2,18.3,18.4,18.5-18.7,26,26.1) and only partially supported by: Chrome (100-120), Safari (15.4,15.5,15.6,16,16.1,16.2,16.3,16.4,16.5,16.6,17,17.1,17.2,17.3,17.4,17.5,17.6,18,18.1,18.2,18.3,18.4,18.5-18.7,26,26.1) (css-scrollbar)
src\components\ActorModal.css:260:1: CSS overflow property only partially supported by: Safari (15.4,15.5,15.6), Safari on iOS (15.4,15.5,15.6-15.8) (css-overflow)
src\components\ActorModal.css:278:1: CSS overflow property only partially supported by: Safari (15.4,15.5,15.6), Safari on iOS (15.4,15.5,15.6-15.8) (css-overflow)
src\components\ActorModal.css:304:1: CSS Backdrop Filter not supported by: Firefox (100-102) (css-backdrop-filter)
src\components\ActorModal.css:373:1: Small, Large, and Dynamic viewport units not supported by: Firefox (100), Chrome (100-107) (viewport-unit-variants)
src\components\ActorModal.css:375:1: Small, Large, and Dynamic viewport units not supported by: Firefox (100), Chrome (100-107) (viewport-unit-variants)
src\components\ActorModal.css:392:1: CSS touch-action property not supported by: Safari (27,15.4,15.5,15.6,16,16.1,16.2,16.3,16.4,16.5,16.6,17,17.1,17.2,17.3,17.4,17.5,17.6,18,18.1,18.2,18.3,18.4,18.5-18.7,26,26.1,26.2,26.3,26.4,26.5,26.6,27.1,27.2) (css-touch-action)
src\components\ActorModal.css:413:1: CSS Backdrop Filter not supported by: Firefox (100-102) (css-backdrop-filter)
src\components\ActorModal.css:421:1: Small, Large, and Dynamic viewport units not supported by: Firefox (100), Chrome (100-107) (viewport-unit-variants)
src\components\ActorModal.css:423:1: Small, Large, and Dynamic viewport units not supported by: Firefox (100), Chrome (100-107) (viewport-unit-variants)
src\components\ActorModal.css:429:1: CSS overscroll-behavior not supported by: Safari (15.4,15.5,15.6), Safari on iOS (15.4,15.5,15.6-15.8) (css-overscroll-behavior)
src\components\ContactUsButtons.css:57:1: CSS touch-action property not supported by: Safari (27,15.4,15.5,15.6,16,16.1,16.2,16.3,16.4,16.5,16.6,17,17.1,17.2,17.3,17.4,17.5,17.6,18,18.1,18.2,18.3,18.4,18.5-18.7,26,26.1,26.2,26.3,26.4,26.5,26.6,27.1,27.2) (css-touch-action)
src\components\ContactUsButtons.css:130:1: CSS touch-action property not supported by: Safari (27,15.4,15.5,15.6,16,16.1,16.2,16.3,16.4,16.5,16.6,17,17.1,17.2,17.3,17.4,17.5,17.6,18,18.1,18.2,18.3,18.4,18.5-18.7,26,26.1,26.2,26.3,26.4,26.5,26.6,27.1,27.2) (css-touch-action)
src\components\core\dock.css:13:1: CSS overflow property only partially supported by: Safari (15.4,15.5,15.6), Safari on iOS (15.4,15.5,15.6-15.8) (css-overflow)
src\components\core\dock.css:24:1: CSS Backdrop Filter not supported by: Firefox (100-102) (css-backdrop-filter)
src\components\core\dock.css:27:1: CSS overflow property only partially supported by: Safari (15.4,15.5,15.6), Safari on iOS (15.4,15.5,15.6-15.8) (css-overflow)
src\components\core\dock.css:45:1: CSS overflow property only partially supported by: Safari (15.4,15.5,15.6), Safari on iOS (15.4,15.5,15.6-15.8) (css-overflow)
src\components\core\dock.css:74:1: CSS touch-action property not supported by: Safari (27,15.4,15.5,15.6,16,16.1,16.2,16.3,16.4,16.5,16.6,17,17.1,17.2,17.3,17.4,17.5,17.6,18,18.1,18.2,18.3,18.4,18.5-18.7,26,26.1,26.2,26.3,26.4,26.5,26.6,27.1,27.2) (css-touch-action)
src\components\core\dock.css:90:1: CSS touch-action property not supported by: Safari (27,15.4,15.5,15.6,16,16.1,16.2,16.3,16.4,16.5,16.6,17,17.1,17.2,17.3,17.4,17.5,17.6,18,18.1,18.2,18.3,18.4,18.5-18.7,26,26.1,26.2,26.3,26.4,26.5,26.6,27.1,27.2) (css-touch-action)
src\components\core\dock.css:127:1: Intrinsic & Extrinsic Sizing only partially supported by: Firefox (100-162), Safari (15.4,15.5,15.6), Safari on iOS (15.4,15.5,15.6-15.8) (intrinsic-width)
src\components\core\dock.css:131:1: CSS overflow property only partially supported by: Safari (15.4,15.5,15.6), Safari on iOS (15.4,15.5,15.6-15.8) (css-overflow)
src\components\core\dock.css:153:1: CSS overflow property only partially supported by: Safari (15.4,15.5,15.6), Safari on iOS (15.4,15.5,15.6-15.8) (css-overflow)
src\components\core\dock.css:247:1: CSS Backdrop Filter not supported by: Firefox (100-102) (css-backdrop-filter)
src\components\core\dock.css:268:1: CSS Backdrop Filter not supported by: Firefox (100-102) (css-backdrop-filter)
src\components\core\dock.css:276:1: CSS Backdrop Filter not supported by: Firefox (100-102) (css-backdrop-filter)
src\components\core\dock.css:325:1: CSS touch-action property not supported by: Safari (27,15.4,15.5,15.6,16,16.1,16.2,16.3,16.4,16.5,16.6,17,17.1,17.2,17.3,17.4,17.5,17.6,18,18.1,18.2,18.3,18.4,18.5-18.7,26,26.1,26.2,26.3,26.4,26.5,26.6,27.1,27.2) (css-touch-action)
src\components\core\dock.css:332:1: CSS Backdrop Filter not supported by: Firefox (100-102) (css-backdrop-filter)
src\components\core\dock.css:343:1: CSS Backdrop Filter not supported by: Firefox (100-102) (css-backdrop-filter)
src\components\core\spotlight.css:4:1: CSS overflow property only partially supported by: Safari (15.4,15.5,15.6), Safari on iOS (15.4,15.5,15.6-15.8) (css-overflow)
src\components\core\spotlight.css:13:1: Small, Large, and Dynamic viewport units not supported by: Firefox (100), Chrome (100-107) (viewport-unit-variants)
src\components\core\spotlight.css:38:1: Blending of HTML/SVG elements only partially supported by: Safari (27,15.4,15.5,15.6,16,16.1,16.2,16.3,16.4,16.5,16.6,17,17.1,17.2,17.3,17.4,17.5,17.6,18,18.1,18.2,18.3,18.4,18.5-18.7,26,26.1,26.2,26.3,26.4,26.5,26.6,27.1,27.2), Safari on iOS (15.4,15.5,15.6-15.8,16,16.1,16.2,16.3,16.4,16.5,16.6-16.7,17,17.1,17.2,17.3,17.4,17.5,17.6-17.7,18,18.1,18.2,18.3,18.4,18.5-18.7,26,26.1,26.2,26.3,26.4,26.5,26.6-26.7,27,27.1,27.2) (css-mixblendmode)
src\components\Footer.css:5:1: CSS overflow property only partially supported by: Safari (15.4,15.5,15.6), Safari on iOS (15.4,15.5,15.6-15.8) (css-overflow)
src\components\Footer.css:69:1: CSS overflow property only partially supported by: Safari (15.4,15.5,15.6), Safari on iOS (15.4,15.5,15.6-15.8) (css-overflow)
src\components\Footer.css:71:1: CSS Masks only partially supported by: Chrome (100-119) (css-masks)
src\components\Footer.css:72:1: CSS Masks only partially supported by: Chrome (100-119) (css-masks)
src\components\Header.css:17:1: CSS Backdrop Filter not supported by: Firefox (100-102) (css-backdrop-filter)
src\components\IntroLoader.css:6:1: Small, Large, and Dynamic viewport units not supported by: Firefox (100), Chrome (100-107) (viewport-unit-variants)
src\components\IntroLoader.css:13:1: CSS overflow property only partially supported by: Safari (15.4,15.5,15.6), Safari on iOS (15.4,15.5,15.6-15.8) (css-overflow)
src\components\IntroLoader.css:71:1: CSS text-indent only partially supported by: Firefox (100-120), Chrome (100-145), Safari (15.4,15.5,15.6), Safari on iOS (15.4,15.5,15.6-15.8), Samsung Internet (30) (css-text-indent)
src\components\MovieCard.css:16:1: CSS overflow property only partially supported by: Safari (15.4,15.5,15.6), Safari on iOS (15.4,15.5,15.6-15.8) (css-overflow)
src\components\MovieCard.css:175:1: CSS overflow property only partially supported by: Safari (15.4,15.5,15.6), Safari on iOS (15.4,15.5,15.6-15.8) (css-overflow)
src\components\MovieCard.css:208:1: CSS touch-action property not supported by: Safari (27,15.4,15.5,15.6,16,16.1,16.2,16.3,16.4,16.5,16.6,17,17.1,17.2,17.3,17.4,17.5,17.6,18,18.1,18.2,18.3,18.4,18.5-18.7,26,26.1,26.2,26.3,26.4,26.5,26.6,27.1,27.2) (css-touch-action)
src\components\MovieCard.css:284:1: CSS overflow property only partially supported by: Safari (15.4,15.5,15.6), Safari on iOS (15.4,15.5,15.6-15.8) (css-overflow)
src\components\MovieModal.css:23:1: Small, Large, and Dynamic viewport units not supported by: Firefox (100), Chrome (100-107) (viewport-unit-variants)
src\components\MovieModal.css:25:1: Small, Large, and Dynamic viewport units not supported by: Firefox (100), Chrome (100-107) (viewport-unit-variants)
src\components\MovieModal.css:34:1: CSS overflow property only partially supported by: Safari (15.4,15.5,15.6), Safari on iOS (15.4,15.5,15.6-15.8) (css-overflow)
src\components\MovieModal.css:71:1: CSS overflow property only partially supported by: Safari (15.4,15.5,15.6), Safari on iOS (15.4,15.5,15.6-15.8) (css-overflow)
src\components\MovieModal.css:90:1: CSS Backdrop Filter not supported by: Firefox (100-102) (css-backdrop-filter)
src\components\MovieModal.css:233:1: CSS overflow property only partially supported by: Safari (15.4,15.5,15.6), Safari on iOS (15.4,15.5,15.6-15.8) (css-overflow)
src\components\MovieModal.css:257:1: CSS overflow property only partially supported by: Safari (15.4,15.5,15.6), Safari on iOS (15.4,15.5,15.6-15.8) (css-overflow)
src\components\MovieModal.css:258:1: CSS overflow property only partially supported by: Safari (15.4,15.5,15.6), Safari on iOS (15.4,15.5,15.6-15.8) (css-overflow)
src\components\MovieModal.css:262:1: CSS scrollbar styling not supported by: Safari on iOS (15.4,15.5,15.6-15.8,16,16.1,16.2,16.3,16.4,16.5,16.6-16.7,17,17.1,17.2,17.3,17.4,17.5,17.6-17.7,18,18.1,18.2,18.3,18.4,18.5-18.7,26,26.1) and only partially supported by: Chrome (100-120), Safari (15.4,15.5,15.6,16,16.1,16.2,16.3,16.4,16.5,16.6,17,17.1,17.2,17.3,17.4,17.5,17.6,18,18.1,18.2,18.3,18.4,18.5-18.7,26,26.1) (css-scrollbar)
src\components\MovieModal.css:263:1: CSS scrollbar styling not supported by: Safari on iOS (15.4,15.5,15.6-15.8,16,16.1,16.2,16.3,16.4,16.5,16.6-16.7,17,17.1,17.2,17.3,17.4,17.5,17.6-17.7,18,18.1,18.2,18.3,18.4,18.5-18.7,26,26.1) and only partially supported by: Chrome (100-120), Safari (15.4,15.5,15.6,16,16.1,16.2,16.3,16.4,16.5,16.6,17,17.1,17.2,17.3,17.4,17.5,17.6,18,18.1,18.2,18.3,18.4,18.5-18.7,26,26.1) (css-scrollbar)
src\components\MovieModal.css:376:1: CSS overflow property only partially supported by: Safari (15.4,15.5,15.6), Safari on iOS (15.4,15.5,15.6-15.8) (css-overflow)
src\components\MovieModal.css:407:1: CSS overflow property only partially supported by: Safari (15.4,15.5,15.6), Safari on iOS (15.4,15.5,15.6-15.8) (css-overflow)
src\components\MovieModal.css:418:1: CSS overflow property only partially supported by: Safari (15.4,15.5,15.6), Safari on iOS (15.4,15.5,15.6-15.8) (css-overflow)
src\components\MovieModal.css:469:1: CSS overflow property only partially supported by: Safari (15.4,15.5,15.6), Safari on iOS (15.4,15.5,15.6-15.8) (css-overflow)
src\components\MovieModal.css:575:1: Small, Large, and Dynamic viewport units not supported by: Firefox (100), Chrome (100-107) (viewport-unit-variants)
src\components\MovieModal.css:582:1: CSS overflow property only partially supported by: Safari (15.4,15.5,15.6), Safari on iOS (15.4,15.5,15.6-15.8) (css-overflow)
src\components\MovieModal.css:583:1: CSS overflow property only partially supported by: Safari (15.4,15.5,15.6), Safari on iOS (15.4,15.5,15.6-15.8) (css-overflow)
src\components\MovieModal.css:586:1: CSS scrollbar styling not supported by: Safari on iOS (15.4,15.5,15.6-15.8,16,16.1,16.2,16.3,16.4,16.5,16.6-16.7,17,17.1,17.2,17.3,17.4,17.5,17.6-17.7,18,18.1,18.2,18.3,18.4,18.5-18.7,26,26.1) and only partially supported by: Chrome (100-120), Safari (15.4,15.5,15.6,16,16.1,16.2,16.3,16.4,16.5,16.6,17,17.1,17.2,17.3,17.4,17.5,17.6,18,18.1,18.2,18.3,18.4,18.5-18.7,26,26.1) (css-scrollbar)
src\components\MovieModal.css:587:1: CSS scrollbar styling not supported by: Safari on iOS (15.4,15.5,15.6-15.8,16,16.1,16.2,16.3,16.4,16.5,16.6-16.7,17,17.1,17.2,17.3,17.4,17.5,17.6-17.7,18,18.1,18.2,18.3,18.4,18.5-18.7,26,26.1) and only partially supported by: Chrome (100-120), Safari (15.4,15.5,15.6,16,16.1,16.2,16.3,16.4,16.5,16.6,17,17.1,17.2,17.3,17.4,17.5,17.6,18,18.1,18.2,18.3,18.4,18.5-18.7,26,26.1) (css-scrollbar)
src\components\MovieModal.css:639:1: CSS overflow property only partially supported by: Safari (15.4,15.5,15.6), Safari on iOS (15.4,15.5,15.6-15.8) (css-overflow)
src\components\MovieModal.css:660:1: CSS overflow property only partially supported by: Safari (15.4,15.5,15.6), Safari on iOS (15.4,15.5,15.6-15.8) (css-overflow)
src\components\MovieModal.css:754:1: CSS overflow property only partially supported by: Safari (15.4,15.5,15.6), Safari on iOS (15.4,15.5,15.6-15.8) (css-overflow)
src\components\MovieModal.css:820:1: CSS Backdrop Filter not supported by: Firefox (100-102) (css-backdrop-filter)
src\components\MovieModal.css:849:1: CSS Backdrop Filter not supported by: Firefox (100-102) (css-backdrop-filter)
src\components\MovieModal.css:909:1: CSS overflow property only partially supported by: Safari (15.4,15.5,15.6), Safari on iOS (15.4,15.5,15.6-15.8) (css-overflow)
src\components\MovieModal.css:1179:1: CSS overflow property only partially supported by: Safari (15.4,15.5,15.6), Safari on iOS (15.4,15.5,15.6-15.8) (css-overflow)
src\components\MovieModal.css:1215:1: CSS overflow property only partially supported by: Safari (15.4,15.5,15.6), Safari on iOS (15.4,15.5,15.6-15.8) (css-overflow)
src\components\MovieModal.css:1314:1: Small, Large, and Dynamic viewport units not supported by: Firefox (100), Chrome (100-107) (viewport-unit-variants)
src\components\MovieModal.css:1316:1: Small, Large, and Dynamic viewport units not supported by: Firefox (100), Chrome (100-107) (viewport-unit-variants)
src\components\MovieModal.css:1331:1: CSS overflow property only partially supported by: Safari (15.4,15.5,15.6), Safari on iOS (15.4,15.5,15.6-15.8) (css-overflow)
src\components\MovieModal.css:1367:1: CSS touch-action property not supported by: Safari (27,15.4,15.5,15.6,16,16.1,16.2,16.3,16.4,16.5,16.6,17,17.1,17.2,17.3,17.4,17.5,17.6,18,18.1,18.2,18.3,18.4,18.5-18.7,26,26.1,26.2,26.3,26.4,26.5,26.6,27.1,27.2) (css-touch-action)
src\components\MovieModal.css:1380:1: CSS touch-action property not supported by: Safari (27,15.4,15.5,15.6,16,16.1,16.2,16.3,16.4,16.5,16.6,17,17.1,17.2,17.3,17.4,17.5,17.6,18,18.1,18.2,18.3,18.4,18.5-18.7,26,26.1,26.2,26.3,26.4,26.5,26.6,27.1,27.2) (css-touch-action)
src\components\MovieModal.css:1426:1: CSS touch-action property not supported by: Safari (27,15.4,15.5,15.6,16,16.1,16.2,16.3,16.4,16.5,16.6,17,17.1,17.2,17.3,17.4,17.5,17.6,18,18.1,18.2,18.3,18.4,18.5-18.7,26,26.1,26.2,26.3,26.4,26.5,26.6,27.1,27.2) (css-touch-action)
src\components\MovieModal.css:1435:1: Small, Large, and Dynamic viewport units not supported by: Firefox (100), Chrome (100-107) (viewport-unit-variants)
src\components\MovieModal.css:1437:1: Small, Large, and Dynamic viewport units not supported by: Firefox (100), Chrome (100-107) (viewport-unit-variants)
src\components\MovieModal.css:1458:1: CSS touch-action property not supported by: Safari (27,15.4,15.5,15.6,16,16.1,16.2,16.3,16.4,16.5,16.6,17,17.1,17.2,17.3,17.4,17.5,17.6,18,18.1,18.2,18.3,18.4,18.5-18.7,26,26.1,26.2,26.3,26.4,26.5,26.6,27.1,27.2) (css-touch-action)
src\components\MovieModal.css:1465:1: Small, Large, and Dynamic viewport units not supported by: Firefox (100), Chrome (100-107) (viewport-unit-variants)
src\components\MovieModal.css:1467:1: Small, Large, and Dynamic viewport units not supported by: Firefox (100), Chrome (100-107) (viewport-unit-variants)
src\components\MovieModal.css:1511:1: CSS Backdrop Filter not supported by: Firefox (100-102) (css-backdrop-filter)
src\components\MovieModal.css:1521:1: CSS overscroll-behavior not supported by: Safari (15.4,15.5,15.6), Safari on iOS (15.4,15.5,15.6-15.8) (css-overscroll-behavior)
src\components\MovieModal.css:1541:1: Small, Large, and Dynamic viewport units not supported by: Firefox (100), Chrome (100-107) (viewport-unit-variants)
src\components\MovieModal.css:1543:1: Small, Large, and Dynamic viewport units not supported by: Firefox (100), Chrome (100-107) (viewport-unit-variants)
src\components\MovieModal.css:1563:1: Small, Large, and Dynamic viewport units not supported by: Firefox (100), Chrome (100-107) (viewport-unit-variants)
src\components\MovieModal.css:1565:1: Small, Large, and Dynamic viewport units not supported by: Firefox (100), Chrome (100-107) (viewport-unit-variants)
src\components\MovieModal.css:1569:1: Small, Large, and Dynamic viewport units not supported by: Firefox (100), Chrome (100-107) (viewport-unit-variants)
src\components\MovieModal.css:1572:1: Small, Large, and Dynamic viewport units not supported by: Firefox (100), Chrome (100-107) (viewport-unit-variants)
src\components\MovieModal.css:1618:1: Small, Large, and Dynamic viewport units not supported by: Firefox (100), Chrome (100-107) (viewport-unit-variants)
src\components\MovieModal.css:1620:1: Small, Large, and Dynamic viewport units not supported by: Firefox (100), Chrome (100-107) (viewport-unit-variants)
src\components\MovieModal.css:1634:1: Small, Large, and Dynamic viewport units not supported by: Firefox (100), Chrome (100-107) (viewport-unit-variants)
src\components\MovieModal.css:1635:1: Small, Large, and Dynamic viewport units not supported by: Firefox (100), Chrome (100-107) (viewport-unit-variants)
src\components\MovieReel.css:57:1: CSS touch-action property not supported by: Safari (27,15.4,15.5,15.6,16,16.1,16.2,16.3,16.4,16.5,16.6,17,17.1,17.2,17.3,17.4,17.5,17.6,18,18.1,18.2,18.3,18.4,18.5-18.7,26,26.1,26.2,26.3,26.4,26.5,26.6,27.1,27.2) (css-touch-action)
src\components\MovieReel.css:65:1: CSS3 Cursors (original values) not supported by: Safari on iOS (15.4,15.5,15.6-15.8,16,16.1,16.2,16.3,16.4,16.5,16.6-16.7,17,17.1,17.2,17.3,17.4,17.5,17.6-17.7,18,18.1,18.2,18.3,18.4,18.5-18.7,26,26.1,26.2,26.3,26.4,26.5,26.6-26.7,27,27.1,27.2), Samsung Internet (30-31) (css3-cursors)
src\components\MovieReel.css:74:1: CSS overflow property only partially supported by: Safari (15.4,15.5,15.6), Safari on iOS (15.4,15.5,15.6-15.8) (css-overflow)
src\components\MovieReel.css:75:1: CSS overflow property only partially supported by: Safari (15.4,15.5,15.6), Safari on iOS (15.4,15.5,15.6-15.8) (css-overflow)
src\components\MovieReel.css:77:1: CSS overscroll-behavior not supported by: Safari (15.4,15.5,15.6), Safari on iOS (15.4,15.5,15.6-15.8) (css-overscroll-behavior)
src\components\MovieReel.css:78:1: CSS touch-action property not supported by: Safari (27,15.4,15.5,15.6,16,16.1,16.2,16.3,16.4,16.5,16.6,17,17.1,17.2,17.3,17.4,17.5,17.6,18,18.1,18.2,18.3,18.4,18.5-18.7,26,26.1,26.2,26.3,26.4,26.5,26.6,27.1,27.2) (css-touch-action)
src\components\MovieReel.css:83:1: CSS grab & grabbing cursors not supported by: Safari on iOS (15.4,15.5,15.6-15.8,16,16.1,16.2,16.3,16.4,16.5,16.6-16.7,17,17.1,17.2,17.3,17.4,17.5,17.6-17.7,18,18.1,18.2,18.3,18.4,18.5-18.7,26,26.1,26.2,26.3,26.4,26.5,26.6-26.7,27,27.1,27.2), Samsung Internet (30-31) (css3-cursors-grab)
src\components\MovieReel.css:84:1: CSS scrollbar styling not supported by: Safari on iOS (15.4,15.5,15.6-15.8,16,16.1,16.2,16.3,16.4,16.5,16.6-16.7,17,17.1,17.2,17.3,17.4,17.5,17.6-17.7,18,18.1,18.2,18.3,18.4,18.5-18.7,26,26.1) and only partially supported by: Chrome (100-120), Safari (15.4,15.5,15.6,16,16.1,16.2,16.3,16.4,16.5,16.6,17,17.1,17.2,17.3,17.4,17.5,17.6,18,18.1,18.2,18.3,18.4,18.5-18.7,26,26.1) (css-scrollbar)
src\components\MovieReel.css:99:1: CSS grab & grabbing cursors not supported by: Safari on iOS (15.4,15.5,15.6-15.8,16,16.1,16.2,16.3,16.4,16.5,16.6-16.7,17,17.1,17.2,17.3,17.4,17.5,17.6-17.7,18,18.1,18.2,18.3,18.4,18.5-18.7,26,26.1,26.2,26.3,26.4,26.5,26.6-26.7,27,27.1,27.2), Samsung Internet (30-31) (css3-cursors-grab)
src\components\ui\border-beam.css:13:1: CSS Masks only partially supported by: Chrome (100-119) (css-masks)
src\components\ui\border-beam.css:14:1: CSS Masks only partially supported by: Chrome (100-119) (css-masks)
src\components\ui\border-beam.css:15:1: CSS Masks only partially supported by: Chrome (100-119) (css-masks)
src\components\ui\border-beam.css:16:1: CSS Masks only partially supported by: Chrome (100-119) (css-masks)
src\components\ui\border-beam.css:29:1: CSS Motion Path not supported by: Safari (15.4,15.5,15.6), Safari on iOS (15.4,15.5,15.6-15.8) (css-motion-paths)
src\components\MoviesGallery.css:6:1: Small, Large, and Dynamic viewport units not supported by: Firefox (100), Chrome (100-107) (viewport-unit-variants)
src\components\MoviesGallery.css:7:1: Small, Large, and Dynamic viewport units not supported by: Firefox (100), Chrome (100-107) (viewport-unit-variants)
src\components\MoviesGallery.css:10:1: CSS overflow property only partially supported by: Safari (15.4,15.5,15.6), Safari on iOS (15.4,15.5,15.6-15.8) (css-overflow)
src\components\MoviesGallery.css:15:1: CSS touch-action property not supported by: Safari (27,15.4,15.5,15.6,16,16.1,16.2,16.3,16.4,16.5,16.6,17,17.1,17.2,17.3,17.4,17.5,17.6,18,18.1,18.2,18.3,18.4,18.5-18.7,26,26.1,26.2,26.3,26.4,26.5,26.6,27.1,27.2) (css-touch-action)
src\components\MoviesGallery.css:26:1: CSS grab & grabbing cursors not supported by: Safari on iOS (15.4,15.5,15.6-15.8,16,16.1,16.2,16.3,16.4,16.5,16.6-16.7,17,17.1,17.2,17.3,17.4,17.5,17.6-17.7,18,18.1,18.2,18.3,18.4,18.5-18.7,26,26.1,26.2,26.3,26.4,26.5,26.6-26.7,27,27.1,27.2), Samsung Internet (30-31) (css3-cursors-grab)
src\components\MoviesGallery.css:27:1: CSS touch-action property not supported by: Safari (27,15.4,15.5,15.6,16,16.1,16.2,16.3,16.4,16.5,16.6,17,17.1,17.2,17.3,17.4,17.5,17.6,18,18.1,18.2,18.3,18.4,18.5-18.7,26,26.1,26.2,26.3,26.4,26.5,26.6,27.1,27.2) (css-touch-action)
src\components\MoviesGallery.css:32:1: CSS grab & grabbing cursors not supported by: Safari on iOS (15.4,15.5,15.6-15.8,16,16.1,16.2,16.3,16.4,16.5,16.6-16.7,17,17.1,17.2,17.3,17.4,17.5,17.6-17.7,18,18.1,18.2,18.3,18.4,18.5-18.7,26,26.1,26.2,26.3,26.4,26.5,26.6-26.7,27,27.1,27.2), Samsung Internet (30-31) (css3-cursors-grab)
src\components\MoviesGallery.css:148:1: CSS overflow property only partially supported by: Safari (15.4,15.5,15.6), Safari on iOS (15.4,15.5,15.6-15.8) (css-overflow)
src\components\MoviesGallery.css:348:1: CSS Backdrop Filter not supported by: Firefox (100-102) (css-backdrop-filter)
src\components\MoviesGallery.css:393:1: CSS overflow property only partially supported by: Safari (15.4,15.5,15.6), Safari on iOS (15.4,15.5,15.6-15.8) (css-overflow)
src\components\MoviesGallery.css:395:1: CSS overscroll-behavior not supported by: Safari (15.4,15.5,15.6), Safari on iOS (15.4,15.5,15.6-15.8) (css-overscroll-behavior)
src\components\MoviesGallery.css:504:1: CSS overflow property only partially supported by: Safari (15.4,15.5,15.6), Safari on iOS (15.4,15.5,15.6-15.8) (css-overflow)
src\components\MoviesGallery.css:697:1: CSS overflow property only partially supported by: Safari (15.4,15.5,15.6), Safari on iOS (15.4,15.5,15.6-15.8) (css-overflow)
src\components\ui\dia-text-reveal.css:34:1: Background-clip: text only partially supported by: Safari (15.4), Safari on iOS (15.4) (background-clip-text)
src\components\ui\dia-text-reveal.css:35:1: Background-clip: text only partially supported by: Safari (15.4), Safari on iOS (15.4) (background-clip-text)
```

## 3. Web API & Modern JS Audit (`src/**/*.{ts,tsx,js,jsx}`)

### Phase 1 Fixes Applied
- **`src/components/ui/border-beam.tsx`:** Guarded `ResizeObserver` with `typeof ResizeObserver !== "undefined"` and passive `window.resize` fallback.
- **`src/components/MovieCard.tsx`:** Guarded `window.matchMedia` with optional chaining.
- **Verified already guarded:** All `IntersectionObserver` calls (`App.tsx`, `FeedbackButton.tsx`, `Header.tsx`, `MoviesGallery.tsx`), `ResizeObserver` in `FeedbackButton.tsx` and `MovieReel.tsx`, `matchMedia().addEventListener` with `addListener` fallback in `MovieReel.tsx`, and `navigator.hardwareConcurrency` fallback in `MoviesGallery.tsx`.

### Full Scan Inventory
- **requestIdleCallback / cancelIdleCallback:** 0 hits
- **structuredClone:** 0 hits
- **Array.prototype.at / findLast / toSorted / toReversed / toSpliced:** 0 hits
- **Object.hasOwn / Object.groupBy:** 0 hits
- **AbortSignal.timeout / AbortSignal.any:** 0 hits
- **crypto.randomUUID:** 0 hits
- **ResizeObserver:** 6 hit(s)
  - `src/components/FeedbackButton.tsx:1279` ? `const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(throttledFit) : null`
  - `src/components/MovieReel.tsx:104` ? `let ro: ResizeObserver | null = null;`
  - `src/components/MovieReel.tsx:105` ? `if (typeof ResizeObserver !== 'undefined') {`
  - `src/components/MovieReel.tsx:106` ? `ro = new ResizeObserver(scheduleArrowUpdate);`
  - `src/components/ui/border-beam.tsx:97` ? `if (typeof ResizeObserver !== 'undefined') {`
  - `src/components/ui/border-beam.tsx:98` ? `const observer = new ResizeObserver(updateRadius);`
- **IntersectionObserver:** 7 hit(s)
  - `src/App.tsx:76` ? `if (!el || typeof IntersectionObserver === 'undefined') {`
  - `src/App.tsx:80` ? `const io = new IntersectionObserver(`
  - `src/components/FeedbackButton.tsx:1266` ? `const io = typeof IntersectionObserver !== 'undefined' ? new IntersectionObserver(([entry]) => {`
  - `src/components/Header.tsx:146` ? `const feedbackObserver = feedbackEl && typeof IntersectionObserver !== 'undefined'`
  - `src/components/Header.tsx:147` ? `? new IntersectionObserver(([entry]) => {`
  - `src/components/MoviesGallery.tsx:1237` ? `const galleryObserver = typeof IntersectionObserver !== 'undefined'`
  - `src/components/MoviesGallery.tsx:1238` ? `? new IntersectionObserver(([entry]) => {`
- **matchMedia:** 23 hit(s)
  - `src/components/core/CineverseDoodleLogo.tsx:10` ? `const reduced = !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;`
  - `src/components/core/CineverseDoodleLogo.tsx:39` ? `if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;`
  - `src/components/core/magnetic.tsx:31` ? `const canHover = !!window.matchMedia?.('(hover: hover) and (pointer: fine)').matches;`
  - `src/components/core/magnetic.tsx:32` ? `const reduced = !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;`
  - `src/components/core/spotlight.tsx:28` ? `const canHover = !!window.matchMedia?.('(hover: hover) and (pointer: fine)').matches;`
  - `src/components/core/spotlight.tsx:29` ? `const reduced = !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;`
  - `src/components/FeedbackButton.tsx:368` ? `const reduced = !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches`
  - `src/components/FeedbackButton.tsx:369` ? `const coarseTouch = !!window.matchMedia?.('(hover: none) and (pointer: coarse)').matches`
  - `src/components/FeedbackButton.tsx:382` ? `const reduced = !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches`
  - `src/components/FeedbackButton.tsx:384` ? `const coarseTouch = !!window.matchMedia?.('(hover: none) and (pointer: coarse)').matches`
  - `src/components/FeedbackButton.tsx:581` ? `const touchOnly = !!window.matchMedia?.("(hover: none) and (pointer: coarse)").matches`
  - `src/components/IntroLoader.tsx:64` ? `const coarsePointer = !!window.matchMedia?.('(pointer: coarse)').matches;`
  - `src/components/IntroLoader.tsx:76` ? `const prefersReduced = !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;`
  - `src/components/MovieCard.tsx:34` ? `if (!cardRef.current || (typeof window !== 'undefined' && Boolean(window.matchMedia?.('(pointer: coarse)').matches))) return;`
  - `src/components/MovieReel.tsx:25` ? `typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)`
  - `src/components/MovieReel.tsx:36` ? `if (typeof window === 'undefined' || !window.matchMedia) return;`
  - `src/components/MovieReel.tsx:37` ? `const mq = window.matchMedia('(prefers-reduced-motion: reduce)');`
  - `src/components/MoviesGallery.tsx:852` ? `const reduceMotion = typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;`
  - `src/components/MoviesGallery.tsx:936` ? `const isTouchViewport = typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches;`
  - `src/components/MoviesGallery.tsx:1388` ? `const prefersReducedMotion = typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;`
  - `src/components/MoviesGallery.tsx:1486` ? `if (window.matchMedia?.('(pointer: coarse)').matches) return;`
  - `src/context/ScrollContext.tsx:7` ? `const reduceMotion = Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);`
  - `src/utils/canvasSetup.ts:24` ? `coarsePointer: !!win.matchMedia?.('(pointer: coarse)').matches,`
- **navigator.clipboard / share / vibrate / connection / deviceMemory / hardwareConcurrency:** 1 hit(s)
  - `src/components/MoviesGallery.tsx:933` ? `const cores = typeof navigator !== 'undefined' ? (navigator.hardwareConcurrency || 6) : 6;`
- **visualViewport:** 0 hits
- **screen.orientation:** 0 hits
- **Intl.*:** 0 hits
- **CSS.supports:** 0 hits
- **PointerEvent:** 15 hit(s)
  - `src/components/core/CineverseDoodleLogo.tsx:1` ? `import { useEffect, useRef, type PointerEvent } from 'react';`
  - `src/components/core/CineverseDoodleLogo.tsx:37` ? `const handlePointerEnter = (e: PointerEvent<HTMLDivElement>) => {`
  - `src/components/core/magnetic.tsx:40` ? `const handlePointerMove = (e: PointerEvent) => {`
  - `src/components/core/spotlight.tsx:45` ? `const handlePointerMove = (e: PointerEvent) => {`
  - `src/components/FeedbackButton.tsx:585` ? `const place = (e: PointerEvent) => {`
  - `src/components/FeedbackButton.tsx:603` ? `const onMove = (e: PointerEvent) => {`
  - `src/components/FeedbackButton.tsx:611` ? `const onDown = (e: PointerEvent) => {`
  - `src/components/FeedbackButton.tsx:619` ? `const onUp = (e: PointerEvent) => {`
  - `src/components/MovieReel.tsx:130` ? `const onPointerDown = (e: PointerEvent) => {`
  - `src/components/MovieReel.tsx:139` ? `const onPointerMove = (e: PointerEvent) => {`
  - `src/components/MovieReel.tsx:157` ? `const endDrag = (e: PointerEvent) => {`
  - `src/components/MoviesGallery.tsx:1598` ? `const handlePointerDown = (e: PointerEvent) => {`
  - `src/components/MoviesGallery.tsx:1622` ? `const handlePointerMove = (e: PointerEvent) => {`
  - `src/components/MoviesGallery.tsx:1688` ? `const handlePointerUp = (e: PointerEvent) => {`
  - `src/components/MoviesGallery.tsx:1693` ? `const handlePointerCancel = (e: PointerEvent) => {`
- **OffscreenCanvas:** 0 hits
- **WebGL2 / webgl2:** 0 hits
- **replaceAll:** 0 hits
