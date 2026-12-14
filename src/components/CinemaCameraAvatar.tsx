import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import type { CinemaCameraMood } from '../lib/botAvatarPreset';
import './CinemaCameraAvatar.css';

export interface CinemaCameraAvatarProps {
  size: number;
  mood?: CinemaCameraMood;
  isExcited?: boolean;
  isCurious?: boolean;
  isMoving?: boolean;
  /** Increment to trigger a smooth unclipped 360° action spin + shutter flare */
  actionSeq?: number;
  /** Direction the matte box faces at rest: 'right' matches the hero angle, 'left' aims at the center CD */
  defaultFacing?: 'right' | 'left';
  /** Dynamic horizontal facing bias (-1 left .. +1 right) while roaming */
  facingBias?: number;
}

interface ProceduralTextureBundle {
  ironMap: THREE.CanvasTexture;
  ironBump: THREE.CanvasTexture;
  brassMap: THREE.CanvasTexture;
  brassBump: THREE.CanvasTexture;
  woodMap: THREE.CanvasTexture;
  beamMap: THREE.CanvasTexture;
}

function seededNoise(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function createProceduralTextures(): ProceduralTextureBundle {
  const rand = seededNoise(192904);

  // 1. Weathered dark cast-iron + warm rust/patina flecks
  const ironCanvas = document.createElement('canvas');
  ironCanvas.width = 256;
  ironCanvas.height = 256;
  const ironCtx = ironCanvas.getContext('2d');
  if (ironCtx) {
    ironCtx.fillStyle = '#322f2c';
    ironCtx.fillRect(0, 0, 256, 256);

    for (let i = 0; i < 4200; i++) {
      const x = rand() * 256;
      const y = rand() * 256;
      const r = 0.7 + rand() * 2.4;
      const tone = rand();
      if (tone < 0.16) {
        ironCtx.fillStyle = `rgba(124, 74, 42, ${(0.08 + rand() * 0.14).toFixed(3)})`;
      } else if (tone < 0.55) {
        ironCtx.fillStyle = `rgba(20, 19, 18, ${(0.14 + rand() * 0.18).toFixed(3)})`;
      } else {
        ironCtx.fillStyle = `rgba(116, 108, 98, ${(0.08 + rand() * 0.13).toFixed(3)})`;
      }
      ironCtx.beginPath();
      ironCtx.arc(x, y, r, 0, Math.PI * 2);
      ironCtx.fill();
    }

    // Fine machined wear scratches
    ironCtx.lineWidth = 0.8;
    for (let i = 0; i < 120; i++) {
      const x = rand() * 256;
      const y = rand() * 256;
      const len = 8 + rand() * 26;
      const ang = rand() * Math.PI * 2;
      ironCtx.strokeStyle = `rgba(182, 160, 128, ${(0.05 + rand() * 0.08).toFixed(3)})`;
      ironCtx.beginPath();
      ironCtx.moveTo(x, y);
      ironCtx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
      ironCtx.stroke();
    }
  }

  const ironBumpCanvas = document.createElement('canvas');
  ironBumpCanvas.width = 256;
  ironBumpCanvas.height = 256;
  const ironBumpCtx = ironBumpCanvas.getContext('2d');
  if (ironBumpCtx) {
    ironBumpCtx.fillStyle = '#808080';
    ironBumpCtx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 5500; i++) {
      const x = rand() * 256;
      const y = rand() * 256;
      const v = Math.floor(85 + rand() * 90);
      ironBumpCtx.fillStyle = `rgb(${v},${v},${v})`;
      ironBumpCtx.fillRect(x, y, 1.8, 1.8);
    }
  }

  // 2. Burnished antique brass with fine brushed grain
  const brassCanvas = document.createElement('canvas');
  brassCanvas.width = 256;
  brassCanvas.height = 256;
  const brassCtx = brassCanvas.getContext('2d');
  if (brassCtx) {
    const grad = brassCtx.createLinearGradient(0, 0, 256, 256);
    grad.addColorStop(0, '#c69e5b');
    grad.addColorStop(0.5, '#9d763c');
    grad.addColorStop(1, '#ba914e');
    brassCtx.fillStyle = grad;
    brassCtx.fillRect(0, 0, 256, 256);

    for (let y = 0; y < 256; y += 2) {
      brassCtx.fillStyle = rand() > 0.5 ? 'rgba(255, 236, 188, 0.07)' : 'rgba(54, 36, 14, 0.08)';
      brassCtx.fillRect(0, y, 256, 1);
    }
    for (let i = 0; i < 900; i++) {
      const x = rand() * 256;
      const y = rand() * 256;
      brassCtx.fillStyle = rand() > 0.35 ? 'rgba(60, 42, 18, 0.14)' : 'rgba(248, 224, 166, 0.12)';
      brassCtx.fillRect(x, y, 2.2, 2.2);
    }
  }

  const brassBumpCanvas = document.createElement('canvas');
  brassBumpCanvas.width = 128;
  brassBumpCanvas.height = 128;
  const brassBumpCtx = brassBumpCanvas.getContext('2d');
  if (brassBumpCtx) {
    brassBumpCtx.fillStyle = '#808080';
    brassBumpCtx.fillRect(0, 0, 128, 128);
    for (let y = 0; y < 128; y++) {
      const v = Math.floor(110 + rand() * 36);
      brassBumpCtx.fillStyle = `rgb(${v},${v},${v})`;
      brassBumpCtx.fillRect(0, y, 128, 1);
    }
  }

  // 3. Aged walnut wood grain for the tripod legs
  const woodCanvas = document.createElement('canvas');
  woodCanvas.width = 128;
  woodCanvas.height = 256;
  const woodCtx = woodCanvas.getContext('2d');
  if (woodCtx) {
    woodCtx.fillStyle = '#6f4222';
    woodCtx.fillRect(0, 0, 128, 256);
    for (let x = 0; x < 128; x += 2) {
      const dark = rand() > 0.45;
      woodCtx.fillStyle = dark ? 'rgba(38, 19, 9, 0.28)' : 'rgba(164, 106, 58, 0.18)';
      woodCtx.fillRect(x, 0, 1 + rand() * 2, 256);
    }
  }

  // 4. Soft cinema projector cone alpha gradient (fades smoothly to 0 before cone rim)
  const beamCanvas = document.createElement('canvas');
  beamCanvas.width = 64;
  beamCanvas.height = 256;
  const beamCtx = beamCanvas.getContext('2d');
  if (beamCtx) {
    const g = beamCtx.createLinearGradient(0, 0, 0, 256);
    g.addColorStop(0, 'rgba(255, 224, 165, 0.62)');
    g.addColorStop(0.35, 'rgba(255, 214, 145, 0.24)');
    g.addColorStop(0.75, 'rgba(255, 200, 125, 0.05)');
    g.addColorStop(1, 'rgba(255, 190, 110, 0.0)');
    beamCtx.fillStyle = g;
    beamCtx.fillRect(0, 0, 64, 256);
  }

  const ironMap = new THREE.CanvasTexture(ironCanvas);
  ironMap.colorSpace = THREE.SRGBColorSpace;
  ironMap.wrapS = ironMap.wrapT = THREE.RepeatWrapping;

  const ironBump = new THREE.CanvasTexture(ironBumpCanvas);
  ironBump.wrapS = ironBump.wrapT = THREE.RepeatWrapping;

  const brassMap = new THREE.CanvasTexture(brassCanvas);
  brassMap.colorSpace = THREE.SRGBColorSpace;
  brassMap.wrapS = brassMap.wrapT = THREE.RepeatWrapping;

  const brassBump = new THREE.CanvasTexture(brassBumpCanvas);
  brassBump.wrapS = brassBump.wrapT = THREE.RepeatWrapping;

  const woodMap = new THREE.CanvasTexture(woodCanvas);
  woodMap.colorSpace = THREE.SRGBColorSpace;
  woodMap.wrapS = woodMap.wrapT = THREE.RepeatWrapping;

  const beamMap = new THREE.CanvasTexture(beamCanvas);
  beamMap.colorSpace = THREE.SRGBColorSpace;

  return { ironMap, ironBump, brassMap, brassBump, woodMap, beamMap };
}

