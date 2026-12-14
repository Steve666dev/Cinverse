import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import './CinemaCameraAvatar.css';

export type CameraLogoPhase = 'waiting' | 'walking' | 'powering' | 'projecting' | 'ready';

export interface CinemaCameraAvatarProps {
  size: number;
  phase: CameraLogoPhase;
  /** 0..1 progress while projecting letters left-to-right */
  projectProgress?: number;
  isHovered?: boolean;
  /** Increment for a crisp mechanical shutter flash + reel surge */
  flashSeq?: number;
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

  const ironCanvas = document.createElement('canvas');
  ironCanvas.width = 256;
  ironCanvas.height = 256;
  const ironCtx = ironCanvas.getContext('2d');
  if (ironCtx) {
    ironCtx.fillStyle = '#332f2c';
    ironCtx.fillRect(0, 0, 256, 256);

    for (let i = 0; i < 4200; i++) {
      const x = rand() * 256;
      const y = rand() * 256;
      const r = 0.7 + rand() * 2.4;
      const tone = rand();
      if (tone < 0.16) {
        ironCtx.fillStyle = `rgba(128, 76, 42, ${(0.08 + rand() * 0.14).toFixed(3)})`;
      } else if (tone < 0.55) {
        ironCtx.fillStyle = `rgba(19, 18, 17, ${(0.14 + rand() * 0.18).toFixed(3)})`;
      } else {
        ironCtx.fillStyle = `rgba(120, 112, 100, ${(0.08 + rand() * 0.13).toFixed(3)})`;
      }
      ironCtx.beginPath();
      ironCtx.arc(x, y, r, 0, Math.PI * 2);
      ironCtx.fill();
    }

    ironCtx.lineWidth = 0.8;
    for (let i = 0; i < 120; i++) {
      const x = rand() * 256;
      const y = rand() * 256;
      const len = 8 + rand() * 26;
      const ang = rand() * Math.PI * 2;
      ironCtx.strokeStyle = `rgba(186, 162, 128, ${(0.05 + rand() * 0.08).toFixed(3)})`;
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

  const brassCanvas = document.createElement('canvas');
  brassCanvas.width = 256;
  brassCanvas.height = 256;
  const brassCtx = brassCanvas.getContext('2d');
  if (brassCtx) {
    const grad = brassCtx.createLinearGradient(0, 0, 256, 256);
    grad.addColorStop(0, '#cca35e');
    grad.addColorStop(0.5, '#a1793e');
    grad.addColorStop(1, '#c09652');
    brassCtx.fillStyle = grad;
    brassCtx.fillRect(0, 0, 256, 256);

    for (let y = 0; y < 256; y += 2) {
      brassCtx.fillStyle = rand() > 0.5 ? 'rgba(255, 238, 192, 0.08)' : 'rgba(54, 36, 14, 0.08)';
      brassCtx.fillRect(0, y, 256, 1);
    }
    for (let i = 0; i < 900; i++) {
      const x = rand() * 256;
      const y = rand() * 256;
      brassCtx.fillStyle = rand() > 0.35 ? 'rgba(60, 42, 18, 0.14)' : 'rgba(250, 226, 168, 0.13)';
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

  const woodCanvas = document.createElement('canvas');
  woodCanvas.width = 128;
  woodCanvas.height = 256;
  const woodCtx = woodCanvas.getContext('2d');
  if (woodCtx) {
    woodCtx.fillStyle = '#794825';
    woodCtx.fillRect(0, 0, 128, 256);
    for (let x = 0; x < 128; x += 2) {
      const dark = rand() > 0.45;
      woodCtx.fillStyle = dark ? 'rgba(38, 19, 9, 0.28)' : 'rgba(176, 114, 62, 0.2)';
      woodCtx.fillRect(x, 0, 1 + rand() * 2, 256);
    }
  }

  const beamCanvas = document.createElement('canvas');
  beamCanvas.width = 64;
  beamCanvas.height = 256;
  const beamCtx = beamCanvas.getContext('2d');
  if (beamCtx) {
    const g = beamCtx.createLinearGradient(0, 0, 0, 256);
    g.addColorStop(0, 'rgba(255, 232, 174, 0.82)');
    g.addColorStop(0.32, 'rgba(255, 214, 142, 0.36)');
    g.addColorStop(0.72, 'rgba(255, 198, 120, 0.08)');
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
  envScene.background = new THREE.Color(0x0c0b0a);

  const panelGeo = new THREE.PlaneGeometry(1, 1);
  const panels: Array<{ pos: [number, number, number]; scale: [number, number]; color: number; look: [number, number, number] }> = [
    { pos: [4, 7, 5], scale: [10, 6], color: 0xffe3b5, look: [0, 0, 0] },
    { pos: [5, 5, -6], scale: [11, 4], color: 0xffebd0, look: [0, 0, 0] },
    { pos: [-7, 2, 4], scale: [8, 6], color: 0x7392be, look: [0, 0, 0] },
    { pos: [0, -6, 2], scale: [12, 12], color: 0x3d2e1f, look: [0, 0, 0] },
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

interface SpringState {
  val: number;
  vel: number;
}

function stepSpring(s: SpringState, target: number, stiffness: number, damping: number, dt: number): number {
  const force = (target - s.val) * stiffness;
  s.vel = (s.vel + force * dt) * Math.exp(-damping * dt);
  s.val += s.vel * dt;
  return s.val;
}

interface CameraRig {
  root: THREE.Group;
  headGroup: THREE.Group;
  frontReel: THREE.Group;
  rearReel: THREE.Group;
  turretGroup: THREE.Group;
  crankPivot: THREE.Group;
  tripodLegs: THREE.Group[];
  beamMat: THREE.MeshBasicMaterial;
  beamMesh: THREE.Mesh;
  lensGlowMat: THREE.MeshBasicMaterial;
  tallyMat: THREE.MeshStandardMaterial;
}

function buildVintageCameraRig(tex: ProceduralTextureBundle): CameraRig {
  const root = new THREE.Group();

  const ironMat = new THREE.MeshStandardMaterial({
    map: tex.ironMap,
    bumpMap: tex.ironBump,
    bumpScale: 0.022,
    metalness: 0.78,
    roughness: 0.42,
    envMapIntensity: 1.4,
  });

  const darkMetalMat = new THREE.MeshStandardMaterial({
    map: tex.ironMap,
    bumpMap: tex.ironBump,
    bumpScale: 0.014,
    color: 0x56514b,
    metalness: 0.82,
    roughness: 0.35,
    envMapIntensity: 1.5,
  });

  const brassMat = new THREE.MeshStandardMaterial({
    map: tex.brassMap,
    bumpMap: tex.brassBump,
    bumpScale: 0.012,
    metalness: 0.9,
    roughness: 0.26,
    envMapIntensity: 1.75,
  });

  const agedBrassMat = new THREE.MeshStandardMaterial({
    map: tex.brassMap,
    color: 0xc69e5f,
    metalness: 0.84,
    roughness: 0.36,
    envMapIntensity: 1.5,
  });

  const woodMat = new THREE.MeshStandardMaterial({
    map: tex.woodMap,
    metalness: 0.08,
    roughness: 0.58,
    envMapIntensity: 0.75,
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
    color: 0xffdf9e,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  const tallyMat = new THREE.MeshStandardMaterial({
    color: 0x3b1b12,
    emissive: 0xff7b29,
    emissiveIntensity: 0,
    metalness: 0.2,
    roughness: 0.2,
  });

  const beltMat = new THREE.MeshStandardMaterial({
    color: 0x26211e,
    metalness: 0.15,
    roughness: 0.85,
  });

  // ── HEAD GROUP ──
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 0.08, 0);
  root.add(headGroup);

  const bodyW = 1.08;
  const bodyH = 0.88;
  const bodyD = 0.64;
  const bodyMesh = new THREE.Mesh(new THREE.BoxGeometry(bodyW, bodyH, bodyD), ironMat);
  bodyMesh.position.set(-0.14, 0.04, 0);
  headGroup.add(bodyMesh);

  const addBrassFrame = (zSign: number) => {
    const z = zSign * (bodyD / 2 + 0.012);
    const frameW = bodyW - 0.14;
    const frameH = bodyH - 0.14;
    const bar = 0.044;
    const topBar = new THREE.Mesh(new THREE.BoxGeometry(frameW, bar, 0.028), brassMat);
    topBar.position.set(-0.14, 0.04 + frameH / 2, z);
    const botBar = new THREE.Mesh(new THREE.BoxGeometry(frameW, bar, 0.028), brassMat);
    botBar.position.set(-0.14, 0.04 - frameH / 2, z);
    const leftBar = new THREE.Mesh(new THREE.BoxGeometry(bar, frameH, 0.028), brassMat);
    leftBar.position.set(-0.14 - frameW / 2, 0.04, z);
    const rightBar = new THREE.Mesh(new THREE.BoxGeometry(bar, frameH, 0.028), brassMat);
    rightBar.position.set(-0.14 + frameW / 2, 0.04, z);
    headGroup.add(topBar, botBar, leftBar, rightBar);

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

  const topTrim = new THREE.Mesh(new THREE.BoxGeometry(bodyW + 0.04, 0.045, bodyD + 0.03), agedBrassMat);
  topTrim.position.set(-0.14, 0.04 + bodyH / 2 + 0.01, 0);
  const botTrim = new THREE.Mesh(new THREE.BoxGeometry(bodyW + 0.04, 0.05, bodyD + 0.04), agedBrassMat);
  botTrim.position.set(-0.14, 0.04 - bodyH / 2 - 0.015, 0);
  headGroup.add(topTrim, botTrim);

  // Glowing vintage amber ON-AIR tally jewel lamp
  const tallyHousing = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.075, 0.05, 16), brassMat);
  tallyHousing.rotation.x = Math.PI / 2;
  tallyHousing.position.set(0.18, 0.28, bodyD / 2 + 0.03);
  const tallyBulb = new THREE.Mesh(new THREE.SphereGeometry(0.052, 14, 14), tallyMat);
  tallyBulb.position.set(0.18, 0.28, bodyD / 2 + 0.056);
  headGroup.add(tallyHousing, tallyBulb);

  // Side optical viewfinder tube + bracket + brass knobs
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

  // Articulated winding crank that physically turns when powering ON & projecting
  const crankPivot = new THREE.Group();
  crankPivot.position.set(-0.38, -0.18, bodyD / 2 + 0.04);
  const crankBase = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.045, 16), agedBrassMat);
  crankBase.rotation.x = Math.PI / 2;
  const crankArm = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.042, 0.032), brassMat);
  crankArm.position.set(0.08, 0, 0.022);
  const crankKnob = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.07, 12), beltMat);
  crankKnob.rotation.x = Math.PI / 2;
  crankKnob.position.set(0.16, 0, 0.052);
  crankPivot.add(crankBase, crankArm, crankKnob);
  headGroup.add(crankPivot);

  const medallion = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.095, 0.028, 20), agedBrassMat);
  medallion.rotation.x = Math.PI / 2;
  medallion.position.set(0.02, -0.15, bodyD / 2 + 0.026);
  headGroup.add(medallion);

  // Dual Top Film Magazines
  const reelBridge = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.24, 0.42), ironMat);
  reelBridge.position.set(-0.18, 0.56, 0);
  headGroup.add(reelBridge);

  const buildFilmReel = (radius: number, thickness: number, withSpokes: boolean) => {
    const reelGroup = new THREE.Group();

    const drum = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, thickness, 36), ironMat);
    drum.rotation.x = Math.PI / 2;
    reelGroup.add(drum);

    const rimGeo = new THREE.TorusGeometry(radius - 0.015, 0.034, 12, 40);
    const rimFront = new THREE.Mesh(rimGeo, brassMat);
    rimFront.position.z = thickness / 2 - 0.005;
    const rimBack = new THREE.Mesh(rimGeo, brassMat);
    rimBack.position.z = -thickness / 2 + 0.005;
    reelGroup.add(rimFront, rimBack);

    const hub = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.25, radius * 0.27, thickness + 0.05, 20), brassMat);
    hub.rotation.x = Math.PI / 2;
    reelGroup.add(hub);

    const boltGeo = new THREE.CylinderGeometry(0.024, 0.024, thickness + 0.078, 10);
    for (let i = 0; i < (withSpokes ? 4 : 3); i++) {
      const a = (i / (withSpokes ? 4 : 3)) * Math.PI * 2;
      const b = new THREE.Mesh(boltGeo, withSpokes ? darkMetalMat : agedBrassMat);
      b.rotation.x = Math.PI / 2;
      b.position.set(Math.cos(a) * radius * 0.5, Math.sin(a) * radius * 0.5, 0);
      reelGroup.add(b);
    }

    if (withSpokes) {
      const pulleyRing = new THREE.Mesh(new THREE.TorusGeometry(radius * 0.35, 0.028, 10, 24), brassMat);
      pulleyRing.position.z = thickness / 2 + 0.025;
      reelGroup.add(pulleyRing);

      for (let i = 0; i < 4; i++) {
        const spoke = new THREE.Mesh(new THREE.BoxGeometry(radius * 0.66, 0.03, 0.026), brassMat);
        spoke.rotation.z = (i * Math.PI) / 4;
        spoke.position.z = thickness / 2 + 0.024;
        reelGroup.add(spoke);
      }
    }

    return reelGroup;
  };

  const frontReel = buildFilmReel(0.56, 0.27, false);
  frontReel.position.set(0.24, 1.06, 0.02);
  headGroup.add(frontReel);

  const rearReel = buildFilmReel(0.49, 0.25, true);
  rearReel.position.set(-0.62, 0.96, 0.0);
  headGroup.add(rearReel);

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

  // Multi-Lens Brass Turret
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
      const glint = new THREE.Mesh(new THREE.CircleGeometry(rad * 0.68, 20), lensGlowMat);
      glint.rotation.y = Math.PI / 2;
      glint.position.x = len + 0.02;
      barrel.add(glint);
    }

    turretGroup.add(barrel);
  };

  addLensBarrel(0.0, 0.0, 0.16, 0.36, true);
  addLensBarrel(0.14, 0.18, 0.092, 0.24, false);
  addLensBarrel(-0.14, 0.18, 0.088, 0.24, false);

  // Flared Hollow Matte Box Hood + Twin Brass Support Rails
  const matteGroup = new THREE.Group();
  matteGroup.position.set(0.76, 0.06, 0);
  headGroup.add(matteGroup);

  const hoodNeck = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.42, 0.42), darkMetalMat);
  hoodNeck.position.set(0.02, 0, 0);
  matteGroup.add(hoodNeck);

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

  const lipTop = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.035, 0.72), agedBrassMat);
  lipTop.position.set(0.49, 0.33, 0);
  const lipBot = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.035, 0.72), agedBrassMat);
  lipBot.position.set(0.49, -0.33, 0);
  matteGroup.add(lipTop, lipBot);

  // Volumetric golden cinema beam inside/front of matte box
  const beamMat = new THREE.MeshBasicMaterial({
    map: tex.beamMap,
    color: 0xffdc9a,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const beamGeo = new THREE.CylinderGeometry(0.14, 0.64, 1.65, 24, 1, true);
  beamGeo.translate(0, -0.825, 0);
  const beamMesh = new THREE.Mesh(beamGeo, beamMat);
  beamMesh.rotation.z = Math.PI / 2;
  beamMesh.position.set(0.12, 0, 0);
  beamMesh.visible = false;
  matteGroup.add(beamMesh);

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

  // Pan-Tilt Yoke, Handle & Articulated Walnut Tripod Sticks
  const yokeBase = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.3, 0.34, 22), darkMetalMat);
  yokeBase.position.set(-0.08, -0.52, 0);
  root.add(yokeBase);

  const yokeCollar = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.34, 0.09, 24), brassMat);
  yokeCollar.position.set(-0.08, -0.69, 0);
  root.add(yokeCollar);

  const yokeKnob = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.12, 16), brassMat);
  yokeKnob.rotation.x = Math.PI / 2;
  yokeKnob.position.set(-0.08, -0.5, 0.24);
  headGroup.add(yokeKnob);

  const handleShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.66, 12), brassMat);
  handleShaft.rotation.z = -1.16;
  handleShaft.position.set(-0.56, -0.62, 0.12);
  const handleGrip = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.036, 0.28, 14), beltMat);
  handleGrip.rotation.z = -1.16;
  handleGrip.position.set(-0.84, -0.74, 0.12);
  headGroup.add(handleShaft, handleGrip);

  // 3 expressive walnut-wood tripod sticks
  const tripodLegs: THREE.Group[] = [];
  const legAngles = [0.32, 2.52, 4.72];
  for (let i = 0; i < 3; i++) {
    const legPivot = new THREE.Group();
    const ang = legAngles[i];
    const rx = Math.cos(ang) * 0.22;
    const rz = Math.sin(ang) * 0.22;
    legPivot.position.set(-0.08 + rx, -0.72, rz);

    const hinge = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.13, 0.12), agedBrassMat);
    legPivot.add(hinge);

    for (const sOff of [-0.038, 0.038]) {
      const slat = new THREE.Mesh(new THREE.BoxGeometry(0.046, 0.88, 0.052), woodMat);
      slat.position.set(
        Math.cos(ang) * 0.16 + sOff * -Math.sin(ang),
        -0.42,
        Math.sin(ang) * 0.16 + sOff * Math.cos(ang)
      );
      slat.rotation.z = Math.cos(ang) * 0.34;
      slat.rotation.x = -Math.sin(ang) * 0.34;
      legPivot.add(slat);
    }

    const foot = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.14, 10), brassMat);
    foot.rotation.x = Math.PI;
    foot.position.set(Math.cos(ang) * 0.31, -0.84, Math.sin(ang) * 0.31);
    legPivot.add(foot);

    root.add(legPivot);
    tripodLegs.push(legPivot);
  }

  root.position.set(-0.08, 0.02, 0);

  return {
    root,
    headGroup,
    frontReel,
    rearReel,
    turretGroup,
    crankPivot,
    tripodLegs,
    beamMat,
    beamMesh,
    lensGlowMat,
    tallyMat,
  };
}

