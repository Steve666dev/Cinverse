// Decide whether a pointer gesture on the 3D hero is a carousel swipe or a page scroll.
// On touch, a diagonal thumb swipe must scroll the page, so horizontal needs a clear margin.

export type SwipeIntent = 'horizontal' | 'vertical' | 'undecided';

export function classifySwipe(dx: number, dy: number, pointerType: string): SwipeIntent {
  const ax = Math.abs(dx);
  const ay = Math.abs(dy);
  if (pointerType === 'touch') {
    if (ax > 20 && ax > ay * 1.5) return 'horizontal';
    if (ay > 10 && ay * 1.5 >= ax) return 'vertical';
    return 'undecided';
  }
  // Mouse and pen are precise: keep the original, more sensitive thresholds.
  if (ay > 10 && ay > ax) return 'vertical';
  if (ax > 7 && ax > ay) return 'horizontal';
  return 'undecided';
}
