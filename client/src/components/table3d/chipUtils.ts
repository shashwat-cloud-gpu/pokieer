export type ChipDenom = 1000 | 500 | 100 | 25 | 5 | 1;

export const CHIP_DENOMS: readonly ChipDenom[] = [1000, 500, 100, 25, 5, 1];

export interface ChipStyle {
  denom: ChipDenom;
  baseColor: string;
  stripeColor: string;
  secondaryStripe: string;
  inlayBg: string;
  inlayText: string;
  ringColor: string;
}

export const CHIP_STYLES: Record<ChipDenom, ChipStyle> = {
  1000: {
    denom: 1000,
    baseColor: '#b7791f',
    stripeColor: '#18181b',
    secondaryStripe: '#fef3c7',
    inlayBg: '#1c1407',
    inlayText: '#fde68a',
    ringColor: '#f6d37a',
  },
  500: {
    denom: 500,
    baseColor: '#5b21b6',
    stripeColor: '#ede9fe',
    secondaryStripe: '#d4a853',
    inlayBg: '#1c1233',
    inlayText: '#f5d0fe',
    ringColor: '#d4a853',
  },
  100: {
    denom: 100,
    baseColor: '#16171d',
    stripeColor: '#d4a853',
    secondaryStripe: '#f8fafc',
    inlayBg: '#090a0e',
    inlayText: '#f3d488',
    ringColor: '#e5be6d',
  },
  25: {
    denom: 25,
    baseColor: '#065f46',
    stripeColor: '#d1fae5',
    secondaryStripe: '#d4a853',
    inlayBg: '#04271c',
    inlayText: '#ecfdf5',
    ringColor: '#6ee7b7',
  },
  5: {
    denom: 5,
    baseColor: '#991b1b',
    stripeColor: '#fef2f2',
    secondaryStripe: '#1e293b',
    inlayBg: '#3f0909',
    inlayText: '#fee2e2',
    ringColor: '#fca5a5',
  },
  1: {
    denom: 1,
    baseColor: '#ebe5d5',
    stripeColor: '#1e3a8a',
    secondaryStripe: '#991b1b',
    inlayBg: '#f8f5ec',
    inlayText: '#1c1917',
    ringColor: '#64748b',
  },
};

/**
 * Deterministic chip denomination breakdown.
 * - Foreground (`compact = false`): rich multi-denomination Hero stacks.
 * - Compact (`compact = true`): consolidated into higher chips so opponents form max 2–3 tight stacks.
 */
export function decomposeChips(
  amount: number,
  maxPhysicalChips = 28,
  compact = false
): ChipDenom[] {
  const clean = Math.max(0, Math.floor(amount));
  if (clean <= 0) return [];

  const result: ChipDenom[] = [];
  let remaining = clean;

  if (!compact && clean >= 500) {
    const baseBudget = Math.min(clean, 500);
    const seedDenoms: Array<[ChipDenom, number]> = [
      [100, 3],
      [25, 5],
      [5, 8],
      [1, 10],
    ];
    let reserved = 0;
    for (const [d, maxC] of seedDenoms) {
      for (let i = 0; i < maxC && reserved + d <= baseBudget && remaining - d >= 0; i++) {
        result.push(d);
        reserved += d;
        remaining -= d;
      }
    }
  } else if (compact && clean >= 200) {
    const baseBudget = Math.min(clean, 260);
    const seedDenoms: Array<[ChipDenom, number]> = [
      [100, 2],
      [25, 2],
      [5, 2],
    ];
    let reserved = 0;
    for (const [d, maxC] of seedDenoms) {
      for (let i = 0; i < maxC && reserved + d <= baseBudget && remaining - d >= 0; i++) {
        result.push(d);
        reserved += d;
        remaining -= d;
      }
    }
  }

  const perDenomCap = compact ? 5 : 8;
  for (const denom of CHIP_DENOMS) {
    const count = Math.floor(remaining / denom);
    if (count > 0) {
      const capped = Math.min(count, perDenomCap);
      for (let i = 0; i < capped; i++) {
        result.push(denom);
      }
      remaining -= count * denom;
    }
  }

  result.sort((a, b) => b - a);

  if (result.length === 0) {
    result.push(1);
  }

  return result.slice(0, maxPhysicalChips);
}

export interface PositionedChip {
  denom: ChipDenom;
  row: number;
  col: number;
  x: number;
  z: number;
  rotY: number;
}

export type ChipClusterMode = 'row' | 'triangle';

/**
 * Arranges chips into realistic hand-stacked columns.
 * - `'row'` spreads columns side-by-side (Hero foreground stack).
 * - `'triangle'` packs max 2–3 stacks into a tight equilateral cluster (opponents, bets, pots).
 */
export function layoutChipColumns(
  chips: readonly ChipDenom[],
  maxPerColumn = 9,
  chipRadius = 0.086,
  seedOffset = 0,
  mode: ChipClusterMode = 'row'
): PositionedChip[] {
  if (chips.length === 0) return [];

  if (mode === 'triangle') {
    const effectivePerCol = Math.max(maxPerColumn, Math.ceil(chips.length / 3));
    const colCount = Math.min(3, Math.ceil(chips.length / effectivePerCol));
    const sep = chipRadius * 2.18;

    const centers: Array<[number, number]> =
      colCount === 1
        ? [[0, 0]]
        : colCount === 2
          ? [
              [-sep * 0.52, 0.01],
              [sep * 0.52, -0.01],
            ]
          : [
              [-sep * 0.54, sep * 0.34],
              [sep * 0.54, sep * 0.34],
              [0, -sep * 0.58],
            ];

    const positioned: PositionedChip[] = [];
    for (let i = 0; i < chips.length; i++) {
      const col = Math.min(colCount - 1, Math.floor(i / effectivePerCol));
      const row = i % effectivePerCol;
      const hash = i * 37 + col * 17 + seedOffset * 13;
      const jitterX = (((hash * 29) % 13) - 6) * 0.0012;
      const jitterZ = (((hash * 43) % 13) - 6) * 0.0012;
      positioned.push({
        denom: chips[i],
        row,
        col,
        x: centers[col][0] + jitterX,
        z: centers[col][1] + jitterZ,
        rotY: ((hash * 71) % 360) * (Math.PI / 180),
      });
    }
    return positioned;
  }

  const colCount = Math.ceil(chips.length / maxPerColumn);
  const colSpacing = chipRadius * 2.28;
  const startX = -((colCount - 1) * colSpacing) / 2;

  const positioned: PositionedChip[] = [];
  for (let i = 0; i < chips.length; i++) {
    const col = Math.floor(i / maxPerColumn);
    const row = i % maxPerColumn;
    const hash = i * 37 + col * 17 + seedOffset * 13;
    const jitterX = (((hash * 29) % 15) - 7) * 0.0014;
    const jitterZ = (((hash * 43) % 15) - 7) * 0.0014 + (col % 2 === 1 ? 0.036 : 0);
    positioned.push({
      denom: chips[i],
      row,
      col,
      x: startX + col * colSpacing + jitterX,
      z: jitterZ,
      rotY: ((hash * 71) % 360) * (Math.PI / 180),
    });
  }

  return positioned;
}
