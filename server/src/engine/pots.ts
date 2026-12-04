import { compareEvaluatedHands, evaluateBestHand } from '@pokieer/shared/evaluator';
import type {
  Card,
  EvaluatedHand,
  Pot,
  PotPayout,
  ServerSeatState,
  ShowdownResult,
} from '@pokieer/shared';
import { clockwiseDistanceAfter } from './positions.js';

/**
 * Compute Main Pot and any Side Pots from all players' `totalHandContribution`.
 * Dead money from folded players stays inside the pot slices they contributed to,
 * while folded players are excluded from `eligibleSeatIndexes`.
 * Side pots are ONLY split at contribution caps where at least one contributing
 * player is genuinely ALL_IN; ordinary unequal bets (such as SB 10 vs BB 20)
 * stay in a single Main Pot.
 * Consecutive slices with identical eligible seat lists are merged.
 */
export function calculatePots(seats: readonly ServerSeatState[]): Pot[] {
  let maxContribution = 0;
  const levelSet = new Set<number>();

  for (const seat of seats) {
    if (seat.totalHandContribution > maxContribution) {
      maxContribution = seat.totalHandContribution;
    }
    if (seat.status === 'ALL_IN' && seat.totalHandContribution > 0) {
      levelSet.add(seat.totalHandContribution);
    }
  }

  if (maxContribution <= 0) {
    return [];
  }

  levelSet.add(maxContribution);
  const levels = [...levelSet].sort((a, b) => a - b);
  const pots: Pot[] = [];
  let prevLevel = 0;

  for (const level of levels) {
    let sliceAmount = 0;
    const eligibleSeatIndexes: number[] = [];

    for (const seat of seats) {
      if (seat.totalHandContribution > prevLevel) {
        sliceAmount += Math.min(seat.totalHandContribution, level) - prevLevel;
      }
      const isInHand =
        seat.status !== 'FOLDED' &&
        seat.status !== 'BUSTED' &&
        seat.status !== 'SITTING_OUT';
      const canCompeteAtLevel =
        seat.totalHandContribution >= level ||
        (seat.status === 'ACTIVE' && seat.totalHandContribution > 0);

      if (isInHand && canCompeteAtLevel) {
        eligibleSeatIndexes.push(seat.seatIndex);
      }
    }

    eligibleSeatIndexes.sort((a, b) => a - b);

    if (sliceAmount <= 0) {
      prevLevel = level;
      continue;
    }

    if (eligibleSeatIndexes.length === 0) {
      // Defensive guard: if only folded players contributed at a top tier, merge into last pot.
      if (pots.length > 0) {
        pots[pots.length - 1].amount += sliceAmount;
      }
      prevLevel = level;
      continue;
    }

    const prevPot = pots.length > 0 ? pots[pots.length - 1] : null;
    if (
      prevPot &&
      prevPot.eligibleSeatIndexes.length === eligibleSeatIndexes.length &&
      prevPot.eligibleSeatIndexes.every((idx, i) => idx === eligibleSeatIndexes[i])
    ) {
      prevPot.amount += sliceAmount;
    } else {
      pots.push({
        id: pots.length === 0 ? 'main' : `side-${pots.length}`,
        amount: sliceAmount,
        eligibleSeatIndexes,
      });
    }

    prevLevel = level;
  }

  return pots;
}

/**
 * Sum total chips across all pots.
 */
export function sumPots(pots: readonly Pot[]): number {
  let total = 0;
  for (const pot of pots) {
    total += pot.amount;
  }
  return total;
}

/**
 * If one non-folded player has contributed strictly more than every other player
 * (including folded dead money) when no further betting can occur, return the
 * uncalled excess directly to that player's stack before showdown evaluation.
 */
export function refundUncalledExcess(seats: ServerSeatState[]): void {
  const nonFolded = seats.filter(
    (s) => s.status !== 'FOLDED' && s.status !== 'BUSTED' && s.status !== 'SITTING_OUT'
  );
  if (nonFolded.length < 2) {
    return;
  }

  const sortedByContrib = [...seats].sort(
    (a, b) => b.totalHandContribution - a.totalHandContribution
  );
  if (sortedByContrib.length < 2) {
    return;
  }

  const topSeat = sortedByContrib[0];
  const secondHighest = sortedByContrib[1].totalHandContribution;
  const excess = topSeat.totalHandContribution - secondHighest;

  if (excess > 0 && topSeat.status !== 'FOLDED') {
    topSeat.chips += excess;
    topSeat.totalHandContribution -= excess;
    topSeat.currentStreetBet = Math.max(0, topSeat.currentStreetBet - excess);
    if (topSeat.status === 'ALL_IN' && topSeat.chips > 0) {
      topSeat.status = 'ACTIVE';
    }
  }
}