export const CinemaCameraAvatar: React.FC<CinemaCameraAvatarProps> = ({
  size,
  phase,
  projectProgress = 0,
  isHovered = false,
  flashSeq = 0,
}) => {
  const shellRef = useRef<HTMLSpanElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [webglFailed, setWebglFailed] = useState(false);

  const propsRef = useRef({ phase, projectProgress, isHovered });
  useEffect(() => {
    propsRef.current = { phase, projectProgress, isHovered };
  }, [phase, projectProgress, isHovered]);

  const flashPulseRef = useRef({ active: false, startAt: 0 });
  const prevFlashSeqRef = useRef(flashSeq);
  useEffect(() => {
    if (flashSeq !== prevFlashSeqRef.current) {
      prevFlashSeqRef.current = flashSeq;
      if (flashSeq > 0) {
        flashPulseRef.current = { active: true, startAt: performance.now() };
      }
    }
  }, [flashSeq]);

  // 2.2x transparent overscan guarantees zero clipping during walk strides & beams
  const overscanPx = Math.round(size * 2.2);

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
      queueMicrotask(() => setWebglFailed(true));
      return;
    }

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    renderer.setPixelRatio(dpr);
    renderer.setSize(overscanPx, overscanPx, false);
    renderer.setClearColor(0x000000, 0);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.28;

    const scene = new THREE.Scene();
    const envRT = buildStudioEnvironment(renderer);
    scene.environment = envRT.texture;

    const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 30);
    camera.position.set(0, 0.3, 8.75);
    camera.lookAt(0, 0.0, 0);

    const keyLight = new THREE.DirectionalLight(0xffe1b3, 2.85);
    keyLight.position.set(4.5, 6.4, 5.4);
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0xffebd0, 2.2);
    rimLight.position.set(3.2, 4.8, -5.8);
    scene.add(rimLight);

    const coolFill = new THREE.DirectionalLight(0x7fa6d8, 0.98);
    coolFill.position.set(-5.5, 1.5, 4.2);
    scene.add(coolFill);

    const ambient = new THREE.AmbientLight(0x4f453a, 0.9);
    scene.add(ambient);

    const tex = createProceduralTextures();
    const rig = buildVintageCameraRig(tex);
    scene.add(rig.root);

    const pointerTarget = { nx: 0, ny: 0, active: false };
    const onPointerMove = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      const host = shellRef.current;
      if (!host) return;
      const rect = host.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;
      const cx = rect.left + rect.width * 0.5;
      const cy = rect.top + rect.height * 0.5;
      const radius = Math.max(260, window.innerWidth * 0.3);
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

    // Physical spring-damper states for realistic mechanical mass & follow-through
    const yawSpring: SpringState = { val: -0.32, vel: 0 };
    const pitchSpring: SpringState = { val: 0, vel: 0 };
    const rollSpring: SpringState = { val: 0, vel: 0 };
    const scaleYSpring: SpringState = { val: 1, vel: 0 };
    const turretSpring: SpringState = { val: 0, vel: 0 };

    let walkPhase = 0;
    let reelSpeed = 0;
    let reelAngle = 0;
    let crankAngle = 0;
    let prevPhase: CameraLogoPhase = propsRef.current.phase;
    let phaseEnteredAt = performance.now();
    let lastNow = performance.now();
    let rafId = 0;

    const animate = (now: number) => {
      rafId = requestAnimationFrame(animate);
      if (document.hidden || !isIntersecting) {
        lastNow = now;
        return;
      }

      const dt = Math.min(0.045, Math.max(0.001, (now - lastNow) / 1000));
      lastNow = now;
      const p = propsRef.current;
      const t = now * 0.001;

      if (p.phase !== prevPhase) {
        prevPhase = p.phase;
        phaseEnteredAt = now;
        // Inject a realistic physical impulse when braking into 'powering'
        if (p.phase === 'powering' && !reduceMotion) {
          scaleYSpring.vel = -2.4;
          pitchSpring.vel = -2.8;
          turretSpring.vel = 8.5;
        }
      }
      const phaseElapsed = (now - phaseEnteredAt) * 0.001;

      // Shutter flash pulse on hover/click
      let extraFlash = 0;
      if (flashPulseRef.current.active && !reduceMotion) {
        const el = (now - flashPulseRef.current.startAt) / 560;
        if (el >= 1) {
          flashPulseRef.current.active = false;
        } else {
          extraFlash = Math.exp(-el * 4.2);
          if (el < 0.08) turretSpring.vel = 6.5;
        }
      }

      // 1. Realistic 3-Stick Gait Physics (lift, swing, weight transfer, braking plant)
      let strideBob = 0;
      let targetYaw = -0.32;
      let targetPitch = 0;
      let targetRoll = 0;
      const targetScaleY = 1;

      if (p.phase === 'walking' && !reduceMotion) {
        // 5 crisp strides over ~1.25s
        walkPhase += dt * 12.6;
        const stepSin = Math.sin(walkPhase);
        const stepCos = Math.cos(walkPhase);

        // Asymmetric vertical arc: quick push-off, floating apex, crisp weighted plant
        strideBob = Math.pow(Math.abs(stepSin), 0.78) * 0.17;

        // Weight shift & forward momentum lean
        targetYaw = -0.2 + stepSin * 0.16;
        targetPitch = -0.13 + stepCos * 0.055;
        targetRoll = stepSin * 0.11;

        // Front-right & back-left tripod sticks alternate with clear lift on forward swing
        const s0 = Math.sin(walkPhase);
        const s1 = Math.sin(walkPhase + Math.PI);
        const s2 = Math.sin(walkPhase + Math.PI * 0.55);

        rig.tripodLegs[0].rotation.z = s0 * 0.62;
        rig.tripodLegs[0].rotation.x = Math.max(0, s0) * 0.24;
        rig.tripodLegs[1].rotation.z = s1 * 0.62;
        rig.tripodLegs[1].rotation.x = Math.max(0, s1) * 0.24;
        rig.tripodLegs[2].rotation.z = s2 * 0.44;
        rig.tripodLegs[2].rotation.x = -Math.max(0, s2) * 0.2;
      } else {
        // Firmly plant all 3 tripod sticks with smooth settling
        const settleEase = Math.min(1, dt * 13);
        for (let i = 0; i < rig.tripodLegs.length; i++) {
          const hoverVib = p.isHovered && !reduceMotion ? Math.sin(t * 7.5 + i * 2.1) * 0.03 : 0;
          rig.tripodLegs[i].rotation.z += (hoverVib - rig.tripodLegs[i].rotation.z) * settleEase;
          rig.tripodLegs[i].rotation.x += (0 - rig.tripodLegs[i].rotation.x) * settleEase;
        }

        if (p.phase === 'powering') {
          // Confident director's tilt-up as the camera wakes up
          targetYaw = -0.35;
          targetPitch = 0.085;
          targetRoll = 0.02;
        } else if (p.phase === 'projecting') {
          // Smooth pan following the letters C -> E left-to-right + subtle 24fps mechanical hum
          targetYaw = -0.4 + (p.projectProgress - 0.5) * 0.22;
          targetPitch = 0.03 + Math.sin(t * 24) * 0.008;
          targetRoll = (p.projectProgress - 0.5) * -0.04;
        } else {
          targetYaw = p.isHovered
            ? -0.37
            : pointerTarget.active
            ? -0.32 + pointerTarget.nx * 0.19
            : -0.32 + Math.sin(t * 0.78) * 0.065;
          targetPitch = p.isHovered
            ? 0.045
            : pointerTarget.active
            ? -pointerTarget.ny * 0.16
            : Math.sin(t * 1.15) * 0.022;
          targetRoll = pointerTarget.active ? -pointerTarget.nx * 0.035 : 0;
        }
      }

      // Advance spring-dampers (gives weighty, organic cinema-grade motion)
      const curYaw = stepSpring(yawSpring, targetYaw, 58, 9.5, dt);
      const curPitch = stepSpring(pitchSpring, targetPitch, 68, 8.8, dt);
      const curRoll = stepSpring(rollSpring, targetRoll, 64, 9.2, dt);
      const curScaleY = Math.max(0.84, Math.min(1.16, stepSpring(scaleYSpring, targetScaleY, 130, 11.5, dt)));
      const curTurret = stepSpring(turretSpring, 0, 110, 9.5, dt);

      // 2. Dual Film Reel Torque & Side Winding Crank
      const targetReelSpeed = reduceMotion
        ? 0
        : p.phase === 'waiting' || p.phase === 'walking'
        ? 0
        : p.phase === 'powering'
        ? 5.2
        : p.phase === 'projecting'
        ? 7.2
        : p.isHovered
        ? 5.4
        : 1.65 + extraFlash * 5.5;
      reelSpeed += (targetReelSpeed - reelSpeed) * Math.min(1, dt * 5.8);
      reelAngle -= dt * reelSpeed;
      rig.frontReel.rotation.z = reelAngle;
      rig.rearReel.rotation.z = reelAngle * 1.16;

      // Turn the brass hand-crank during power-on & projection
      if (!reduceMotion && (p.phase === 'powering' || p.phase === 'projecting' || p.isHovered)) {
        crankAngle -= dt * (p.phase === 'projecting' ? 7.5 : 5.2);
        rig.crankPivot.rotation.z = crankAngle;
      }

      rig.turretGroup.rotation.x = curTurret;

      // Apply root & head transforms
      const idleBreath = reduceMotion || p.phase === 'walking' ? 0 : Math.sin(t * 2.2) * 0.028;
      rig.root.position.y = 0.02 + idleBreath + strideBob;
      rig.root.rotation.y = curYaw;
      rig.root.scale.set(1 / Math.sqrt(curScaleY), curScaleY, 1 / Math.sqrt(curScaleY));
      rig.headGroup.rotation.z = curPitch;
      rig.headGroup.rotation.x = curRoll;

      // 3. Incandescent Tally Lamp Warm-Up + 24fps Projector Gate Flicker
      const isPoweredOn = p.phase === 'powering' || p.phase === 'projecting' || p.phase === 'ready';
      let tallyFlicker = 1;
      if (p.phase === 'powering' && phaseElapsed < 0.34) {
        // Two crisp filament warm-up blinks before locking steady
        tallyFlicker = phaseElapsed < 0.09 ? 0.2 : phaseElapsed < 0.17 ? 1.3 : phaseElapsed < 0.24 ? 0.35 : 1.15;
      }
      const targetTally = isPoweredOn ? (p.phase === 'projecting' || p.isHovered ? 2.8 : 1.6) * tallyFlicker : 0;
      rig.tallyMat.emissiveIntensity += (targetTally - rig.tallyMat.emissiveIntensity) * Math.min(1, dt * 16);

      const powerFlash =
        p.phase === 'powering' && phaseElapsed < 0.44
          ? Math.sin((phaseElapsed / 0.44) * Math.PI) * 0.72
          : 0;
      const gateFlicker =
        p.phase === 'projecting'
          ? Math.sin(t * 52) * 0.055 + Math.sin(t * 23) * 0.03
          : 0;

      const targetBeam =
        p.phase === 'waiting' || p.phase === 'walking'
          ? 0
          : p.phase === 'powering'
          ? 0.46 + powerFlash * 0.4
          : p.phase === 'projecting'
          ? 0.62 + gateFlicker
          : p.isHovered
          ? 0.36 + extraFlash * 0.36
          : 0.14 + extraFlash * 0.44;

      rig.beamMat.opacity += (targetBeam - rig.beamMat.opacity) * Math.min(1, dt * 12);
      rig.beamMesh.visible = rig.beamMat.opacity > 0.015;
      rig.lensGlowMat.opacity = isPoweredOn
        ? Math.min(1, 0.26 + rig.beamMat.opacity * 1.15 + powerFlash * 0.55 + extraFlash * 0.6)
        : 0;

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
          <circle cx="38" cy="28" r="14" fill="#3a3531" stroke="#c8a15e" strokeWidth="3" />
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
