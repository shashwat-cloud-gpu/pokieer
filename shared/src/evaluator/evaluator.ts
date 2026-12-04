import type { Card, EvaluatedHand, HandCategory, Rank, Suit } from '../types/index.js';
import { HAND_CATEGORY_NAMES, HAND_CATEGORY_RANK } from '../constants/poker.js';

const SUIT_TO_INDEX: Record<Suit, number> = {
  spades: 0,
  hearts: 1,
  diamonds: 2,
  clubs: 3,
};

const RANK_SINGULAR: Record<Rank, string> = {
  2: 'Two',
  3: 'Three',
  4: 'Four',
  5: 'Five',
  6: 'Six',
  7: 'Seven',
  8: 'Eight',
  9: 'Nine',
  10: 'Ten',
  11: 'Jack',
  12: 'Queen',
  13: 'King',
  14: 'Ace',
};

const RANK_PLURAL: Record<Rank, string> = {
  2: 'Twos',
  3: 'Threes',
  4: 'Fours',
  5: 'Fives',
  6: 'Sixes',
  7: 'Sevens',
  8: 'Eights',
  9: 'Nines',
  10: 'Tens',
  11: 'Jacks',
  12: 'Queens',
  13: 'Kings',
  14: 'Aces',
};

const SCORE_BASE = 15;

// Precomputed 5-card combinations for N = 5, 6, 7 to avoid runtime allocation during Monte Carlo rollouts.
const COMBOS_5: ReadonlyArray<readonly [number, number, number, number, number]> = [[0, 1, 2, 3, 4]];

const COMBOS_6: ReadonlyArray<readonly [number, number, number, number, number]> = [
  [0, 1, 2, 3, 4],
  [0, 1, 2, 3, 5],
  [0, 1, 2, 4, 5],
  [0, 1, 3, 4, 5],
  [0, 2, 3, 4, 5],
  [1, 2, 3, 4, 5],
];

const COMBOS_7: ReadonlyArray<readonly [number, number, number, number, number]> = (() => {
  const combos: Array<[number, number, number, number, number]> = [];
  for (let a = 0; a < 7; a++) {
    for (let b = a + 1; b < 7; b++) {
      for (let c = b + 1; c < 7; c++) {
        for (let d = c + 1; d < 7; d++) {
          for (let e = d + 1; e < 7; e++) {
            combos.push([a, b, c, d, e]);
          }
        }
      }
    }
  }
  return combos;
})();

function rankName(rank: number): string {
  return RANK_SINGULAR[rank as Rank] ?? String(rank);
}

function rankPlural(rank: number): string {
  return RANK_PLURAL[rank as Rank] ?? `${rank}s`;
}

function computeScore(categoryRank: number, tieBreakers: readonly number[]): number {
  let score = categoryRank;
  for (let i = 0; i < 5; i++) {
    score = score * SCORE_BASE + (tieBreakers[i] ?? 0);
  }
  return score;
}

function getSuitIndex(suit: unknown): number {
  switch (suit) {
    case 'spades':
      return 0;
    case 'hearts':
      return 1;
    case 'diamonds':
      return 2;
    case 'clubs':
      return 3;
    default:
      return -1;
  }
}

function validateCards(cards: readonly Card[]): void {
  if (!Array.isArray(cards)) {
    throw new Error('Cards must be an array');
  }
  let loMask = 0;
  let hiMask = 0;

  for (let i = 0; i < cards.length; i++) {
    const card: unknown = cards[i];
    if (card === null || typeof card !== 'object') {
      throw new Error(`Invalid card at index ${i}`);
    }
    const { rank, suit } = card as { rank: unknown; suit: unknown };
    const suitIdx = getSuitIndex(suit);
    if (suitIdx === -1) {
      throw new Error(`Invalid suit "${String(suit)}" at index ${i}`);
    }
    if (typeof rank !== 'number' || !Number.isInteger(rank) || rank < 2 || rank > 14) {
      throw new Error(`Invalid rank "${String(rank)}" at index ${i}`);
    }

    const bitId = suitIdx * 13 + (rank - 2);
    if (bitId < 26) {
      const bit = 1 << bitId;
      if ((loMask & bit) !== 0) {
        throw new Error(`Duplicate card detected: ${rankName(rank)} of ${String(suit)}`);
      }
      loMask |= bit;
    } else {
      const bit = 1 << (bitId - 26);
      if ((hiMask & bit) !== 0) {
        throw new Error(`Duplicate card detected: ${rankName(rank)} of ${String(suit)}`);
      }
      hiMask |= bit;
    }
  }
}

