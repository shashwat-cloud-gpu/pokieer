import { describe, expect, it } from 'vitest';
import type { Card, Rank, Suit } from '@pokieer/shared';
import {
  compareEvaluatedHands,
  evaluateBestHand,
  evaluateFiveCardHand,
} from '@pokieer/shared/evaluator';

const SUIT_CHAR: Record<string, Suit> = {
  s: 'spades',
  h: 'hearts',
  d: 'diamonds',
  c: 'clubs',
};

const RANK_CHAR: Record<string, Rank> = {
  '2': 2,
  '3': 3,
  '4': 4,
  '5': 5,
  '6': 6,
  '7': 7,
  '8': 8,
  '9': 9,
  T: 10,
  J: 11,
  Q: 12,
  K: 13,
  A: 14,
};

function c(code: string): Card {
  const rank = RANK_CHAR[code[0]];
  const suit = SUIT_CHAR[code[1]];
  if (!rank || !suit) {
    throw new Error(`Invalid test card code: ${code}`);
  }
  return { rank, suit };
}

function cards(...codes: string[]): Card[] {
  return codes.map(c);
}

function five(...codes: string[]): [Card, Card, Card, Card, Card] {
  return cards(...codes) as [Card, Card, Card, Card, Card];
}

describe('Hand Evaluator (@pokieer/shared/evaluator)', () => {
  it('recognizes all 10 hand categories in strictly increasing rank order', () => {
    const orderedHands = [
      evaluateFiveCardHand(five('As', 'Qd', '9c', '6h', '2s')), // 1 HIGH_CARD
      evaluateFiveCardHand(five('Ts', 'Th', 'Ac', '9d', '3s')), // 2 ONE_PAIR
      evaluateFiveCardHand(five('Ks', 'Kh', '8c', '8d', 'As')), // 3 TWO_PAIR
      evaluateFiveCardHand(five('Qs', 'Qh', 'Qc', 'Ad', '7s')), // 4 THREE_OF_A_KIND
      evaluateFiveCardHand(five('Ts', '9h', '8c', '7d', '6s')), // 5 STRAIGHT
      evaluateFiveCardHand(five('Ad', 'Jd', '8d', '5d', '2d')), // 6 FLUSH
      evaluateFiveCardHand(five('Ks', 'Kh', 'Kd', 'Tc', 'Ts')), // 7 FULL_HOUSE
      evaluateFiveCardHand(five('As', 'Ah', 'Ad', 'Ac', 'Ks')), // 8 FOUR_OF_A_KIND
      evaluateFiveCardHand(five('9h', '8h', '7h', '6h', '5h')), // 9 STRAIGHT_FLUSH
      evaluateFiveCardHand(five('As', 'Ks', 'Qs', 'Js', 'Ts')), // 10 ROYAL_FLUSH
    ];

    const expectedCategories = [
      'HIGH_CARD',
      'ONE_PAIR',
      'TWO_PAIR',
      'THREE_OF_A_KIND',
      'STRAIGHT',
      'FLUSH',
      'FULL_HOUSE',
      'FOUR_OF_A_KIND',
      'STRAIGHT_FLUSH',
      'ROYAL_FLUSH',
    ];

    for (let i = 0; i < orderedHands.length; i++) {
      expect(orderedHands[i].category).toBe(expectedCategories[i]);
      expect(orderedHands[i].categoryRank).toBe(i + 1);
      expect(orderedHands[i].bestFive).toHaveLength(5);
      if (i > 0) {
        expect(compareEvaluatedHands(orderedHands[i], orderedHands[i - 1])).toBeGreaterThan(0);
        expect(compareEvaluatedHands(orderedHands[i - 1], orderedHands[i])).toBeLessThan(0);
        expect(orderedHands[i].score).toBeGreaterThan(orderedHands[i - 1].score);
      }
    }

    expect(orderedHands[2].label).toBe('Two Pair, Kings and Eights, Ace kicker');
    expect(orderedHands[6].label).toBe('Full House, Kings full of Tens');
    expect(orderedHands[9].label).toBe('Royal Flush');
    expect(orderedHands[9].shortLabel).toBe('Royal Flush');
  });

  it('evaluates wheel straight (A-2-3-4-5) as 5-high straight and straight flush', () => {
    const wheel = evaluateFiveCardHand(five('As', '2d', '3c', '4h', '5s'));
    const sixHigh = evaluateFiveCardHand(five('2d', '3c', '4h', '5s', '6c'));
    const broadway = evaluateFiveCardHand(five('Td', 'Jc', 'Qh', 'Ks', 'Ad'));

    expect(wheel.category).toBe('STRAIGHT');
    expect(wheel.tieBreakers).toEqual([5]);
    expect(wheel.bestFive.map((x) => x.rank)).toEqual([5, 4, 3, 2, 14]);
    expect(wheel.label).toBe('Straight, Five-high');

    expect(sixHigh.tieBreakers).toEqual([6]);
    expect(broadway.tieBreakers).toEqual([14]);

    expect(compareEvaluatedHands(sixHigh, wheel)).toBeGreaterThan(0);
    expect(compareEvaluatedHands(broadway, sixHigh)).toBeGreaterThan(0);

    const wheelFlush = evaluateFiveCardHand(five('Ah', '2h', '3h', '4h', '5h'));
    const sixHighFlush = evaluateFiveCardHand(five('2d', '3d', '4d', '5d', '6d'));
    const royalFlush = evaluateFiveCardHand(five('Ac', 'Kc', 'Qc', 'Jc', 'Tc'));

    expect(wheelFlush.category).toBe('STRAIGHT_FLUSH');
    expect(wheelFlush.tieBreakers).toEqual([5]);
    expect(compareEvaluatedHands(sixHighFlush, wheelFlush)).toBeGreaterThan(0);
    expect(compareEvaluatedHands(royalFlush, sixHighFlush)).toBeGreaterThan(0);
  });

  it('evaluates 6-card and 7-card hands accurately and picks the best 5 of 7', () => {
    // 7 cards have a pair of Aces, a Straight, AND an Ace-high Flush -> Flush must win.
    const sevenCards = cards('Ah', 'Kh', 'Qd', 'Jh', 'Th', '9h', 'As');
    const best7 = evaluateBestHand(sevenCards);
    expect(best7.category).toBe('FLUSH');
    expect(best7.tieBreakers).toEqual([14, 13, 11, 10, 9]);

    // 6 cards with two trips (Kings and Sevens) -> Full House, Kings full of Sevens
    const sixCards = cards('Ks', 'Kh', 'Kd', '7s', '7h', '7d');
    const best6 = evaluateBestHand(sixCards);
    expect(best6.category).toBe('FULL_HOUSE');
    expect(best6.tieBreakers).toEqual([13, 7]);
  });

  it('handles board-plays ties across 7-card hands', () => {
    // Board has Royal Flush -> both players tie regardless of hole cards
    const boardRoyal = cards('As', 'Ks', 'Qs', 'Js', 'Ts');
    const p1 = evaluateBestHand([...cards('2c', '3d'), ...boardRoyal]);
    const p2 = evaluateBestHand([...cards('9s', '8h'), ...boardRoyal]);

    expect(p1.category).toBe('ROYAL_FLUSH');
    expect(p2.category).toBe('ROYAL_FLUSH');
    expect(compareEvaluatedHands(p1, p2)).toBe(0);

    // Board has Quads + Ace kicker -> both players play the board
    const boardQuads = cards('7s', '7h', '7d', '7c', 'As');
    const q1 = evaluateBestHand([...cards('Kd', 'Qc'), ...boardQuads]);
    const q2 = evaluateBestHand([...cards('2h', '3c'), ...boardQuads]);
    expect(q1.category).toBe('FOUR_OF_A_KIND');
    expect(q1.tieBreakers).toEqual([7, 14]);
    expect(compareEvaluatedHands(q1, q2)).toBe(0);
  });

  it('resolves kicker tie-breakers accurately within every hand category', () => {
    // High card 5th kicker
    const hcWin = evaluateFiveCardHand(five('As', 'Kd', '9c', '6h', '4s'));
    const hcLose = evaluateFiveCardHand(five('Ah', 'Kc', '9d', '6s', '3c'));
    expect(compareEvaluatedHands(hcWin, hcLose)).toBeGreaterThan(0);

    // One pair 3rd kicker
    const opWin = evaluateFiveCardHand(five('Js', 'Jh', 'Ac', '8d', '5s'));
    const opLose = evaluateFiveCardHand(five('Jc', 'Jd', 'As', '8h', '4c'));
    expect(compareEvaluatedHands(opWin, opLose)).toBeGreaterThan(0);

    // Two pair: higher top pair, second pair, kicker, and counterfeit 7-card board
    const tpHigh = evaluateFiveCardHand(five('As', 'Ah', '2c', '2d', '3s'));
    const tpLow = evaluateFiveCardHand(five('Ks', 'Kh', 'Qc', 'Qd', 'As'));
    expect(compareEvaluatedHands(tpHigh, tpLow)).toBeGreaterThan(0);

    const tpKickerWin = evaluateFiveCardHand(five('Ks', 'Kh', '8c', '8d', 'As'));
    const tpKickerLose = evaluateFiveCardHand(five('Kc', 'Kd', '8h', '8s', 'Qs'));
    expect(compareEvaluatedHands(tpKickerWin, tpKickerLose)).toBeGreaterThan(0);

    // Counterfeit check: Board QQJJ5, player A has 44 (counterfeited -> plays QQJJ5), player B has A2 -> QQJJA wins!
    const board = cards('Qs', 'Qh', 'Jd', 'Jc', '5s');
    const counterfeited = evaluateBestHand([...cards('4h', '4c'), ...board]);
    const aceKicker = evaluateBestHand([...cards('As', '2d'), ...board]);
    expect(counterfeited.tieBreakers).toEqual([12, 11, 5]);
    expect(aceKicker.tieBreakers).toEqual([12, 11, 14]);
    expect(compareEvaluatedHands(aceKicker, counterfeited)).toBeGreaterThan(0);

    // Three of a kind kickers
    const tripsWin = evaluateFiveCardHand(five('9s', '9h', '9d', 'Ac', '8s'));
    const tripsLose = evaluateFiveCardHand(five('9s', '9h', '9d', 'Ac', '7s'));
    expect(compareEvaluatedHands(tripsWin, tripsLose)).toBeGreaterThan(0);

    // Flush 5th card tie-breaker
    const flWin = evaluateFiveCardHand(five('Ah', 'Kh', 'Qh', '9h', '4h'));
    const flLose = evaluateFiveCardHand(five('Ad', 'Kd', 'Qd', '9d', '3d'));
    expect(compareEvaluatedHands(flWin, flLose)).toBeGreaterThan(0);

    // Full house: trips rank beats pair rank
    const fhWin = evaluateFiveCardHand(five('9s', '9h', '9d', '2c', '2s'));
    const fhLose = evaluateFiveCardHand(five('8s', '8h', '8d', 'Ac', 'As'));
    expect(compareEvaluatedHands(fhWin, fhLose)).toBeGreaterThan(0);

    // Four of a kind kicker
    const quadWin = evaluateFiveCardHand(five('6s', '6h', '6d', '6c', 'As'));
    const quadLose = evaluateFiveCardHand(five('6s', '6h', '6d', '6c', 'Ks'));
    expect(compareEvaluatedHands(quadWin, quadLose)).toBeGreaterThan(0);
  });

  it('throws cleanly on invalid card counts, duplicate cards, and invalid ranks or suits', () => {
    expect(() => evaluateBestHand(cards('As', 'Kd', '9c', '6h'))).toThrow();
    expect(() =>
      evaluateBestHand(cards('As', 'Kd', '9c', '6h', '2s', '3c', '4d', '5h'))
    ).toThrow();
    expect(() =>
      evaluateFiveCardHand(cards('As', 'Kd', '9c', '6h') as unknown as [Card, Card, Card, Card, Card])
    ).toThrow();

    // Duplicate card in 5-card and 7-card evaluations
    expect(() => evaluateFiveCardHand(five('As', 'As', 'Kd', 'Qc', 'Jh'))).toThrow(/Duplicate/);
    expect(() =>
      evaluateBestHand(cards('As', 'Kd', '9c', '6h', '2s', '3c', 'As'))
    ).toThrow(/Duplicate/);

    // Invalid rank / suit
    expect(() =>
      evaluateFiveCardHand([
        { rank: 1 as Rank, suit: 'spades' },
        c('Kd'),
        c('Qc'),
        c('Jh'),
        c('Ts'),
      ])
    ).toThrow(/Invalid rank/);
    expect(() =>
      evaluateFiveCardHand([
        { rank: 14, suit: 'toString' as Suit },
        c('Kd'),
        c('Qc'),
        c('Jh'),
        c('Ts'),
      ])
    ).toThrow(/Invalid suit/);
  });
});
