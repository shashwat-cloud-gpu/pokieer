import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import {
  getSlotForVisualSeat,
  getTablePreset,
  type CameraMode,
} from './tableLayout';
import type { TableVisualDirector } from './TableVisualDirector';

export interface ProjectedSeatScreenPos {
  seatIndex: number;
  xPct: number;
  yPct: number;
  isViewer: boolean;
}

interface CameraRig3DProps {
  cameraMode: CameraMode;
  seatKeys: Array<{ seatIndex: number; visualIdx: number; isViewer: boolean }>;
  director: TableVisualDirector;
  onProjectedSeats: (positions: ProjectedSeatScreenPos[]) => void;
}

export function CameraRig3D({
  cameraMode,
  seatKeys,
  director,
  onProjectedSeats,
}: CameraRig3DProps) {
  const { camera, size } = useThree();
  const initialPreset = getTablePreset(seatKeys.length).cameras[cameraMode];
  const mouseOffset = useRef({ x: 0, y: 0 });
  const currentPos = useRef(new THREE.Vector3(...initialPreset.position));
  const currentTarget = useRef(new THREE.Vector3(...initialPreset.target));
  const lastProjectedRef = useRef<string>('');
  const prefersReducedMotion = useRef(false);

  const desiredPos = useMemo(() => new THREE.Vector3(), []);
  const desiredTarget = useMemo(() => new THREE.Vector3(), []);
  const projVec = useMemo(() => new THREE.Vector3(), []);

  useEffect(() => {
    if (typeof window !== 'undefined' && window.matchMedia) {
      prefersReducedMotion.current = window.matchMedia(
        '(prefers-reduced-motion: reduce)'
      ).matches;
    }

    const handlePointerMove = (e: PointerEvent) => {
      if (prefersReducedMotion.current) return;
      const nx = (e.clientX / Math.max(1, window.innerWidth)) * 2 - 1;
      const ny = (e.clientY / Math.max(1, window.innerHeight)) * 2 - 1;
      mouseOffset.current.x = THREE.MathUtils.clamp(nx, -1, 1);
      mouseOffset.current.y = THREE.MathUtils.clamp(ny, -1, 1);
    };

    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    return () => window.removeEventListener('pointermove', handlePointerMove);
  }, []);

  useFrame((_, delta) => {
    const tablePreset = getTablePreset(seatKeys.length);
    const camPreset = tablePreset.cameras[cameraMode];
    const aspect = size.width / Math.max(1, size.height);
    const narrowScale = aspect < 1.55 ? Math.min(1.34, 1.55 / Math.max(0.75, aspect)) : 1;

    desiredPos.set(
      camPreset.position[0],
      camPreset.position[1] * (1 + (narrowScale - 1) * 0.45),
      camPreset.position[2] * narrowScale
    );
    desiredTarget.set(...camPreset.target);

    // Subtle damped mouse head-turn parallax (max ~2 deg) in First-Person POV
    if (cameraMode === 'pov' && !prefersReducedMotion.current) {
      desiredPos.x += mouseOffset.current.x * 0.13;
      desiredPos.y += -mouseOffset.current.y * 0.055;
      desiredTarget.x += mouseOffset.current.x * 0.18;
      desiredTarget.y += -mouseOffset.current.y * 0.075;
    }

    // Smooth camera focus pulse on dramatic events (All-In / Showdown)
    const now = performance.now();
    const snapshot = director.getSnapshot(now);
    if (snapshot.cameraPulse && !prefersReducedMotion.current) {
      const pt =
        (now - snapshot.cameraPulse.startTime) /
        Math.max(1, snapshot.cameraPulse.durationMs);
      if (pt >= 0 && pt <= 1) {
        const envelope = Math.sin(pt * Math.PI);
        const zoomPush = snapshot.cameraPulse.type === 'showdown' ? 0.2 : 0.14;
        desiredPos.z -= envelope * zoomPush;
        desiredPos.y -= envelope * zoomPush * 0.4;
      }
    }

    const alpha = 1 - Math.exp(-6.5 * Math.min(delta, 0.05));
    currentPos.current.lerp(desiredPos, alpha);
    currentTarget.current.lerp(desiredTarget, alpha);

    camera.position.copy(currentPos.current);
    camera.lookAt(currentTarget.current);

    if (camera instanceof THREE.PerspectiveCamera) {
      const targetFov = aspect < 1.35 ? camPreset.fov + 4 : camPreset.fov;
      if (Math.abs(camera.fov - targetFov) > 0.05) {
        camera.fov = THREE.MathUtils.lerp(camera.fov, targetFov, alpha);
        camera.updateProjectionMatrix();
      }
    }

    // Project seat HUD anchors into pixel space with edge clamping and anti-overlap spacing
    const w = Math.max(320, size.width);
    const h = Math.max(240, size.height);
    const isFullRing = seatKeys.length >= 7;
    const pillW = isFullRing ? 128 : 146;
    const pillH = isFullRing ? 52 : 58;
    const minMarginX = pillW * 0.5 + 10;
    const minMarginTop = 68;
    const maxY = h * 0.72;

    const rawPixels = seatKeys.map((item) => {
      const slot = getSlotForVisualSeat(item.visualIdx, seatKeys.length);
      projVec.set(slot.hudAnchor[0], slot.hudAnchor[1], slot.hudAnchor[2]);
      projVec.project(camera);

      const px = (projVec.x * 0.5 + 0.5) * w;
      const py = (-projVec.y * 0.5 + 0.5) * h;

      return {
        seatIndex: item.seatIndex,
        isViewer: item.isViewer,
        px: item.isViewer
          ? THREE.MathUtils.clamp(px, w * 0.11, w * 0.22)
          : THREE.MathUtils.clamp(px, minMarginX, w - minMarginX),
        py: item.isViewer
          ? THREE.MathUtils.clamp(py, h * 0.67, h * 0.77)
          : THREE.MathUtils.clamp(py, minMarginTop, maxY),
      };
    });

    // Pairwise 2D separation guard so floating opponent nameplates never overlap at 9 players
    const oppIndices = rawPixels
      .map((p, idx) => (!p.isViewer ? idx : -1))
      .filter((idx) => idx >= 0);

    for (let pass = 0; pass < 4; pass++) {
      for (let a = 0; a < oppIndices.length; a++) {
        for (let b = a + 1; b < oppIndices.length; b++) {
          const pA = rawPixels[oppIndices[a]];
          const pB = rawPixels[oppIndices[b]];
          const dx = pB.px - pA.px;
          const dy = pB.py - pA.py;
          const reqX = pillW + 8;
          const reqY = pillH + 6;
          if (Math.abs(dx) < reqX && Math.abs(dy) < reqY) {
            const overlapX = reqX - Math.abs(dx);
            const overlapY = reqY - Math.abs(dy);
            if (overlapX / reqX < overlapY / reqY) {
              const dir = dx === 0 ? (a < b ? 1 : -1) : Math.sign(dx);
              const shift = overlapX * 0.52;
              pA.px -= dir * shift;
              pB.px += dir * shift;
            } else {
              const dir = dy === 0 ? -1 : Math.sign(dy);
              const shift = overlapY * 0.52;
              pA.py -= dir * shift;
              pB.py += dir * shift;
            }
            pA.px = THREE.MathUtils.clamp(pA.px, minMarginX, w - minMarginX);
            pB.px = THREE.MathUtils.clamp(pB.px, minMarginX, w - minMarginX);
            pA.py = THREE.MathUtils.clamp(pA.py, minMarginTop, maxY);
            pB.py = THREE.MathUtils.clamp(pB.py, minMarginTop, maxY);
          }
        }
      }
    }

    const projected: ProjectedSeatScreenPos[] = [];
    let signature = `${seatKeys.length}:`;
    for (const item of rawPixels) {
      const rx = Math.round(((item.px / w) * 100) * 10) / 10;
      const ry = Math.round(((item.py / h) * 100) * 10) / 10;
      projected.push({
        seatIndex: item.seatIndex,
        xPct: rx,
        yPct: ry,
        isViewer: item.isViewer,
      });
      signature += `${item.seatIndex}:${item.isViewer ? 1 : 0}:${rx},${ry}|`;
    }

    if (signature !== lastProjectedRef.current) {
      lastProjectedRef.current = signature;
      onProjectedSeats(projected);
    }
  });

  return null;
}
