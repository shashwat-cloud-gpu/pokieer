import { describe, expect, it } from 'vitest';
import type { Card, OpponentSessionStats, Rank, ServerGameState, Suit } from '@pokieer/shared';
import {
  applyAction,
  createDeck,
  getSeatPositionMap,
  getValidActions,
  shuffleDeck,
  startHand,
  toBotObservation,
  toPublicGameState,
  type EnginePlayerInput,
} from '../../src/engine/index.js';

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

function card(code: string): Card {
  return { rank: RANK_CHAR[code[0]], suit: SUIT_CHAR[code[1]] };
}

function makePlayers(
  specs: Array<{ seat: number; chips: number; isBot?: boolean; name?: string }>
): EnginePlayerInput[] {
  return specs.map((s) => ({
    seatIndex: s.seat,
    playerId: `player-${s.seat}`,
    name: s.name ?? `Player ${s.seat}`,
    avatar: '🃏',
    chips: s.chips,
    isBot: s.isBot ?? false,
    botDifficulty: s.isBot ? 'mid' : undefined,
    isConnected: true,
  }));
}

function totalChips(state: ServerGameState): number {
  const stackSum = state.seats.reduce((acc, s) => acc + s.chips, 0);
  return stackSum + (state.handInProgress ? state.totalPot : 0);
}

/**
 * Helper to assign deterministic hole cards and remaining deck cards to an initialized ServerGameState
 * so tests can deterministically exercise showdown, ties, odd chips, and side pots through real applyAction calls.
 */
function rigCards(
  state: ServerGameState,
  holeBySeat: Record<number, [string, string]>,
  boardCodes: [string, string, string, string, string]
): ServerGameState {
  const next: ServerGameState = structuredClone(state);
  const used = new Set<string>();

  for (const seat of next.seats) {
    const pair = holeBySeat[seat.seatIndex];
    if (pair) {
      seat.holeCards = [card(pair[0]), card(pair[1])];
      seat.hasHoleCards = true;
      used.add(pair[0]);
      used.add(pair[1]);
    }
  }

  const board = boardCodes.map(card);
  for (const code of boardCodes) {
    used.add(code);
  }

  const filler = createDeck().filter((d) => {
    const rankStr = Object.entries(RANK_CHAR).find(([, r]) => r === d.rank)![0];
    const suitStr = Object.entries(SUIT_CHAR).find(([, s]) => s === d.suit)![0];
    return !used.has(`${rankStr}${suitStr}`);
  });

  next.deck = [...board, ...filler];
  next.deckCursor = 0;
  return next;
}