function sortFiveDesc(c0: Card, c1: Card, c2: Card, c3: Card, c4: Card): [Card, Card, Card, Card, Card] {
  const arr: [Card, Card, Card, Card, Card] = [c0, c1, c2, c3, c4];
  for (let i = 1; i < 5; i++) {
    const current = arr[i];
    let j = i - 1;
    while (
      j >= 0 &&
      (arr[j].rank < current.rank ||
        (arr[j].rank === current.rank && SUIT_TO_INDEX[arr[j].suit] > SUIT_TO_INDEX[current.suit]))
    ) {
      arr[j + 1] = arr[j];
      j--;
    }
    arr[j + 1] = current;
  }
  return arr;
}

function formatHandLabel(category: HandCategory, tieBreakers: readonly number[]): string {
  switch (category) {
    case 'ROYAL_FLUSH':
      return 'Royal Flush';
    case 'STRAIGHT_FLUSH':
      return `Straight Flush, ${rankName(tieBreakers[0])}-high`;
    case 'FOUR_OF_A_KIND':
      return `Four of a Kind, ${rankPlural(tieBreakers[0])}, ${rankName(tieBreakers[1])} kicker`;
    case 'FULL_HOUSE':
      return `Full House, ${rankPlural(tieBreakers[0])} full of ${rankPlural(tieBreakers[1])}`;
    case 'FLUSH':
      return `Flush, ${rankName(tieBreakers[0])}-high`;
    case 'STRAIGHT':
      return `Straight, ${rankName(tieBreakers[0])}-high`;
    case 'THREE_OF_A_KIND':
      return `Three of a Kind, ${rankPlural(tieBreakers[0])}, ${rankName(tieBreakers[1])} and ${rankName(tieBreakers[2])} kickers`;
    case 'TWO_PAIR':
      return `Two Pair, ${rankPlural(tieBreakers[0])} and ${rankPlural(tieBreakers[1])}, ${rankName(tieBreakers[2])} kicker`;
    case 'ONE_PAIR':
      return `One Pair, ${rankPlural(tieBreakers[0])}, ${rankName(tieBreakers[1])}, ${rankName(tieBreakers[2])}, ${rankName(tieBreakers[3])} kickers`;
    case 'HIGH_CARD':
      return `High Card, ${rankName(tieBreakers[0])}-high`;
  }
}

function buildResult(
  category: HandCategory,
  tieBreakers: number[],
  bestFive: [Card, Card, Card, Card, Card]
): EvaluatedHand {
  const categoryRank = HAND_CATEGORY_RANK[category];
  return {
    category,
    categoryRank,
    score: computeScore(categoryRank, tieBreakers),
    tieBreakers,
    bestFive,
    label: formatHandLabel(category, tieBreakers),
    shortLabel: HAND_CATEGORY_NAMES[category],
  };
}

