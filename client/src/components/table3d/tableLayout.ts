import type { PublicSeatState } from '@pokieer/shared';

export type FeltTheme = 'crimson' | 'emerald' | 'obsidian';

export interface FeltThemeConfig {
  id: FeltTheme;
  label: string;
  swatch: string;
  feltInner: string;
  feltMid: string;
  feltOuter: string;
  betLineColor: string;
  woodLight: string;
  woodDark: string;
  railLeather: string;
  cardBackPrimary: string;
  cardBackSecondary: string;
}

export const FELT_THEMES: Record<FeltTheme, FeltThemeConfig> = {
  crimson: {
    id: 'crimson',
    label: 'Crimson Gold',
    swatch: '#7a1622',
    feltInner: '#781724',
    feltMid: '#4c0c15',
    feltOuter: '#240509',
    betLineColor: 'rgba(224, 184, 102, 0.52)',
    woodLight: '#3c2015',
    woodDark: '#1c0e09',
    railLeather: '#171314',
    cardBackPrimary: '#4a0d16',
    cardBackSecondary: '#200509',
  },
  emerald: {
    id: 'emerald',
    label: 'Emerald Classic',
    swatch: '#166543',
    feltInner: '#186b47',
    feltMid: '#0e472f',
    feltOuter: '#062417',
    betLineColor: 'rgba(218, 178, 96, 0.48)',
    woodLight: '#3a2013',
    woodDark: '#1d0f08',
    railLeather: '#141519',
    cardBackPrimary: '#123a2c',
    cardBackSecondary: '#071711',
  },
  obsidian: {
    id: 'obsidian',
    label: 'Obsidian Felt',
    swatch: '#222631',
    feltInner: '#232834',
    feltMid: '#151922',
    feltOuter: '#090b10',
    betLineColor: 'rgba(218, 178, 96, 0.44)',
    woodLight: '#28221e',
    woodDark: '#120f0d',
    railLeather: '#121317',
    cardBackPrimary: '#1a1f2b',
    cardBackSecondary: '#090b11',
  },
};

/**
 * Single Source of Truth for the physical 3D felt top surface height.
 * PokerTableMesh extrudes the felt slab centered around Y = FELT_MESH_Y with total thickness FELT_HEIGHT,
 * so the physical top surface lies strictly at FELT_TOP_Y = FELT_MESH_Y + FELT_HEIGHT / 2.
 */
export const FELT_MESH_Y = 0;
export const FELT_HEIGHT = 0.04;
export const FELT_TOP_Y = FELT_MESH_Y + FELT_HEIGHT / 2;

export const TABLE_DIMS = {
  feltY: FELT_TOP_Y,
  cardWidth: 0.355,
  cardHeight: 0.498,
  cardThickness: 0.008,
  boardCardScale: 1.32,
  boardTiltX: 0.25,
  chipRadius: 0.086,
  chipHeight: 0.022,
  dealerPuckRadius: 0.125,
  dealerPuckHeight: 0.032,
} as const;

export type CameraMode = 'pov' | 'overhead';
export type TablePresetKey = 'compact' | 'fullring';

export interface CameraPreset {
  position: [number, number, number];
  target: [number, number, number];
  fov: number;
}

export interface TablePresetConfig {
  key: TablePresetKey;
  halfStraight: number;
  feltEndRx: number;
  feltRz: number;
  betInset: number;
  woodExtra: number;
  railExtra: number;
  railHeight: number;
  cameras: Record<CameraMode, CameraPreset>;
  hero: {
    stackPos: [number, number, number];
    betPos: [number, number, number];
    dealerPos: [number, number, number];
    hudAnchor: [number, number, number];
    cardRestPositions: [[number, number, number], [number, number, number]];
    cardRestRotations: [[number, number, number], [number, number, number]];
    cardOverheadPositions: [[number, number, number], [number, number, number]];
    cardScale: number;
  };
  boardY: number;
  boardZ: number;
  potZ: number;
  oppChipScale: number;
  oppCardScale: number;
  betChipScale: number;
  potChipScale: number;
}

