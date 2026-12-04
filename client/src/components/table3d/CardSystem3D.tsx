import { useMemo, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { Card, PublicGameState } from '@pokieer/shared';
import { isCardInList } from '../../utils/cards';
import { getCardBackTexture, getCardFrontTexture, getCardShadowTexture } from './proceduralTextures';
import {
  getCardRestY,
  getCommunityCardPos,
  getSlotForVisualSeat,
  getTablePreset,
  HERO_PEEK_CONFIG,
  orderSeatsForViewer,
  TABLE_DIMS,
  type CameraMode,
  type FeltTheme,
} from './tableLayout';
import type { TableVisualDirector } from './TableVisualDirector';

interface CardSystem3DProps {
  game: PublicGameState;
  viewerPlayerId: string | null;
  fourColorDeck: boolean;
  feltTheme: FeltTheme;
  cameraMode: CameraMode;
  highlightedCards: Card[];
  isHeroTurn: boolean;
  director: TableVisualDirector;
}

/**
 * Creates a rounded-corner playing card geometry centered at (0,0,0) with:
 *   Group 0 = Front (+Y face) with upright [0..1] planar UVs
 *   Group 1 = Back  (-Y face) with upright [0..1] planar UVs when flipped rotZ = PI
 *   Group 2 = Paper edge perimeter
 */
function createRoundedCardGeometry(
  w: number,
  thickness: number,
  h: number,
  radius = 0.026
): THREE.BufferGeometry {
  const hw = w / 2;
  const hh = h / 2;
  const r = Math.min(radius, hw * 0.4, hh * 0.4);

  const shape = new THREE.Shape();
  shape.moveTo(-hw + r, -hh);
  shape.lineTo(hw - r, -hh);
  shape.quadraticCurveTo(hw, -hh, hw, -hh + r);
  shape.lineTo(hw, hh - r);
  shape.quadraticCurveTo(hw, hh, hw - r, hh);
  shape.lineTo(-hw + r, hh);
  shape.quadraticCurveTo(-hw, hh, -hw, hh - r);
  shape.lineTo(-hw, -hh + r);
  shape.quadraticCurveTo(-hw, -hh, -hw + r, -hh);

  const extruded = new THREE.ExtrudeGeometry(shape, {
    depth: thickness,
    bevelEnabled: false,
    curveSegments: 6,
  });
  extruded.translate(0, 0, -thickness / 2);
  extruded.rotateX(-Math.PI / 2);

  const geo = extruded.index ? extruded.toNonIndexed() : extruded;
  geo.computeVertexNormals();

  const pos = geo.getAttribute('position');
  const norm = geo.getAttribute('normal');
  const uv = geo.getAttribute('uv');

  const triCount = Math.floor(pos.count / 3);
  const triMats: number[] = new Array(triCount);

  for (let t = 0; t < triCount; t++) {
    const i0 = t * 3;
    const ny = norm.getY(i0);
    let matIdx = 2;
    if (ny > 0.7) matIdx = 0;
    else if (ny < -0.7) matIdx = 1;
    triMats[t] = matIdx;

    for (let k = 0; k < 3; k++) {
      const vi = i0 + k;
      const vx = pos.getX(vi);
      const vz = pos.getZ(vi);
      if (matIdx === 0) {
        uv.setXY(vi, (vx + hw) / w, 1 - (vz + hh) / h);
      } else if (matIdx === 1) {
        uv.setXY(vi, 1 - (vx + hw) / w, 1 - (vz + hh) / h);
      } else {
        uv.setXY(vi, 0.5, 0.5);
      }
    }
  }
  uv.needsUpdate = true;

  geo.clearGroups();
  if (triCount > 0) {
    let runStart = 0;
    let currentMat = triMats[0];
    for (let t = 1; t < triCount; t++) {
      if (triMats[t] !== currentMat) {
        geo.addGroup(runStart * 3, (t - runStart) * 3, currentMat);
        runStart = t;
        currentMat = triMats[t];
      }
    }
    geo.addGroup(runStart * 3, (triCount - runStart) * 3, currentMat);
  }

  return geo;
}

const SHARED_CARD_GEO = createRoundedCardGeometry(
  TABLE_DIMS.cardWidth,
  TABLE_DIMS.cardThickness,
  TABLE_DIMS.cardHeight,
  0.026
);

const SHARED_GLOW_GEO = new THREE.PlaneGeometry(
  TABLE_DIMS.cardWidth + 0.055,
  TABLE_DIMS.cardHeight + 0.055
);

const SHARED_SHADOW_GEO = new THREE.PlaneGeometry(
  TABLE_DIMS.cardWidth * 1.18,
  TABLE_DIMS.cardHeight * 1.16
);

const FLOOR_MIN_CLEARANCE = TABLE_DIMS.feltY + 0.002;
const SHADOW_Y = TABLE_DIMS.feltY + 0.0006;

function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3);
}