function buildStudioEnvironment(renderer: THREE.WebGLRenderer): THREE.WebGLRenderTarget {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x0b0a09);

  const panelGeo = new THREE.PlaneGeometry(1, 1);
  const panels: Array<{ pos: [number, number, number]; scale: [number, number]; color: number; look: [number, number, number] }> = [
    // Warm golden overhead softbox (gives authentic brass sheen)
    { pos: [4, 7, 5], scale: [10, 6], color: 0xffdfad, look: [0, 0, 0] },
    // Crisp studio rim strip from top-back-right
    { pos: [5, 5, -6], scale: [11, 4], color: 0xffe8c6, look: [0, 0, 0] },
    // Cool cinema fill from left
    { pos: [-7, 2, 4], scale: [8, 6], color: 0x6f8db8, look: [0, 0, 0] },
    // Subtle warm bounce from below
    { pos: [0, -6, 2], scale: [12, 12], color: 0x3b2c1e, look: [0, 0, 0] },
  ];

  const createdMats: THREE.Material[] = [];
  for (const p of panels) {
    const mat = new THREE.MeshBasicMaterial({ color: p.color, side: THREE.DoubleSide });
    createdMats.push(mat);
    const mesh = new THREE.Mesh(panelGeo, mat);
    mesh.position.set(p.pos[0], p.pos[1], p.pos[2]);
    mesh.scale.set(p.scale[0], p.scale[1], 1);
    mesh.lookAt(p.look[0], p.look[1], p.look[2]);
    envScene.add(mesh);
  }

  const rt = pmrem.fromScene(envScene, 0.04);
  panelGeo.dispose();
  createdMats.forEach((m) => m.dispose());
  pmrem.dispose();
  return rt;
}

interface CameraRig {
  root: THREE.Group;
  headGroup: THREE.Group;
  frontReel: THREE.Group;
  rearReel: THREE.Group;
  turretGroup: THREE.Group;
  tripodLegs: THREE.Group[];
  beamMat: THREE.MeshBasicMaterial;
  lensGlowMat: THREE.MeshBasicMaterial;
  beamMesh: THREE.Mesh;
}

