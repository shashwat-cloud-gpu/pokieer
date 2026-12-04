import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type {
  BotDifficulty,
  BotObservation,
  Card,
  OpponentSessionStats,
  PublicGameState,
  PublicSeatState,
  TablePosition,
  ValidActions,
} from '@pokieer/shared';
import { createInitialOpponentStats, decideBotAction } from '../../src/ai/index.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const AI_SRC_DIR = path.resolve(__dirname, '../../src/ai');

function createSeededRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function makeSeat(
  seatIndex: number,
  playerId: string,
  overrides: Partial<PublicSeatState> = {}
): PublicSeatState {
  return {
    seatIndex,
    playerId,
    name: playerId,
    avatar: '🤖',
    chips: 1000,
    currentStreetBet: 0,
    totalHandContribution: 0,
    status: 'ACTIVE',
    hasActedThisStreet: false,
    isConnected: true,
    isBot: true,
    botDifficulty: 'mid',
    hasHoleCards: true,
    holeCards: null,
    ...overrides,
  };
}

function makeObservation(overrides: {
  difficulty?: BotDifficulty;
  holeCards?: [Card, Card];
  communityCards?: Card[];
  street?: PublicGameState['street'];
  totalPot?: number;
  currentBet?: number;
  botStreetBet?: number;
  botChips?: number;
  validActions?: Partial<ValidActions>;
  opponentStats?: Record<string, OpponentSessionStats>;
  seatPositionMap?: Record<number, TablePosition>;
  actionLog?: PublicGameState['actionLog'];
  seats?: PublicSeatState[];
}): BotObservation {
  const difficulty = overrides.difficulty ?? 'high';
  const holeCards = overrides.holeCards ?? [
    { rank: 14, suit: 'spades' },
    { rank: 13, suit: 'spades' },
  ];
  const seats = overrides.seats ?? [
    makeSeat(0, 'bot-0', {
      botDifficulty: difficulty,
      chips: overrides.botChips ?? 980,
      currentStreetBet: overrides.botStreetBet ?? 20,
      holeCards,
    }),
    makeSeat(1, 'opp-1', {
      chips: 940,
      currentStreetBet: overrides.currentBet ?? 60,
      holeCards: null,
    }),
  ];

  const validActions: ValidActions = {
    canFold: true,
    canCheck: false,
    canCall: true,
    callAmount: Math.max(0, (overrides.currentBet ?? 60) - (overrides.botStreetBet ?? 20)),
    canBet: false,
    canRaise: true,
    minBetOrRaiseTo: 100,
    maxBetOrRaiseTo: 1000,
    canAllIn: true,
    allInAmount: overrides.botChips ?? 980,
    ...overrides.validActions,
  };

  return {
    botSeatIndex: 0,
    botPlayerId: 'bot-0',
    botDifficulty: difficulty,
    holeCards,
    publicState: {
      handNumber: 1,
      street: overrides.street ?? 'PREFLOP',
      handInProgress: true,
      dealerSeatIndex: 0,
      smallBlindSeatIndex: 0,
      bigBlindSeatIndex: 1,
      activeSeatIndex: 0,
      smallBlind: 10,
      bigBlind: 20,
      currentBet: overrides.currentBet ?? 60,
      minRaiseDelta: 40,
      lastFullRaiseSeatIndex: 1,
      communityCards: overrides.communityCards ?? [],
      pots: [
        {
          id: 'main',
          amount: overrides.totalPot ?? 80,
          eligibleSeatIndexes: [0, 1],
        },
      ],
      totalPot: overrides.totalPot ?? 80,
      seats,
      actionLog: overrides.actionLog ?? [],
      showdownResult: null,
      turnDeadlineAt: null,
    },
    validActions,
    opponentStats: overrides.opponentStats ?? {},
    seatPositionMap: overrides.seatPositionMap ?? { 0: 'BTN', 1: 'BB' },
  };
}