describe('Texas Holdem Engine (/server/src/engine)', () => {
  describe('Deck & Shuffle', () => {
    it('creates 52 unique cards and Fisher-Yates shuffles without mutation', () => {
      const deck = createDeck();
      expect(deck).toHaveLength(52);

      const keys = new Set(deck.map((c) => `${c.rank}-${c.suit}`));
      expect(keys.size).toBe(52);

      const shuffled = shuffleDeck(deck);
      expect(shuffled).toHaveLength(52);
      expect(new Set(shuffled.map((c) => `${c.rank}-${c.suit}`)).size).toBe(52);
      // Original deck order preserved
      expect(deck[0]).toEqual({ rank: 2, suit: 'spades' });
      // Shuffled deck should differ from unshuffled deck with overwhelming probability (1 - 1/52!)
      const sameOrder = shuffled.every(
        (c, idx) => c.rank === deck[idx].rank && c.suit === deck[idx].suit
      );
      expect(sameOrder).toBe(false);
    });
  });

  describe('2-Player Heads-Up Blind & Action Order', () => {
    it('assigns Dealer as SB acting first preflop and last postflop (BB first postflop)', () => {
      const players = makePlayers([
        { seat: 1, chips: 1000 },
        { seat: 6, chips: 1000 },
      ]);
      let state = startHand({
        handNumber: 1,
        players,
        dealerSeatIndex: 1,
        smallBlind: 10,
        bigBlind: 20,
      });

      expect(state.isHeadsUp).toBe(true);
      expect(state.dealerSeatIndex).toBe(1);
      expect(state.smallBlindSeatIndex).toBe(1);
      expect(state.bigBlindSeatIndex).toBe(6);

      // Preflop: Dealer/SB (seat 1) acts first
      expect(state.activeSeatIndex).toBe(1);
      expect(state.seats.find((s) => s.seatIndex === 1)!.currentStreetBet).toBe(10);
      expect(state.seats.find((s) => s.seatIndex === 6)!.currentStreetBet).toBe(20);
      expect(state.totalPot).toBe(30);
      expect(state.pots).toEqual([
        { id: 'main', amount: 30, eligibleSeatIndexes: [1, 6] },
      ]);

      // Position map for heads-up
      expect(getSeatPositionMap(state)).toEqual({ 1: 'BTN', 6: 'BB' });

      // SB calls 10 -> BB gets option
      state = applyAction(state, 1, { type: 'CALL' });
      expect(state.street).toBe('PREFLOP');
      expect(state.activeSeatIndex).toBe(6);

      // BB checks -> Flop dealt, BB (seat 6) acts FIRST postflop!
      state = applyAction(state, 6, { type: 'CHECK' });
      expect(state.street).toBe('FLOP');
      expect(state.communityCards).toHaveLength(3);
      expect(state.activeSeatIndex).toBe(6);

      // BB checks -> Dealer/SB (seat 1) acts LAST postflop
      state = applyAction(state, 6, { type: 'CHECK' });
      expect(state.activeSeatIndex).toBe(1);

      // Dealer checks -> Turn dealt, BB (seat 6) acts FIRST again
      state = applyAction(state, 1, { type: 'CHECK' });
      expect(state.street).toBe('TURN');
      expect(state.communityCards).toHaveLength(4);
      expect(state.activeSeatIndex).toBe(6);
    });
  });

  describe('Sparse Seats, Positions & Multi-Way Blinds', () => {
    it('handles sparse seatIndexes cleanly for blinds, action order, and position map', () => {
      const players = makePlayers([
        { seat: 0, chips: 1000 },
        { seat: 3, chips: 1000 },
        { seat: 7, chips: 1000 },
        { seat: 8, chips: 1000 },
      ]);

      let state = startHand({
        handNumber: 1,
        players,
        dealerSeatIndex: 7,
        smallBlind: 10,
        bigBlind: 20,
      });

      expect(state.isHeadsUp).toBe(false);
      expect(state.dealerSeatIndex).toBe(7);
      expect(state.smallBlindSeatIndex).toBe(8);
      expect(state.bigBlindSeatIndex).toBe(0);
      // UTG (left of BB=0) is seat 3
      expect(state.activeSeatIndex).toBe(3);

      // Blinds 10/20 with no player all-in MUST stay in a single Main Pot of 30 (zero side pots)
      expect(state.totalPot).toBe(30);
      expect(state.pots).toEqual([
        { id: 'main', amount: 30, eligibleSeatIndexes: [0, 8] },
      ]);

      // UTG raising without any player all-in also stays in a single Main Pot
      const raisedState = applyAction(state, 3, { type: 'RAISE', amount: 60 });
      expect(raisedState.totalPot).toBe(90);
      expect(raisedState.pots).toEqual([
        { id: 'main', amount: 90, eligibleSeatIndexes: [0, 3, 8] },
      ]);

      expect(getSeatPositionMap(state)).toEqual({
        7: 'BTN',
        8: 'SB',
        0: 'BB',
        3: 'CO',
      });

      // Seat 3 calls, Seat 7 calls, Seat 8 calls, Seat 0 checks -> Flop first actor is SB (seat 8)
      state = applyAction(state, 3, { type: 'CALL' });
      state = applyAction(state, 7, { type: 'CALL' });
      state = applyAction(state, 8, { type: 'CALL' });
      state = applyAction(state, 0, { type: 'CHECK' });

      expect(state.street).toBe('FLOP');
      expect(state.activeSeatIndex).toBe(8);
    });

    it('handles short-stack blind postings cleanly', () => {
      const players = makePlayers([
        { seat: 0, chips: 5 }, // SB short stack (< 10)
        { seat: 1, chips: 1000 }, // BB
      ]);
      const state = startHand({
        handNumber: 1,
        players,
        dealerSeatIndex: 0,
        smallBlind: 10,
        bigBlind: 20,
      });

      // SB is all-in for 5, BB posted 20 (15 uncalled refunded) -> immediate runout to SHOWDOWN
      expect(state.street).toBe('SHOWDOWN');
      expect(state.handInProgress).toBe(false);
      expect(state.communityCards).toHaveLength(5);
      expect(totalChips(state)).toBe(1005);
    });

    it('requires SB to act when BB posts short-stack all-in blind', () => {
      const players = makePlayers([
        { seat: 0, chips: 500 }, // SB/BTN
        { seat: 1, chips: 15 }, // BB short stack (< 20)
      ]);
      let state = startHand({
        handNumber: 1,
        players,
        dealerSeatIndex: 0,
        smallBlind: 10,
        bigBlind: 20,
      });

      expect(state.street).toBe('PREFLOP');
      expect(state.currentBet).toBe(15);
      expect(state.activeSeatIndex).toBe(0);

      const valid = getValidActions(state, 0);
      expect(valid.canFold).toBe(true);
      expect(valid.canCall).toBe(true);
      expect(valid.callAmount).toBe(5);
      expect(valid.canRaise).toBe(false);
      expect(valid.canAllIn).toBe(false);

      state = applyAction(state, 0, { type: 'CALL' });
      expect(state.street).toBe('SHOWDOWN');
      expect(state.communityCards).toHaveLength(5);
      expect(totalChips(state)).toBe(515);
    });
  });

  describe('Incomplete All-In Raise Non-Reopening & Min-Raise Rules', () => {
    it('does NOT reduce minRaiseDelta and does NOT reopen betting for players who already acted', () => {
      const players = makePlayers([
        { seat: 0, chips: 500 }, // BTN
        { seat: 1, chips: 500 }, // SB
        { seat: 2, chips: 140 }, // BB (will have 120 left after BB)
      ]);

      let state = startHand({
        handNumber: 1,
        players,
        dealerSeatIndex: 0,
        smallBlind: 10,
        bigBlind: 20,
      });

      // Get to Flop cleanly (all call/check 20 -> stacks: P0=480, P1=480, P2=120)
      state = applyAction(state, 0, { type: 'CALL' });
      state = applyAction(state, 1, { type: 'CALL' });
      state = applyAction(state, 2, { type: 'CHECK' });
      expect(state.street).toBe('FLOP');
      expect(state.activeSeatIndex).toBe(1); // SB acts first postflop

      // SB (seat 1) bets 100 (full bet -> minRaiseDelta becomes 100, lastFullRaise = 1)
      const beforeMutCheck = structuredClone(state);
      state = applyAction(state, 1, { type: 'BET', amount: 100 });
      expect(state).not.toEqual(beforeMutCheck); // original not mutated
      expect(state.currentBet).toBe(100);
      expect(state.minRaiseDelta).toBe(100);
      expect(state.lastFullRaiseSeatIndex).toBe(1);
      expect(state.actedSinceLastFullRaise).toEqual([1]);

      // BB (seat 2) goes ALL-IN for 120 (+20 increment < minRaiseDelta 100 -> INCOMPLETE RAISE!)
      state = applyAction(state, 2, { type: 'ALL_IN' });
      expect(state.currentBet).toBe(120);
      expect(state.minRaiseDelta).toBe(100); // MUST stay 100!
      expect(state.lastFullRaiseSeatIndex).toBe(1); // Unchanged!
      expect(state.actedSinceLastFullRaise).toEqual([1, 2]);

      // BTN (seat 0) has NOT acted since SB's full bet of 100 -> CAN fold, call 120, or full-raise to >= 220!
      expect(state.activeSeatIndex).toBe(0);
      const btnValid = getValidActions(state, 0);
      expect(btnValid.canFold).toBe(true);
      expect(btnValid.canCall).toBe(true);
      expect(btnValid.callAmount).toBe(120);
      expect(btnValid.canRaise).toBe(true);
      expect(btnValid.minBetOrRaiseTo).toBe(220); // 120 + 100
      expect(btnValid.maxBetOrRaiseTo).toBe(480);

      // BTN only calls 120 (so betting stays un-reopened for SB!)
      state = applyAction(state, 0, { type: 'CALL' });

      // Back to SB (seat 1): SB already acted since last full bet (100)!
      // Incomplete all-in raise by BB (120) MUST NOT reopen betting for SB!
      expect(state.activeSeatIndex).toBe(1);
      const sbValid = getValidActions(state, 1);
      expect(sbValid.canFold).toBe(true);
      expect(sbValid.canCall).toBe(true);
      expect(sbValid.callAmount).toBe(20);
      expect(sbValid.canRaise).toBe(false);
      expect(sbValid.canAllIn).toBe(false);

      // Attempting illegal raise or all-in throws
      expect(() => applyAction(state, 1, { type: 'RAISE', amount: 220 })).toThrow();
      expect(() => applyAction(state, 1, { type: 'ALL_IN' })).toThrow();

      // SB calls 20 -> advances cleanly to TURN
      state = applyAction(state, 1, { type: 'CALL' });
      expect(state.street).toBe('TURN');
      expect(state.minRaiseDelta).toBe(20); // resets to bigBlind on new street
    });

    it('rejects invalid bet/raise amounts and illegal fold/check', () => {
      const players = makePlayers([
        { seat: 0, chips: 500 },
        { seat: 1, chips: 500 },
      ]);
      let state = startHand({
        handNumber: 1,
        players,
        dealerSeatIndex: 0,
        smallBlind: 10,
        bigBlind: 20,
      });

      // Preflop SB faces 10 -> cannot CHECK, cannot BET (must RAISE >= 40)
      expect(() => applyAction(state, 0, { type: 'CHECK' })).toThrow();
      expect(() => applyAction(state, 0, { type: 'BET', amount: 40 })).toThrow();
      expect(() => applyAction(state, 0, { type: 'RAISE', amount: 30 })).toThrow();
      expect(() => applyAction(state, 0, { type: 'RAISE', amount: 600 })).toThrow();
      // Wrong seat turn
      expect(() => applyAction(state, 1, { type: 'CHECK' })).toThrow();

      state = applyAction(state, 0, { type: 'CALL' });
      // BB can check, cannot fold
      expect(() => applyAction(state, 1, { type: 'FOLD' })).toThrow();
      state = applyAction(state, 1, { type: 'CHECK' });
      // On flop, currentBet=0 -> cannot RAISE, must BET >= 20
      expect(state.street).toBe('FLOP');
      expect(() => applyAction(state, 1, { type: 'RAISE', amount: 40 })).toThrow();
      expect(() => applyAction(state, 1, { type: 'BET', amount: 10 })).toThrow();
    });
  });

  describe('3-Way Uneven Side Pots & Folded Dead Money', () => {
    it('splits main pot & uneven side pots accurately while keeping folded dead money', () => {
      // Seat 0 (BTN): 100 chips (shortest all-in, strongest hand)
      // Seat 1 (SB): 300 chips (medium all-in, 2nd strongest hand)
      // Seat 2 (BB): 600 chips (deepest stack, weakest hand among non-folded)
      // Seat 3 (UTG): 600 chips (puts 150 into pot then folds -> dead money!)
      const players = makePlayers([
        { seat: 0, chips: 100 },
        { seat: 1, chips: 300 },
        { seat: 2, chips: 600 },
        { seat: 3, chips: 600 },
      ]);

      let state = startHand({
        handNumber: 1,
        players,
        dealerSeatIndex: 0,
        smallBlind: 10,
        bigBlind: 20,
      });

      // Rig hole cards and board:
      // Board: Kd 9c 4s 2h 7d
      // Seat 0: As Ad (Pair of Aces - wins Main Pot!)
      // Seat 1: Kh Qh (Pair of Kings - wins Side Pot 1!)
      // Seat 2: Jc Td (High card Jack - loses both contested pots!)
      // Seat 3: 3c 8d (will fold after putting in 150)
      state = rigCards(
        state,
        {
          0: ['As', 'Ad'],
          1: ['Kh', 'Qh'],
          2: ['Jc', 'Td'],
          3: ['3c', '8d'],
        },
        ['Kd', '9c', '4s', '2h', '7d']
      );

      // Preflop: UTG (seat 3) raises to 150
      state = applyAction(state, 3, { type: 'RAISE', amount: 150 });
      // BTN (seat 0) goes all-in for 100 (short call)
      state = applyAction(state, 0, { type: 'ALL_IN' });
      // SB (seat 1) goes all-in for 300 (+150 = full raise over 150!)
      state = applyAction(state, 1, { type: 'ALL_IN' });
      // BB (seat 2) calls 300
      state = applyAction(state, 2, { type: 'CALL' });
      // UTG (seat 3) folds (leaving 150 dead money in the pot!)
      state = applyAction(state, 3, { type: 'FOLD' });

      // All remaining players except BB are all-in -> auto-runs out FLOP->TURN->RIVER->SHOWDOWN!
      expect(state.street).toBe('SHOWDOWN');
      expect(state.handInProgress).toBe(false);
      expect(state.communityCards).toHaveLength(5);

      // Expected pots:
      // Contributions: S0=100, S1=300, S2=300, S3=150 (folded) -> total = 850.
      // Main pot (0..100): 100 * 4 = 400, eligible: [0, 1, 2]
      // Side pot 1 (100..300): S1(200) + S2(200) + S3(50 dead) = 450, eligible: [1, 2]
      expect(state.totalPot).toBe(850);
      expect(state.pots).toEqual([
        { id: 'main', amount: 400, eligibleSeatIndexes: [0, 1, 2] },
        { id: 'side-1', amount: 450, eligibleSeatIndexes: [1, 2] },
      ]);

      expect(state.showdownResult!.wonWithoutShowdown).toBe(false);
      expect(state.showdownResult!.payouts).toHaveLength(2);
      expect(state.showdownResult!.payouts[0]).toMatchObject({
        potId: 'main',
        amount: 400,
        winnerSeatIndexes: [0],
      });
      expect(state.showdownResult!.payouts[1]).toMatchObject({
        potId: 'side-1',
        amount: 450,
        winnerSeatIndexes: [1],
      });

      // Verify final stacks & strict chip conservation (100+300+600+600 = 1600)
      expect(state.seats.find((s) => s.seatIndex === 0)!.chips).toBe(400);
      expect(state.seats.find((s) => s.seatIndex === 1)!.chips).toBe(450);
      expect(state.seats.find((s) => s.seatIndex === 2)!.chips).toBe(300);
      expect(state.seats.find((s) => s.seatIndex === 3)!.chips).toBe(450);
      expect(totalChips(state)).toBe(1600);
    });

    it('creates 3 separate pots for 3 distinct uneven all-in amounts', () => {
      const fourPlayers = makePlayers([
        { seat: 0, chips: 100 },
        { seat: 2, chips: 250 },
        { seat: 5, chips: 500 },
        { seat: 7, chips: 800 },
      ]);
      let state = startHand({
        handNumber: 1,
        players: fourPlayers,
        dealerSeatIndex: 0,
        smallBlind: 10,
        bigBlind: 20,
      });
      state = rigCards(
        state,
        {
          0: ['As', 'Ah'], // Aces -> wins Main
          2: ['Ks', 'Kh'], // Kings -> wins Side 1
          5: ['Qs', 'Qh'], // Queens -> wins Side 2
          7: ['Tc', '9c'], // Ten-high -> loses all 3
        },
        ['2d', '4c', '7s', '8h', '3d']
      );

      // UTG (seat 7) calls 20, BTN (seat 0) shoves 100, SB (seat 2) shoves 250, BB (seat 5) shoves 500, UTG (seat 7) calls 500
      state = applyAction(state, 7, { type: 'CALL' });
      state = applyAction(state, 0, { type: 'ALL_IN' });
      state = applyAction(state, 2, { type: 'ALL_IN' });
      state = applyAction(state, 5, { type: 'ALL_IN' });
      state = applyAction(state, 7, { type: 'CALL' });

      expect(state.street).toBe('SHOWDOWN');
      expect(state.pots).toEqual([
        { id: 'main', amount: 400, eligibleSeatIndexes: [0, 2, 5, 7] },
        { id: 'side-1', amount: 450, eligibleSeatIndexes: [2, 5, 7] },
        { id: 'side-2', amount: 500, eligibleSeatIndexes: [5, 7] },
      ]);
      expect(state.seats.find((s) => s.seatIndex === 0)!.chips).toBe(400);
      expect(state.seats.find((s) => s.seatIndex === 2)!.chips).toBe(450);
      expect(state.seats.find((s) => s.seatIndex === 5)!.chips).toBe(500);
      expect(state.seats.find((s) => s.seatIndex === 7)!.chips).toBe(300);
      expect(totalChips(state)).toBe(1650);
    });
  });

  describe('Odd-Chip Distribution & Tie Splitting', () => {
    it('splits ties evenly and awards odd chip(s) clockwise starting left of Dealer Button', () => {
      // Sparse seats 0, 3, 7; Dealer is seat 7.
      // Clockwise starting left of Dealer (7) is: 0 -> 3 -> 7!
      const players = makePlayers([
        { seat: 0, chips: 500 },
        { seat: 3, chips: 500 },
        { seat: 7, chips: 500 },
      ]);

      let state = startHand({
        handNumber: 1,
        players,
        dealerSeatIndex: 7,
        smallBlind: 10,
        bigBlind: 20,
      });

      // Board plays: Royal Flush on board -> all 3 tie!
      state = rigCards(
        state,
        {
          0: ['2c', '3d'],
          3: ['4h', '5c'],
          7: ['6s', '7d'],
        },
        ['As', 'Ks', 'Qs', 'Js', 'Ts']
      );

      // SB=0, BB=3, BTN=7.
      // Create a pot of 100 (not divisible by 3 -> remainder 1):
      // BTN (7) raises to 33, SB (0) calls 33 (adds 23), BB (3) calls 34? No, let's make pot 100 using an odd raise!
      // BTN (7) raises to 40 -> total if all call = 120. How to get pot 100?
      // SB (0) puts 10, BB (3) puts 20. BTN (7) raises to 45 -> wait: 33*3=99; how about BTN calls 20, SB calls 10, BB checks -> pot = 60.
      // Flop: SB (0) bets 20? If SB=20, BB=20, BTN=20 -> +60 = 120.
      // Use smallBlind = 10, bigBlind = 21 -> limped pot = 63; or BTN (7) folds? No, 2-way tie with odd pot:
      // Let's test 3-way tie with pot = 100 by giving Seat 3 exact chips = 33? No, all 3 at 33 = 99 + 1 dead = 100?
      // Even simpler: 3 players, SB=5, BB=10, Seat 7 raises to 33 (wait: Seat 0 calls 33, Seat 3 calls 33 -> 99; or Seat 7 folds after putting 34? No, 4 players: Seat 5 puts 10 dead and folds, Seat 7, 0, 3 put 30 each -> 100 total!).
      const fourPlayers = makePlayers([
        { seat: 0, chips: 500 }, // SB
        { seat: 3, chips: 500 }, // BB
        { seat: 5, chips: 500 }, // UTG (will put 10? no, SB=10 dead, BB=20, UTG=30, BTN=30 -> 90; if SB=10 folds, BB=30, UTG=30, BTN=30 -> 100!)
        { seat: 7, chips: 500 }, // BTN
      ]);

      state = startHand({
        handNumber: 1,
        players: fourPlayers,
        dealerSeatIndex: 7,
        smallBlind: 10,
        bigBlind: 20,
      });

      state = rigCards(
        state,
        {
          0: ['2c', '3d'], // SB will fold (10 dead)
          3: ['4h', '5c'], // BB
          5: ['6d', '8c'], // UTG
          7: ['9h', '7d'], // BTN
        },
        ['As', 'Ks', 'Qs', 'Js', 'Ts']
      );

      // UTG (5) raises to 40? Wait: 40*3 + 10 = 130 -> 130 % 3 === 1!
      state = applyAction(state, 5, { type: 'RAISE', amount: 40 });
      state = applyAction(state, 7, { type: 'CALL' });
      state = applyAction(state, 0, { type: 'FOLD' }); // SB folds, leaving 10 dead!
      state = applyAction(state, 3, { type: 'CALL' }); // BB calls 40 -> total pot = 10 + 40 + 40 + 40 = 130!

      // Check down flop, turn, river
      for (const street of ['FLOP', 'TURN', 'RIVER'] as const) {
        expect(state.street).toBe(street);
        state = applyAction(state, 3, { type: 'CHECK' });
        state = applyAction(state, 5, { type: 'CHECK' });
        state = applyAction(state, 7, { type: 'CHECK' });
      }

      expect(state.street).toBe('SHOWDOWN');
      expect(state.totalPot).toBe(130);
      // 130 / 3 = 43 remainder 1.
      // Dealer is seat 7 -> first winner clockwise left of seat 7 is seat 3 (44), then seat 5 (43), then seat 7 (43)!
      const payout = state.showdownResult!.payouts[0];
      expect(payout.winnerSeatIndexes).toEqual([3, 5, 7]);
      expect(state.seats.find((s) => s.seatIndex === 3)!.chips).toBe(500 - 40 + 44);
      expect(state.seats.find((s) => s.seatIndex === 5)!.chips).toBe(500 - 40 + 43);
      expect(state.seats.find((s) => s.seatIndex === 7)!.chips).toBe(500 - 40 + 43);
      expect(totalChips(state)).toBe(2000);
    });

    it('awards 2 odd chips clockwise when 3-way pot has remainder 2', () => {
      // Pot = 10 + 35 + 35 + 35 = 115 -> 115 % 3 = 1; what about 10 + 36 + 36 + 36 = 118? 118 % 3 = 1;
      // 10 + 37 + 37 + 37 = 121 (rem 1); 10 + 40 + 40 + 40 = 130 (rem 1).
      // To get rem 2 with 10 dead: 10 + 34 + 34 + 34 = 112 (rem 1); 10 + 44 + 44 + 44 = 142 (rem 1); wait: 10 % 3 === 1 always when 3 equal contribs!
      // With SB=10 + 10 more? Use smallBlind = 11 (11 % 3 === 2)!
      const players = makePlayers([
        { seat: 0, chips: 500 }, // SB (folds 11)
        { seat: 2, chips: 500 }, // BB
        { seat: 5, chips: 500 }, // UTG
        { seat: 7, chips: 500 }, // BTN (Dealer)
      ]);
      let state = startHand({
        handNumber: 1,
        players,
        dealerSeatIndex: 7,
        smallBlind: 11,
        bigBlind: 22,
      });
      state = rigCards(
        state,
        { 0: ['2c', '3d'], 2: ['4h', '5c'], 5: ['6d', '8c'], 7: ['9h', '7d'] },
        ['As', 'Ks', 'Qs', 'Js', 'Ts']
      );

      // UTG (5) raises to 44, BTN (7) calls 44, SB (0) folds (11 dead), BB (2) calls 44 -> pot = 11 + 132 = 143 (143 = 47*3 + 2!)
      state = applyAction(state, 5, { type: 'RAISE', amount: 44 });
      state = applyAction(state, 7, { type: 'CALL' });
      state = applyAction(state, 0, { type: 'FOLD' });
      state = applyAction(state, 2, { type: 'CALL' });

      for (let i = 0; i < 3; i++) {
        state = applyAction(state, 2, { type: 'CHECK' });
        state = applyAction(state, 5, { type: 'CHECK' });
        state = applyAction(state, 7, { type: 'CHECK' });
      }

      expect(state.totalPot).toBe(143);
      // Dealer = 7 -> clockwise winners: 2 (48), 5 (48), 7 (47)
      expect(state.seats.find((s) => s.seatIndex === 2)!.chips).toBe(500 - 44 + 48);
      expect(state.seats.find((s) => s.seatIndex === 5)!.chips).toBe(500 - 44 + 48);
      expect(state.seats.find((s) => s.seatIndex === 7)!.chips).toBe(500 - 44 + 47);
      expect(totalChips(state)).toBe(2000);
    });
  });

  describe('Fold Win & Anti-Cheat State Projection', () => {
    it('awards pot immediately without revealing hole cards when all others fold', () => {
      const players = makePlayers([
        { seat: 0, chips: 1000 },
        { seat: 1, chips: 1000 },
      ]);
      let state = startHand({
        handNumber: 1,
        players,
        dealerSeatIndex: 0,
        smallBlind: 10,
        bigBlind: 20,
      });

      state = applyAction(state, 0, { type: 'RAISE', amount: 60 });
      state = applyAction(state, 1, { type: 'FOLD' });

      expect(state.street).toBe('SHOWDOWN');
      expect(state.handInProgress).toBe(false);
      expect(state.showdownResult!.wonWithoutShowdown).toBe(true);
      expect(state.showdownResult!.revealedHands).toEqual({});
      expect(state.seats.find((s) => s.seatIndex === 0)!.chips).toBe(1020);
      expect(state.seats.find((s) => s.seatIndex === 1)!.chips).toBe(980);

      // Public projection for player-1 (folded) MUST NOT see player-0's hole cards
      const pubForLoser = toPublicGameState(state, 'player-1');
      expect(pubForLoser.seats[0].holeCards).toBeNull();
      expect(pubForLoser.seats[1].holeCards).not.toBeNull();

      // Spectator (null) sees NO hole cards
      const pubForSpectator = toPublicGameState(state, null);
      expect(pubForSpectator.seats[0].holeCards).toBeNull();
      expect(pubForSpectator.seats[1].holeCards).toBeNull();
    });

    it('strictly redacts deck and opponent holeCards in toPublicGameState and toBotObservation', () => {
      const players = makePlayers([
        { seat: 0, chips: 1000, isBot: false },
        { seat: 3, chips: 1000, isBot: true },
        { seat: 7, chips: 1000, isBot: true },
      ]);
      const state = startHand({
        handNumber: 1,
        players,
        dealerSeatIndex: 0,
        smallBlind: 10,
        bigBlind: 20,
      });

      const pubForHuman = toPublicGameState(state, 'player-0');
      expect((pubForHuman as Record<string, unknown>).deck).toBeUndefined();
      expect((pubForHuman as Record<string, unknown>).deckCursor).toBeUndefined();
      expect(pubForHuman.seats.find((s) => s.seatIndex === 0)!.holeCards).not.toBeNull();
      expect(pubForHuman.seats.find((s) => s.seatIndex === 3)!.holeCards).toBeNull();
      expect(pubForHuman.seats.find((s) => s.seatIndex === 7)!.holeCards).toBeNull();
      expect(pubForHuman.validActionsForViewer).not.toBeNull(); // seat 0 is active preflop (UTG in 3-way is seat 0!)

      const stats: Record<string, OpponentSessionStats> = {
        'player-0': {
          playerId: 'player-0',
          handsPlayed: 5,
          vpipHands: 2,
          pfrHands: 1,
          aggressiveActions: 3,
          passiveActions: 2,
          facedCBetCount: 1,
          foldedToCBetCount: 0,
          facedThreeBetCount: 0,
          foldedToThreeBetCount: 0,
        },
      };
      const obs = toBotObservation(state, 3, stats);
      expect(obs.botSeatIndex).toBe(3);
      expect(obs.botPlayerId).toBe('player-3');
      expect(obs.holeCards).toHaveLength(2);
      expect((obs.publicState as Record<string, unknown>).deck).toBeUndefined();
      expect(obs.publicState.seats.find((s) => s.seatIndex === 0)!.holeCards).toBeNull();
      expect(obs.publicState.seats.find((s) => s.seatIndex === 7)!.holeCards).toBeNull();
      expect(obs.publicState.seats.find((s) => s.seatIndex === 3)!.holeCards).toEqual(obs.holeCards);
      expect(obs.seatPositionMap).toEqual({ 0: 'BTN', 3: 'SB', 7: 'BB' });
    });

    it('reveals only non-folded hands at showdown in toPublicGameState', () => {
      const players = makePlayers([
        { seat: 0, chips: 500 },
        { seat: 1, chips: 500 },
        { seat: 2, chips: 500 },
      ]);
      let state = startHand({
        handNumber: 1,
        players,
        dealerSeatIndex: 0,
        smallBlind: 10,
        bigBlind: 20,
      });

      // BTN (0) folds preflop, SB (1) calls, BB (2) checks, both check to showdown
      state = applyAction(state, 0, { type: 'FOLD' });
      state = applyAction(state, 1, { type: 'CALL' });
      state = applyAction(state, 2, { type: 'CHECK' });
      for (let i = 0; i < 3; i++) {
        state = applyAction(state, 1, { type: 'CHECK' });
        state = applyAction(state, 2, { type: 'CHECK' });
      }

      expect(state.street).toBe('SHOWDOWN');
      const spectatorView = toPublicGameState(state, null);
      expect(spectatorView.seats.find((s) => s.seatIndex === 0)!.holeCards).toBeNull(); // folded!
      expect(spectatorView.seats.find((s) => s.seatIndex === 1)!.holeCards).not.toBeNull();
      expect(spectatorView.seats.find((s) => s.seatIndex === 2)!.holeCards).not.toBeNull();
      expect(spectatorView.seats.find((s) => s.seatIndex === 1)!.evaluatedHand).toBeDefined();
      expect(spectatorView.seats.find((s) => s.seatIndex === 0)!.evaluatedHand).toBeUndefined();
    });
  });

  describe('Full-Ring Positions, Busted Seats & Uncalled Excess Refunds', () => {
    it('maps all 9 full-ring positions and skips busted seats cleanly', () => {
      const players = makePlayers([
        { seat: 0, chips: 1000 },
        { seat: 1, chips: 0 }, // Busted!
        { seat: 2, chips: 1000 },
        { seat: 3, chips: 1000 },
        { seat: 4, chips: 1000 },
        { seat: 5, chips: 1000 },
        { seat: 6, chips: 1000 },
        { seat: 7, chips: 1000 },
        { seat: 8, chips: 1000 },
      ]);

      // Requested dealer is seat 1 (busted) -> falls back clockwise to seat 2
      const state = startHand({
        handNumber: 5,
        players,
        dealerSeatIndex: 1,
        smallBlind: 10,
        bigBlind: 20,
      });

      expect(state.dealerSeatIndex).toBe(2);
      expect(state.smallBlindSeatIndex).toBe(3);
      expect(state.bigBlindSeatIndex).toBe(4);
      expect(state.activeSeatIndex).toBe(5);
      expect(state.seats.find((s) => s.seatIndex === 1)!.status).toBe('BUSTED');
      expect(state.seats.find((s) => s.seatIndex === 1)!.hasHoleCards).toBe(false);

      const posMap = getSeatPositionMap(state);
      expect(posMap[1]).toBeUndefined();
      expect(posMap).toEqual({
        2: 'BTN',
        3: 'SB',
        4: 'BB',
        5: 'UTG',
        6: 'UTG+1',
        7: 'LJ',
        8: 'HJ',
        0: 'CO',
      });
    });

    it('returns uncalled bet excess when going to showdown after a fold', () => {
      const players = makePlayers([
        { seat: 0, chips: 100 }, // BTN short stack
        { seat: 1, chips: 500 }, // SB
        { seat: 2, chips: 500 }, // BB
      ]);
      let state = startHand({
        handNumber: 1,
        players,
        dealerSeatIndex: 0,
        smallBlind: 10,
        bigBlind: 20,
      });

      // BTN goes all-in for 100, SB raises to 300, BB folds -> 200 uncalled excess returned to SB!
      state = applyAction(state, 0, { type: 'ALL_IN' });
      state = applyAction(state, 1, { type: 'RAISE', amount: 300 });
      state = applyAction(state, 2, { type: 'FOLD' });

      expect(state.street).toBe('SHOWDOWN');
      // Only main pot (100 BTN + 100 SB + 20 BB dead = 220) is contested
      expect(state.pots).toEqual([
        { id: 'main', amount: 220, eligibleSeatIndexes: [0, 1] },
      ]);
      expect(state.totalPot).toBe(220);
      expect(totalChips(state)).toBe(1100);
    });

    it('handles preflop incomplete all-in raise non-reopening for players who already acted', () => {
      const players = makePlayers([
        { seat: 0, chips: 75 }, // UTG (will limp 20 then shove 75)
        { seat: 1, chips: 500 }, // BTN
        { seat: 2, chips: 500 }, // SB
        { seat: 3, chips: 500 }, // BB
      ]);
      let state = startHand({
        handNumber: 1,
        players,
        dealerSeatIndex: 1,
        smallBlind: 10,
        bigBlind: 20,
      });

      // UTG (0) limps 20
      state = applyAction(state, 0, { type: 'CALL' });
      // BTN (1) raises to 60 (+40 -> minRaiseDelta = 40, lastFullRaise = 1)
      state = applyAction(state, 1, { type: 'RAISE', amount: 60 });
      // SB (2) folds, BB (3) folds
      state = applyAction(state, 2, { type: 'FOLD' });
      state = applyAction(state, 3, { type: 'FOLD' });
      // UTG (0) shoves all-in for 75 (+15 < minRaiseDelta 40 -> incomplete all-in raise!)
      state = applyAction(state, 0, { type: 'ALL_IN' });

      expect(state.currentBet).toBe(75);
      expect(state.minRaiseDelta).toBe(40);
      expect(state.activeSeatIndex).toBe(1);

      // BTN already acted since raising to 60 -> cannot re-raise or go all-in, only fold or call 15!
      const btnValid = getValidActions(state, 1);
      expect(btnValid.canFold).toBe(true);
      expect(btnValid.canCall).toBe(true);
      expect(btnValid.callAmount).toBe(15);
      expect(btnValid.canRaise).toBe(false);
      expect(btnValid.canAllIn).toBe(false);

      state = applyAction(state, 1, { type: 'CALL' });
      expect(state.street).toBe('SHOWDOWN');
      expect(state.communityCards).toHaveLength(5);
      expect(totalChips(state)).toBe(1575);
    });
  });
});