/**
 * Award all pots to the single remaining non-folded player without revealing hole cards.
 */
export function resolveFoldWin(
  seats: ServerSeatState[],
  winnerSeat: ServerSeatState,
  pots: Pot[]
): ShowdownResult {
  const totalAmount = sumPots(pots);
  winnerSeat.chips += totalAmount;

  const payouts: PotPayout[] = pots.map((pot) => ({
    potId: pot.id,
    amount: pot.amount,
    winnerSeatIndexes: [winnerSeat.seatIndex],
    winnerPlayerIds: [winnerSeat.playerId],
  }));

  return {
    payouts,
    revealedHands: {},
    wonWithoutShowdown: true,
  };
}

/**
 * Evaluate all eligible hands at showdown, award each pot independently,
 * split ties evenly, and distribute odd chip(s) clockwise starting left of dealer.
 */
export function resolveShowdownPots(
  seats: ServerSeatState[],
  communityCards: readonly Card[],
  pots: readonly Pot[],
  dealerSeatIndex: number
): ShowdownResult {
  const seatMap = new Map<number, ServerSeatState>();
  for (const seat of seats) {
    seatMap.set(seat.seatIndex, seat);
  }

  const revealedHands: ShowdownResult['revealedHands'] = {};
  const evalBySeat = new Map<number, EvaluatedHand>();

  for (const seat of seats) {
    if (
      seat.status !== 'FOLDED' &&
      seat.status !== 'BUSTED' &&
      seat.status !== 'SITTING_OUT' &&
      seat.holeCards
    ) {
      const evaluated = evaluateBestHand([...seat.holeCards, ...communityCards]);
      seat.evaluatedHand = evaluated;
      evalBySeat.set(seat.seatIndex, evaluated);
      revealedHands[seat.seatIndex] = {
        holeCards: [{ ...seat.holeCards[0] }, { ...seat.holeCards[1] }],
        evaluatedHand: evaluated,
      };
    }
  }

  const payouts: PotPayout[] = [];

  for (const pot of pots) {
    let bestEval: EvaluatedHand | null = null;
    let winningSeatIndexes: number[] = [];

    for (const seatIdx of pot.eligibleSeatIndexes) {
      const candidate = evalBySeat.get(seatIdx);
      if (!candidate) {
        continue;
      }
      if (bestEval === null) {
        bestEval = candidate;
        winningSeatIndexes = [seatIdx];
      } else {
        const cmp = compareEvaluatedHands(candidate, bestEval);
        if (cmp > 0) {
          bestEval = candidate;
          winningSeatIndexes = [seatIdx];
        } else if (cmp === 0) {
          winningSeatIndexes.push(seatIdx);
        }
      }
    }

    if (winningSeatIndexes.length === 0) {
      continue;
    }

    // Odd chips go clockwise starting left of Dealer Button.
    winningSeatIndexes.sort(
      (a, b) =>
        clockwiseDistanceAfter(dealerSeatIndex, a) -
        clockwiseDistanceAfter(dealerSeatIndex, b)
    );

    const baseShare = Math.floor(pot.amount / winningSeatIndexes.length);
    const remainder = pot.amount % winningSeatIndexes.length;

    for (let i = 0; i < winningSeatIndexes.length; i++) {
      const seat = seatMap.get(winningSeatIndexes[i])!;
      seat.chips += baseShare + (i < remainder ? 1 : 0);
    }

    payouts.push({
      potId: pot.id,
      amount: pot.amount,
      winnerSeatIndexes: [...winningSeatIndexes],
      winnerPlayerIds: winningSeatIndexes.map((idx) => seatMap.get(idx)!.playerId),
      winningHand: bestEval ?? undefined,
    });
  }

  return {
    payouts,
    revealedHands,
    wonWithoutShowdown: false,
  };
}