function collectTsFiles(dir: string): string[] {
  const files: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectTsFiles(full));
    } else if (entry.name.endsWith('.ts')) {
      files.push(full);
    }
  }
  return files;
}

describe('Anti-cheat invariant & decision API contracts', () => {
  it('never imports or references ServerGameState, deck, or server/src/engine in server/src/ai', () => {
    const aiFiles = collectTsFiles(AI_SRC_DIR);
    expect(aiFiles.length).toBeGreaterThan(0);

    for (const filePath of aiFiles) {
      const raw = fs.readFileSync(filePath, 'utf8');
      const codeOnly = raw
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/\/\/.*$/gm, '');
      expect(codeOnly).not.toMatch(/\bServerGameState\b/);
      expect(codeOnly).not.toMatch(/\bServerSeatState\b/);
      expect(codeOnly).not.toMatch(/\bdeckCursor\b/);
      expect(codeOnly).not.toMatch(/engine\//);
      expect(codeOnly).not.toMatch(/\.deck\b/);
    }
  });

  it('respects zeroDelay vs live 600-1800ms thinkingDelayMs across all tiers', () => {
    const tiers: BotDifficulty[] = ['easy', 'mid', 'high', 'cracked'];
    for (const tier of tiers) {
      const obs = makeObservation({ difficulty: tier });

      const instant = decideBotAction(obs, { zeroDelay: true, rng: () => 0.5 });
      expect(instant.thinkingDelayMs).toBe(0);

      const minDelay = decideBotAction(obs, { zeroDelay: false, rng: () => 0 });
      expect(minDelay.thinkingDelayMs).toBeGreaterThanOrEqual(600);
      expect(minDelay.thinkingDelayMs).toBeLessThanOrEqual(1800);

      const maxDelay = decideBotAction(obs, { zeroDelay: false, rng: () => 0.9999 });
      expect(maxDelay.thinkingDelayMs).toBeGreaterThanOrEqual(600);
      expect(maxDelay.thinkingDelayMs).toBeLessThanOrEqual(1800);
    }
  });

  it('always returns legal actions and clamps BET/RAISE amounts inside [minBetOrRaiseTo, maxBetOrRaiseTo]', () => {
    const tiers: BotDifficulty[] = ['easy', 'mid', 'high', 'cracked'];
    const rng = createSeededRng(42);

    const scenarios: Partial<ValidActions>[] = [
      // Normal check or bet
      {
        canFold: false,
        canCheck: true,
        canCall: false,
        callAmount: 0,
        canBet: true,
        canRaise: false,
        minBetOrRaiseTo: 20,
        maxBetOrRaiseTo: 100,
        canAllIn: true,
        allInAmount: 100,
      },
      // Incomplete all-in raise non-reopened: can only call/fold/allIn=false or call
      {
        canFold: true,
        canCheck: false,
        canCall: true,
        callAmount: 45,
        canBet: false,
        canRaise: false,
        minBetOrRaiseTo: 0,
        maxBetOrRaiseTo: 0,
        canAllIn: false,
        allInAmount: 0,
      },
      // Short stack facing bet larger than chips
      {
        canFold: true,
        canCheck: false,
        canCall: true,
        callAmount: 50,
        canBet: false,
        canRaise: false,
        minBetOrRaiseTo: 0,
        maxBetOrRaiseTo: 0,
        canAllIn: true,
        allInAmount: 50,
      },
      // Tight min/max raise range
      {
        canFold: true,
        canCheck: false,
        canCall: true,
        callAmount: 40,
        canBet: false,
        canRaise: true,
        minBetOrRaiseTo: 100,
        maxBetOrRaiseTo: 120,
        canAllIn: true,
        allInAmount: 120,
      },
    ];

    for (const tier of tiers) {
      for (const va of scenarios) {
        for (let i = 0; i < 15; i++) {
          const isPostflop = i % 2 === 1;
          const board: Card[] = isPostflop
            ? [
                { rank: 14, suit: 'hearts' },
                { rank: 9, suit: 'spades' },
                { rank: 4, suit: 'clubs' },
              ]
            : [];
          // Always pick hole cards distinct from board cards
          const rank1 = ((i % 11) + 2) as Card['rank']; // 2..12
          const rank2 = (((i + 3) % 11) + 2) as Card['rank']; // 2..12
          const obs = makeObservation({
            difficulty: tier,
            street: isPostflop ? 'FLOP' : 'PREFLOP',
            communityCards: board,
            holeCards: [
              { rank: rank1, suit: 'diamonds' },
              { rank: rank2, suit: rank1 === rank2 ? 'hearts' : 'diamonds' },
            ],
            validActions: va,
          });

          const decision = decideBotAction(obs, { zeroDelay: true, rng });
          const act = decision.action;
          const v = obs.validActions;

          if (act.type === 'FOLD') expect(v.canFold).toBe(true);
          if (act.type === 'CHECK') expect(v.canCheck).toBe(true);
          if (act.type === 'CALL') expect(v.canCall).toBe(true);
          if (act.type === 'ALL_IN') expect(v.canAllIn).toBe(true);
          if (act.type === 'BET') {
            expect(v.canBet).toBe(true);
            expect(Number.isInteger(act.amount)).toBe(true);
            expect(act.amount!).toBeGreaterThanOrEqual(v.minBetOrRaiseTo);
            expect(act.amount!).toBeLessThanOrEqual(v.maxBetOrRaiseTo);
          }
          if (act.type === 'RAISE') {
            expect(v.canRaise).toBe(true);
            expect(Number.isInteger(act.amount)).toBe(true);
            expect(act.amount!).toBeGreaterThanOrEqual(v.minBetOrRaiseTo);
            expect(act.amount!).toBeLessThanOrEqual(v.maxBetOrRaiseTo);
          }
        }
      }
    }
  });
});

