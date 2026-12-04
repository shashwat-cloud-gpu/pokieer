import type { Card, Rank, Suit, TablePosition } from '@pokieer/shared';

const SUITS: readonly Suit[] = ['spades', 'hearts', 'diamonds', 'clubs'];
const RANKS: readonly Rank[] = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14];

export function cardKey(card: Card): string {
  return `${card.rank}-${card.suit}`;
}

/**
 * Generates a fresh 52-card deck.
 */
export function createFullDeck(): Card[] {
  const deck: Card[] = [];
  for (const suit of SUITS) {
    for (const rank of RANKS) {
      deck.push({ rank, suit });
    }
  }
  return deck;
}

/**
 * Returns ONLY unseen cards = 52 minus bot's own holeCards minus public communityCards.
 * Strictly respects the anti-cheat invariant: zero access to any opponent's holeCards or deck.
 */
export function getUnseenCards(
  holeCards: [Card, Card],
  communityCards: Card[]
): Card[] {
  const seen = new Set<string>();
  seen.add(cardKey(holeCards[0]));
  seen.add(cardKey(holeCards[1]));
  for (const c of communityCards) {
    seen.add(cardKey(c));
  }

  const unseen: Card[] = [];
  for (const suit of SUITS) {
    for (const rank of RANKS) {
      const key = `${rank}-${suit}`;
      if (!seen.has(key)) {
        unseen.push({ rank, suit });
      }
    }
  }
  return unseen;
}

/**
 * Computes Bill Chen starting hand formula score (~ -1 to 20).
 */
export function computeChenScore(holeCards: [Card, Card]): number {
  const [c1, c2] = holeCards;
  const high = Math.max(c1.rank, c2.rank);
  const low = Math.min(c1.rank, c2.rank);
  const isPair = c1.rank === c2.rank;
  const isSuited = c1.suit === c2.suit;

  const baseHighScore = (rank: number): number => {
    if (rank === 14) return 10;
    if (rank === 13) return 8;
    if (rank === 12) return 7;
    if (rank === 11) return 6;
    return rank / 2;
  };

  let score = baseHighScore(high);

  if (isPair) {
    score = Math.max(5, score * 2);
  } else {
    if (isSuited) {
      score += 2;
    }

    const gap = high - low - 1;
    if (gap === 1) score -= 1;
    else if (gap === 2) score -= 2;
    else if (gap === 3) score -= 4;
    else if (gap >= 4) score -= 5;

    // Straight bonus for connected / 1-gapper below Q (also handle A-low wheel slightly)
    if (gap <= 1 && high < 12) {
      score += 1;
    }
  }

  return Math.ceil(score);
}

/**
 * Returns normalized preflop hand strength in [0, 1] calibrated to Texas Hold'em equity
 * across all 169 starting hand archetypes (pairs, suited broadways, connectors, etc.).
 */
export function getPreflopHandStrength(holeCards: [Card, Card]): number {
  const [c1, c2] = holeCards;
  const high = Math.max(c1.rank, c2.rank);
  const low = Math.min(c1.rank, c2.rank);
  const isPair = high === low;
  const isSuited = c1.suit === c2.suit;
  const gap = high - low;

  if (isPair) {
    // 22 (~0.56) up to AA (1.00)
    const pairScore = 0.56 + ((high - 2) / 12) * 0.44;
    return Math.min(1, pairScore);
  }

  const highVal = (high - 2) / 12; // 0..1
  const lowVal = (low - 2) / 12; // 0..1

  let score = 0.14 + highVal * 0.36 + lowVal * 0.24;

  if (isSuited) {
    score += 0.08;
  }

  // Connectedness vs dominated gap penalty
  if (gap === 1) {
    score += isSuited ? 0.08 : 0.05;
  } else if (gap === 2) {
    score += isSuited ? 0.05 : 0.025;
  } else if (gap === 3) {
    score += isSuited ? 0.01 : -0.02;
  } else if (gap === 4) {
    score += isSuited ? -0.04 : -0.08;
  } else {
    score += isSuited ? -0.09 : -0.15;
  }

  // Wheel Ace bonus (A2s-A5s have nut flush + straight playability)
  if (high === 14 && low <= 5) {
    score += isSuited ? 0.08 : 0.02;
  }

  // Broadway & Ace-high bonuses
  if (high === 14 && low >= 10) {
    score += 0.09;
  } else if (high >= 12 && low >= 10) {
    score += 0.06;
  }

  return Math.max(0.05, Math.min(0.94, score));
}

/**
 * Returns whether a hand is suited/connected playable speculative material.
 */
export function isPlayableSpeculative(holeCards: [Card, Card]): boolean {
  const [c1, c2] = holeCards;
  const high = Math.max(c1.rank, c2.rank);
  const low = Math.min(c1.rank, c2.rank);
  if (high === low) return true;
  if (c1.suit === c2.suit && (high === 14 || (high - low <= 2 && low >= 4))) return true;
  if (high - low === 1 && low >= 7) return true;
  return false;
}

/**
 * Positional tightness score: 0 (UTG tightest) -> 1 (BTN widest).
 */
export function getPositionScore(position: TablePosition | undefined): number {
  switch (position) {
    case 'UTG':
      return 0.15;
    case 'UTG+1':
      return 0.25;
    case 'MP':
      return 0.38;
    case 'LJ':
      return 0.5;
    case 'HJ':
      return 0.62;
    case 'CO':
      return 0.78;
    case 'BTN':
      return 0.95;
    case 'SB':
      return 0.55;
    case 'BB':
      return 0.45;
    default:
      return 0.5;
  }
}

/**
 * Determines whether hero is likely In Position (IP) postflop relative to remaining opponents.
 * Uses seat order clockwise from dealer button.
 */
export function isInPositionPostflop(
  botSeatIndex: number,
  dealerSeatIndex: number,
  opponentSeatIndexes: number[],
  seatPositionMap: Record<number, TablePosition>
): boolean {
  if (opponentSeatIndexes.length === 0) return true;
  const botPos = seatPositionMap[botSeatIndex];
  if (botPos === 'BTN') return true;
  if (botPos === 'SB') return false;

  // Compute postflop acting order offset clockwise from dealer (1..N; dealer acts last = largest distance)
  const postflopOrder = (seatIdx: number): number => {
    const diff = seatIdx - dealerSeatIndex;
    return diff <= 0 ? diff + 1000 : diff;
  };

  const botOrder = postflopOrder(botSeatIndex);
  return opponentSeatIndexes.every((oppIdx) => botOrder > postflopOrder(oppIdx));
}
