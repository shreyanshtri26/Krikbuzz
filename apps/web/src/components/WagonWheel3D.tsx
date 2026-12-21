import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import type { BallEvent } from '../types';
import { buildDeliveryTrajectory, type Vec3 } from '../utils/trajectory';
import {
  computeEightZoneStats,
  pitchLengthOfBall,
  type PitchLengthBucket,
  type WagonLens,
} from '../utils/wagonAnalytics';

export type CameraPreset = 'side' | 'bowler' | 'overhead';
export type RunFilter = 'all' | 6 | 4 | 3 | 2 | 1;

interface WagonWheel3DProps {
  activeBall: BallEvent | null;
  allBalls: BallEvent[];
  compareBallsA?: BallEvent[];
  compareBallsB?: BallEvent[];
  lens?: WagonLens;
  cameraPreset: CameraPreset;
  runFilter?: RunFilter;
  pitchFilter?: PitchLengthBucket;
  showCumulative?: boolean;
  showZoneRing?: boolean;
  playbackSpeed?: number;
  replayNonce: number;
  className?: string;
  onWebGLUnavailable?: () => void;
  onCanvasReady?: (canvas: HTMLCanvasElement | null) => void;
}

const CAMERA_PRESETS: Record<CameraPreset, { radius: number; elev: number; azim: number; lookAt: [number, number, number] }> = {
  side: { radius: 62, elev: 0.44, azim: Math.PI - 1.05, lookAt: [0, 1.5, 0] },
  bowler: { radius: 34, elev: 0.28, azim: Math.PI, lookAt: [0, 1.0, 5] },
  // Classic TV broadcast overhead angle behind the bowler looking at the batter:
  // Batter stands at the far crease facing the camera -> OFF-SIDE on LEFT, LEG-SIDE on RIGHT!
  overhead: { radius: 80, elev: 1.04, azim: Math.PI, lookAt: [0, 0, 2] },
};