/**
 * Deterministic resting Y elevation for overlapping hole cards so Card 1 sits
 * cleanly on top of Card 0 with zero Z-fighting or intersection.
 */
export function getCardRestY(layerIndex: 0 | 1): number {
  if (layerIndex === 0) {
    return FELT_TOP_Y + TABLE_DIMS.cardThickness / 2 + 0.002;
  }
  return FELT_TOP_Y + TABLE_DIMS.cardThickness * 1.6 + 0.006;
}

/**
 * Exact cylinder-center Y elevation so chip `rowIndex` (0-indexed from felt)
 * rests cleanly above FELT_TOP_Y with zero sinking.
 */
export function getChipGroundY(rowIndex: number, chipScale = 1): number {
  return FELT_TOP_Y + (rowIndex + 0.5) * (TABLE_DIMS.chipHeight * chipScale) + 0.002;
}

export const DEALER_PUCK_Y = FELT_TOP_Y + TABLE_DIMS.dealerPuckHeight / 2 + 0.002;

export const TABLE_PRESETS: Record<TablePresetKey, TablePresetConfig> = {
  // Preset A: Intimate stadium-oval for 2–6 players
  compact: {
    key: 'compact',
    halfStraight: 0.62,
    feltEndRx: 1.98,
    feltRz: 1.72,
    betInset: 0.56,
    woodExtra: 0.22,
    railExtra: 0.3,
    railHeight: 0.16,
    cameras: {
      pov: {
        position: [0, 2.14, 3.62],
        target: [0, -0.08, -0.56],
        fov: 50,
      },
      overhead: {
        position: [0, 5.95, 2.42],
        target: [0, 0, 0.04],
        fov: 45,
      },
    },
    hero: {
      stackPos: [-0.94, FELT_TOP_Y, 1.04],
      betPos: [-0.42, FELT_TOP_Y, 0.58],
      dealerPos: [0.88, DEALER_PUCK_Y, 0.9],
      hudAnchor: [-1.54, FELT_TOP_Y + 0.18, 1.24],
      cardRestPositions: [
        [-0.03, getCardRestY(0), 1.06],
        [0.33, getCardRestY(1), 1.055],
      ],
      cardRestRotations: [
        [0, 0.07, 0],
        [0, -0.087, 0],
      ],
      cardOverheadPositions: [
        [-0.03, getCardRestY(0), 1.15],
        [0.33, getCardRestY(1), 1.145],
      ],
      cardScale: 1.08,
    },
    boardY: FELT_TOP_Y + 0.11,
    boardZ: -0.26,
    potZ: -0.84,
    oppChipScale: 0.86,
    oppCardScale: 0.9,
    betChipScale: 0.92,
    potChipScale: 0.94,
  },

  // Preset B: Elongated full-ring casino stadium for 7–9 players
  fullring: {
    key: 'fullring',
    halfStraight: 1.32,
    feltEndRx: 1.7,
    feltRz: 1.68,
    betInset: 0.5,
    woodExtra: 0.21,
    railExtra: 0.32,
    railHeight: 0.16,
    cameras: {
      pov: {
        position: [0, 2.4, 4.26],
        target: [0, -0.08, -0.44],
        fov: 54,
      },
      overhead: {
        position: [0, 6.65, 2.6],
        target: [0, 0, 0.02],
        fov: 46,
      },
    },
    hero: {
      stackPos: [-1.06, FELT_TOP_Y, 1.2],
      betPos: [-0.46, FELT_TOP_Y, 0.7],
      dealerPos: [0.92, DEALER_PUCK_Y, 1.02],
      hudAnchor: [-1.72, FELT_TOP_Y + 0.18, 1.38],
      cardRestPositions: [
        [-0.03, getCardRestY(0), 1.22],
        [0.34, getCardRestY(1), 1.215],
      ],
      cardRestRotations: [
        [0, 0.07, 0],
        [0, -0.087, 0],
      ],
      cardOverheadPositions: [
        [-0.03, getCardRestY(0), 1.25],
        [0.34, getCardRestY(1), 1.245],
      ],
      cardScale: 1.15,
    },
    boardY: FELT_TOP_Y + 0.11,
    boardZ: -0.24,
    potZ: -0.82,
    oppChipScale: 0.8,
    oppCardScale: 0.78,
    betChipScale: 0.86,
    potChipScale: 0.92,
  },
};

