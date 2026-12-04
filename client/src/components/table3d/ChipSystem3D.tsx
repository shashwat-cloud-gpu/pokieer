import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { PublicGameState } from '@pokieer/shared';
import {
  CHIP_DENOMS,
  decomposeChips,
  layoutChipColumns,
  type ChipDenom,
} from './chipUtils';
import { getChipShadowTexture, getChipTextures } from './proceduralTextures';
import {
  FELT_TOP_Y,
  getChipGroundY,
  getPotClusterPos,
  getSlotForVisualSeat,
  getTablePreset,
  orderSeatsForViewer,
  TABLE_DIMS,
} from './tableLayout';
import type { TableVisualDirector } from './TableVisualDirector';

const MAX_INSTANCES_PER_DENOM = 320;
const MAX_SHADOW_INSTANCES = 140;
const CHIP_SHADOW_Y = FELT_TOP_Y + 0.0006;

interface ChipSystem3DProps {
  game: PublicGameState;
  viewerPlayerId: string | null;
  director: TableVisualDirector;
}

function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3);
}

export function ChipSystem3D({
  game,
  viewerPlayerId,
  director,
}: ChipSystem3DProps) {
  const meshRefs = useRef<Record<ChipDenom, THREE.InstancedMesh | null>>({
    1000: null,
    500: null,
    100: null,
    25: null,
    5: null,
    1: null,
  });
  const shadowMeshRef = useRef<THREE.InstancedMesh | null>(null);

  const dummy = useMemo(() => new THREE.Object3D(), []);
  const shadowDummy = useMemo(() => new THREE.Object3D(), []);

  const chipGeometry = useMemo(
    () =>
      new THREE.CylinderGeometry(
        TABLE_DIMS.chipRadius,
        TABLE_DIMS.chipRadius,
        TABLE_DIMS.chipHeight,
        24
      ),
    []
  );

  const shadowGeometry = useMemo(
    () =>
      new THREE.PlaneGeometry(
        TABLE_DIMS.chipRadius * 2.48,
        TABLE_DIMS.chipRadius * 2.48
      ),
    []
  );

  const shadowMaterial = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        map: getChipShadowTexture(),
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
      }),
    []
  );

  const materialsByDenom = useMemo(() => {
    const record = {} as Record<ChipDenom, THREE.MeshStandardMaterial[]>;
    for (const denom of CHIP_DENOMS) {
      const { top, side } = getChipTextures(denom);
      const sideMat = new THREE.MeshStandardMaterial({
        map: side,
        roughness: 0.52,
        metalness: 0.12,
      });
      const capMat = new THREE.MeshStandardMaterial({
        map: top,
        roughness: 0.44,
        metalness: 0.16,
      });
      record[denom] = [sideMat, capMat, capMat];
    }
    return record;
  }, []);

  const orderedSeats = useMemo(
    () => orderSeatsForViewer(game.seats, viewerPlayerId),
    [game.seats, viewerPlayerId]
  );

  const preset = useMemo(
    () => getTablePreset(orderedSeats.length),
    [orderedSeats.length]
  );

  useFrame(() => {
    const now = performance.now();
    const counts: Record<ChipDenom, number> = {
      1000: 0,
      500: 0,
      100: 0,
      25: 0,
      5: 0,
      1: 0,
    };
    let shadowCount = 0;

    const pushShadow = (x: number, z: number, scale: number) => {
      const mesh = shadowMeshRef.current;
      if (!mesh || shadowCount >= MAX_SHADOW_INSTANCES) return;
      shadowDummy.position.set(x, CHIP_SHADOW_Y, z);
      shadowDummy.rotation.set(-Math.PI / 2, 0, 0);
      shadowDummy.scale.setScalar(scale);
      shadowDummy.updateMatrix();
      mesh.setMatrixAt(shadowCount, shadowDummy.matrix);
      shadowCount += 1;
    };

    const pushChip = (
      denom: ChipDenom,
      x: number,
      y: number,
      z: number,
      rotY: number,
      rotX = 0,
      rotZ = 0,
      scale = 1
    ) => {
      const mesh = meshRefs.current[denom];
      if (!mesh) return;
      const idx = counts[denom];
      if (idx >= MAX_INSTANCES_PER_DENOM) return;

      dummy.position.set(x, y, z);
      dummy.rotation.set(rotX, rotY, rotZ);
      dummy.scale.setScalar(scale);
      dummy.updateMatrix();
      mesh.setMatrixAt(idx, dummy.matrix);
      counts[denom] = idx + 1;
    };

    // 1. Seat stacks & active street bets
    orderedSeats.forEach((seat, visualIdx) => {
      const isHero = visualIdx === 0 && seat.playerId === viewerPlayerId;
      const slot = getSlotForVisualSeat(visualIdx, orderedSeats.length);
      const stackScale = isHero ? 1.18 : preset.oppChipScale;

      if (seat.chips > 0) {
        const stackDenoms = decomposeChips(
          seat.chips,
          isHero ? 28 : 15,
          !isHero
        );
        const layout = layoutChipColumns(
          stackDenoms,
          isHero ? 8 : 6,
          TABLE_DIMS.chipRadius * stackScale,
          seat.seatIndex + 1,
          isHero ? 'row' : 'triangle'
        );
        const cos = Math.cos(slot.facingY);
        const sin = Math.sin(slot.facingY);
        for (const item of layout) {
          const wx = slot.stackPos[0] + item.x * cos + item.z * sin;
          const wz = slot.stackPos[2] - item.x * sin + item.z * cos;
          const wy = getChipGroundY(item.row, stackScale);
          if (item.row === 0) {
            pushShadow(wx, wz, stackScale);
          }
          pushChip(
            item.denom,
            wx,
            wy,
            wz,
            item.rotY + slot.facingY,
            0,
            0,
            stackScale
          );
        }
      }

      if (seat.currentStreetBet > 0) {
        const betScale = isHero ? 1.0 : preset.betChipScale;
        const betDenoms = decomposeChips(seat.currentStreetBet, 12, true);
        const layout = layoutChipColumns(
          betDenoms,
          5,
          TABLE_DIMS.chipRadius * betScale,
          seat.seatIndex + 7,
          'triangle'
        );
        const cos = Math.cos(slot.facingY);
        const sin = Math.sin(slot.facingY);
        for (const item of layout) {
          const wx = slot.betPos[0] + item.x * cos + item.z * sin;
          const wz = slot.betPos[2] - item.x * sin + item.z * cos;
          const wy = getChipGroundY(item.row, betScale);
          if (item.row === 0) {
            pushShadow(wx, wz, betScale);
          }
          pushChip(
            item.denom,
            wx,
            wy,
            wz,
            item.rotY + slot.facingY,
            0,
            0,
            betScale
          );
        }
      }
    });

    // 2. Center Pot clusters (positioned cleanly behind board cards on top of FELT_TOP_Y)
    const liveStreetBets = orderedSeats.reduce(
      (sum, s) => sum + s.currentStreetBet,
      0
    );
    const centerPotAmount = Math.max(0, game.totalPot - liveStreetBets);
    if (centerPotAmount > 0) {
      const potValues =
        game.pots.length > 1 && liveStreetBets === 0
          ? game.pots.map((p) => p.amount)
          : [centerPotAmount];

      potValues.forEach((amount, potIdx) => {
        if (amount <= 0) return;
        const clusterPos = getPotClusterPos(potIdx, potValues.length, orderedSeats.length);
        const potScale = preset.potChipScale;
        const potDenoms = decomposeChips(amount, 21, true);
        const layout = layoutChipColumns(
          potDenoms,
          7,
          TABLE_DIMS.chipRadius * potScale,
          potIdx + 19,
          'triangle'
        );
        for (const item of layout) {
          const wx = clusterPos[0] + item.x;
          const wz = clusterPos[2] + item.z;
          const wy = getChipGroundY(item.row, potScale);
          if (item.row === 0) {
            pushShadow(wx, wz, potScale);
          }
          pushChip(item.denom, wx, wy, wz, item.rotY, 0, 0, potScale);
        }
      });
    }

    // 3. Flying Chip Arcs with exact parabolic hop & strict >= FELT_TOP_Y clearance
    const snapshot = director.getSnapshot(now);
    const flyScale = preset.betChipScale;
    for (const flight of snapshot.flights) {
      if (now < flight.startTime) continue;
      const rawT = (now - flight.startTime) / Math.max(1, flight.durationMs);
      if (rawT < 0 || rawT > 1) continue;

      const t = easeOutCubic(rawT);
      const cx = THREE.MathUtils.lerp(flight.from[0], flight.to[0], t);
      const cz = THREE.MathUtils.lerp(flight.from[2], flight.to[2], t);
      const baseStartY = Math.max(flight.from[1], FELT_TOP_Y);
      const baseEndY = Math.max(flight.to[1], FELT_TOP_Y);
      const arcY = flight.arcHeight * 4 * rawT * (1 - rawT);
      const flyY = THREE.MathUtils.lerp(baseStartY, baseEndY, t) + arcY;

      const layout = layoutChipColumns(
        flight.chips,
        flight.isStackPush ? 6 : 5,
        TABLE_DIMS.chipRadius * flyScale,
        31,
        'triangle'
      );
      for (let i = 0; i < layout.length; i++) {
        const item = layout[i];
        const spin = flight.isStackPush ? rawT * 0.4 : rawT * Math.PI * 1.4;
        const tilt = flight.isStackPush ? 0 : Math.sin(rawT * Math.PI) * 0.22;
        const minClearanceY =
          FELT_TOP_Y +
          TABLE_DIMS.chipHeight * flyScale * 0.5 +
          0.002 +
          TABLE_DIMS.chipRadius * flyScale * Math.sin(Math.abs(tilt));
        const stackedY =
          flyY +
          (item.row + 0.5) * (TABLE_DIMS.chipHeight * flyScale) +
          0.002 +
          (flight.isStackPush ? 0 : i * 0.006);

        pushChip(
          item.denom,
          cx + item.x,
          Math.max(stackedY, minClearanceY),
          cz + item.z,
          item.rotY + spin,
          tilt,
          0,
          flyScale
        );
      }
    }

    if (shadowMeshRef.current) {
      shadowMeshRef.current.count = shadowCount;
      shadowMeshRef.current.instanceMatrix.needsUpdate = true;
    }

    for (const denom of CHIP_DENOMS) {
      const mesh = meshRefs.current[denom];
      if (!mesh) continue;
      mesh.count = counts[denom];
      mesh.instanceMatrix.needsUpdate = true;
    }
  });

  return (
    <group>
      <instancedMesh
        ref={shadowMeshRef}
        args={[shadowGeometry, shadowMaterial, MAX_SHADOW_INSTANCES]}
        frustumCulled={false}
      />
      {CHIP_DENOMS.map((denom) => (
        <instancedMesh
          key={denom}
          ref={(el) => {
            meshRefs.current[denom] = el;
          }}
          args={[chipGeometry, materialsByDenom[denom], MAX_INSTANCES_PER_DENOM]}
          castShadow
          receiveShadow
          frustumCulled={false}
        />
      ))}
    </group>
  );
}