function createMowedTurfTexture(): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const stripes = 16;
    const stripeW = size / stripes;
    for (let i = 0; i < stripes; i += 1) {
      ctx.fillStyle = i % 2 === 0 ? '#2E6F40' : '#357D49';
      ctx.fillRect(i * stripeW, 0, stripeW, size);
    }
    const grad = ctx.createRadialGradient(size / 2, size / 2, 20, size / 2, size / 2, size * 0.5);
    grad.addColorStop(0, 'rgba(247, 243, 235, 0.14)');
    grad.addColorStop(1, 'rgba(28, 30, 33, 0.16)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createBoardTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 96;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#1C1E21';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#E05A2B';
    ctx.fillRect(0, 0, canvas.width, 10);
    ctx.fillRect(0, canvas.height - 10, canvas.width, 10);
    ctx.font = 'bold 40px ui-sans-serif, system-ui, sans-serif';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#F7F3EB';
    for (let i = 0; i < 3; i += 1) {
      ctx.fillText('KRIKBUZZ LIVE', 40 + i * 340, canvas.height / 2 + 2);
      ctx.fillStyle = '#E05A2B';
      ctx.fillText('•', 310 + i * 340, canvas.height / 2 + 2);
      ctx.fillStyle = '#F7F3EB';
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.repeat.set(-6, 1); // negative X repeat fixes BackSide mirror so KRIKBUZZ LIVE reads left-to-right
  tex.offset.x = 1;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Generates a smooth Gaussian density heatmap texture across the 22-yard pitch strip
 * (plane spans X = [-1.6, 1.6], Z = [-11.2, 11.2]) with broadcast thermal coloring:
 *   Low density (#2E6F40 green) -> Medium (#F59E0B amber) -> High (#E05A2B terracotta) -> Peak (#B91C1C).
 */
function createPitchDensityTexture(
  points: Array<{ x: number; z: number; weight: number }>,
): THREE.CanvasTexture {
  const W = 256;
  const H = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    // 1. Accumulate soft radial Gaussian alpha kernels
    const alphaCanvas = document.createElement('canvas');
    alphaCanvas.width = W;
    alphaCanvas.height = H;
    const actx = alphaCanvas.getContext('2d');
    if (actx) {
      actx.clearRect(0, 0, W, H);
      for (const p of points) {
        const px = ((p.x + 1.6) / 3.2) * W;
        const py = ((p.z + 11.2) / 22.4) * H;
        const radius = 58;
        const grad = actx.createRadialGradient(px, py, 2, px, py, radius);
        const a = Math.min(0.45, 0.16 * p.weight);
        grad.addColorStop(0, `rgba(0,0,0,${a})`);
        grad.addColorStop(0.5, `rgba(0,0,0,${a * 0.45})`);
        grad.addColorStop(1, 'rgba(0,0,0,0)');
        actx.fillStyle = grad;
        actx.beginPath();
        actx.arc(px, py, radius, 0, Math.PI * 2);
        actx.fill();
      }

      // 2. Colorize accumulated density via smooth thermal LUT
      const img = actx.getImageData(0, 0, W, H);
      const data = img.data;
      const out = ctx.createImageData(W, H);
      const odata = out.data;

      for (let i = 0; i < data.length; i += 4) {
        const t = Math.min(1, data[i + 3] / 190); // normalize intensity 0..1
        if (t < 0.03) continue;

        let r = 46;
        let g = 111;
        let b = 64;
        if (t < 0.35) {
          // Pitch Green (#2E6F40) -> Warm Amber (#F59E0B)
          const k = t / 0.35;
          r = Math.round(46 + (245 - 46) * k);
          g = Math.round(111 + (158 - 111) * k);
          b = Math.round(64 + (11 - 64) * k);
        } else if (t < 0.72) {
          // Warm Amber (#F59E0B) -> Terracotta Orange (#E05A2B)
          const k = (t - 0.35) / 0.37;
          r = Math.round(245 + (224 - 245) * k);
          g = Math.round(158 + (90 - 158) * k);
          b = Math.round(11 + (43 - 11) * k);
        } else {
          // Terracotta Orange (#E05A2B) -> Hot Core Crimson (#B91C1C)
          const k = (t - 0.72) / 0.28;
          r = Math.round(224 + (185 - 224) * k);
          g = Math.round(90 + (28 - 90) * k);
          b = Math.round(43 + (28 - 43) * k);
        }

        odata[i] = r;
        odata[i + 1] = g;
        odata[i + 2] = b;
        odata[i + 3] = Math.min(230, Math.round(t * 255 * 1.15));
      }
      ctx.putImageData(out, 0, 0);

      // 3. Draw crisp subtle length divider lines directly on the pitch surface
      ctx.strokeStyle = 'rgba(28,30,33,0.28)';
      ctx.lineWidth = 2;
      ctx.setLineDash([8, 6]);
      for (const zMark of [3.8, 4.6, 5.4, 9.0]) {
        const py = ((zMark + 11.2) / 22.4) * H;
        ctx.beginPath();
        ctx.moveTo(0, py);
        ctx.lineTo(W, py);
        ctx.stroke();
      }
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Flat ground-painted decal for pitch length zone labels (never overlaps from any angle!) */
function createGroundLabelTexture(text: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = 'rgba(235, 227, 213, 0.94)';
    ctx.strokeStyle = '#D6CBB9';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.roundRect(6, 6, 244, 52, 12);
    ctx.fill();
    ctx.stroke();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#1C1E21';
    ctx.font = 'bold 28px ui-monospace, monospace';
    ctx.fillText(text, 128, 33);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createZoneLabelSprite(label: string, runs: number, pct: number, isHotspot: boolean): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 84;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = isHotspot ? '#E05A2B' : 'rgba(235, 227, 213, 0.94)';
    ctx.strokeStyle = isHotspot ? '#C2481D' : '#D6CBB9';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.roundRect(6, 6, 244, 72, 16);
    ctx.fill();
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.fillStyle = isHotspot ? '#FFFFFF' : '#1C1E21';
    ctx.font = 'bold 26px ui-sans-serif, system-ui, sans-serif';
    ctx.fillText(isHotspot ? `★ ${label}` : label, 128, 36);

    ctx.fillStyle = isHotspot ? '#F7F3EB' : '#6B635B';
    ctx.font = 'bold 21px ui-monospace, monospace';
    ctx.fillText(`${pct}% · ${runs}r`, 128, 63);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(11.5, 3.8, 1);
  return sprite;
}

function sampleQuad(a: Vec3, b: Vec3, c: Vec3, t: number): THREE.Vector3 {
  const inv = 1 - t;
  return new THREE.Vector3(
    inv * inv * a.x + 2 * inv * t * b.x + t * t * c.x,
    inv * inv * a.y + 2 * inv * t * b.y + t * t * c.y,
    inv * inv * a.z + 2 * inv * t * b.z + t * t * c.z,
  );
}

const WagonWheel3D: React.FC<WagonWheel3DProps> = ({
  activeBall,
  allBalls,
  compareBallsA = [],
  compareBallsB = [],
  lens = 'live',
  cameraPreset,
  runFilter = 'all',
  pitchFilter = 'all',
  showCumulative = true,
  showZoneRing = true,
  playbackSpeed = 1,
  replayNonce,
  className = '',
  onWebGLUnavailable,
  onCanvasReady,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [webglError, setWebglError] = useState(false);

  const orbitRef = useRef({
    radius: CAMERA_PRESETS[cameraPreset].radius,
    elev: CAMERA_PRESETS[cameraPreset].elev,
    azim: CAMERA_PRESETS[cameraPreset].azim,
    targetRadius: CAMERA_PRESETS[cameraPreset].radius,
    targetElev: CAMERA_PRESETS[cameraPreset].elev,
    targetAzim: CAMERA_PRESETS[cameraPreset].azim,
    lookAt: new THREE.Vector3(...CAMERA_PRESETS[cameraPreset].lookAt),
    dragging: false,
    lastX: 0,
    lastY: 0,
  });

  const stateRef = useRef({
    activeBall,
    allBalls,
    compareBallsA,
    compareBallsB,
    lens,
    runFilter,
    pitchFilter,
    showCumulative,
    showZoneRing,
    playbackSpeed,
  });
  const animStartRef = useRef<number>(performance.now());
  const sceneHooksRef = useRef<{ rebuildPaths: () => void } | null>(null);

  useEffect(() => {
    const p = CAMERA_PRESETS[cameraPreset];
    orbitRef.current.targetRadius = p.radius;
    orbitRef.current.targetElev = p.elev;
    orbitRef.current.targetAzim = p.azim;
    orbitRef.current.lookAt.set(...p.lookAt);
  }, [cameraPreset]);

  useEffect(() => {
    stateRef.current = {
      activeBall,
      allBalls,
      compareBallsA,
      compareBallsB,
      lens,
      runFilter,
      pitchFilter,
      showCumulative,
      showZoneRing,
      playbackSpeed,
    };
    animStartRef.current = performance.now();
    sceneHooksRef.current?.rebuildPaths();
  }, [
    activeBall,
    allBalls,
    compareBallsA,
    compareBallsB,
    lens,
    runFilter,
    pitchFilter,
    showCumulative,
    showZoneRing,
    playbackSpeed,
    replayNonce,
  ]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: false,
        preserveDrawingBuffer: true, // required for crisp PNG Shot Card export
        powerPreference: 'default',
      });
    } catch {
      setWebglError(true);
      onWebGLUnavailable?.();
      onCanvasReady?.(null);
      return;
    }

    const width = Math.max(240, container.clientWidth);
    const height = Math.max(260, container.clientHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.innerHTML = '';
    container.appendChild(renderer.domElement);
    onCanvasReady?.(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#F7F3EB');
    scene.fog = new THREE.Fog('#F7F3EB', 85, 195);

    const camera = new THREE.PerspectiveCamera(42, width / height, 0.5, 260);

    const hemi = new THREE.HemisphereLight('#F7F3EB', '#2E6F40', 1.25);
    scene.add(hemi);
    const sun = new THREE.DirectionalLight('#FFEAD2', 1.45);
    sun.position.set(28, 42, 18);
    sun.castShadow = true;
    sun.shadow.mapSize.width = 1024;
    sun.shadow.mapSize.height = 1024;
    const d = 42;
    sun.shadow.camera.left = -d;
    sun.shadow.camera.right = d;
    sun.shadow.camera.top = d;
    sun.shadow.camera.bottom = -d;
    scene.add(sun);

    const turfTex = createMowedTurfTexture();
    const turfGeo = new THREE.CircleGeometry(37, 72);
    const turfMat = new THREE.MeshStandardMaterial({ map: turfTex, roughness: 0.92, metalness: 0.02 });
    const turf = new THREE.Mesh(turfGeo, turfMat);
    turf.rotation.x = -Math.PI / 2;
    turf.receiveShadow = true;
    scene.add(turf);

    const ropeGeo = new THREE.TorusGeometry(35.8, 0.18, 10, 88);
    const ropeMat = new THREE.MeshBasicMaterial({ color: '#F7F3EB' });
    const rope = new THREE.Mesh(ropeGeo, ropeMat);
    rope.rotation.x = Math.PI / 2;
    rope.position.y = 0.12;
    scene.add(rope);

    const innerGeo = new THREE.RingGeometry(17.9, 18.12, 64);
    const innerMat = new THREE.MeshBasicMaterial({
      color: '#F7F3EB',
      opacity: 0.55,
      transparent: true,
      side: THREE.DoubleSide,
    });
    const innerCircle = new THREE.Mesh(innerGeo, innerMat);
    innerCircle.rotation.x = -Math.PI / 2;
    innerCircle.position.y = 0.03;
    scene.add(innerCircle);

    // 8 radial compass divider spokes + flat turf fielding-position / Off & Leg Side labels
    const spokesGroup = new THREE.Group();
    const spokeMat = new THREE.LineBasicMaterial({ color: '#F7F3EB', transparent: true, opacity: 0.22 });
    for (let i = 0; i < 8; i += 1) {
      const ang = ((i * 45 + 22.5) * Math.PI) / 180;
      const pts = [
        new THREE.Vector3(Math.sin(ang) * 18, 0.04, -Math.cos(ang) * 18),
        new THREE.Vector3(Math.sin(ang) * 35.6, 0.04, -Math.cos(ang) * 35.6),
      ];
      spokesGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), spokeMat));
    }

    const createFieldTextPlane = (text: string, w: number, h: number, color: string, bgAlpha = 0) => {
      const c = document.createElement('canvas');
      c.width = 256;
      c.height = 64;
      const ctx = c.getContext('2d');
      if (ctx) {
        if (bgAlpha > 0) {
          ctx.fillStyle = `rgba(28, 30, 33, ${bgAlpha})`;
          ctx.beginPath();
          ctx.roundRect(12, 8, 232, 48, 24);
          ctx.fill();
        }
        ctx.font = 'bold 28px ui-sans-serif, system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = color;
        ctx.fillText(text, 128, 33);
      }
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      const mesh = new THREE.Mesh(
        new THREE.PlaneGeometry(w, h),
        new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }),
      );
      mesh.rotation.x = -Math.PI / 2;
      return mesh;
    };

    // Subtle OFF-SIDE (left on TV broadcast camera) & LEG-SIDE (right on TV broadcast camera) turf badges
    const offSideBadge = createFieldTextPlane('OFF-SIDE', 12.2, 3.0, '#F7F3EB', 0.42);
    offSideBadge.rotation.z = Math.PI; // readable left-to-right from bowler / TV overhead camera
    offSideBadge.position.set(22.5, 0.05, 0);
    spokesGroup.add(offSideBadge);

    const legSideBadge = createFieldTextPlane('LEG-SIDE', 12.2, 3.0, '#F7F3EB', 0.42);
    legSideBadge.rotation.z = Math.PI;
    legSideBadge.position.set(-22.5, 0.05, 0);
    spokesGroup.add(legSideBadge);

    scene.add(spokesGroup);

    const boardTex = createBoardTexture();
    const boardGeo = new THREE.CylinderGeometry(37.4, 37.4, 1.35, 72, 1, true);
    const boardMat = new THREE.MeshBasicMaterial({ map: boardTex, side: THREE.BackSide });
    const boards = new THREE.Mesh(boardGeo, boardMat);
    boards.position.y = 0.68;
    scene.add(boards);

    const standGeo = new THREE.CylinderGeometry(49, 38.2, 6.5, 48, 1, true);
    const standMat = new THREE.MeshStandardMaterial({ color: '#D6CBB9', roughness: 0.95, side: THREE.BackSide });
    const stand = new THREE.Mesh(standGeo, standMat);
    stand.position.y = 3.2;
    scene.add(stand);

    const pitchGeo = new THREE.PlaneGeometry(3.2, 22.4);
    const pitchMat = new THREE.MeshStandardMaterial({ color: '#EBE3D5', roughness: 0.88 });
    const pitch = new THREE.Mesh(pitchGeo, pitchMat);
    pitch.rotation.x = -Math.PI / 2;
    pitch.position.y = 0.02;
    pitch.receiveShadow = true;
    scene.add(pitch);

    const creaseMat = new THREE.MeshBasicMaterial({ color: '#F7F3EB' });
    const creaseGeo = new THREE.PlaneGeometry(3.1, 0.09);
    for (const cz of [-9.4, 9.4]) {
      const crease = new THREE.Mesh(creaseGeo, creaseMat);
      crease.rotation.x = -Math.PI / 2;
      crease.position.set(0, 0.035, cz);
      scene.add(crease);
    }

    const stumpMat = new THREE.MeshStandardMaterial({ color: '#1C1E21', roughness: 0.45 });
    const stumpGeo = new THREE.CylinderGeometry(0.05, 0.05, 0.82, 8);
    const bailGeo = new THREE.CylinderGeometry(0.03, 0.03, 0.24, 6);
    const bailMat = new THREE.MeshStandardMaterial({ color: '#E05A2B', roughness: 0.4 });
    const batterBails: THREE.Mesh[] = [];

    for (const sz of [-10.4, 10.4]) {
      for (const sx of [-0.18, 0, 0.18]) {
        const stump = new THREE.Mesh(stumpGeo, stumpMat);
        stump.position.set(sx, 0.41, sz);
        stump.castShadow = true;
        scene.add(stump);
      }
      for (const bx of [-0.09, 0.09]) {
        const bail = new THREE.Mesh(bailGeo, bailMat);
        bail.rotation.z = Math.PI / 2;
        bail.position.set(bx, 0.84, sz);
        scene.add(bail);
        if (sz > 0) batterBails.push(bail);
      }
    }

    const bgGroup = new THREE.Group();
    const zoneGroup = new THREE.Group();
    const heatmapGroup = new THREE.Group();
    const deliveryGroup = new THREE.Group();
    scene.add(bgGroup);
    scene.add(zoneGroup);
    scene.add(heatmapGroup);
    scene.add(deliveryGroup);

    const ballGeo = new THREE.SphereGeometry(0.32, 16, 16);
    const ballMat = new THREE.MeshStandardMaterial({
      color: '#E05A2B',
      emissive: '#C2481D',
      emissiveIntensity: 0.4,
      roughness: 0.3,
    });
    const movingBall = new THREE.Mesh(ballGeo, ballMat);
    movingBall.castShadow = true;
    scene.add(movingBall);

    const ringGeo = new THREE.RingGeometry(0.32, 0.48, 24);
    const ringMat = new THREE.MeshBasicMaterial({
      color: '#E05A2B',
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
    });
    const bounceRing = new THREE.Mesh(ringGeo, ringMat);
    bounceRing.rotation.x = -Math.PI / 2;
    bounceRing.position.y = 0.05;
    scene.add(bounceRing);

    let activeDeliveryPts: THREE.Vector3[] = [];
    let activeShotPts: THREE.Vector3[] = [];
    let activeIsWicket = false;
    let activeHasShot = false;
    let deliveryLine: THREE.Line | null = null;
    let shotLine: THREE.Line | null = null;

    const clearGroup = (group: THREE.Group) => {
      while (group.children.length > 0) {
        const child = group.children.pop()!;
        if (child instanceof THREE.Line || child instanceof THREE.Mesh) {
          child.geometry.dispose();
          const disposeMat = (m: THREE.Material) => {
            const basic = m as THREE.MeshBasicMaterial;
            basic.map?.dispose();
            m.dispose();
          };
          if (Array.isArray(child.material)) child.material.forEach(disposeMat);
          else disposeMat(child.material);
        } else if (child instanceof THREE.Sprite) {
          child.material.map?.dispose();
          child.material.dispose();
        }
      }
    };

    const drawArc = (hb: BallEvent, overrideColor?: string, alpha = 0.85, showDot = true) => {
      const tr = buildDeliveryTrajectory(hb);
      const curve = new THREE.QuadraticBezierCurve3(
        new THREE.Vector3(tr.contact.x, tr.contact.y, tr.contact.z),
        new THREE.Vector3(tr.shotApex.x, tr.shotApex.y, tr.shotApex.z),
        new THREE.Vector3(tr.shotEnd.x, tr.shotEnd.y, tr.shotEnd.z),
      );
      const color = overrideColor ?? tr.colorHex;
      const radius =
        hb.runs >= 6 ? 0.16 : hb.runs === 4 ? 0.13 : hb.runs === 3 ? 0.10 : hb.runs === 2 ? 0.09 : 0.07;
      const geo = new THREE.TubeGeometry(curve, 22, radius, 6, false);
      const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: alpha });
      bgGroup.add(new THREE.Mesh(geo, mat));

      if (showDot) {
        const dotR = hb.runs >= 6 ? 0.56 : hb.runs === 4 ? 0.44 : hb.runs === 3 ? 0.34 : hb.runs === 2 ? 0.28 : 0.22;
        const dot = new THREE.Mesh(
          new THREE.SphereGeometry(dotR, 10, 10),
          new THREE.MeshBasicMaterial({ color, transparent: true, opacity: Math.min(0.98, alpha + 0.1) }),
        );
        dot.position.set(tr.shotEnd.x, Math.max(0.22, tr.shotEnd.y), tr.shotEnd.z);
        bgGroup.add(dot);
      }
    };

    const rebuildPaths = () => {
      clearGroup(bgGroup);
      clearGroup(zoneGroup);
      clearGroup(heatmapGroup);
      clearGroup(deliveryGroup);
      deliveryLine = null;
      shotLine = null;

      const s = stateRef.current;

      // 1. Compare mode: Group A (Charcoal) vs Group B (Terracotta)
      if (s.lens === 'compare') {
        for (const hb of s.compareBallsA.filter((b) => b.runs > 0 && b.extraType !== 'wd').slice(-70)) {
          drawArc(hb, '#1C1E21', 0.78, hb.runs >= 4);
        }
        for (const hb of s.compareBallsB.filter((b) => b.runs > 0 && b.extraType !== 'wd').slice(-70)) {
          drawArc(hb, '#E05A2B', 0.85, hb.runs >= 4);
        }
      // 2. Cumulative 6 / 4 / 3 / 2 / 1 shot arcs (hidden in Pitch Map so heatmap stays ultra-clean!)
      } else if (s.showCumulative && s.lens !== 'pitch') {
        const hist = s.allBalls
          .filter((b) => {
            if (b.runs <= 0 || !b.shotZone || b.shotZone === 'wide') return false;
            if (b.seq === s.activeBall?.seq && s.lens === 'live') return false;
            if (s.runFilter !== 'all' && b.runs !== s.runFilter) return false;
            return true;
          })
          .slice(-90);

        for (const hb of hist) {
          const baseAlpha =
            hb.runs >= 6 ? 0.92 : hb.runs === 4 ? 0.86 : hb.runs === 3 ? 0.84 : hb.runs === 2 ? 0.80 : 0.72;
          drawArc(hb, undefined, s.runFilter !== 'all' ? Math.min(0.98, baseAlpha + 0.08) : baseAlpha, true);
        }
      }

      // 3. 8-Wedge Zone % floating labels around the boundary rope (Live & Players lenses only)
      if (s.showZoneRing && s.lens !== 'compare' && s.lens !== 'pitch') {
        const { zones, hotspotId } = computeEightZoneStats(s.allBalls);
        for (const z of zones) {
          if (z.runs === 0) continue;
          const rad = (z.midDeg * Math.PI) / 180;
          const sprite = createZoneLabelSprite(z.label, z.runs, z.pct, z.id === hotspotId);
          sprite.position.set(Math.sin(rad) * 43.2, 2.8, -Math.cos(rad) * 43.2);
          zoneGroup.add(sprite);
        }
      }

      // 4. Pitch-Map Smooth Gaussian Density Heatmap + flat ground zone labels + wicket pins
      if (s.lens === 'pitch') {
        const pBalls = s.allBalls.filter((b) =>
          s.pitchFilter === 'all' ? true : pitchLengthOfBall(b) === s.pitchFilter,
        );

        // Spread deterministic coordinates across the 22-yard strip for a realistic density cloud
        const heatPts = pBalls.slice(-180).map((pb) => {
          const tr = buildDeliveryTrajectory(pb);
          const xSpread = pb.extraType === 'wd' ? tr.bounce.x : ((((pb.seq * 37) % 100) / 100) - 0.5) * 2.15;
          const zJitter = ((((pb.seq * 23) % 100) / 100) - 0.5) * 1.15;
          const bx = Math.max(-1.42, Math.min(1.42, xSpread));
          const bz = Math.max(0.8, Math.min(9.1, tr.bounce.z + zJitter));
          const weight = pb.wicket ? 1.85 : pb.runs >= 4 ? 1.55 : 1.0;
          return { x: bx, z: bz, weight, wicket: pb.wicket };
        });

        // Paint smooth thermal Gaussian heatmap canvas directly onto the 22-yard pitch
        const heatTex = createPitchDensityTexture(heatPts);
        const heatPlane = new THREE.Mesh(
          new THREE.PlaneGeometry(3.2, 22.4),
          new THREE.MeshBasicMaterial({ map: heatTex, transparent: true, depthWrite: false }),
        );
        heatPlane.rotation.x = -Math.PI / 2;
        heatPlane.position.y = 0.045;
        heatmapGroup.add(heatPlane);

        // Crisp flat ground-painted zone labels (spaced wide along Z — zero overlap from any angle!)
        const zoneDecals: Array<{ label: string; z: number; xOffset: number }> = [
          { label: 'SHORT', z: 1.6, xOffset: -3.2 },
          { label: 'GOOD', z: 4.1, xOffset: 3.2 },
          { label: 'FULL', z: 5.5, xOffset: -3.2 },
          { label: 'YORKER', z: 8.1, xOffset: 3.2 },
        ];
        for (const d of zoneDecals) {
          const decalTex = createGroundLabelTexture(d.label);
          const decal = new THREE.Mesh(
            new THREE.PlaneGeometry(2.9, 0.72),
            new THREE.MeshBasicMaterial({ map: decalTex, transparent: true, depthWrite: false }),
          );
          decal.rotation.x = -Math.PI / 2;
          decal.rotation.z = Math.PI; // oriented readable from Bowler view
          decal.position.set(d.xOffset, 0.05, d.z);
          heatmapGroup.add(decal);
        }

        // Sharp pinpoint markers ONLY for wickets so they stand out cleanly above the density glow
        for (const pt of heatPts) {
          if (!pt.wicket) continue;
          const pin = new THREE.Mesh(
            new THREE.CylinderGeometry(0.18, 0.18, 0.08, 14),
            new THREE.MeshBasicMaterial({ color: '#1C1E21' }),
          );
          pin.position.set(pt.x, 0.10, pt.z);
          heatmapGroup.add(pin);
          const halo = new THREE.Mesh(
            new THREE.RingGeometry(0.21, 0.31, 16),
            new THREE.MeshBasicMaterial({ color: '#F7F3EB', side: THREE.DoubleSide }),
          );
          halo.rotation.x = -Math.PI / 2;
          halo.position.set(pt.x, 0.12, pt.z);
          heatmapGroup.add(halo);
        }
      }

      // 5. Active animated delivery
      const b = s.activeBall;
      if (!b || s.lens === 'compare') {
        movingBall.visible = false;
        activeDeliveryPts = [];
        activeShotPts = [];
        activeIsWicket = false;
        activeHasShot = false;
        return;
      }

      const tr = buildDeliveryTrajectory(b);
      activeIsWicket = b.wicket;
      activeHasShot = tr.hasShot;
      ballMat.color.set(tr.colorHex);
      ballMat.emissive.set(tr.colorHex);
      ringMat.color.set(tr.colorHex);
      bounceRing.position.set(tr.bounce.x, 0.05, tr.bounce.z);

      const relApex: Vec3 = {
        x: (tr.release.x + tr.bounce.x) * 0.5,
        y: (tr.release.y + tr.bounce.y) * 0.5 + 0.35,
        z: (tr.release.z + tr.bounce.z) * 0.5,
      };
      const riseApex: Vec3 = {
        x: (tr.bounce.x + tr.contact.x) * 0.5,
        y: tr.contact.y + 0.2,
        z: (tr.bounce.z + tr.contact.z) * 0.5,
      };

      activeDeliveryPts = [];
      for (let i = 0; i <= 18; i += 1) activeDeliveryPts.push(sampleQuad(tr.release, relApex, tr.bounce, i / 18));
      for (let i = 1; i <= 18; i += 1) activeDeliveryPts.push(sampleQuad(tr.bounce, riseApex, tr.contact, i / 18));

      const dGeo = new THREE.BufferGeometry().setFromPoints(activeDeliveryPts);
      const dMat = new THREE.LineBasicMaterial({ color: '#1C1E21', transparent: true, opacity: 0.78 });
      deliveryLine = new THREE.Line(dGeo, dMat);
      deliveryLine.geometry.setDrawRange(0, 0);
      deliveryGroup.add(deliveryLine);

      activeShotPts = [];
      if (tr.hasShot) {
        for (let i = 0; i <= 36; i += 1) {
          activeShotPts.push(sampleQuad(tr.contact, tr.shotApex, tr.shotEnd, i / 36));
        }
        const sGeo = new THREE.BufferGeometry().setFromPoints(activeShotPts);
        const sMat = new THREE.LineBasicMaterial({ color: tr.colorHex, transparent: true, opacity: 0.98 });
        shotLine = new THREE.Line(sGeo, sMat);
        shotLine.geometry.setDrawRange(0, 0);
        deliveryGroup.add(shotLine);
      }

      batterBails[0].position.set(-0.09, 0.84, 10.4);
      batterBails[0].rotation.set(0, 0, Math.PI / 2);
      batterBails[1].position.set(0.09, 0.84, 10.4);
      batterBails[1].rotation.set(0, 0, Math.PI / 2);
      movingBall.visible = true;
    };

    sceneHooksRef.current = { rebuildPaths };
    rebuildPaths();

    const dom = renderer.domElement;
    dom.style.touchAction = 'none';
    dom.style.cursor = 'grab';

    const onPointerDown = (e: PointerEvent) => {
      orbitRef.current.dragging = true;
      orbitRef.current.lastX = e.clientX;
      orbitRef.current.lastY = e.clientY;
      dom.style.cursor = 'grabbing';
      dom.setPointerCapture(e.pointerId);
    };
    const onPointerMove = (e: PointerEvent) => {
      if (!orbitRef.current.dragging) return;
      const dx = e.clientX - orbitRef.current.lastX;
      const dy = e.clientY - orbitRef.current.lastY;
      orbitRef.current.lastX = e.clientX;
      orbitRef.current.lastY = e.clientY;
      orbitRef.current.targetAzim -= dx * 0.008;
      orbitRef.current.targetElev = Math.max(0.12, Math.min(1.48, orbitRef.current.targetElev + dy * 0.006));
    };
    const onPointerUp = (e: PointerEvent) => {
      orbitRef.current.dragging = false;
      dom.style.cursor = 'grab';
      try {
        dom.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      orbitRef.current.targetRadius = Math.max(18, Math.min(140, orbitRef.current.targetRadius + e.deltaY * 0.05));
    };

    dom.addEventListener('pointerdown', onPointerDown);
    dom.addEventListener('pointermove', onPointerMove);
    dom.addEventListener('pointerup', onPointerUp);
    dom.addEventListener('pointercancel', onPointerUp);
    dom.addEventListener('wheel', onWheel, { passive: false });

    const resizeObs = new ResizeObserver(() => {
      if (!container) return;
      const w = Math.max(240, container.clientWidth);
      const h = Math.max(260, container.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    });
    resizeObs.observe(container);

    let rafId = 0;
    const animate = (now: number) => {
      rafId = requestAnimationFrame(animate);
      const o = orbitRef.current;
      o.radius += (o.targetRadius - o.radius) * 0.08;
      o.elev += (o.targetElev - o.elev) * 0.08;
      o.azim += (o.targetAzim - o.azim) * 0.08;

      camera.position.set(
        o.lookAt.x + Math.sin(o.azim) * Math.cos(o.elev) * o.radius,
        o.lookAt.y + Math.sin(o.elev) * o.radius,
        o.lookAt.z + Math.cos(o.azim) * Math.cos(o.elev) * o.radius,
      );
      camera.lookAt(o.lookAt);

      const speed = Math.max(0.25, stateRef.current.playbackSpeed || 1);
      const elapsed = (now - animStartRef.current) * speed;

      if (activeDeliveryPts.length > 0) {
        const bowlT = Math.min(1, Math.max(0, elapsed / 900));
        const dCount = Math.max(1, Math.floor(bowlT * activeDeliveryPts.length));
        deliveryLine?.geometry.setDrawRange(0, dCount);

        const ringAge = (elapsed - 420) / 550;
        if (ringAge > 0 && ringAge < 1) {
          const sc = 1 + ringAge * 2.4;
          bounceRing.scale.set(sc, sc, 1);
          ringMat.opacity = (1 - ringAge) * 0.85;
        } else {
          ringMat.opacity = 0;
        }

        if (elapsed < 900) {
          movingBall.position.copy(activeDeliveryPts[Math.min(activeDeliveryPts.length - 1, dCount - 1)]);
        } else if (activeHasShot && activeShotPts.length > 0) {
          const shotT = Math.min(1, (elapsed - 900) / 1200);
          const sCount = Math.max(1, Math.floor(shotT * activeShotPts.length));
          shotLine?.geometry.setDrawRange(0, sCount);
          movingBall.position.copy(activeShotPts[Math.min(activeShotPts.length - 1, sCount - 1)]);
        } else if (activeIsWicket) {
          const wT = Math.min(1, (elapsed - 900) / 900);
          batterBails[0].position.set(
            -0.09 - wT * 1.4,
            0.84 + Math.sin(wT * Math.PI) * 1.25 - wT * 0.5,
            10.4 + wT * 2.1,
          );
          batterBails[0].rotation.x = wT * 9;
          batterBails[1].position.set(
            0.09 + wT * 1.1,
            0.84 + Math.sin(wT * Math.PI) * 1.0 - wT * 0.5,
            10.4 + wT * 1.6,
          );
          batterBails[1].rotation.z = Math.PI / 2 + wT * 8;
        }
      }

      renderer.render(scene, camera);
    };
    rafId = requestAnimationFrame(animate);

    return () => {
      cancelAnimationFrame(rafId);
      resizeObs.disconnect();
      dom.removeEventListener('pointerdown', onPointerDown);
      dom.removeEventListener('pointermove', onPointerMove);
      dom.removeEventListener('pointerup', onPointerUp);
      dom.removeEventListener('pointercancel', onPointerUp);
      dom.removeEventListener('wheel', onWheel);
      clearGroup(bgGroup);
      clearGroup(zoneGroup);
      clearGroup(heatmapGroup);
      clearGroup(deliveryGroup);
      onCanvasReady?.(null);
      turfGeo.dispose();
      turfMat.dispose();
      turfTex.dispose();
      boardGeo.dispose();
      boardMat.dispose();
      boardTex.dispose();
      ropeGeo.dispose();
      ropeMat.dispose();
      innerGeo.dispose();
      innerMat.dispose();
      standGeo.dispose();
      standMat.dispose();
      pitchGeo.dispose();
      pitchMat.dispose();
      creaseGeo.dispose();
      creaseMat.dispose();
      stumpGeo.dispose();
      stumpMat.dispose();
      bailGeo.dispose();
      bailMat.dispose();
      ballGeo.dispose();
      ballMat.dispose();
      ringGeo.dispose();
      ringMat.dispose();
      spokeMat.dispose();
      renderer.dispose();
      sceneHooksRef.current = null;
    };
  }, [onWebGLUnavailable, onCanvasReady]);

  if (webglError) {
    return (
      <div className={`w-full rounded-xl bg-parchment border border-sandstone flex items-center justify-center p-6 text-center ${className || 'h-[420px]'}`}>
        <div className="space-y-1.5">
          <p className="text-sm font-bold text-charcoal">3D WebGL unavailable on this device</p>
          <p className="text-xs text-taupe">Switch back to 2D Map to inspect shot rays, zones & player filters.</p>
        </div>
      </div>
    );
  }

  return <div ref={mountRef} className={`w-full overflow-hidden ${className || 'h-[420px] rounded-xl border border-sandstone/80'}`} />;
};

export default WagonWheel3D;
