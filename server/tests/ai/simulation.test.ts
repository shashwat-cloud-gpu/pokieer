import { describe, expect, it } from 'vitest';
import type { BotDifficulty, OpponentSessionStats } from '@pokieer/shared';
import {
  applyAction,
  startHand,
  toBotObservation,
  type EnginePlayerInput,
} from '../../src/engine/index.js';
import {
  createInitialOpponentStats,
  decideBotAction,
  updateOpponentStatsFromActionLog,
} from '../../src/ai/index.js';

function createSeededRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

interface SimPlayer {
  seatIndex: number;
  playerId: string;
  name: string;
  difficulty: BotDifficulty;
  chips: number;
  totalInvested: number;
}

function runHeadlessSimulation(numHands: number, seed: number) {
  const STARTING_CHIPS = 1000;
  const REBUY_THRESHOLD = 200;
  const SMALL_BLIND = 10;
  const BIG_BLIND = 20;

  const rng = createSeededRng(seed);

  // Sparse seat indexes (0, 2, 5, 7) to also verify sparse seat handling
  const players: SimPlayer[] = [
    {
      seatIndex: 0,
      playerId: 'bot-easy',
      name: 'EasyBot',
      difficulty: 'easy',
      chips: STARTING_CHIPS,
      totalInvested: STARTING_CHIPS,
    },
    {
      seatIndex: 2,
      playerId: 'bot-mid',
      name: 'MidBot',
      difficulty: 'mid',
      chips: STARTING_CHIPS,
      totalInvested: STARTING_CHIPS,
    },
    {
      seatIndex: 5,
      playerId: 'bot-high',
      name: 'HighBot',
      difficulty: 'high',
      chips: STARTING_CHIPS,
      totalInvested: STARTING_CHIPS,
    },
    {
      seatIndex: 7,
      playerId: 'bot-cracked',
      name: 'CrackedBot',
      difficulty: 'cracked',
      chips: STARTING_CHIPS,
      totalInvested: STARTING_CHIPS,
    },
  ];

  let statsMap: Record<string, OpponentSessionStats> = {};
  for (const p of players) {
    statsMap[p.playerId] = createInitialOpponentStats(p.playerId);
  }

  let maxActionsObservedInHand = 0;

  for (let hand = 1; hand <= numHands; hand++) {
    // Rebuy any short/busted bot cleanly between hands
    for (const p of players) {
      if (p.chips < REBUY_THRESHOLD) {
        const topUp = STARTING_CHIPS - p.chips;
        p.chips += topUp;
        p.totalInvested += topUp;
      }
    }

    const totalBefore = players.reduce((sum, p) => sum + p.chips, 0);
    const dealerIdx = players[(hand - 1) % players.length].seatIndex;

    const engineInputs: EnginePlayerInput[] = players.map((p) => ({
      seatIndex: p.seatIndex,
      playerId: p.playerId,
      name: p.name,
      avatar: '🤖',
      chips: p.chips,
      isBot: true,
      botDifficulty: p.difficulty,
      isConnected: true,
    }));

    let state = startHand({
      handNumber: hand,
      players: engineInputs,
      dealerSeatIndex: dealerIdx,
      smallBlind: SMALL_BLIND,
      bigBlind: BIG_BLIND,
    });

    let actionsThisHand = 0;
    while (state.handInProgress && state.activeSeatIndex !== null) {
      actionsThisHand += 1;
      expect(actionsThisHand).toBeLessThan(150);

      const activeSeat = state.activeSeatIndex;
      const obs = toBotObservation(state, activeSeat, statsMap);

      // Strict anti-cheat check during every turn
      expect((obs.publicState as unknown as Record<string, unknown>).deck).toBeUndefined();
      for (const s of obs.publicState.seats) {
        if (s.seatIndex !== activeSeat) {
          expect(s.holeCards).toBeNull();
        }
      }

      const decision = decideBotAction(obs, { zeroDelay: true, rng });
      expect(decision.thinkingDelayMs).toBe(0);

      state = applyAction(state, activeSeat, decision.action);
    }

    if (actionsThisHand > maxActionsObservedInHand) {
      maxActionsObservedInHand = actionsThisHand;
    }

    expect(state.handInProgress).toBe(false);
    expect(state.street).toBe('SHOWDOWN');

    // Sync chips back and verify exact chip conservation every single hand
    for (const p of players) {
      const seatState = state.seats.find((s) => s.seatIndex === p.seatIndex)!;
      p.chips = seatState.chips;
    }

    const totalAfter = players.reduce((sum, p) => sum + p.chips, 0);
    expect(totalAfter).toBe(totalBefore);

    const dealtIds = state.seats
      .filter((s) => s.hasHoleCards)
      .map((s) => s.playerId);
    statsMap = updateOpponentStatsFromActionLog(statsMap, state.actionLog, dealtIds);
  }

  const results = Object.fromEntries(
    players.map((p) => {
      const netChips = p.chips - p.totalInvested;
      const bbPer100 = (netChips / BIG_BLIND / numHands) * 100;
      const stats = statsMap[p.playerId];
      return [
        p.difficulty,
        {
          netChips,
          bbPer100: Number(bbPer100.toFixed(2)),
          vpipPct: Number(((stats.vpipHands / stats.handsPlayed) * 100).toFixed(1)),
          pfrPct: Number(((stats.pfrHands / stats.handsPlayed) * 100).toFixed(1)),
          af: Number(
            (stats.aggressiveActions / Math.max(1, stats.passiveActions)).toFixed(2)
          ),
          handsPlayed: stats.handsPlayed,
        },
      ];
    })
  ) as Record<
    BotDifficulty,
    {
      netChips: number;
      bbPer100: number;
      vpipPct: number;
      pfrPct: number;
      af: number;
      handsPlayed: number;
    }
  >;

  return {
    results,
    maxActionsObservedInHand,
    statsMap,
  };
}

describe('200-hand headless multi-bot simulation', () => {
  it('completes 200 hands with 0 crashes, exact chip conservation, realistic stats, and tier skill separation', () => {
    const sim = runHeadlessSimulation(200, 20261204);

    // Log metrics cleanly for diagnostic inspection
    console.info('[200-hand simulation stats]', JSON.stringify(sim.results));

    // Exact zero-sum chip conservation across entire session
    const totalNet =
      sim.results.easy.netChips +
      sim.results.mid.netChips +
      sim.results.high.netChips +
      sim.results.cracked.netChips;
    expect(totalNet).toBe(0);

    // All bots played all 200 hands
    for (const tier of ['easy', 'mid', 'high', 'cracked'] as const) {
      expect(sim.results[tier].handsPlayed).toBe(200);
    }

    // Distinct behavioral VPIP & PFR separation
    expect(sim.results.easy.vpipPct).toBeGreaterThan(45);
    expect(sim.results.easy.vpipPct).toBeGreaterThan(sim.results.mid.vpipPct + 12);
    expect(sim.results.cracked.pfrPct).toBeGreaterThan(sim.results.easy.pfrPct);
    expect(sim.results.high.pfrPct).toBeGreaterThan(sim.results.easy.pfrPct);

    // Clear win-rate / BB-per-100 separation: skilled tiers decisively beat Easy calling station
    expect(sim.results.cracked.bbPer100).toBeGreaterThan(sim.results.easy.bbPer100);
    expect(sim.results.high.bbPer100).toBeGreaterThan(sim.results.easy.bbPer100);
    expect(sim.results.mid.bbPer100).toBeGreaterThan(sim.results.easy.bbPer100);
  }, 60000);
});