interface CardMesh3DProps {
  card: Card | null;
  faceDown: boolean;
  fourColorDeck: boolean;
  feltTheme: FeltTheme;
  targetPos: [number, number, number];
  targetRot: [number, number, number];
  scale?: number;
  highlighted?: boolean;
  dimmed?: boolean;
  dealOrigin: [number, number, number];
  dealStartTime: number;
  flipStartTime?: number | null;
  foldStartTime?: number | null;
  peekActive?: boolean;
  peekTiltX?: number;
  peekLiftOffset?: number;
  peekSpreadX?: number;
  peekNormalOffset?: number;
  castContactShadow?: boolean;
  onPointerOver?: () => void;
  onPointerOut?: () => void;
}

function CardMesh3D({
  card,
  faceDown,
  fourColorDeck,
  feltTheme,
  targetPos,
  targetRot,
  scale = 1,
  highlighted = false,
  dimmed = false,
  dealOrigin,
  dealStartTime,
  flipStartTime = null,
  foldStartTime = null,
  peekActive = false,
  peekTiltX,
  peekLiftOffset = 0,
  peekSpreadX = 0,
  peekNormalOffset = 0,
  castContactShadow = true,
  onPointerOver,
  onPointerOut,
}: CardMesh3DProps) {
  const groupRef = useRef<THREE.Group>(null);
  const glowRef = useRef<THREE.Mesh>(null);
  const shadowRef = useRef<THREE.Mesh>(null);
  const peekFactorRef = useRef(0);
  const shadowTexture = useMemo(() => getCardShadowTexture(), []);

  const edgeMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: '#e6dfd0',
        roughness: 0.78,
        metalness: 0.02,
      }),
    []
  );

  const backMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        map: getCardBackTexture(feltTheme),
        roughness: 0.62,
        metalness: 0.05,
      }),
    [feltTheme]
  );

  // Warm matte ivory card stock (roughness 0.78, metalness 0.02) prevents overhead spotlight glare
  const frontMat = useMemo(() => {
    if (!card) return backMat;
    return new THREE.MeshStandardMaterial({
      map: getCardFrontTexture(card, fourColorDeck),
      roughness: 0.78,
      metalness: 0.02,
      color: dimmed ? '#878177' : '#ffffff',
    });
  }, [card, fourColorDeck, dimmed, backMat]);

  const materials = useMemo(
    () => [frontMat, backMat, edgeMat],
    [frontMat, backMat, edgeMat]
  );

  useFrame((state, delta) => {
    const group = groupRef.current;
    if (!group) return;

    const shadow = shadowRef.current;
    const now = performance.now();
    const safeDelta = Math.min(delta, 0.05);
    const dtAlpha = 1 - Math.exp(-15 * safeDelta);
    const peekAlpha = 1 - Math.exp(-13 * safeDelta);

    if (foldStartTime !== null && foldStartTime !== undefined) {
      const ft = Math.min(1, Math.max(0, (now - foldStartTime) / 360));
      const eased = easeOutCubic(ft);
      const muckPos: [number, number, number] = [0, 0.02, -0.1];
      group.position.set(
        THREE.MathUtils.lerp(targetPos[0], muckPos[0], eased),
        THREE.MathUtils.lerp(targetPos[1], muckPos[1], eased) + Math.sin(ft * Math.PI) * 0.08,
        THREE.MathUtils.lerp(targetPos[2], muckPos[2], eased)
      );
      group.rotation.set(
        THREE.MathUtils.lerp(targetRot[0], 0, eased),
        THREE.MathUtils.lerp(targetRot[1], targetRot[1] + 0.6, eased),
        THREE.MathUtils.lerp(targetRot[2], Math.PI, Math.min(1, eased * 1.4))
      );
      const s = scale * Math.max(0.001, 1 - eased);
      group.scale.setScalar(s);
      group.visible = ft < 0.98;
      if (shadow) {
        shadow.visible = ft < 0.85;
        shadow.position.set(group.position.x, SHADOW_Y, group.position.z);
        shadow.rotation.set(-Math.PI / 2, 0, group.rotation.y);
        shadow.scale.setScalar(s);
        (shadow.material as THREE.MeshBasicMaterial).opacity = (1 - eased) * 0.38;
      }
      return;
    }

    const dealElapsed = now - dealStartTime;
    if (dealElapsed < 0) {
      group.visible = false;
      if (shadow) shadow.visible = false;
      return;
    }
    group.visible = true;

    const dealT = Math.min(1, dealElapsed / 320);
    const dealEased = easeOutCubic(dealT);

    const targetPeek = peekActive ? 1 : 0;
    peekFactorRef.current = THREE.MathUtils.lerp(peekFactorRef.current, targetPeek, peekAlpha);
    const p = peekFactorRef.current;

    const restTiltX = targetRot[0];
    const desiredTiltX =
      peekTiltX !== undefined ? THREE.MathUtils.lerp(restTiltX, peekTiltX, p) : restTiltX;
    const halfH = (TABLE_DIMS.cardHeight * scale) / 2;
    const desiredTiltClearance = halfH * Math.sin(Math.abs(desiredTiltX));
    const normalDirY = Math.cos(desiredTiltX);
    const normalDirZ = Math.sin(desiredTiltX);

    const liftY = highlighted ? 0.045 : 0;
    const desiredX = targetPos[0] + peekSpreadX * p;
    const desiredY =
      targetPos[1] +
      liftY +
      desiredTiltClearance +
      peekLiftOffset * p +
      peekNormalOffset * p * normalDirY;
    const desiredZ = targetPos[2] + peekNormalOffset * p * normalDirZ;

    const baseX = THREE.MathUtils.lerp(dealOrigin[0], desiredX, dealEased);
    const baseY =
      THREE.MathUtils.lerp(dealOrigin[1], desiredY, dealEased) +
      Math.sin(dealT * Math.PI) * 0.14;
    const baseZ = THREE.MathUtils.lerp(dealOrigin[2], desiredZ, dealEased);

    let flipZ = faceDown ? Math.PI : 0;
    let flipLift = 0;
    let isActivelyFlipping = false;
    if (!faceDown && flipStartTime !== null && flipStartTime !== undefined) {
      const flT = Math.min(1, Math.max(0, (now - flipStartTime) / 340));
      const flEased = easeOutCubic(flT);
      flipZ = THREE.MathUtils.lerp(Math.PI, 0, flEased);
      flipLift = Math.sin(flT * Math.PI) * 0.13;
      isActivelyFlipping = flT < 1;
    }

    const posAlpha = dealT < 1 ? 1 : dtAlpha;
    const spinOffset = (1 - dealEased) * Math.PI * 0.6;
    group.rotation.x = THREE.MathUtils.lerp(group.rotation.x, desiredTiltX, dtAlpha);
    group.rotation.y = THREE.MathUtils.lerp(
      group.rotation.y,
      targetRot[1] + spinOffset,
      posAlpha
    );
    // Apply exact time-based flip angle directly so showdown flips finish cleanly on schedule at any FPS
    if (isActivelyFlipping) {
      group.rotation.z = targetRot[2] + flipZ;
    } else {
      group.rotation.z = THREE.MathUtils.lerp(group.rotation.z, targetRot[2] + flipZ, dtAlpha);
    }

    const targetScale = scale * (0.65 + 0.35 * dealEased);
    const nextScale = THREE.MathUtils.lerp(group.scale.x, targetScale, dtAlpha);
    group.scale.setScalar(nextScale);

    group.position.x = THREE.MathUtils.lerp(group.position.x, baseX, posAlpha);
    group.position.y = THREE.MathUtils.lerp(group.position.y, baseY + flipLift, posAlpha);
    group.position.z = THREE.MathUtils.lerp(group.position.z, baseZ, posAlpha);

    // Enforce universal floor clearance so no card edge can ever dip below FELT_TOP_Y
    const activeHalfH = (TABLE_DIMS.cardHeight * nextScale) / 2;
    const activeHalfW = (TABLE_DIMS.cardWidth * nextScale) / 2;
    const activeHalfT = (TABLE_DIMS.cardThickness * nextScale) / 2;
    const minCenterY =
      FLOOR_MIN_CLEARANCE +
      activeHalfH * Math.sin(Math.abs(group.rotation.x)) +
      activeHalfW * Math.abs(Math.sin(group.rotation.z)) +
      activeHalfT * Math.abs(Math.cos(group.rotation.x) * Math.cos(group.rotation.z));
    if (group.position.y < minCenterY) {
      group.position.y = minCenterY;
    }

    if (shadow) {
      shadow.visible = dealT > 0.15;
      const heightAboveRest = Math.max(0, group.position.y - targetPos[1]);
      const liftT = THREE.MathUtils.clamp(heightAboveRest / 0.22, 0, 1);
      shadow.position.set(group.position.x, SHADOW_Y, group.position.z);
      shadow.rotation.set(-Math.PI / 2, 0, group.rotation.y);
      const shadowScale = nextScale * (1 + 0.14 * liftT);
      shadow.scale.set(shadowScale, shadowScale, 1);
      (shadow.material as THREE.MeshBasicMaterial).opacity =
        dealEased * THREE.MathUtils.lerp(0.46, 0.18, liftT);
    }

    if (glowRef.current) {
      const pulse = 0.72 + Math.sin(state.clock.elapsedTime * 3.5) * 0.2;
      (glowRef.current.material as THREE.MeshBasicMaterial).opacity = highlighted
        ? pulse * 0.8
        : 0;
    }
  });

  return (
    <group>
      {castContactShadow && (
        <mesh
          ref={shadowRef}
          geometry={SHARED_SHADOW_GEO}
          rotation={[-Math.PI / 2, 0, 0]}
          position={[targetPos[0], SHADOW_Y, targetPos[2]]}
        >
          <meshBasicMaterial
            map={shadowTexture}
            transparent
            opacity={0.44}
            depthWrite={false}
          />
        </mesh>
      )}
      <group
        ref={groupRef}
        position={dealOrigin}
        onPointerOver={(e) => {
          if (onPointerOver) {
            e.stopPropagation();
            onPointerOver();
          }
        }}
        onPointerOut={(e) => {
          if (onPointerOut) {
            e.stopPropagation();
            onPointerOut();
          }
        }}
      >
        <mesh
          geometry={SHARED_CARD_GEO}
          material={materials}
          castShadow
          receiveShadow
        />
        {highlighted && (
          <mesh
            ref={glowRef}
            geometry={SHARED_GLOW_GEO}
            rotation={[-Math.PI / 2, 0, 0]}
            position={[0, -TABLE_DIMS.cardThickness * 0.7, 0]}
          >
            <meshBasicMaterial
              color="#e5be6d"
              transparent
              opacity={0.75}
              side={THREE.DoubleSide}
              depthWrite={false}
            />
          </mesh>
        )}
      </group>
    </group>
  );
}

