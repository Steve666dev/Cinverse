export const REALISTIC_BOT_PRESET = {
  type: 'clover',
  shading: 'fabric',
  theme: 'dark',
  shadow: 1.05,
  highlight: 1.48,
  light: 300,
  lightFront: 34,
  rim: 0.76,
  backSoftness: 0.82,
  spread: 1.58,
  depth: 0.65,
  roundness: 1,
  shine: 0.5,
  sheen: 0.38,
  furLength: 0.9,
  furDensity: 1.65,
  furFuzz: 0.3,
  furClumps: 0.42,
  furCurl: 0.5,
  furGravity: 0.9,
  turn: 1.25,
  whirl: 0,
  jumpHeight: 20,
  jumpStretch: 0.88,
  jumpSquash: 0.92,
  jumpSquashEase: 'soft',
  jumpRiseEase: 'soft',
  interactive: true,
} as const;

export interface RoamingBotConfig {
  /** Overall roaming speed multiplier (1 = balanced, 1.4 = energetic, 0.7 = chill) */
  speedMultiplier: number;
  /** Minimum / maximum duration of a single roam leg in ms */
  minDurationMs: number;
  maxDurationMs: number;
  /** Base travel pace in ms per pixel before speedMultiplier */
  msPerPixel: number;
  /** Hop arc height in px for desktop / mobile */
  hopHeightDesktop: number;
  hopHeightMobile: number;
  /** Approximate horizontal pixels per hop step */
  hopStepPx: number;
  /** Initial pause after scrolling past the CD section (ms) */
  initialDelayMs: number;
  /** Random rest pause window between roam legs (ms) */
  minPauseMs: number;
  maxPauseMs: number;
  /** User inactivity before the bot naps (ms) */
  sleepAfterIdleMs: number;
  /** Playful cursor behavior: 'playful' (curious + dodge fast swipes), 'curious' (only leans/follows), or 'shy' (hops away on approach) */
  cursorMode: 'playful' | 'curious' | 'shy';
  /** Distance (px) at which the bot notices and reacts to the cursor */
  cursorAwarenessRadius: number;
  /** How gently it drifts toward a slow nearby cursor while resting (0 to 1) */
  cursorApproachStrength: number;
  /** Distance (px) that triggers a playful dodge-hop on fast swipes (or approach in 'shy' mode) */
  cursorDodgeRadius: number;
  /** Minimum pointer speed (px/ms) required to trigger a dodge in 'playful' mode */
  dodgeSpeedThreshold: number;
  /** Minimum cooldown between cursor-triggered dodge hops (ms) */
  dodgeCooldownMs: number;
}

export const ROAMING_BOT_CONFIG: RoamingBotConfig = {
  speedMultiplier: 1.05,
  minDurationMs: 1450,
  maxDurationMs: 3900,
  msPerPixel: 3.8,
  hopHeightDesktop: 24,
  hopHeightMobile: 16,
  hopStepPx: 130,
  initialDelayMs: 850,
  minPauseMs: 2000,
  maxPauseMs: 4600,
  sleepAfterIdleMs: 18000,
  cursorMode: 'playful',
  cursorAwarenessRadius: 260,
  cursorApproachStrength: 0.18,
  cursorDodgeRadius: 84,
  dodgeSpeedThreshold: 0.95,
  dodgeCooldownMs: 1900,
};