export function getTablePresetKey(seatCount: number): TablePresetKey {
  return seatCount >= 7 ? 'fullring' : 'compact';
}

export function getTablePreset(seatCount: number): TablePresetConfig {
  return TABLE_PRESETS[getTablePresetKey(seatCount)];
}

export const HERO_PEEK_CONFIG = {
  povPeekTiltX: 0.56,
  povPeekLiftOffset: 0.085,
  povPeekSpreadX: 0.038,
  povPeekNormalOffset: 0.012,
} as const;

export interface SeatSlot3D {
  visualIdx: number;
  arcU: number;
  hudAnchor: [number, number, number];
  stackPos: [number, number, number];
  betPos: [number, number, number];
  cardPos: [number, number, number];
  dealerPos: [number, number, number];
  facingY: number;
}

interface StadiumSample {
  x: number;
  z: number;
  tx: number;
  tz: number;
  inx: number;
  inz: number;
  cumLen: number;
}

const stadiumTableCache = new Map<string, StadiumSample[]>();

/**
 * Sample points clockwise around a casino stadium starting at bottom-center (0, +rz).
 */
function buildStadiumSamples(
  halfStraight: number,
  endRx: number,
  rz: number,
  segments = 720
): StadiumSample[] {
  const key = `${halfStraight.toFixed(3)}:${endRx.toFixed(3)}:${rz.toFixed(3)}`;
  const existing = stadiumTableCache.get(key);
  if (existing) return existing;

  // Parametric piecewise path (2*pi parameter divided symmetrically by segment proportions)
  const rawPts: Array<{ x: number; z: number }> = [];
  const straightSegs = Math.max(12, Math.round(segments * 0.12));
  const capSegs = Math.max(48, Math.round(segments * 0.26));

  // 1. Bottom-left straight: x from 0 -> -halfStraight, z = +rz
  for (let i = 0; i < straightSegs; i++) {
    const f = i / straightSegs;
    rawPts.push({ x: -halfStraight * f, z: rz });
  }
  // 2. Left cap: theta from +PI/2 -> +3*PI/2 around (-halfStraight, 0)
  for (let i = 0; i < capSegs; i++) {
    const f = i / capSegs;
    const th = Math.PI * 0.5 + f * Math.PI;
    rawPts.push({
      x: -halfStraight + Math.cos(th) * endRx,
      z: Math.sin(th) * rz,
    });
  }
  // 3. Top straight: x from -halfStraight -> +halfStraight, z = -rz
  for (let i = 0; i < straightSegs * 2; i++) {
    const f = i / (straightSegs * 2);
    rawPts.push({
      x: -halfStraight + halfStraight * 2 * f,
      z: -rz,
    });
  }
  // 4. Right cap: theta from -PI/2 -> +PI/2 around (+halfStraight, 0)
  for (let i = 0; i < capSegs; i++) {
    const f = i / capSegs;
    const th = -Math.PI * 0.5 + f * Math.PI;
    rawPts.push({
      x: halfStraight + Math.cos(th) * endRx,
      z: Math.sin(th) * rz,
    });
  }
  // 5. Bottom-right straight: x from +halfStraight -> 0, z = +rz
  for (let i = 0; i <= straightSegs; i++) {
    const f = i / straightSegs;
    rawPts.push({ x: halfStraight * (1 - f), z: rz });
  }

  let totalLen = 0;
  const cumLens: number[] = [0];
  for (let i = 1; i < rawPts.length; i++) {
    const dx = rawPts[i].x - rawPts[i - 1].x;
    const dz = rawPts[i].z - rawPts[i - 1].z;
    totalLen += Math.hypot(dx, dz);
    cumLens.push(totalLen);
  }

  const samples: StadiumSample[] = rawPts.map((pt, idx) => {
    const prev = rawPts[(idx - 1 + rawPts.length) % rawPts.length];
    const next = rawPts[(idx + 1) % rawPts.length];
    const dtx = next.x - prev.x;
    const dtz = next.z - prev.z;
    const mag = Math.hypot(dtx, dtz) || 1;
    const tx = dtx / mag;
    const tz = dtz / mag;
    // Clockwise tangent rotated 90 deg right points inward toward table center: (-tz, +tx)
    // Verify at top straight (tx=+1, tz=0): inward = (0, +1). At bottom straight (tx=-1, tz=0): inward = (0, -1).
    const inx = -tz;
    const inz = tx;
    return {
      x: pt.x,
      z: pt.z,
      tx,
      tz,
      inx,
      inz,
      cumLen: cumLens[idx],
    };
  });

  stadiumTableCache.set(key, samples);
  return samples;
}