export function CardSystem3D({
  game,
  viewerPlayerId,
  fourColorDeck,
  feltTheme,
  cameraMode,
  highlightedCards,
  isHeroTurn: _isHeroTurn,
  director,
}: CardSystem3DProps) {
  const [heroHovered, setHeroHovered] = useState(false);

  const orderedSeats = useMemo(
    () => orderSeatsForViewer(game.seats, viewerPlayerId),
    [game.seats, viewerPlayerId]
  );

  const preset = useMemo(
    () => getTablePreset(orderedSeats.length),
    [orderedSeats.length]
  );

  const dealerOrigin = useMemo<[number, number, number]>(() => {
    const dealerVisualIdx = orderedSeats.findIndex(
      (s) => s.seatIndex === game.dealerSeatIndex
    );
    const slot = getSlotForVisualSeat(
      Math.max(0, dealerVisualIdx),
      orderedSeats.length
    );
    return slot.dealerPos;
  }, [orderedSeats, game.dealerSeatIndex]);

  const snapshot = director.getSnapshot();
  const isTrueShowdown =
    game.showdownResult !== null && !game.showdownResult.wonWithoutShowdown;

  return (
    <group>
      {/* Unobstructed, 32% Larger, 14-deg Tilted Community Board */}
      {game.communityCards.map((card, i) => {
        const pos = getCommunityCardPos(i, orderedSeats.length);
        const isHighlighted =
          highlightedCards.length > 0 && isCardInList(card, highlightedCards);
        const isDimmed =
          isTrueShowdown && highlightedCards.length > 0 && !isHighlighted;
        const dealStart = snapshot.communityDealStart[i] ?? 0;

        return (
          <CardMesh3D
            key={`board-${game.handNumber}-${i}-${card.rank}-${card.suit}`}
            card={card}
            faceDown={false}
            fourColorDeck={fourColorDeck}
            feltTheme={feltTheme}
            targetPos={pos}
            targetRot={[cameraMode === 'pov' ? TABLE_DIMS.boardTiltX : 0.08, 0, 0]}
            scale={TABLE_DIMS.boardCardScale}
            highlighted={isHighlighted}
            dimmed={isDimmed}
            dealOrigin={[dealerOrigin[0], 0.08, dealerOrigin[2]]}
            dealStartTime={dealStart}
            flipStartTime={dealStart + 90}
            castContactShadow={false}
          />
        );
      })}

      {/* Seated Player Hole Cards */}
      {orderedSeats.map((seat, visualIdx) => {
        if (!seat.hasHoleCards) return null;

        const isViewer = seat.playerId === viewerPlayerId;
        const isFolded = seat.status === 'FOLDED';
        const foldTime = isFolded
          ? snapshot.foldStartBySeat.get(seat.seatIndex) ?? performance.now() - 500
          : null;
        const dealStart = snapshot.holeDealStartBySeat.get(seat.seatIndex) ?? 0;
        const slot = getSlotForVisualSeat(visualIdx, orderedSeats.length);

        const seatCards: [Card | null, Card | null] = seat.holeCards
          ? [seat.holeCards[0], seat.holeCards[1]]
          : [null, null];

        // Hero's First-Person foreground hand: lies completely flat on the felt by default,
        // and smoothly spring-lifts toward the camera on hover while keeping bottom edge above felt.
        if (isViewer) {
          const basePositions =
            cameraMode === 'pov'
              ? preset.hero.cardRestPositions
              : preset.hero.cardOverheadPositions;
          const baseRotations = preset.hero.cardRestRotations;

          return seatCards.map((card, cIdx) => {
            const isHighlighted =
              card !== null &&
              highlightedCards.length > 0 &&
              isCardInList(card, highlightedCards);
            const isDimmed =
              isTrueShowdown &&
              card !== null &&
              highlightedCards.length > 0 &&
              !isHighlighted;

            return (
              <CardMesh3D
                key={`hero-${game.handNumber}-${cIdx}`}
                card={card}
                faceDown={card === null}
                fourColorDeck={fourColorDeck}
                feltTheme={feltTheme}
                targetPos={basePositions[cIdx]}
                targetRot={baseRotations[cIdx]}
                scale={preset.hero.cardScale}
                highlighted={isHighlighted}
                dimmed={isDimmed}
                dealOrigin={dealerOrigin}
                dealStartTime={dealStart + cIdx * 75}
                foldStartTime={foldTime}
                peekActive={cameraMode === 'pov' && heroHovered}
                peekTiltX={HERO_PEEK_CONFIG.povPeekTiltX}
                peekLiftOffset={HERO_PEEK_CONFIG.povPeekLiftOffset}
                peekSpreadX={
                  cIdx === 0
                    ? -HERO_PEEK_CONFIG.povPeekSpreadX
                    : HERO_PEEK_CONFIG.povPeekSpreadX
                }
                peekNormalOffset={cIdx === 1 ? HERO_PEEK_CONFIG.povPeekNormalOffset : 0}
                onPointerOver={() => setHeroHovered(true)}
                onPointerOut={() => setHeroHovered(false)}
              />
            );
          });
        }

        // Opponent Hole Cards resting neatly beside their chip cluster
        const cos = Math.cos(slot.facingY);
        const sin = Math.sin(slot.facingY);
        const oppSpread = preset.key === 'fullring' ? 0.088 : 0.132;

        return seatCards.map((card, cIdx) => {
          const localX = cIdx === 0 ? -oppSpread : oppSpread;
          const localZ = cIdx === 0 ? 0.008 : -0.008;
          const wx = slot.cardPos[0] + localX * cos + localZ * sin;
          const wz = slot.cardPos[2] - localX * sin + localZ * cos;
          const wy = getCardRestY(cIdx === 0 ? 0 : 1);
          const fanRotY = slot.facingY + (cIdx === 0 ? 0.09 : -0.09);

          const isHighlighted =
            card !== null &&
            highlightedCards.length > 0 &&
            isCardInList(card, highlightedCards);
          const isDimmed =
            isTrueShowdown &&
            card !== null &&
            highlightedCards.length > 0 &&
            !isHighlighted;

          return (
            <CardMesh3D
              key={`opp-${seat.seatIndex}-${game.handNumber}-${cIdx}`}
              card={card}
              faceDown={card === null}
              fourColorDeck={fourColorDeck}
              feltTheme={feltTheme}
              targetPos={[wx, wy, wz]}
              targetRot={[0, fanRotY, 0]}
              scale={preset.oppCardScale}
              highlighted={isHighlighted}
              dimmed={isDimmed}
              dealOrigin={dealerOrigin}
              dealStartTime={dealStart + cIdx * 75}
              flipStartTime={card !== null ? snapshot.showdownFlipStart : null}
              foldStartTime={foldTime}
            />
          );
        });
      })}
    </group>
  );
}