function evaluateFiveUnchecked(c0: Card, c1: Card, c2: Card, c3: Card, c4: Card): EvaluatedHand {
  const s = sortFiveDesc(c0, c1, c2, c3, c4);
  const r0 = s[0].rank;
  const r1 = s[1].rank;
  const r2 = s[2].rank;
  const r3 = s[3].rank;
  const r4 = s[4].rank;

  const isFlush =
    s[0].suit === s[1].suit &&
    s[0].suit === s[2].suit &&
    s[0].suit === s[3].suit &&
    s[0].suit === s[4].suit;

  // Group sorted ranks into run lengths (at most 5 groups)
  const groupRanks: number[] = [];
  const groupCounts: number[] = [];
  const groupStartIdx: number[] = [];

  let i = 0;
  while (i < 5) {
    const rank = s[i].rank;
    let count = 1;
    while (i + count < 5 && s[i + count].rank === rank) {
      count++;
    }
    groupRanks.push(rank);
    groupCounts.push(count);
    groupStartIdx.push(i);
    i += count;
  }

  const numGroups = groupRanks.length;

  if (numGroups === 5) {
    // All 5 ranks distinct: Straight / Flush / Straight Flush / Royal Flush / High Card
    let straightHigh = 0;
    let straightBestFive = s;
    if (r0 - r4 === 4) {
      straightHigh = r0;
    } else if (r0 === 14 && r1 === 5 && r2 === 4 && r3 === 3 && r4 === 2) {
      // Wheel straight (A-2-3-4-5): 5-high, Ace plays low
      straightHigh = 5;
      straightBestFive = [s[1], s[2], s[3], s[4], s[0]];
    }

    if (isFlush && straightHigh === 14) {
      return buildResult('ROYAL_FLUSH', [14], straightBestFive);
    }
    if (isFlush && straightHigh > 0) {
      return buildResult('STRAIGHT_FLUSH', [straightHigh], straightBestFive);
    }
    if (isFlush) {
      return buildResult('FLUSH', [r0, r1, r2, r3, r4], s);
    }
    if (straightHigh > 0) {
      return buildResult('STRAIGHT', [straightHigh], straightBestFive);
    }
    return buildResult('HIGH_CARD', [r0, r1, r2, r3, r4], s);
  }

  if (numGroups === 4) {
    // One Pair (2, 1, 1, 1)
    let pairGroupIdx = 0;
    for (let g = 0; g < 4; g++) {
      if (groupCounts[g] === 2) {
        pairGroupIdx = g;
        break;
      }
    }
    const pairStart = groupStartIdx[pairGroupIdx];
    const kickers: Card[] = [];
    const kickerRanks: number[] = [];
    for (let g = 0; g < 4; g++) {
      if (g !== pairGroupIdx) {
        kickers.push(s[groupStartIdx[g]]);
        kickerRanks.push(groupRanks[g]);
      }
    }
    const bestFive: [Card, Card, Card, Card, Card] = [
      s[pairStart],
      s[pairStart + 1],
      kickers[0],
      kickers[1],
      kickers[2],
    ];
    return buildResult(
      'ONE_PAIR',
      [groupRanks[pairGroupIdx], kickerRanks[0], kickerRanks[1], kickerRanks[2]],
      bestFive
    );
  }

  if (numGroups === 3) {
    // Either Three of a Kind (3, 1, 1) or Two Pair (2, 2, 1)
    let tripGroupIdx = -1;
    for (let g = 0; g < 3; g++) {
      if (groupCounts[g] === 3) {
        tripGroupIdx = g;
        break;
      }
    }

    if (tripGroupIdx !== -1) {
      const start = groupStartIdx[tripGroupIdx];
      const kickers: Card[] = [];
      const kickerRanks: number[] = [];
      for (let g = 0; g < 3; g++) {
        if (g !== tripGroupIdx) {
          kickers.push(s[groupStartIdx[g]]);
          kickerRanks.push(groupRanks[g]);
        }
      }
      const bestFive: [Card, Card, Card, Card, Card] = [
        s[start],
        s[start + 1],
        s[start + 2],
        kickers[0],
        kickers[1],
      ];
      return buildResult(
        'THREE_OF_A_KIND',
        [groupRanks[tripGroupIdx], kickerRanks[0], kickerRanks[1]],
        bestFive
      );
    }

    // Two Pair (2, 2, 1): pairs are in descending order already
    const pairStarts: number[] = [];
    const pairRanks: number[] = [];
    let kickerCard!: Card;
    let kickerRank = 0;
    for (let g = 0; g < 3; g++) {
      if (groupCounts[g] === 2) {
        pairStarts.push(groupStartIdx[g]);
        pairRanks.push(groupRanks[g]);
      } else {
        kickerCard = s[groupStartIdx[g]];
        kickerRank = groupRanks[g];
      }
    }
    const bestFive: [Card, Card, Card, Card, Card] = [
      s[pairStarts[0]],
      s[pairStarts[0] + 1],
      s[pairStarts[1]],
      s[pairStarts[1] + 1],
      kickerCard,
    ];
    return buildResult('TWO_PAIR', [pairRanks[0], pairRanks[1], kickerRank], bestFive);
  }

  // numGroups === 2: Either Four of a Kind (4, 1) or Full House (3, 2)
  if (groupCounts[0] === 4 || groupCounts[1] === 4) {
    const quadIdx = groupCounts[0] === 4 ? 0 : 1;
    const kickIdx = quadIdx === 0 ? 1 : 0;
    const qs = groupStartIdx[quadIdx];
    const bestFive: [Card, Card, Card, Card, Card] = [
      s[qs],
      s[qs + 1],
      s[qs + 2],
      s[qs + 3],
      s[groupStartIdx[kickIdx]],
    ];
    return buildResult('FOUR_OF_A_KIND', [groupRanks[quadIdx], groupRanks[kickIdx]], bestFive);
  }

  // Full House (3, 2)
  const tripIdx = groupCounts[0] === 3 ? 0 : 1;
  const pairIdx = tripIdx === 0 ? 1 : 0;
  const ts = groupStartIdx[tripIdx];
  const ps = groupStartIdx[pairIdx];
  const bestFive: [Card, Card, Card, Card, Card] = [
    s[ts],
    s[ts + 1],
    s[ts + 2],
    s[ps],
    s[ps + 1],
  ];
  return buildResult('FULL_HOUSE', [groupRanks[tripIdx], groupRanks[pairIdx]], bestFive);
}

