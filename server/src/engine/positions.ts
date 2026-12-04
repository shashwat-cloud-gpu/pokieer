import type { ServerGameState, ServerSeatState, TablePosition } from '@pokieer/shared';

const POSITION_SCHEDULES: Readonly<Record<number, readonly TablePosition[]>> = {
  2: ['BTN', 'BB'],
  3: ['BTN', 'SB', 'BB'],
  4: ['BTN', 'SB', 'BB', 'CO'],
  5: ['BTN', 'SB', 'BB', 'HJ', 'CO'],
  6: ['BTN', 'SB', 'BB', 'UTG', 'HJ', 'CO'],
  7: ['BTN', 'SB', 'BB', 'UTG', 'LJ', 'HJ', 'CO'],
  8: ['BTN', 'SB', 'BB', 'UTG', 'UTG+1', 'LJ', 'HJ', 'CO'],
  9: ['BTN', 'SB', 'BB', 'UTG', 'UTG+1', 'MP', 'LJ', 'HJ', 'CO'],
};

/**
 * Sort seats by ascending seatIndex.
 */
export function sortSeatsByIndex<T extends { seatIndex: number }>(seats: readonly T[]): T[] {
  return [...seats].sort((a, b) => a.seatIndex - b.seatIndex);
}

/**
 * Compute clockwise distance from `anchorSeatIndex` to `targetSeatIndex`
 * over arbitrary non-negative sparse seat indices.
 * A seat matching `anchorSeatIndex` itself has the largest distance (last clockwise).
 */
export function clockwiseDistanceAfter(anchorSeatIndex: number, targetSeatIndex: number): number {
  if (targetSeatIndex > anchorSeatIndex) {
    return targetSeatIndex - anchorSeatIndex;
  }
  return targetSeatIndex - anchorSeatIndex + 1_000_000;
}

/**
 * Find the next seat strictly clockwise after `anchorSeatIndex` matching `predicate`.
 */
export function findNextClockwiseSeat<T extends { seatIndex: number }>(
  seats: readonly T[],
  anchorSeatIndex: number,
  predicate: (seat: T) => boolean
): T | null {
  const matching = seats.filter(predicate);
  if (matching.length === 0) {
    return null;
  }
  matching.sort(
    (a, b) =>
      clockwiseDistanceAfter(anchorSeatIndex, a.seatIndex) -
      clockwiseDistanceAfter(anchorSeatIndex, b.seatIndex)
  );
  return matching[0];
}

/**
 * Return seats participating in the current hand (not BUSTED or SITTING_OUT)
 * ordered clockwise starting from `startSeatIndex` (inclusive).
 */
export function getDealtSeatsClockwise(
  seats: readonly ServerSeatState[],
  startSeatIndex: number
): ServerSeatState[] {
  const dealt = sortSeatsByIndex(
    seats.filter((s) => s.status !== 'BUSTED' && s.status !== 'SITTING_OUT')
  );
  if (dealt.length === 0) {
    return [];
  }
  const startPos = dealt.findIndex((s) => s.seatIndex === startSeatIndex);
  if (startPos === -1) {
    return dealt;
  }
  return [...dealt.slice(startPos), ...dealt.slice(0, startPos)];
}

/**
 * Map each seat participating in the hand to its Texas Hold'em table position label.
 * For 2-player heads-up, the dealer/SB seat maps to 'BTN' and the other seat maps to 'BB'.
 */
export function getSeatPositionMap(
  state: Pick<
    ServerGameState,
    'seats' | 'dealerSeatIndex' | 'smallBlindSeatIndex' | 'bigBlindSeatIndex' | 'isHeadsUp'
  >
): Record<number, TablePosition> {
  const dealt = sortSeatsByIndex(
    state.seats.filter((s) => s.status !== 'BUSTED' && s.status !== 'SITTING_OUT')
  );
  const map: Record<number, TablePosition> = {};
  if (dealt.length < 2) {
    return map;
  }

  if (state.isHeadsUp || dealt.length === 2) {
    for (const seat of dealt) {
      if (seat.seatIndex === state.dealerSeatIndex) {
        map[seat.seatIndex] = 'BTN';
      } else if (seat.seatIndex === state.bigBlindSeatIndex) {
        map[seat.seatIndex] = 'BB';
      } else {
        map[seat.seatIndex] = seat.seatIndex === state.smallBlindSeatIndex ? 'SB' : 'BB';
      }
    }
    return map;
  }

  const ordered = getDealtSeatsClockwise(dealt, state.dealerSeatIndex);
  const schedule = POSITION_SCHEDULES[ordered.length] ?? POSITION_SCHEDULES[9];
  for (let i = 0; i < ordered.length; i++) {
    map[ordered[i].seatIndex] = schedule[i] ?? 'CO';
  }
  return map;
}