function buildVintageCameraRig(tex: ProceduralTextureBundle): CameraRig {
  const root = new THREE.Group();

  const ironMat = new THREE.MeshStandardMaterial({
    map: tex.ironMap,
    bumpMap: tex.ironBump,
    bumpScale: 0.022,
    metalness: 0.78,
    roughness: 0.44,
    envMapIntensity: 1.35,
  });

  const darkMetalMat = new THREE.MeshStandardMaterial({
    map: tex.ironMap,
    bumpMap: tex.ironBump,
    bumpScale: 0.014,
    color: 0x524d48,
    metalness: 0.82,
    roughness: 0.36,
    envMapIntensity: 1.45,
  });

  const brassMat = new THREE.MeshStandardMaterial({
    map: tex.brassMap,
    bumpMap: tex.brassBump,
    bumpScale: 0.012,
    metalness: 0.9,
    roughness: 0.28,
    envMapIntensity: 1.65,
  });

  const agedBrassMat = new THREE.MeshStandardMaterial({
    map: tex.brassMap,
    color: 0xc29b5c,
    metalness: 0.84,
    roughness: 0.38,
    envMapIntensity: 1.45,
  });

  const woodMat = new THREE.MeshStandardMaterial({
    map: tex.woodMap,
    metalness: 0.08,
    roughness: 0.62,
    envMapIntensity: 0.7,
  });

  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x162c3c,
    emissive: 0x122c42,
    emissiveIntensity: 0.65,
    metalness: 0.95,
    roughness: 0.08,
    envMapIntensity: 2.2,
  });

  const lensGlowMat = new THREE.MeshBasicMaterial({
    color: 0xffd996,
    transparent: true,
    opacity: 0.48,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  const beltMat = new THREE.MeshStandardMaterial({
    color: 0x26211e,
    metalness: 0.15,
    roughness: 0.85,
  });

  // ── HEAD GROUP (everything above the tripod collar — pans & tilts independently) ──
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 0.02, 0);
  root.add(headGroup);

  // 1. Main Camera Body Housing (+X is lens front, -X is back, +Z is right hero face)
  const bodyW = 1.08;
  const bodyH = 0.88;
  const bodyD = 0.64;
  const bodyMesh = new THREE.Mesh(new THREE.BoxGeometry(bodyW, bodyH, bodyD), ironMat);
  bodyMesh.position.set(-0.14, 0.04, 0);
  headGroup.add(bodyMesh);

  // Brass perimeter frame trim on both side faces (+Z and -Z)
  const addBrassFrame = (zSign: number) => {
    const z = zSign * (bodyD / 2 + 0.012);
    const frameW = bodyW - 0.14;
    const frameH = bodyH - 0.14;
    const bar = 0.042;
    const topBar = new THREE.Mesh(new THREE.BoxGeometry(frameW, bar, 0.026), brassMat);
    topBar.position.set(-0.14, 0.04 + frameH / 2, z);
    const botBar = new THREE.Mesh(new THREE.BoxGeometry(frameW, bar, 0.026), brassMat);
    botBar.position.set(-0.14, 0.04 - frameH / 2, z);
    const leftBar = new THREE.Mesh(new THREE.BoxGeometry(bar, frameH, 0.026), brassMat);
    leftBar.position.set(-0.14 - frameW / 2, 0.04, z);
    const rightBar = new THREE.Mesh(new THREE.BoxGeometry(bar, frameH, 0.026), brassMat);
    rightBar.position.set(-0.14 + frameW / 2, 0.04, z);
    headGroup.add(topBar, botBar, leftBar, rightBar);

    // Corner brass rivets
    const rivetGeo = new THREE.SphereGeometry(0.024, 10, 10);
    for (const sx of [-1, 1]) {
      for (const sy of [-1, 1]) {
        const rivet = new THREE.Mesh(rivetGeo, brassMat);
        rivet.position.set(-0.14 + sx * (frameW / 2), 0.04 + sy * (frameH / 2), z + zSign * 0.012);
        headGroup.add(rivet);
      }
    }
  };
  addBrassFrame(1);
  addBrassFrame(-1);

  // Brass edge bevel strips on top & bottom edges of housing
  const topTrim = new THREE.Mesh(new THREE.BoxGeometry(bodyW + 0.04, 0.045, bodyD + 0.03), agedBrassMat);
  topTrim.position.set(-0.14, 0.04 + bodyH / 2 + 0.01, 0);
  const botTrim = new THREE.Mesh(new THREE.BoxGeometry(bodyW + 0.04, 0.05, bodyD + 0.04), agedBrassMat);
  botTrim.position.set(-0.14, 0.04 - bodyH / 2 - 0.015, 0);
  headGroup.add(topTrim, botTrim);

  // Side optical viewfinder tube + bracket + brass knobs (+Z hero side)
  const finderBracket = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.14, 0.06), darkMetalMat);
  finderBracket.position.set(-0.24, 0.12, bodyD / 2 + 0.045);
  headGroup.add(finderBracket);

  const finderTube = new THREE.Mesh(new THREE.CylinderGeometry(0.072, 0.068, 0.42, 18), brassMat);
  finderTube.rotation.z = Math.PI / 2;
  finderTube.position.set(0.14, 0.12, bodyD / 2 + 0.05);
  headGroup.add(finderTube);

  const finderEyeStem = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.088, 0.22, 16), darkMetalMat);
  finderEyeStem.rotation.z = Math.PI / 2;
  finderEyeStem.position.set(-0.74, 0.12, bodyD / 2 + 0.045);
  headGroup.add(finderEyeStem);

  const sideDial = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.05, 18), brassMat);
  sideDial.rotation.x = Math.PI / 2;
  sideDial.position.set(-0.18, 0.12, bodyD / 2 + 0.075);
  headGroup.add(sideDial);

  // Lower brass winding crank + vintage medallion on side panel
  const crankBase = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.045, 16), agedBrassMat);
  crankBase.rotation.x = Math.PI / 2;
  crankBase.position.set(-0.38, -0.18, bodyD / 2 + 0.035);
  const crankArm = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.042, 0.035), brassMat);
  crankArm.position.set(-0.31, -0.18, bodyD / 2 + 0.06);
  const medallion = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.095, 0.028, 20), agedBrassMat);
  medallion.rotation.x = Math.PI / 2;
  medallion.position.set(0.02, -0.15, bodyD / 2 + 0.026);
  headGroup.add(crankBase, crankArm, medallion);

  // 2. Top Reel Bridge Neck & Dual Film Magazines (iconic Mickey/cinema silhouette)
  const reelBridge = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.24, 0.42), ironMat);
  reelBridge.position.set(-0.18, 0.56, 0);
  headGroup.add(reelBridge);

  const buildFilmReel = (radius: number, thickness: number, withSpokes: boolean) => {
    const reelGroup = new THREE.Group();

    // Main drum body
    const drum = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, thickness, 36), ironMat);
    drum.rotation.x = Math.PI / 2;
    reelGroup.add(drum);

    // Front & back antique brass outer rims (gives that golden metallic rim catchlight)
    const rimGeo = new THREE.TorusGeometry(radius - 0.015, 0.032, 12, 40);
    const rimFront = new THREE.Mesh(rimGeo, brassMat);
    rimFront.position.z = thickness / 2 - 0.005;
    const rimBack = new THREE.Mesh(rimGeo, brassMat);
    rimBack.position.z = -thickness / 2 + 0.005;
    reelGroup.add(rimFront, rimBack);

    // Center recessed brass cap / spindle
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.24, radius * 0.26, thickness + 0.05, 20), brassMat);
    hub.rotation.x = Math.PI / 2;
    reelGroup.add(hub);

    // Subtle rotation markers / bolt heads so spinning motion is clearly readable
    const boltGeo = new THREE.CylinderGeometry(0.022, 0.022, thickness + 0.075, 10);
    for (let i = 0; i < (withSpokes ? 4 : 3); i++) {
      const a = (i / (withSpokes ? 4 : 3)) * Math.PI * 2;
      const b = new THREE.Mesh(boltGeo, withSpokes ? darkMetalMat : agedBrassMat);
      b.rotation.x = Math.PI / 2;
      b.position.set(Math.cos(a) * radius * 0.48, Math.sin(a) * radius * 0.48, 0);
      reelGroup.add(b);
    }

    if (withSpokes) {
      // Raised brass pulley wheel on the rear magazine matching the reference photo
      const pulleyRing = new THREE.Mesh(new THREE.TorusGeometry(radius * 0.34, 0.026, 10, 24), brassMat);
      pulleyRing.position.z = thickness / 2 + 0.025;
      reelGroup.add(pulleyRing);

      for (let i = 0; i < 4; i++) {
        const spoke = new THREE.Mesh(new THREE.BoxGeometry(radius * 0.64, 0.028, 0.025), brassMat);
        spoke.rotation.z = (i * Math.PI) / 4;
        spoke.position.z = thickness / 2 + 0.024;
        reelGroup.add(spoke);
      }
    }

    return reelGroup;
  };

  // Front magazine (slightly larger, proud forward)
  const frontReel = buildFilmReel(0.56, 0.27, false);
  frontReel.position.set(0.24, 1.06, 0.02);
  headGroup.add(frontReel);

  // Rear magazine (slightly smaller, spoked pulley + belt)
  const rearReel = buildFilmReel(0.49, 0.25, true);
  rearReel.position.set(-0.62, 0.96, 0.0);
  headGroup.add(rearReel);

  // Tension drive belt linking rear reel hub down to lower pulley on bridge
  const lowerPulley = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.06, 16), brassMat);
  lowerPulley.rotation.x = Math.PI / 2;
  lowerPulley.position.set(-0.34, 0.56, 0.16);
  headGroup.add(lowerPulley);

  const beltUpper = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.022, 0.024), beltMat);
  beltUpper.position.set(-0.46, 0.78, 0.155);
  beltUpper.rotation.z = -0.94;
  const beltLower = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.022, 0.024), beltMat);
  beltLower.position.set(-0.52, 0.72, 0.155);
  beltLower.rotation.z = -0.88;
  headGroup.add(beltUpper, beltLower);

  // 3. Rotating Multi-Lens Brass Turret
  const turretGroup = new THREE.Group();
  turretGroup.position.set(0.42, 0.06, 0);
  headGroup.add(turretGroup);

  const turretPlate = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.38, 0.08, 28), agedBrassMat);
  turretPlate.rotation.z = Math.PI / 2;
  turretGroup.add(turretPlate);

  const addLensBarrel = (yOff: number, zOff: number, rad: number, len: number, isPrimary: boolean) => {
    const barrel = new THREE.Group();
    barrel.position.set(0.04, yOff, zOff);

    const outer = new THREE.Mesh(new THREE.CylinderGeometry(rad, rad * 1.08, len, 24), brassMat);
    outer.rotation.z = Math.PI / 2;
    outer.position.x = len * 0.5;
    barrel.add(outer);

    const knurl = new THREE.Mesh(new THREE.CylinderGeometry(rad * 1.06, rad * 1.06, len * 0.28, 24), darkMetalMat);
    knurl.rotation.z = Math.PI / 2;
    knurl.position.x = len * 0.58;
    barrel.add(knurl);

    const glass = new THREE.Mesh(new THREE.SphereGeometry(rad * 0.78, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.45), glassMat);
    glass.rotation.z = -Math.PI / 2;
    glass.position.x = len * 0.88;
    barrel.add(glass);

    if (isPrimary) {
      const glint = new THREE.Mesh(new THREE.CircleGeometry(rad * 0.62, 20), lensGlowMat);
      glint.rotation.y = Math.PI / 2;
      glint.position.x = len + 0.02;
      barrel.add(glint);
    }

    turretGroup.add(barrel);
  };

  // Primary lens (center) + two secondary turret lenses matching the reference photo
  addLensBarrel(0.0, 0.0, 0.16, 0.36, true);
  addLensBarrel(0.14, 0.18, 0.092, 0.24, false);
  addLensBarrel(-0.14, 0.18, 0.088, 0.24, false);

  // 4. Flared Hollow Matte Box Hood + Twin Brushed Brass Support Rails
  const matteGroup = new THREE.Group();
  matteGroup.position.set(0.76, 0.06, 0);
  headGroup.add(matteGroup);

  const hoodNeck = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.42, 0.42), darkMetalMat);
  hoodNeck.position.set(0.02, 0, 0);
  matteGroup.add(hoodNeck);

  // 4 flared trapezoidal matte-box walls so it reads authentically hollow from 3/4 angles
  const wallLen = 0.46;
  const wallThick = 0.036;
  const flareAngle = 0.28;

  const topWall = new THREE.Mesh(new THREE.BoxGeometry(wallLen, wallThick, 0.58), darkMetalMat);
  topWall.position.set(0.28, 0.26, 0);
  topWall.rotation.z = flareAngle;

  const botWall = new THREE.Mesh(new THREE.BoxGeometry(wallLen, wallThick, 0.58), darkMetalMat);
  botWall.position.set(0.28, -0.26, 0);
  botWall.rotation.z = -flareAngle;

  const leftWall = new THREE.Mesh(new THREE.BoxGeometry(wallLen, 0.62, wallThick), darkMetalMat);
  leftWall.position.set(0.28, 0, 0.29);
  leftWall.rotation.y = -flareAngle;

  const rightWall = new THREE.Mesh(new THREE.BoxGeometry(wallLen, 0.62, wallThick), darkMetalMat);
  rightWall.position.set(0.28, 0, -0.29);
  rightWall.rotation.y = flareAngle;

  matteGroup.add(topWall, botWall, leftWall, rightWall);

  // Matte box front metallic lip highlight
  const lipTop = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.035, 0.72), agedBrassMat);
  lipTop.position.set(0.49, 0.33, 0);
  const lipBot = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.035, 0.72), agedBrassMat);
  lipBot.position.set(0.49, -0.33, 0);
  matteGroup.add(lipTop, lipBot);

  // Soft volumetric golden cinema beam projecting gently from inside the matte box
  const beamMat = new THREE.MeshBasicMaterial({
    map: tex.beamMap,
    color: 0xffd796,
    transparent: true,
    opacity: 0.22,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const beamGeo = new THREE.CylinderGeometry(0.14, 0.56, 1.35, 24, 1, true);
  beamGeo.translate(0, -0.675, 0);
  const beamMesh = new THREE.Mesh(beamGeo, beamMat);
  beamMesh.rotation.z = Math.PI / 2;
  beamMesh.position.set(0.12, 0, 0);
  matteGroup.add(beamMesh);

  // Twin protruding brass support rods beneath the matte box
  const rodGeo = new THREE.CylinderGeometry(0.026, 0.026, 1.28, 12);
  for (const zOff of [-0.13, 0.13]) {
    const rod = new THREE.Mesh(rodGeo, brassMat);
    rod.rotation.z = Math.PI / 2;
    rod.position.set(0.76, -0.34, zOff);
    headGroup.add(rod);
  }
  const railClamp = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.14, 0.34), agedBrassMat);
  railClamp.position.set(0.92, -0.28, 0);
  headGroup.add(railClamp);

  // 5. Pan-Tilt Yoke, Handle & Articulated Walnut Tripod Legs
  const yokeBase = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.3, 0.34, 22), darkMetalMat);
  yokeBase.position.set(-0.08, -0.58, 0);
  root.add(yokeBase);

  const yokeCollar = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.34, 0.09, 24), brassMat);
  yokeCollar.position.set(-0.08, -0.75, 0);
  root.add(yokeCollar);

  const yokeKnob = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.12, 16), brassMat);
  yokeKnob.rotation.x = Math.PI / 2;
  yokeKnob.position.set(-0.08, -0.56, 0.24);
  headGroup.add(yokeKnob);

  // Rearward tilt pan-handle
  const handleShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.66, 12), brassMat);
  handleShaft.rotation.z = -1.16;
  handleShaft.position.set(-0.56, -0.68, 0.12);
  const handleGrip = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.036, 0.28, 14), beltMat);
  handleGrip.rotation.z = -1.16;
  handleGrip.position.set(-0.84, -0.8, 0.12);
  headGroup.add(handleShaft, handleGrip);

  // 3 compact articulated walnut-wood tripod legs (walk/step during hops!)
  const tripodLegs: THREE.Group[] = [];
  const legAngles = [0.42, 2.55, 4.65];
  for (let i = 0; i < 3; i++) {
    const legPivot = new THREE.Group();
    const ang = legAngles[i];
    const rx = Math.cos(ang) * 0.22;
    const rz = Math.sin(ang) * 0.22;
    legPivot.position.set(-0.08 + rx, -0.78, rz);

    // Brass hinge bracket
    const hinge = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.12, 0.11), agedBrassMat);
    legPivot.add(hinge);

    // Twin parallel wooden slats per leg (authentic vintage tripod detail)
    for (const sOff of [-0.036, 0.036]) {
      const slat = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.72, 0.048), woodMat);
      slat.position.set(Math.cos(ang) * 0.14 + sOff * -Math.sin(ang), -0.34, Math.sin(ang) * 0.14 + sOff * Math.cos(ang));
      slat.rotation.z = Math.cos(ang) * 0.34;
      slat.rotation.x = -Math.sin(ang) * 0.34;
      legPivot.add(slat);
    }

    // Brass foot tip
    const foot = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.12, 10), brassMat);
    foot.rotation.x = Math.PI;
    foot.position.set(Math.cos(ang) * 0.26, -0.68, Math.sin(ang) * 0.26);
    legPivot.add(foot);

    root.add(legPivot);
    tripodLegs.push(legPivot);
  }

  // Center the vertical visual mass cleanly inside the camera frustum
  root.position.set(-0.08, -0.06, 0);

  return {
    root,
    headGroup,
    frontReel,
    rearReel,
    turretGroup,
    tripodLegs,
    beamMat,
    lensGlowMat,
    beamMesh,
  };
}

