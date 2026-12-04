export type Suit = 'spades' | 'hearts' | 'diamonds' | 'clubs';

/**
 * Numeric card rank: 2..10 for pip cards, 11=J, 12=Q, 13=K, 14=A.
 */
export type Rank = 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14;

export interface Card {
  rank: Rank;
  suit: Suit;
}

export type HandCategory =
  | 'HIGH_CARD'
  | 'ONE_PAIR'
  | 'TWO_PAIR'
  | 'THREE_OF_A_KIND'
  | 'STRAIGHT'
  | 'FLUSH'
  | 'FULL_HOUSE'
  | 'FOUR_OF_A_KIND'
  | 'STRAIGHT_FLUSH'
  | 'ROYAL_FLUSH';

export interface EvaluatedHand {
  category: HandCategory;
  /** Numeric category strength from 1 (HIGH_CARD) to 10 (ROYAL_FLUSH). */
  categoryRank: number;
  /** Deterministic numeric tie-breaker score for direct comparison. */
  score: number;
  /** Ordered kicker/tie-breaker ranks used to compute score. */
  tieBreakers: number[];
  /** Best 5-card poker hand formed from the available cards. */
  bestFive: [Card, Card, Card, Card, Card];
  /** Full human-readable label (e.g., "Full House, Kings full of Tens"). */
  label: string;
  /** Concise label for compact UI badges (e.g., "Full House"). */
  shortLabel: string;
}
