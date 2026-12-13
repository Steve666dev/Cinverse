let lockCount = 0;
let savedOverflow = '';
let savedPosition = '';
let savedTop = '';
let savedLeft = '';
let savedRight = '';
let savedWidth = '';
let savedScrollY = 0;

export function lockBodyScroll(): void {
  if (typeof document === 'undefined' || typeof window === 'undefined') return;
  if (lockCount === 0) {
    savedScrollY = window.scrollY || document.documentElement.scrollTop || 0;
    savedOverflow = document.body.style.overflow;
    savedPosition = document.body.style.position;
    savedTop = document.body.style.top;
    savedLeft = document.body.style.left;
    savedRight = document.body.style.right;
    savedWidth = document.body.style.width;

    document.body.style.overflow = 'hidden';
    document.body.style.position = 'fixed';
    document.body.style.top = `-${savedScrollY}px`;
    document.body.style.left = '0';
    document.body.style.right = '0';
    document.body.style.width = '100%';
  }
  lockCount += 1;
}

export function unlockBodyScroll(): void {
  if (typeof document === 'undefined' || typeof window === 'undefined' || lockCount === 0) return;
  lockCount -= 1;
  if (lockCount === 0) {
    document.body.style.overflow = savedOverflow;
    document.body.style.position = savedPosition;
    document.body.style.top = savedTop;
    document.body.style.left = savedLeft;
    document.body.style.right = savedRight;
    document.body.style.width = savedWidth;

    const restoreY = savedScrollY;
    savedOverflow = '';
    savedPosition = '';
    savedTop = '';
    savedLeft = '';
    savedRight = '';
    savedWidth = '';
    savedScrollY = 0;

    if (restoreY > 0) {
      window.scrollTo(0, restoreY);
    }
  }
}