export const CinemaCameraAvatar: React.FC<CinemaCameraAvatarProps> = ({
  size,
  mood = 'default',
  isExcited = false,
  isCurious = false,
  isMoving = false,
  actionSeq = 0,
  defaultFacing = 'right',
  facingBias = 0,
}) => {
  const shellRef = useRef<HTMLSpanElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [webglFailed, setWebglFailed] = useState(false);

  const propsRef = useRef({
    mood,
    isExcited,
    isCurious,
    isMoving,
    defaultFacing,
    facingBias,
  });

  useEffect(() => {
    propsRef.current = {
      mood,
      isExcited,
      isCurious,
      isMoving,
      defaultFacing,
      facingBias,
    };
  }, [mood, isExcited, isCurious, isMoving, defaultFacing, facingBias]);

  // Celebratory click spin + shutter pulse trigger (never clips!)
  const actionPulseRef = useRef({ active: false, startAt: 0 });
  const prevActionSeqRef = useRef(actionSeq);

  useEffect(() => {
    if (actionSeq !== prevActionSeqRef.current) {
      prevActionSeqRef.current = actionSeq;
      if (actionSeq > 0) {
        actionPulseRef.current = { active: true, startAt: performance.now() };
      }
    }
  }, [actionSeq]);

  // Generous transparent overscan canvas so 360° spins, hops, and light beams NEVER clip
  const overscanPx = Math.round(size * 1.95);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        canvas,
        alpha: true,
        antialias: true,
        powerPreference: 'high-performance',
        premultipliedAlpha: true,
      });
    } catch {
      setWebglFailed(true);
      return;
    }

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    renderer.setPixelRatio(dpr);
    renderer.setSize(overscanPx, overscanPx, false);
    renderer.setClearColor(0x000000, 0);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.24;

    const scene = new THREE.Scene();
    const envRT = buildStudioEnvironment(renderer);
    scene.environment = envRT.texture;

    // Generous FOV & distance guarantee >45% clear margin around the 3D silhouette during any spin or hop
    const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 30);
    camera.position.set(0, 0.35, 8.6);
    camera.lookAt(0, 0.04, 0);

    // Three-point cinema studio lighting matching the hero reference photo
    const keyLight = new THREE.DirectionalLight(0xffdfb0, 2.75);
    keyLight.position.set(4.5, 6.2, 5.4);
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0xffe9c8, 2.1);
    rimLight.position.set(3.2, 4.8, -5.8);
    scene.add(rimLight);

    const coolFill = new THREE.DirectionalLight(0x7da4d6, 0.95);
    coolFill.position.set(-5.5, 1.5, 4.2);
    scene.add(coolFill);

    const ambient = new THREE.AmbientLight(0x4b4238, 0.85);
    scene.add(ambient);

    const tex = createProceduralTextures();
    const rig = buildVintageCameraRig(tex);
    scene.add(rig.root);

    // Pointer tracking relative to the avatar center so the camera head films the cursor in true 3D
    const pointerTarget = { nx: 0, ny: 0, active: false };
    const onPointerMove = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      const host = shellRef.current;
      if (!host) return;
      const rect = host.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;
      const cx = rect.left + rect.width * 0.5;
      const cy = rect.top + rect.height * 0.5;
      const radius = Math.max(240, window.innerWidth * 0.28);
      pointerTarget.nx = Math.max(-1, Math.min(1, (e.clientX - cx) / radius));
      pointerTarget.ny = Math.max(-1, Math.min(1, (e.clientY - cy) / radius));
      pointerTarget.active = true;
    };
    const onPointerLeave = () => {
      pointerTarget.active = false;
    };

    window.addEventListener('pointermove', onPointerMove, { passive: true });
    document.documentElement.addEventListener('mouseleave', onPointerLeave);

    let isIntersecting = true;
    const io =
      typeof IntersectionObserver === 'function'
        ? new IntersectionObserver((entries) => {
            isIntersecting = entries[0]?.isIntersecting ?? true;
          })
        : null;
    if (io && shellRef.current) io.observe(shellRef.current);

    const reduceMotion = Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

    // Smooth animation state
    let curYaw = propsRef.current.defaultFacing === 'left' ? Math.PI + 0.34 : -0.34;
    let curHeadPitch = 0;
    let curHeadRoll = 0;
    let reelAngle = 0;
    let walkPhase = 0;
    let lastNow = performance.now();
    let rafId = 0;

    const animate = (now: number) => {
      rafId = requestAnimationFrame(animate);
      if (document.hidden || !isIntersecting) {
        lastNow = now;
        return;
      }

      const dt = Math.min(0.05, Math.max(0.001, (now - lastNow) / 1000));
      lastNow = now;
      const p = propsRef.current;
      const t = now * 0.001;

      const isSleeping = p.mood === 'sleeping' && !p.isExcited;
      const isActive = p.mood === 'working' || p.isExcited || p.isMoving;

      // 1. Celebratory click pulse (smooth 360° spin + mechanical recoil + bright shutter flare, zero clipping)
      let actionSpin = 0;
      let actionLift = 0;
      let actionScale = 1;
      let actionFlash = 0;
      if (actionPulseRef.current.active && !reduceMotion) {
        const elapsed = (now - actionPulseRef.current.startAt) / 760;
        if (elapsed >= 1) {
          actionPulseRef.current.active = false;
        } else {
          // Quintic ease-out spin
          const ease = 1 - Math.pow(1 - elapsed, 3);
          actionSpin = ease * Math.PI * 2;
          actionLift = Math.sin(elapsed * Math.PI) * 0.36;
          // Crisp squash at takeoff/landing, gentle stretch at apex
          actionScale = 1 + Math.sin(elapsed * Math.PI) * 0.075 - Math.sin(elapsed * Math.PI * 2) * 0.03;
          actionFlash = Math.exp(-elapsed * 5.2);
        }
      }

      // 2. Dual film reels spin continuously (faster when filming/clicked, stopped when napping)
      const reelSpeed = reduceMotion
        ? 0
        : isSleeping
        ? 0.08
        : actionPulseRef.current.active
        ? 9.5
        : isActive
        ? 4.8
        : p.isCurious
        ? 2.8
        : 1.25;
      reelAngle -= dt * reelSpeed;
      rig.frontReel.rotation.z = reelAngle;
      rig.rearReel.rotation.z = reelAngle * 1.14;

      // Subtle turret mechanical click shimmer during action pulse
      rig.turretGroup.rotation.x = actionFlash * 0.35;

      // 3. Target 3D facing yaw (tracks travel direction, center CD, or films user cursor)
      let targetYaw = p.defaultFacing === 'left' ? Math.PI + 0.38 : -0.36;
      if (Math.abs(p.facingBias) > 0.15) {
        targetYaw = p.facingBias < 0 ? Math.PI + 0.34 : -0.34;
      } else if (pointerTarget.active && !isSleeping) {
        // Turn head gently toward cursor side while preserving the 3/4 silhouette
        if (p.defaultFacing === 'right') {
          targetYaw = (pointerTarget.nx < -0.25 ? Math.PI + 0.42 : -0.36) + pointerTarget.nx * 0.24;
        } else {
          targetYaw = Math.PI + 0.38 + pointerTarget.nx * 0.22;
        }
      } else if (!isSleeping && !reduceMotion) {
        // Gentle director's pan-scan while resting
        targetYaw += Math.sin(t * 0.72) * 0.16;
      }

      // Shortest angular interpolation so turning left <-> right is silky smooth
      let deltaYaw = targetYaw - curYaw;
      while (deltaYaw > Math.PI) deltaYaw -= Math.PI * 2;
      while (deltaYaw < -Math.PI) deltaYaw += Math.PI * 2;
      curYaw += deltaYaw * Math.min(1, dt * 6.5);

      // 4. Head tilt & nod (films cursor vertically, bows down while sleeping)
      const targetPitch = isSleeping
        ? -0.34
        : pointerTarget.active
        ? -pointerTarget.ny * 0.24 + (p.isCurious ? 0.06 : 0)
        : Math.sin(t * 1.15) * 0.04;
      curHeadPitch += (targetPitch - curHeadPitch) * Math.min(1, dt * 7);

      const targetRoll = isSleeping ? 0.08 : Math.sin(t * 1.6) * (isActive ? 0.06 : 0.02);
      curHeadRoll += (targetRoll - curHeadRoll) * Math.min(1, dt * 6);

      // 5. Breathing float + action hop + articulated walnut tripod leg walk/tuck
      const idleBob = reduceMotion ? 0 : Math.sin(t * (isSleeping ? 1.4 : 2.5)) * (isSleeping ? 0.025 : 0.055);
      rig.root.position.y = -0.06 + idleBob + actionLift;
      rig.root.rotation.y = curYaw + actionSpin;
      rig.root.scale.set(1 / Math.sqrt(actionScale), actionScale, 1 / Math.sqrt(actionScale));

      rig.headGroup.rotation.z = curHeadPitch;
      rig.headGroup.rotation.x = curHeadRoll;

      if (p.isMoving || actionPulseRef.current.active) {
        walkPhase += dt * (actionPulseRef.current.active ? 16 : 11);
      } else {
        walkPhase += dt * 1.2;
      }

      for (let i = 0; i < rig.tripodLegs.length; i++) {
        const leg = rig.tripodLegs[i];
        const phase = walkPhase + i * ((Math.PI * 2) / 3);
        const swing = reduceMotion
          ? 0
          : actionPulseRef.current.active
          ? Math.sin(phase) * 0.28
          : p.isMoving
          ? Math.sin(phase) * 0.22
          : Math.sin(phase) * 0.018;
        leg.rotation.z = swing;
        leg.rotation.x = swing * 0.6;
      }

      // 6. Volumetric golden cinema beam & lens aperture glint
      const targetBeam = isSleeping
        ? 0.0
        : actionPulseRef.current.active
        ? 0.56 + actionFlash * 0.32
        : isActive
        ? 0.34 + Math.sin(t * 9) * 0.04
        : p.isCurious
        ? 0.28 + Math.sin(t * 5) * 0.03
        : 0.16 + Math.sin(t * 2.2) * 0.025;
      rig.beamMat.opacity += (targetBeam - rig.beamMat.opacity) * Math.min(1, dt * 10);
      rig.beamMesh.visible = rig.beamMat.opacity > 0.01;
      rig.lensGlowMat.opacity = isSleeping ? 0.08 : Math.min(0.95, 0.38 + rig.beamMat.opacity * 0.9 + actionFlash * 0.5);

      renderer.render(scene, camera);
    };

    rafId = requestAnimationFrame(animate);

    return () => {
      cancelAnimationFrame(rafId);
      io?.disconnect();
      window.removeEventListener('pointermove', onPointerMove);
      document.documentElement.removeEventListener('mouseleave', onPointerLeave);

      scene.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.geometry.dispose();
          if (Array.isArray(obj.material)) {
            obj.material.forEach((m) => m.dispose());
          } else {
            obj.material.dispose();
          }
        }
      });
      tex.ironMap.dispose();
      tex.ironBump.dispose();
      tex.brassMap.dispose();
      tex.brassBump.dispose();
      tex.woodMap.dispose();
      tex.beamMap.dispose();
      envRT.dispose();
      renderer.dispose();
    };
  }, [overscanPx]);

  return (
    <span
      ref={shellRef}
      className="cinema-cam-shell"
      style={{ width: `${size}px`, height: `${size}px` }}
      aria-hidden="true"
    >
      {webglFailed ? (
        <svg className="cinema-cam-fallback" viewBox="0 0 100 100" fill="none">
          <circle cx="38" cy="28" r="14" fill="#3a3531" stroke="#b9914e" strokeWidth="3" />
          <circle cx="62" cy="25" r="16" fill="#3a3531" stroke="#c8a15e" strokeWidth="3" />
          <rect x="26" y="42" width="44" height="30" rx="4" fill="#322e2b" stroke="#b9914e" strokeWidth="2.5" />
          <polygon points="70,48 92,40 92,72 70,64" fill="#2c2825" stroke="#b9914e" strokeWidth="2.2" />
          <line x1="48" y1="72" x2="36" y2="95" stroke="#7c4a26" strokeWidth="4" strokeLinecap="round" />
          <line x1="48" y1="72" x2="60" y2="95" stroke="#7c4a26" strokeWidth="4" strokeLinecap="round" />
        </svg>
      ) : (
        <canvas
          ref={canvasRef}
          className="cinema-cam-canvas"
          style={{ width: `${overscanPx}px`, height: `${overscanPx}px` }}
        />
      )}
    </span>
  );
};