/**
 * Evaluates position, clockwise tangent, and inward normal at normalized arc length `u in [0, 1]`.
 */
export function sampleStadiumPointAtU(
  halfStraight: number,
  endRx: number,
  rz: number,
  u: number
): { x: number; z: number; tx: number; tz: number; inx: number; inz: number } {
  const samples = buildStadiumSamples(halfStraight, endRx, rz);
  const totalLen = samples[samples.length - 1].cumLen;
  const targetLen = (((u % 1) + 1) % 1) * totalLen;

  let lo = 0;
  let hi = samples.length - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (samples[mid].cumLen <= targetLen) lo = mid;
    else hi = mid;
  }

  const a = samples[lo];
  const b = samples[hi];
  const span = b.cumLen - a.cumLen || 1;
  const f = (targetLen - a.cumLen) / span;

  const tx = a.tx + (b.tx - a.tx) * f;
  const tz = a.tz + (b.tz - a.tz) * f;
  const tMag = Math.hypot(tx, tz) || 1;
  const ntx = tx / tMag;
  const ntz = tz / tMag;

  return {
    x: a.x + (b.x - a.x) * f,
    z: a.z + (b.z - a.z) * f,
    tx: ntx,
    tz: ntz,
    inx: -ntz,
    inz: ntx,
  };
}

function getOpponentArcPositions(seatCount: number): number[] {
  if (seatCount <= 1) return [];
  if (seatCount === 2) return [0.5];
  if (seatCount === 3) return [0.35, 0.65];
  if (seatCount === 4) return [0.27, 0.5, 0.73];
  if (seatCount === 5) return [0.24, 0.41, 0.59, 0.76];
  if (seatCount === 6) return [0.22, 0.36, 0.5, 0.64, 0.78];

  // Uniform arc-length intervals along the upper & side stadium perimeter (u = 0.22..0.78)
  const opponentCount = seatCount - 1;
  const uMin = 0.22;
  const uMax = 0.78;
  const out: number[] = [];
  for (let k = 0; k < opponentCount; k++) {
    out.push(uMin + (k / (opponentCount - 1)) * (uMax - uMin));
  }
  return out;
}

const slotCache = new Map<string, SeatSlot3D[]>();

