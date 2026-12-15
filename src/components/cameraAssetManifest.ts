export interface CameraReelMount {
  id: string;
  src: string;
  leftPct: number;
  topPct: number;
  widthPct: number;
  heightPct: number;
  speedRatio: number;
  zIndex: number;
}

export interface CameraLegMount {
  id: 'left' | 'center' | 'right';
  src: string;
  originX: string;
  originY: string;
  zIndex: number;
}

export interface CameraRigConfig {
  aspect: number;
  fallbackSrc: string;
  upperSrc: string;
  beltSrc: string;
  apertureLeftPct: number;
  apertureTopPct: number;
  tallyLeftPct: number;
  tallyTopPct: number;
  legs: CameraLegMount[];
  reels: CameraReelMount[];
}

export const DEFAULT_CAMERA_RIG: CameraRigConfig = {
  aspect: 0.5318,
  fallbackSrc: '/camera/full.webp',
  upperSrc: '/camera/upper.webp',
  beltSrc: '/camera/belt.webp',
  apertureLeftPct: 82,
  apertureTopPct: 26.5,
  tallyLeftPct: 49,
  tallyTopPct: 24.2,
  legs: [
    { id: 'left', src: '/camera/legLeft.webp', originX: '36.5%', originY: '50.5%', zIndex: 1 },
    { id: 'center', src: '/camera/legCenter.webp', originX: '50.5%', originY: '50.5%', zIndex: 2 },
    { id: 'right', src: '/camera/legRight.webp', originX: '60.5%', originY: '50.5%', zIndex: 1 },
  ],
  reels: [
    { id: 'rear-reel', src: '/camera/reelRear.webp', leftPct: 24.6, topPct: 12.5, widthPct: 19.0, heightPct: 14.2, speedRatio: 1.14, zIndex: 4 },
    { id: 'front-reel', src: '/camera/reelFront.webp', leftPct: 50.4, topPct: 10.0, widthPct: 23.6, heightPct: 16.6, speedRatio: 1.0, zIndex: 5 },
    { id: 'rear-pulley', src: '/camera/pulley.webp', leftPct: 23.8, topPct: 12.3, widthPct: 7.2, heightPct: 4.8, speedRatio: 1.65, zIndex: 7 },
  ],
};