describe('Distinct tier strategy behaviors', () => {
  it('Easy plays high VPIP (~55-65%) while Mid plays tighter TAG (~20-35%) preflop', () => {
    const rngEasy = createSeededRng(101);
    const rngMid = createSeededRng(101);

    const ranks: Card['rank'][] = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14];
    const suits: Card['suit'][] = ['spades', 'hearts', 'diamonds', 'clubs'];
    const deck: Card[] = [];
    for (const s of suits) {
      for (const r of ranks) {
        deck.push({ rank: r, suit: s });
      }
    }

    let easyEnter = 0;
    let midEnter = 0;
    const samples = 400;

    for (let i = 0; i < samples; i++) {
      const idx1 = Math.floor(rngEasy() * deck.length);
      let idx2 = Math.floor(rngEasy() * (deck.length - 1));
      if (idx2 >= idx1) idx2 += 1;
      const hole: [Card, Card] = [deck[idx1], deck[idx2]];

      const easyObs = makeObservation({
        difficulty: 'easy',
        holeCards: hole,
        currentBet: 20,
        botStreetBet: 0,
        totalPot: 30,
        seatPositionMap: { 0: 'MP', 1: 'BB' },
        validActions: {
          canFold: true,
          canCheck: false,
          canCall: true,
          callAmount: 20,
          canBet: false,
          canRaise: true,
          minBetOrRaiseTo: 40,
          maxBetOrRaiseTo: 1000,
          canAllIn: true,
          allInAmount: 1000,
        },
      });
      const midObs = { ...easyObs, botDifficulty: 'mid' as const };

      const easyRes = decideBotAction(easyObs, { zeroDelay: true, rng: rngEasy });
      const midRes = decideBotAction(midObs, { zeroDelay: true, rng: rngMid });

      if (easyRes.action.type !== 'FOLD') easyEnter += 1;
      if (midRes.action.type !== 'FOLD') midEnter += 1;
    }

    const easyRate = easyEnter / samples;
    const midRate = midEnter / samples;

    expect(easyRate).toBeGreaterThanOrEqual(0.5);
    expect(easyRate).toBeLessThanOrEqual(0.75);
    expect(midRate).toBeGreaterThanOrEqual(0.16);
    expect(midRate).toBeLessThanOrEqual(0.38);
    expect(easyRate).toBeGreaterThan(midRate + 0.2);
  });

  it('Easy chases weak gutshot regardless of bad pot odds, while Mid folds to bad pot odds', () => {
    // Hero holds 9h 8d on Kc 7s 2c (gutshot? Wait: 9-8-7 needs 6 or T -> OESD! For pure gutshot use 9h 6d on Kc 7s 5c -> needs 8!)
    const obsBase = makeObservation({
      street: 'FLOP',
      holeCards: [
        { rank: 9, suit: 'hearts' },
        { rank: 6, suit: 'diamonds' },
      ],
      communityCards: [
        { rank: 13, suit: 'clubs' },
        { rank: 7, suit: 'spades' },
        { rank: 5, suit: 'clubs' },
      ],
      totalPot: 100,
      currentBet: 100, // Full pot bet -> 50% pot odds needed, gutshot only has ~16% equity!
      botStreetBet: 0,
      validActions: {
        canFold: true,
        canCheck: false,
        canCall: true,
        callAmount: 100,
        canBet: false,
        canRaise: true,
        minBetOrRaiseTo: 200,
        maxBetOrRaiseTo: 1000,
        canAllIn: true,
        allInAmount: 1000,
      },
    });

    let easyCalls = 0;
    let midFolds = 0;
    for (let i = 0; i < 20; i++) {
      const rng1 = createSeededRng(i + 1);
      const rng2 = createSeededRng(i + 1);
      const e = decideBotAction({ ...obsBase, botDifficulty: 'easy' }, { zeroDelay: true, rng: rng1 });
      const m = decideBotAction({ ...obsBase, botDifficulty: 'mid' }, { zeroDelay: true, rng: rng2 });
      if (e.action.type === 'CALL') easyCalls += 1;
      if (m.action.type === 'FOLD') midFolds += 1;
    }

    expect(easyCalls).toBeGreaterThanOrEqual(15);
    expect(midFolds).toBe(20);
  });

  it('High adjusts opening ranges by position (tight UTG vs wide BTN)', () => {
    // Marginal hand K8s: fold UTG, open BTN
    const k8s: [Card, Card] = [
      { rank: 13, suit: 'spades' },
      { rank: 8, suit: 'spades' },
    ];

    const utgObs = makeObservation({
      difficulty: 'high',
      holeCards: k8s,
      currentBet: 20,
      botStreetBet: 0,
      totalPot: 30,
      seatPositionMap: { 0: 'UTG', 1: 'BB' },
      validActions: {
        canFold: true,
        canCheck: false,
        canCall: true,
        callAmount: 20,
        canBet: false,
        canRaise: true,
        minBetOrRaiseTo: 40,
        maxBetOrRaiseTo: 1000,
        canAllIn: true,
        allInAmount: 1000,
      },
    });

    const btnObs = makeObservation({
      difficulty: 'high',
      holeCards: k8s,
      currentBet: 20,
      botStreetBet: 0,
      totalPot: 30,
      seatPositionMap: { 0: 'BTN', 1: 'BB' },
      validActions: utgObs.validActions,
    });

    const utgAct = decideBotAction(utgObs, { zeroDelay: true, rng: () => 0.5 });
    const btnAct = decideBotAction(btnObs, { zeroDelay: true, rng: () => 0.5 });

    expect(utgAct.action.type).toBe('FOLD');
    expect(btnAct.action.type).toBe('RAISE');
  });

  it('Cracked adapts to opponentStats (bluffs way more vs over-folders and value-bets thinner vs calling stations)', () => {
    const stationStats: Record<string, OpponentSessionStats> = {
      'opp-1': {
        ...createInitialOpponentStats('opp-1'),
        handsPlayed: 30,
        vpipHands: 20, // 67% VPIP
        pfrHands: 2,
        aggressiveActions: 4,
        passiveActions: 24, // AF = 0.17
        facedCBetCount: 10,
        foldedToCBetCount: 1, // 10% fold to cbet
        facedThreeBetCount: 5,
        foldedToThreeBetCount: 0,
      },
    };

    const overFolderStats: Record<string, OpponentSessionStats> = {
      'opp-1': {
        ...createInitialOpponentStats('opp-1'),
        handsPlayed: 30,
        vpipHands: 7,
        pfrHands: 5,
        aggressiveActions: 10,
        passiveActions: 8,
        facedCBetCount: 10,
        foldedToCBetCount: 8, // 80% fold to cbet
        facedThreeBetCount: 5,
        foldedToThreeBetCount: 4, // 80% fold to 3-bet
      },
    };

    // River pure bluff spot with Ace blocker on 3-flush board: Ah 6d on Ks 9s 4s 2c 7d
    const riverBluffBase = makeObservation({
      difficulty: 'cracked',
      street: 'RIVER',
      holeCards: [
        { rank: 14, suit: 'spades' },
        { rank: 6, suit: 'diamonds' },
      ],
      communityCards: [
        { rank: 13, suit: 'spades' },
        { rank: 9, suit: 'spades' },
        { rank: 4, suit: 'spades' },
        { rank: 2, suit: 'clubs' },
        { rank: 7, suit: 'diamonds' },
      ],
      totalPot: 160,
      currentBet: 0,
      botStreetBet: 0,
      actionLog: [
        {
          id: '1-p-1',
          handNumber: 1,
          street: 'PREFLOP',
          seatIndex: 0,
          playerId: 'bot-0',
          playerName: 'bot-0',
          action: 'RAISE',
          amount: 40,
          totalStreetBet: 60,
          timestamp: 1,
          message: 'bot-0 raises to 60',
        },
        {
          id: '1-p-2',
          handNumber: 1,
          street: 'PREFLOP',
          seatIndex: 1,
          playerId: 'opp-1',
          playerName: 'opp-1',
          action: 'CALL',
          amount: 40,
          totalStreetBet: 60,
          timestamp: 2,
          message: 'opp-1 calls 40',
        },
        {
          id: '1-f-1',
          handNumber: 1,
          street: 'FLOP',
          seatIndex: 1,
          playerId: 'opp-1',
          playerName: 'opp-1',
          action: 'CHECK',
          timestamp: 3,
          message: 'opp-1 checks',
        },
        {
          id: '1-f-2',
          handNumber: 1,
          street: 'FLOP',
          seatIndex: 0,
          playerId: 'bot-0',
          playerName: 'bot-0',
          action: 'CHECK',
          timestamp: 4,
          message: 'bot-0 checks',
        },
      ],
      validActions: {
        canFold: false,
        canCheck: true,
        canCall: false,
        callAmount: 0,
        canBet: true,
        canRaise: false,
        minBetOrRaiseTo: 20,
        maxBetOrRaiseTo: 900,
        canAllIn: true,
        allInAmount: 900,
      },
    });

    let bluffsVsStation = 0;
    let bluffsVsFolder = 0;
    const trials = 30;
    for (let i = 0; i < trials; i++) {
      const r1 = createSeededRng(1000 + i);
      const r2 = createSeededRng(1000 + i);
      const vsStation = decideBotAction(
        { ...riverBluffBase, opponentStats: stationStats },
        { zeroDelay: true, rng: r1 }
      );
      const vsFolder = decideBotAction(
        { ...riverBluffBase, opponentStats: overFolderStats },
        { zeroDelay: true, rng: r2 }
      );
      if (vsStation.action.type === 'BET') bluffsVsStation += 1;
      if (vsFolder.action.type === 'BET') bluffsVsFolder += 1;
    }

    expect(bluffsVsFolder).toBeGreaterThan(bluffsVsStation);
  });
});