function computeSlotsForSeatCount(seatCount: number): SeatSlot3D[] {
  const safeCount = Math.max(2, Math.min(9, seatCount));
  const preset = getTablePreset(safeCount);
  const cacheKey = `${preset.key}:${safeCount}`;
  const cached = slotCache.get(cacheKey);
  if (cached) return cached;

  const slots: SeatSlot3D[] = [
    {
      visualIdx: 0,
      arcU: 0,
      hudAnchor: preset.hero.hudAnchor,
      stackPos: preset.hero.stackPos,
      betPos: preset.hero.betPos,
      cardPos: [
        (preset.hero.cardRestPositions[0][0] + preset.hero.cardRestPositions[1][0]) / 2,
        getCardRestY(0),
        preset.hero.cardRestPositions[0][2],
      ],
      dealerPos: preset.hero.dealerPos,
      facingY: Math.PI,
    },
  ];

  // Anchor curve inset slightly inside the felt edge so chips & cards never touch wood trim
  const seatInset = preset.key === 'fullring' ? 0.22 : 0.29;
  const seatEndRx = preset.feltEndRx - seatInset;
  const seatRz = preset.feltRz - seatInset;

  const oppArcs = getOpponentArcPositions(safeCount);
  oppArcs.forEach((u, oppIdx) => {
    const pt = sampleStadiumPointAtU(preset.halfStraight, seatEndRx, seatRz, u);
    const facingY = Math.atan2(pt.inx, pt.inz);

    // Local tangent offsets along seat's left-to-right arc and inward normal offsets toward center
    const toWorld = (localX: number, localZ: number, y: number): [number, number, number] => [
      pt.x + pt.tx * localX + pt.inx * localZ,
      y,
      pt.z + pt.tz * localX + pt.inz * localZ,
    ];

    const stackLocalX = preset.key === 'fullring' ? -0.23 : -0.31;
    const cardLocalX = preset.key === 'fullring' ? 0.21 : 0.27;

    slots.push({
      visualIdx: oppIdx + 1,
      arcU: u,
      hudAnchor: toWorld(0, -(seatInset + preset.woodExtra + preset.railExtra * 0.72), FELT_TOP_Y + 0.42),
      stackPos: toWorld(stackLocalX, -0.02, FELT_TOP_Y),
      cardPos: toWorld(cardLocalX, 0.05, getCardRestY(0)),
      betPos: toWorld(-0.06, 0.35, FELT_TOP_Y),
      dealerPos: toWorld(0.32, 0.35, DEALER_PUCK_Y),
      facingY,
    });
  });

  slotCache.set(cacheKey, slots);
  return slots;
}

export function getSlotForVisualSeat(visualIdx: number, seatCount: number): SeatSlot3D {
  const slots = computeSlotsForSeatCount(seatCount);
  return slots[visualIdx] ?? slots[0];
}

/**
 * Shared seat rotation helper: ALWAYS places the local viewer (`viewerPlayerId`)
 * at visual index 0 (6 o'clock) and wraps all other seats clockwise around them.
 */
export function orderSeatsForViewer(
  seats: readonly PublicSeatState[],
  viewerPlayerId: string | null
): PublicSeatState[] {
  if (!viewerPlayerId || seats.length === 0) return [...seats];
  const viewerIdx = seats.findIndex((s) => s.playerId === viewerPlayerId);
  if (viewerIdx <= 0) return [...seats];
  return [...seats.slice(viewerIdx), ...seats.slice(0, viewerIdx)];
}

export function getCommunityCardPos(
  index: number,
  seatCount = 6
): [number, number, number] {
  const preset = getTablePreset(seatCount);
  const scaledW = TABLE_DIMS.cardWidth * TABLE_DIMS.boardCardScale;
  const spacing = scaledW + 0.072;
  const startX = -spacing * 2;
  return [startX + index * spacing, preset.boardY, preset.boardZ];
}

export function getCenterPotPos(seatCount = 6): [number, number, number] {
  const preset = getTablePreset(seatCount);
  return [0, FELT_TOP_Y, preset.potZ];
}

export function getPotClusterPos(
  potIndex: number,
  totalPots: number,
  seatCount = 6
): [number, number, number] {
  const preset = getTablePreset(seatCount);
  if (totalPots <= 1) {
    return [0, FELT_TOP_Y, preset.potZ];
  }
  const spacing = 0.54;
  const startX = -((totalPots - 1) * spacing) / 2;
  return [startX + potIndex * spacing, FELT_TOP_Y, preset.potZ];
}
