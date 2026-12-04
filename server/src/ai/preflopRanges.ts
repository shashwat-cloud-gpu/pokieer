import type { Card, TablePosition } from '@pokieer/shared';

export type PositionGroup = 'EP' | 'MP' | 'CO' | 'BTN' | 'SB' | 'BB';

const RANK_TO_CHAR: Record<number, string> = {
  14: 'A',
  13: 'K',
  12: 'Q',
  11: 'J',
  10: 'T',
  9: '9',
  8: '8',
  7: '7',
  6: '6',
  5: '5',
  4: '4',
  3: '3',
  2: '2',
};

/**
 * Converts a 2-card hole hand into canonical 169-grid code (e.g. 'AA', 'AKs', 'QJo').
 */
export function toHandCode(holeCards: [Card, Card]): string {
  const r1 = holeCards[0].rank;
  const r2 = holeCards[1].rank;
  const hi = Math.max(r1, r2);
  const lo = Math.min(r1, r2);
  const hiCh = RANK_TO_CHAR[hi];
  const loCh = RANK_TO_CHAR[lo];
  if (hi === lo) {
    return `${hiCh}${loCh}`;
  }
  const suited = holeCards[0].suit === holeCards[1].suit ? 's' : 'o';
  return `${hiCh}${loCh}${suited}`;
}

export function mapPositionGroup(pos: TablePosition | undefined): PositionGroup {
  switch (pos) {
    case 'UTG':
    case 'UTG+1':
      return 'EP';
    case 'MP':
    case 'LJ':
    case 'HJ':
      return 'MP';
    case 'CO':
      return 'CO';
    case 'BTN':
      return 'BTN';
    case 'SB':
      return 'SB';
    case 'BB':
      return 'BB';
    default:
      return 'MP';
  }
}

function expandRangeToken(token: string): string[] {
  // Supports exact ('AKs'), plus pairs ('77+'), suited/offsuit plus ('ATs+', 'KQo+'),
  // and dash ranges ('88-55', 'A9s-A2s').
  if (token.includes('-')) {
    const [start, end] = token.split('-');
    const ranks = '23456789TJQKA';
    if (start.length === 2 && end.length === 2 && start[0] === start[1] && end[0] === end[1]) {
      const iStart = ranks.indexOf(start[0]);
      const iEnd = ranks.indexOf(end[0]);
      const lo = Math.min(iStart, iEnd);
      const hi = Math.max(iStart, iEnd);
      const out: string[] = [];
      for (let i = lo; i <= hi; i++) out.push(`${ranks[i]}${ranks[i]}`);
      return out;
    }
    if (start.length === 3 && end.length === 3 && start[0] === end[0] && start[2] === end[2]) {
      const iStart = ranks.indexOf(start[1]);
      const iEnd = ranks.indexOf(end[1]);
      const lo = Math.min(iStart, iEnd);
      const hi = Math.max(iStart, iEnd);
      const out: string[] = [];
      for (let i = lo; i <= hi; i++) out.push(`${start[0]}${ranks[i]}${start[2]}`);
      return out;
    }
    return [token];
  }

  if (token.endsWith('+')) {
    const base = token.slice(0, -1);
    const ranks = '23456789TJQKA';
    if (base.length === 2 && base[0] === base[1]) {
      const idx = ranks.indexOf(base[0]);
      const out: string[] = [];
      for (let i = idx; i < ranks.length; i++) out.push(`${ranks[i]}${ranks[i]}`);
      return out;
    }
    if (base.length === 3) {
      const hiIdx = ranks.indexOf(base[0]);
      const loIdx = ranks.indexOf(base[1]);
      const suffix = base[2];
      const out: string[] = [];
      for (let i = loIdx; i < hiIdx; i++) out.push(`${base[0]}${ranks[i]}${suffix}`);
      return out;
    }
  }

  return [token];
}

function buildRangeSet(tokens: string[]): Set<string> {
  const set = new Set<string>();
  for (const t of tokens) {
    for (const expanded of expandRangeToken(t)) {
      set.add(expanded);
    }
  }
  return set;
}

