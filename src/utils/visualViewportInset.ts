/**
 * Tracks window.visualViewport (when supported) and updates CSS custom properties:
 *   --vvh: current visual viewport height in px
 *   --keyboard-inset: bottom area occluded by on-screen keyboard in px
 *
 * Keeps search and feedback inputs visible on iOS Safari and Android without relying on
 * interactive-widget=resizes-content (which triggers WebKit console errors).
 */
export function attachVisualViewportVars(): () => void {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return () => {};
  }

  const root = document.documentElement;
  let rafId = 0;

  const update = () => {
    rafId = 0;
    const vv = window.visualViewport;
    if (!vv) {
      root.style.setProperty('--vvh', `${window.innerHeight}px`);
      root.style.setProperty('--keyboard-inset', '0px');
      return;
    }
    const height = Math.max(0, Math.round(vv.height));
    const occluded = Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop));
    // Ignore minor browser chrome deltas (< 80px) so toolbars do not masquerade as a keyboard
    const keyboardInset = occluded >= 80 ? occluded : 0;
    root.style.setProperty('--vvh', `${height}px`);
    root.style.setProperty('--keyboard-inset', `${keyboardInset}px`);
  };

  const schedule = () => {
    if (rafId) return;
    rafId = window.requestAnimationFrame(update);
  };

  update();

  const vv = window.visualViewport;
  if (vv) {
    vv.addEventListener('resize', schedule, { passive: true });
    vv.addEventListener('scroll', schedule, { passive: true });
  }
  window.addEventListener('resize', schedule, { passive: true });
  window.addEventListener('orientationchange', schedule, { passive: true });

  return () => {
    if (rafId) window.cancelAnimationFrame(rafId);
    if (vv) {
      vv.removeEventListener('resize', schedule);
      vv.removeEventListener('scroll', schedule);
    }
    window.removeEventListener('resize', schedule);
    window.removeEventListener('orientationchange', schedule);
  };
}