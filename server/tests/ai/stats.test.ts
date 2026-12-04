import { describe, expect, it } from 'vitest';
import type { ActionLogEntry, OpponentSessionStats } from '@pokieer/shared';
import {
  createInitialOpponentStats,
  updateOpponentStatsFromActionLog,
} from '../../src/ai/index.js';

function makeLog(
  partial: Partial<ActionLogEntry> &
    Pick<ActionLogEntry, 'street' | 'playerId' | 'action'>
): ActionLogEntry {
  return {
    id: partial.id ?? `${partial.handNumber ?? 1}-${partial.street}-${Math.random()}`,
    handNumber: partial.handNumber ?? 1,
    street: partial.street,
    seatIndex: partial.seatIndex ?? 0,
    playerId: partial.playerId,
    playerName: partial.playerName ?? partial.playerId,
    action: partial.action,
    amount: partial.amount,
    totalStreetBet: partial.totalStreetBet,
    isAllIn: partial.isAllIn,
    timestamp: partial.timestamp ?? 1000,
    message: partial.message ?? `${partial.playerId} ${partial.action}`,
  };
}

describe('OpponentSessionStats tracking', () => {
  it('initializes zeroed stats via createInitialOpponentStats', () => {
    const stats = createInitialOpponentStats('p1');
    expect(stats).toEqual({
      playerId: 'p1',
      handsPlayed: 0,
      vpipHands: 0,
      pfrHands: 0,
      aggressiveActions: 0,
      passiveActions: 0,
      facedCBetCount: 0,
      foldedToCBetCount: 0,
      facedThreeBetCount: 0,
      foldedToThreeBetCount: 0,
    });
  });

  it('derives VPIP, PFR, aggression, 3-bet, and C-bet stats purely from ActionLogEntry[] without mutating input', () => {
    const initial: Record<string, OpponentSessionStats> = {
      p1: createInitialOpponentStats('p1'),
      p2: createInitialOpponentStats('p2'),
      p3: createInitialOpponentStats('p3'),
    };
    const snapshot = JSON.stringify(initial);

    // Hand 1: p1 opens, p2 calls, p3 (BB) checks or folds; flop p1 c-bets, p2 folds
    const hand1Log: ActionLogEntry[] = [
      makeLog({
        handNumber: 1,
        street: 'PREFLOP',
        playerId: 'p1',
        action: 'RAISE',
        amount: 40,
        totalStreetBet: 60,
      }),
      makeLog({
        handNumber: 1,
        street: 'PREFLOP',
        playerId: 'p2',
        action: 'CALL',
        amount: 50,
        totalStreetBet: 60,
      }),
      makeLog({
        handNumber: 1,
        street: 'PREFLOP',
        playerId: 'p3',
        action: 'FOLD',
      }),
      makeLog({
        handNumber: 1,
        street: 'FLOP',
        playerId: 'p2',
        action: 'CHECK',
      }),
      makeLog({
        handNumber: 1,
        street: 'FLOP',
        playerId: 'p1',
        action: 'BET',
        amount: 70,
        totalStreetBet: 70,
      }),
      makeLog({
        handNumber: 1,
        street: 'FLOP',
        playerId: 'p2',
        action: 'FOLD',
      }),
    ];

    const afterHand1 = updateOpponentStatsFromActionLog(initial, hand1Log, [
      'p1',
      'p2',
      'p3',
    ]);

    // Input must remain immutable
    expect(JSON.stringify(initial)).toBe(snapshot);

    expect(afterHand1.p1).toMatchObject({
      handsPlayed: 1,
      vpipHands: 1,
      pfrHands: 1,
      aggressiveActions: 2,
      passiveActions: 0,
      facedCBetCount: 0,
      foldedToCBetCount: 0,
    });
    expect(afterHand1.p2).toMatchObject({
      handsPlayed: 1,
      vpipHands: 1,
      pfrHands: 0,
      aggressiveActions: 0,
      passiveActions: 1,
      facedCBetCount: 1,
      foldedToCBetCount: 1,
    });
    expect(afterHand1.p3).toMatchObject({
      handsPlayed: 1,
      vpipHands: 0,
      pfrHands: 0,
      aggressiveActions: 0,
      passiveActions: 0,
    });

    // Hand 2: p1 opens, p2 3-bets, p1 folds to 3-bet
    const hand2Log: ActionLogEntry[] = [
      makeLog({
        handNumber: 2,
        street: 'PREFLOP',
        playerId: 'p1',
        action: 'RAISE',
        amount: 40,
        totalStreetBet: 60,
      }),
      makeLog({
        handNumber: 2,
        street: 'PREFLOP',
        playerId: 'p2',
        action: 'RAISE',
        amount: 160,
        totalStreetBet: 180,
      }),
      makeLog({
        handNumber: 2,
        street: 'PREFLOP',
        playerId: 'p3',
        action: 'FOLD',
      }),
      makeLog({
        handNumber: 2,
        street: 'PREFLOP',
        playerId: 'p1',
        action: 'FOLD',
      }),
    ];

    const afterHand2 = updateOpponentStatsFromActionLog(afterHand1, hand2Log, [
      'p1',
      'p2',
      'p3',
    ]);

    expect(afterHand2.p1).toMatchObject({
      handsPlayed: 2,
      vpipHands: 2,
      pfrHands: 2,
      facedThreeBetCount: 1,
      foldedToThreeBetCount: 1,
    });
    expect(afterHand2.p2).toMatchObject({
      handsPlayed: 2,
      vpipHands: 2,
      pfrHands: 1,
      aggressiveActions: 1,
      facedThreeBetCount: 0,
    });
    // p3 hadn't contributed preflop before the 3-bet, so folding cold isn't counted as fold-to-3-bet after opening
    expect(afterHand2.p3.facedThreeBetCount).toBe(0);
  });

  it('handles C-bet that gets raised without counting subsequent folds as fold-to-cbet, and handles ALL_IN calls vs raises', () => {
    const log: ActionLogEntry[] = [
      makeLog({
        handNumber: 1,
        street: 'PREFLOP',
        playerId: 'p1',
        action: 'RAISE',
        amount: 60,
        totalStreetBet: 60,
      }),
      makeLog({
        handNumber: 1,
        street: 'PREFLOP',
        playerId: 'p2',
        action: 'CALL',
        amount: 50,
        totalStreetBet: 60,
      }),
      makeLog({
        handNumber: 1,
        street: 'PREFLOP',
        playerId: 'p3',
        action: 'ALL_IN',
        amount: 35,
        totalStreetBet: 35,
        isAllIn: true,
        message: 'p3 goes All-In (35)',
      }),
      // Flop: p1 c-bets, p2 raises, p1 folds
      makeLog({
        handNumber: 1,
        street: 'FLOP',
        playerId: 'p1',
        action: 'BET',
        amount: 80,
        totalStreetBet: 80,
      }),
      makeLog({
        handNumber: 1,
        street: 'FLOP',
        playerId: 'p2',
        action: 'RAISE',
        amount: 240,
        totalStreetBet: 240,
      }),
      makeLog({
        handNumber: 1,
        street: 'FLOP',
        playerId: 'p1',
        action: 'FOLD',
      }),
    ];

    const stats = updateOpponentStatsFromActionLog({}, log, ['p1', 'p2', 'p3']);
    // p3 went all-in for 35 < 60: VPIP=1, PFR=0, passive=1, aggressive=0
    expect(stats.p3.vpipHands).toBe(1);
    expect(stats.p3.pfrHands).toBe(0);
    expect(stats.p3.passiveActions).toBe(1);
    expect(stats.p3.aggressiveActions).toBe(0);

    // p2 faced p1's c-bet and raised (so didn't fold)
    expect(stats.p2.facedCBetCount).toBe(1);
    expect(stats.p2.foldedToCBetCount).toBe(0);
    // p1 folded to p2's raise, not to a c-bet
    expect(stats.p1.facedCBetCount).toBe(0);
  });
});