/**
 * 169-Hand Positional RFI (Raise First In) Charts:
 * - EP (~15%): 66+, A9s+, A5s-A4s, KTs+, QTs+, JTs, T9s, AJo+, KQo
 * - MP (~21%): 55+, A6s+, A5s-A2s, K9s+, Q9s+, J9s+, T9s, 98s, ATo+, KJo+, QJo
 * - CO (~29%): 33+, A2s+, K8s+, Q8s+, J8s+, T8s+, 97s+, 87s, 76s, A9o+, KTo+, QTo+, JTo
 * - BTN (~44%): 22+, A2s+, K4s+, Q6s+, J7s+, T7s+, 96s+, 86s+, 75s+, 64s+, 54s, A4o+, K8o+, Q9o+, J9o+, T9o, 98o
 * - SB (~38%): 22+, A2s+, K6s+, Q7s+, J7s+, T7s+, 97s+, 86s+, 76s, 65s, 54s, A7o+, K9o+, Q9o+, J9o+, T9o
 */
export const RFI_RANGES: Record<Exclude<PositionGroup, 'BB'>, Set<string>> = {
  EP: buildRangeSet(['66+', 'A9s+', 'A5s-A4s', 'KTs+', 'QTs+', 'JTs', 'T9s', 'AJo+', 'KQo']),
  MP: buildRangeSet(['55+', 'A6s+', 'A5s-A2s', 'K9s+', 'Q9s+', 'J9s+', 'T9s', '98s', 'ATo+', 'KJo+', 'QJo']),
  CO: buildRangeSet(['33+', 'A2s+', 'K8s+', 'Q8s+', 'J8s+', 'T8s+', '97s+', '87s', '76s', 'A9o+', 'KTo+', 'QTo+', 'JTo']),
  BTN: buildRangeSet([
    '22+',
    'A2s+',
    'K4s+',
    'Q6s+',
    'J7s+',
    'T7s+',
    '96s+',
    '86s+',
    '75s+',
    '64s+',
    '54s',
    'A4o+',
    'K8o+',
    'Q9o+',
    'J9o+',
    'T9o',
    '98o',
  ]),
  SB: buildRangeSet([
    '22+',
    'A2s+',
    'K6s+',
    'Q7s+',
    'J7s+',
    'T7s+',
    '97s+',
    '86s+',
    '76s',
    '65s',
    '54s',
    'A7o+',
    'K9o+',
    'Q9o+',
    'J9o+',
    'T9o',
  ]),
};

/**
 * Facing an Open Raise:
 * - Value 3-bet: QQ+, AKs, AKo (expanded by position: JJ, AQs in LP/Blinds)
 * - Polarized 3-bet bluffs: A5s-A2s, K9s, Q9s, J9s, 76s, 65s
 */
export const THREE_BET_VALUE_CORE = buildRangeSet(['QQ+', 'AKs', 'AKo']);
export const THREE_BET_VALUE_LP = buildRangeSet(['JJ+', 'AQs+', 'AKo']);
export const THREE_BET_BLUFF_POLAR = buildRangeSet(['A5s-A2s', 'K9s', 'Q9s', 'J9s', 'T8s', '76s', '65s']);

/**
 * Facing Open Raise Calling Ranges by Position Group
 */
export const CALL_OPEN_RANGES: Record<PositionGroup, Set<string>> = {
  EP: buildRangeSet(['77-JJ', 'AQs-ATs', 'KQs', 'KJs', 'QJs', 'JTs', 'AQo']),
  MP: buildRangeSet(['55-JJ', 'AQs-A9s', 'KJs+', 'QJs', 'JTs', 'T9s', 'AQo', 'KQo']),
  CO: buildRangeSet(['33-JJ', 'AQs-A8s', 'A5s-A4s', 'KTs+', 'QTs+', 'J9s+', 'T9s', '98s', 'AQo-AJo', 'KQo']),
  BTN: buildRangeSet([
    '22-JJ',
    'AQs-A2s',
    'K9s+',
    'Q9s+',
    'J9s+',
    'T8s+',
    '98s',
    '87s',
    '76s',
    '65s',
    'AQo-ATo',
    'KJo+',
    'QJo',
  ]),
  SB: buildRangeSet(['44-TT', 'AJs-A9s', 'KTs+', 'QTs+', 'JTs', 'T9s', '98s', 'AQo']),
  BB: buildRangeSet([
    '22-JJ',
    'AQs-A2s',
    'K6s+',
    'Q7s+',
    'J7s+',
    'T7s+',
    '97s+',
    '86s+',
    '75s+',
    '64s+',
    '54s',
    'AQo-A7o',
    'K9o+',
    'Q9o+',
    'J9o+',
    'T9o',
  ]),
};