/**
 * Evaluate an exact 5-card Texas Hold'em hand.
 * Throws if card count is not 5 or if duplicate/invalid cards are present.
 */
export function evaluateFiveCardHand(cards: [Card, Card, Card, Card, Card]): EvaluatedHand {
  if (!Array.isArray(cards) || cards.length !== 5) {
    throw new Error(`evaluateFiveCardHand requires exactly 5 cards, received ${Array.isArray(cards) ? cards.length : typeof cards}`);
  }
  validateCards(cards);
  return evaluateFiveUnchecked(cards[0], cards[1], cards[2], cards[3], cards[4]);
}

/**
 * Evaluate the best 5-card poker hand out of 5, 6, or 7 cards.
 * Throws if card count is outside 5..7 or if duplicate/invalid cards are present.
 */
export function evaluateBestHand(cards: Card[]): EvaluatedHand {
  if (!Array.isArray(cards) || cards.length < 5 || cards.length > 7) {
    throw new Error(
      `evaluateBestHand requires 5, 6, or 7 cards, received ${Array.isArray(cards) ? cards.length : typeof cards}`
    );
  }
  validateCards(cards);

  if (cards.length === 5) {
    return evaluateFiveUnchecked(cards[0], cards[1], cards[2], cards[3], cards[4]);
  }

  const combos = cards.length === 6 ? COMBOS_6 : COMBOS_7;
  let best: EvaluatedHand | null = null;

  for (let i = 0; i < combos.length; i++) {
    const [a, b, c, d, e] = combos[i];
    const candidate = evaluateFiveUnchecked(cards[a], cards[b], cards[c], cards[d], cards[e]);
    if (best === null || candidate.score > best.score) {
      best = candidate;
    }
  }

  return best!;
}

/**
 * Compare two evaluated 5-card hands.
 * Returns > 0 if `a` wins, < 0 if `b` wins, or 0 if they tie.
 */
export function compareEvaluatedHands(a: EvaluatedHand, b: EvaluatedHand): number {
  if (a.categoryRank !== b.categoryRank) {
    return a.categoryRank - b.categoryRank;
  }
  const len = Math.max(a.tieBreakers.length, b.tieBreakers.length);
  for (let i = 0; i < len; i++) {
    const diff = (a.tieBreakers[i] ?? 0) - (b.tieBreakers[i] ?? 0);
    if (diff !== 0) {
      return diff;
    }
  }
  if (a.score !== b.score) {
    return a.score - b.score;
  }
  return 0;
}
