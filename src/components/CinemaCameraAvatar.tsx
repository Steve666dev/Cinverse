import React, { useEffect, useRef } from 'react';
import gsap from 'gsap';
import { DEFAULT_CAMERA_RIG, type CameraRigConfig } from './cameraAssetManifest';
import { prefersReducedMotion } from '../utils/motionPrefs';
import './CinemaCameraAvatar.css';

export type CameraLogoPhase = 'waiting' | 'walking' | 'powering' | 'projecting' | 'ready';
export type CameraAvatarVariant = 'header' | 'compact' | 'badge';

export interface CinemaCameraAvatarProps {
  /** Height of the camera icon in CSS pixels or viewport-friendly number */
  size?: number;
  variant?: CameraAvatarVariant;
  phase?: CameraLogoPhase;
  isHovered?: boolean;
  /** Dynamic rig configuration so artwork swaps require zero component rewrites */
  rig?: CameraRigConfig;
}

const VARIANT_SCALE: Record<CameraAvatarVariant, number> = {
  header: 1,
  compact: 0.82,
  badge: 0.65,
};

export const CinemaCameraAvatar: React.FC<CinemaCameraAvatarProps> = ({
  size = 60,
  variant = 'header',
  phase = 'ready',
  isHovered = false,
  rig = DEFAULT_CAMERA_RIG,
}) => {
  const stageRef = useRef<HTMLSpanElement>(null);
  const legRefs = useRef<Record<string, HTMLImageElement | null>>({});
  const reelRefs = useRef<Record<string, HTMLImageElement | null>>({});

  const effectiveHeight = Math.round(size * VARIANT_SCALE[variant]);
  const effectiveWidth = Math.round(effectiveHeight * rig.aspect);

  // Smooth circling film reels (GSAP ticker-free CSS/GSAP tween, disabled under reduced motion)
  useEffect(() => {
    const reduced = prefersReducedMotion();
    const tweens: gsap.core.Tween[] = [];

    for (const reel of rig.reels) {
      const el = reelRefs.current[reel.id];
      if (!el) continue;
      gsap.killTweensOf(el);
      if (reduced || phase === 'waiting') {
        gsap.set(el, { rotation: 0 });
        continue;
      }
      const baseDur = phase === 'projecting' ? 1.4 : isHovered ? 1.7 : 3.4;
      tweens.push(
        gsap.to(el, {
          rotation: 360,
          duration: baseDur / reel.speedRatio,
          ease: 'none',
          repeat: -1,
          transformOrigin: '50% 50%',
        })
      );
    }

    return () => {
      tweens.forEach((tw) => tw.kill());
    };
  }, [phase, isHovered, rig.reels]);

  // Brief articulated tripod stride during entrance (instant settle under reduced motion)
  useEffect(() => {
    const reduced = prefersReducedMotion();
    const left = legRefs.current.left;
    const center = legRefs.current.center;
    const right = legRefs.current.right;
    const legs = [left, center, right].filter((el): el is HTMLImageElement => Boolean(el));
    if (legs.length === 0) return;

    gsap.killTweensOf(legs);

    if (reduced || phase !== 'walking') {
      gsap.to(legs, {
        rotation: 0,
        duration: reduced ? 0 : 0.22,
        ease: 'power2.out',
        overwrite: 'auto',
      });
      return;
    }

    const tl = gsap.timeline({ repeat: 2, yoyo: true });
    if (left) tl.to(left, { rotation: 11, duration: 0.12, ease: 'sine.inOut' }, 0);
    if (right) tl.to(right, { rotation: -11, duration: 0.12, ease: 'sine.inOut' }, 0);
    if (center) tl.to(center, { rotation: 5, duration: 0.12, ease: 'sine.inOut' }, 0.04);

    return () => {
      tl.kill();
    };
  }, [phase]);

  const isLit = phase === 'powering' || phase === 'projecting' || phase === 'ready';

  return (
    <span
      ref={stageRef}
      className={`cinema-cam-shell is-variant-${variant} is-phase-${phase}${isHovered ? ' is-hovered' : ''}`}
      style={
        {
          '--cam-w': `${effectiveWidth}px`,
          '--cam-h': `${effectiveHeight}px`,
          '--aperture-x': `${rig.apertureLeftPct}%`,
          '--aperture-y': `${rig.apertureTopPct}%`,
          '--tally-x': `${rig.tallyLeftPct}%`,
          '--tally-y': `${rig.tallyTopPct}%`,
        } as React.CSSProperties
      }
      aria-hidden="true"
    >
      <span className="cinema-cam-rig">
        {rig.legs.map((leg) => (
          <img
            key={leg.id}
            ref={(el) => {
              legRefs.current[leg.id] = el;
            }}
            src={leg.src}
            alt=""
            decoding="async"
            className="cinema-cam-layer cinema-cam-leg"
            style={{
              zIndex: leg.zIndex,
              transformOrigin: `${leg.originX} ${leg.originY}`,
            }}
          />
        ))}

        <img
          src={rig.upperSrc}
          alt=""
          decoding="async"
          className="cinema-cam-layer cinema-cam-upper"
          style={{ zIndex: 3 }}
        />

        {rig.reels.map((reel) => (
          <img
            key={reel.id}
            ref={(el) => {
              reelRefs.current[reel.id] = el;
            }}
            src={reel.src}
            alt=""
            decoding="async"
            className="cinema-cam-reel"
            style={{
              left: `${reel.leftPct}%`,
              top: `${reel.topPct}%`,
              width: `${reel.widthPct}%`,
              height: `${reel.heightPct}%`,
              zIndex: reel.zIndex,
            }}
          />
        ))}

        <img
          src={rig.beltSrc}
          alt=""
          decoding="async"
          className="cinema-cam-layer"
          style={{ zIndex: 6 }}
        />

        {isLit && (
          <>
            <span className="cinema-cam-tally" />
            <span className="cinema-cam-aperture-glow" />
          </>
        )}
      </span>
    </span>
  );
};