/**
 * Facing 3-Bet: 4-Bet Value / Bluff & Call Ranges
 */
export const FOUR_BET_VALUE = buildRangeSet(['KK+', 'AKs']);
export const FOUR_BET_VALUE_WIDE = buildRangeSet(['QQ+', 'AKs', 'AKo']);
export const FOUR_BET_BLUFF = buildRangeSet(['A5s-A4s', 'KJs']);
export const CALL_THREE_BET = buildRangeSet(['77-QQ', 'AQs-AJs', 'KQs', 'QJs', 'JTs', 'AQo', 'AKo']);

/**
 * Short-Stack (< 15 BB) Push / Fold Chart by Position Group
 */
export const PUSH_15BB_RANGES: Record<PositionGroup, Set<string>> = {
  EP: buildRangeSet(['55+', 'A9s+', 'A5s', 'KTs+', 'QTs+', 'JTs', 'ATo+', 'KQo']),
  MP: buildRangeSet(['44+', 'A6s+', 'A5s-A3s', 'K9s+', 'QTs+', 'JTs', 'T9s', 'A9o+', 'KJo+']),
  CO: buildRangeSet(['22+', 'A2s+', 'K7s+', 'Q9s+', 'J9s+', 'T9s', '98s', 'A7o+', 'KTo+', 'QJo']),
  BTN: buildRangeSet([
    '22+',
    'A2s+',
    'K2s+',
    'Q6s+',
    'J7s+',
    'T7s+',
    '97s+',
    '87s',
    '76s',
    'A2o+',
    'K7o+',
    'Q9o+',
    'J9o+',
    'T9o',
  ]),
  SB: buildRangeSet([
    '22+',
    'A2s+',
    'K2s+',
    'Q4s+',
    'J7s+',
    'T7s+',
    '97s+',
    '86s+',
    '76s',
    '65s',
    'A2o+',
    'K5o+',
    'Q8o+',
    'J9o+',
    'T9o',
  ]),
  BB: buildRangeSet(['44+', 'A2s+', 'K8s+', 'Q9s+', 'J9s+', 'T9s', 'A7o+', 'KTo+', 'QJo']),
};

export interface PreflopChartDecision {
  handCode: string;
  posGroup: PositionGroup;
  shouldOpenRFI: boolean;
  shouldValue3Bet: boolean;
  shouldBluff3Bet: boolean;
  shouldCallOpen: boolean;
  shouldValue4Bet: boolean;
  shouldBluff4Bet: boolean;
  shouldCall3Bet: boolean;
  shouldPushShortStack: boolean;
}

export function evaluatePreflopChart(
  holeCards: [Card, Card],
  pos: TablePosition | undefined
): PreflopChartDecision {
  const handCode = toHandCode(holeCards);
  const posGroup = mapPositionGroup(pos);
  const rfiKey: Exclude<PositionGroup, 'BB'> = posGroup === 'BB' ? 'BTN' : posGroup;
  const isLateOrBlind = posGroup === 'CO' || posGroup === 'BTN' || posGroup === 'SB' || posGroup === 'BB';

  return {
    handCode,
    posGroup,
    shouldOpenRFI: RFI_RANGES[rfiKey].has(handCode),
    shouldValue3Bet: isLateOrBlind
      ? THREE_BET_VALUE_LP.has(handCode)
      : THREE_BET_VALUE_CORE.has(handCode),
    shouldBluff3Bet: THREE_BET_BLUFF_POLAR.has(handCode),
    shouldCallOpen: CALL_OPEN_RANGES[posGroup].has(handCode),
    shouldValue4Bet: isLateOrBlind
      ? FOUR_BET_VALUE_WIDE.has(handCode)
      : FOUR_BET_VALUE.has(handCode),
    shouldBluff4Bet: FOUR_BET_BLUFF.has(handCode),
    shouldCall3Bet: CALL_THREE_BET.has(handCode),
    shouldPushShortStack: PUSH_15BB_RANGES[posGroup].has(handCode),
  };
}
