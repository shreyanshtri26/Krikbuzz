import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import type { BallEvent } from '../types';
import { buildDeliveryTrajectory, type Vec3 } from '../utils/trajectory';

export type CameraPreset = 'side' | 'bowler' | 'overhead';
export type RunFilter = 'all' | 6 | 4 | 3 | 2 | 1;

interface WagonWheel3DProps {
  activeBall: BallEvent | null;
  allBalls: BallEvent[];
  cameraPreset: CameraPreset;
  runFilter?: RunFilter;
  showCumulative?: boolean;
  replayNonce: number;
  className?: string;
  onWebGLUnavailable?: () => void;
}

const CAMERA_PRESETS: Record<CameraPreset, { radius: number; elev: number; azim: number; lookAt: [number, number, number] }> = {
  side: { radius: 60, elev: 0.44, azim: 1.05, lookAt: [0, 1.5, 0] },
  bowler: { radius: 36, elev: 0.30, azim: Math.PI, lookAt: [0, 1.2, 4] },
  overhead: { radius: 98, elev: 1.48, azim: 0.01, lookAt: [0, 0, 0] },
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
    // Subtle sunlit warmth toward center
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
  tex.repeat.set(6, 1);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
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
  cameraPreset,
  runFilter = 'all',
  showCumulative = true,
  replayNonce,
  className = '',
  onWebGLUnavailable,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [webglError, setWebglError] = useState(false);

  // Orbit camera state stored in refs for 60fps pointer drags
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

  // Dynamic trajectory references updated whenever activeBall or replayNonce changes
  const activeBallRef = useRef<BallEvent | null>(activeBall);
  const allBallsRef = useRef<BallEvent[]>(allBalls);
  const runFilterRef = useRef<RunFilter>(runFilter);
  const showCumulativeRef = useRef<boolean>(showCumulative);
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
    activeBallRef.current = activeBall;
    allBallsRef.current = allBalls;
    runFilterRef.current = runFilter;
    showCumulativeRef.current = showCumulative;
    animStartRef.current = performance.now();
    sceneHooksRef.current?.rebuildPaths();
  }, [activeBall, allBalls, runFilter, showCumulative, replayNonce]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'default' });
    } catch {
      setWebglError(true);
      onWebGLUnavailable?.();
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

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#F7F3EB');
    scene.fog = new THREE.Fog('#F7F3EB', 58, 128);

    const camera = new THREE.PerspectiveCamera(42, width / height, 0.5, 220);

    // Daylight stadium lighting tuned to golden hour Parchment & Terracotta
    const hemi = new THREE.HemisphereLight('#F7F3EB', '#2E6F40', 1.25);
    scene.add(hemi);
    const sun = new THREE.DirectionalLight('#FFEAD2', 1.45);
    sun.position.set(28, 42, 18);
    sun.castShadow = true;
    sun.shadow.mapSize.width = 1024;
    sun.shadow.mapSize.height = 1024;
    sun.shadow.camera.near = 5;
    sun.shadow.camera.far = 120;
    const d = 42;
    sun.shadow.camera.left = -d;
    sun.shadow.camera.right = d;
    sun.shadow.camera.top = d;
    sun.shadow.camera.bottom = -d;
    scene.add(sun);

    // Mowed outfield oval
    const turfTex = createMowedTurfTexture();
    const turfGeo = new THREE.CircleGeometry(37, 72);
    const turfMat = new THREE.MeshStandardMaterial({ map: turfTex, roughness: 0.92, metalness: 0.02 });
    const turf = new THREE.Mesh(turfGeo, turfMat);
    turf.rotation.x = -Math.PI / 2;
    turf.receiveShadow = true;
    scene.add(turf);

    // Boundary rope ring
    const ropeGeo = new THREE.TorusGeometry(35.8, 0.18, 10, 88);
    const ropeMat = new THREE.MeshBasicMaterial({ color: '#F7F3EB' });
    const rope = new THREE.Mesh(ropeGeo, ropeMat);
    rope.rotation.x = Math.PI / 2;
    rope.position.y = 0.12;
    scene.add(rope);

    // 30-yard inner circle
    const innerGeo = new THREE.RingGeometry(17.9, 18.12, 64);
    const innerMat = new THREE.MeshBasicMaterial({ color: '#F7F3EB', opacity: 0.55, transparent: true, side: THREE.DoubleSide });
    const innerCircle = new THREE.Mesh(innerGeo, innerMat);
    innerCircle.rotation.x = -Math.PI / 2;
    innerCircle.position.y = 0.03;
    scene.add(innerCircle);

    // Perimeter advertising boards (KRIKBUZZ LIVE)
    const boardTex = createBoardTexture();
    const boardGeo = new THREE.CylinderGeometry(37.4, 37.4, 1.35, 72, 1, true);
    const boardMat = new THREE.MeshBasicMaterial({ map: boardTex, side: THREE.BackSide });
    const boards = new THREE.Mesh(boardGeo, boardMat);
    boards.position.y = 0.68;
    scene.add(boards);

    // Subtle stadium stand bowl
    const standGeo = new THREE.CylinderGeometry(49, 38.2, 6.5, 48, 1, true);
    const standMat = new THREE.MeshStandardMaterial({
      color: '#D6CBB9',
      roughness: 0.95,
      side: THREE.BackSide,
    });
    const stand = new THREE.Mesh(standGeo, standMat);
    stand.position.y = 3.2;
    scene.add(stand);

    // 22-yard Warm Sand pitch strip
    const pitchGeo = new THREE.PlaneGeometry(3.2, 22.4);
    const pitchMat = new THREE.MeshStandardMaterial({ color: '#EBE3D5', roughness: 0.88 });
    const pitch = new THREE.Mesh(pitchGeo, pitchMat);
    pitch.rotation.x = -Math.PI / 2;
    pitch.position.y = 0.02;
    pitch.receiveShadow = true;
    scene.add(pitch);

    // Popping crease lines at both ends
    const creaseMat = new THREE.MeshBasicMaterial({ color: '#F7F3EB' });
    const creaseGeo = new THREE.PlaneGeometry(3.1, 0.09);
    for (const cz of [-9.4, 9.4]) {
      const crease = new THREE.Mesh(creaseGeo, creaseMat);
      crease.rotation.x = -Math.PI / 2;
      crease.position.set(0, 0.035, cz);
      scene.add(crease);
    }

    // Stumps & animated bails (batter end Z = +10.4, bowler end Z = -10.4)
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

    // Faint background wagon-wheel rays for other scoring shots
    const bgGroup = new THREE.Group();
    scene.add(bgGroup);

    // Active animated delivery line + shot line + moving ball + bounce ring
    const deliveryGroup = new THREE.Group();
    scene.add(deliveryGroup);

    const ballGeo = new THREE.SphereGeometry(0.28, 16, 16);
    const ballMat = new THREE.MeshStandardMaterial({ color: '#E05A2B', emissive: '#C2481D', emissiveIntensity: 0.4, roughness: 0.3 });
    const movingBall = new THREE.Mesh(ballGeo, ballMat);
    movingBall.castShadow = true;
    scene.add(movingBall);

    const ringGeo = new THREE.RingGeometry(0.32, 0.48, 24);
    const ringMat = new THREE.MeshBasicMaterial({ color: '#E05A2B', transparent: true, opacity: 0.0, side: THREE.DoubleSide });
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
          if (Array.isArray(child.material)) child.material.forEach((m) => m.dispose());
          else child.material.dispose();
        }
      }
    };

    const rebuildPaths = () => {
      clearGroup(bgGroup);
      clearGroup(deliveryGroup);
      deliveryLine = null;
      shotLine = null;

      // Render crisp cumulative 6 / 4 / 3 / 2 / 1 lines + landing markers inside 3D
      if (showCumulativeRef.current) {
        const filterVal = runFilterRef.current;
        const hist = allBallsRef.current
          .filter((b) => {
            if (b.runs <= 0 || !b.shotZone || b.shotZone === 'wide') return false;
            if (b.seq === activeBallRef.current?.seq) return false;
            if (filterVal !== 'all') return b.runs === filterVal;
            return true;
          })
          .slice(-90);

        for (const hb of hist) {
          const tr = buildDeliveryTrajectory(hb);
          const pts: THREE.Vector3[] = [];
          for (let i = 0; i <= 22; i += 1) {
            pts.push(sampleQuad(tr.contact, tr.shotApex, tr.shotEnd, i / 22));
          }
          const geo = new THREE.BufferGeometry().setFromPoints(pts);
          const opacity =
            hb.runs >= 6 ? 0.82 : hb.runs === 4 ? 0.68 : hb.runs === 3 ? 0.62 : hb.runs === 2 ? 0.50 : 0.36;
          const mat = new THREE.LineBasicMaterial({
            color: tr.colorHex,
            transparent: true,
            opacity: filterVal !== 'all' ? Math.min(0.95, opacity + 0.18) : opacity,
          });
          bgGroup.add(new THREE.Line(geo, mat));

          // Bright landing dot for 4s & 6s (and filtered run types)
          if (hb.runs >= 4 || filterVal !== 'all') {
            const dotRadius = hb.runs >= 6 ? 0.52 : hb.runs === 4 ? 0.40 : 0.28;
            const dotGeo = new THREE.SphereGeometry(dotRadius, 10, 10);
            const dotMat = new THREE.MeshBasicMaterial({
              color: tr.colorHex,
              transparent: true,
              opacity: hb.runs >= 6 ? 0.92 : 0.78,
            });
            const dot = new THREE.Mesh(dotGeo, dotMat);
            dot.position.set(tr.shotEnd.x, Math.max(0.18, tr.shotEnd.y), tr.shotEnd.z);
            bgGroup.add(dot);
          }
        }
      }

      const b = activeBallRef.current;
      if (!b) {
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

      // Delivery arc: release -> bounce (0..18) + bounce -> contact (19..36)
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
      const dMat = new THREE.LineBasicMaterial({ color: '#1C1E21', transparent: true, opacity: 0.75 });
      deliveryLine = new THREE.Line(dGeo, dMat);
      deliveryLine.geometry.setDrawRange(0, 0);
      deliveryGroup.add(deliveryLine);

      activeShotPts = [];
      if (tr.hasShot) {
        for (let i = 0; i <= 36; i += 1) {
          activeShotPts.push(sampleQuad(tr.contact, tr.shotApex, tr.shotEnd, i / 36));
        }
        const sGeo = new THREE.BufferGeometry().setFromPoints(activeShotPts);
        const sMat = new THREE.LineBasicMaterial({ color: tr.colorHex, transparent: true, opacity: 0.95 });
        shotLine = new THREE.Line(sGeo, sMat);
        shotLine.geometry.setDrawRange(0, 0);
        deliveryGroup.add(shotLine);
      }

      // Reset batter bails before replay
      batterBails[0].position.set(-0.09, 0.84, 10.4);
      batterBails[0].rotation.set(0, 0, Math.PI / 2);
      batterBails[1].position.set(0.09, 0.84, 10.4);
      batterBails[1].rotation.set(0, 0, Math.PI / 2);
      movingBall.visible = true;
    };

    sceneHooksRef.current = { rebuildPaths };
    rebuildPaths();

    // Drag-to-orbit pointer events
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
      orbitRef.current.targetElev = Math.max(0.12, Math.min(1.45, orbitRef.current.targetElev + dy * 0.006));
    };
    const onPointerUp = (e: PointerEvent) => {
      orbitRef.current.dragging = false;
      dom.style.cursor = 'grab';
      try {
        dom.releasePointerCapture(e.pointerId);
      } catch {
        // ignore if already released
      }
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      orbitRef.current.targetRadius = Math.max(18, Math.min(130, orbitRef.current.targetRadius + e.deltaY * 0.05));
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

      // Smoothly damp camera orbit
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

      // Animate active delivery (0..900ms bowl, 900..2100ms shot or flying bails)
      const elapsed = now - animStartRef.current;
      if (activeDeliveryPts.length > 0) {
        const bowlT = Math.min(1, Math.max(0, elapsed / 900));
        const dCount = Math.max(1, Math.floor(bowlT * activeDeliveryPts.length));
        deliveryLine?.geometry.setDrawRange(0, dCount);

        // Bounce ripple pulse near 450ms
        const ringAge = (elapsed - 420) / 550;
        if (ringAge > 0 && ringAge < 1) {
          const s = 1 + ringAge * 2.4;
          bounceRing.scale.set(s, s, 1);
          ringMat.opacity = (1 - ringAge) * 0.85;
        } else {
          ringMat.opacity = 0;
        }

        if (elapsed < 900) {
          const pt = activeDeliveryPts[Math.min(activeDeliveryPts.length - 1, dCount - 1)];
          movingBall.position.copy(pt);
        } else if (activeHasShot && activeShotPts.length > 0) {
          const shotT = Math.min(1, (elapsed - 900) / 1200);
          const sCount = Math.max(1, Math.floor(shotT * activeShotPts.length));
          shotLine?.geometry.setDrawRange(0, sCount);
          const pt = activeShotPts[Math.min(activeShotPts.length - 1, sCount - 1)];
          movingBall.position.copy(pt);
        } else if (activeIsWicket) {
          const wT = Math.min(1, (elapsed - 900) / 900);
          batterBails[0].position.set(-0.09 - wT * 1.4, 0.84 + Math.sin(wT * Math.PI) * 1.25 - wT * 0.5, 10.4 + wT * 2.1);
          batterBails[0].rotation.x = wT * 9;
          batterBails[1].position.set(0.09 + wT * 1.1, 0.84 + Math.sin(wT * Math.PI) * 1.0 - wT * 0.5, 10.4 + wT * 1.6);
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
      clearGroup(deliveryGroup);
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
      renderer.dispose();
      sceneHooksRef.current = null;
    };
  }, [onWebGLUnavailable]);

  if (webglError) {
    return (
      <div className={`w-full rounded-xl bg-parchment border border-sandstone flex items-center justify-center p-6 text-center ${className || 'h-[420px]'}`}>
        <div className="space-y-1.5">
          <p className="text-sm font-bold text-charcoal">3D WebGL unavailable on this device</p>
          <p className="text-xs text-taupe">Switch back to 2D Map to inspect shot rays and zones.</p>
        </div>
      </div>
    );
  }

  return <div ref={mountRef} className={`w-full overflow-hidden ${className || 'h-[420px] rounded-xl border border-sandstone/80'}`} />;
};

export default WagonWheel3D;
