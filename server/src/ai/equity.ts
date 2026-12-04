import type {
  ActionLogEntry,
  ActionType,
  BotObservation,
  Card,
  PublicSeatState,
  Street,
  TablePosition,
} from '@pokieer/shared';
import { compareEvaluatedHands, evaluateBestHand } from '@pokieer/shared/evaluator';
import { getRemainingOpponents } from './actionHelpers.js';
import {
  cardKey,
  getPositionScore,
  getPreflopHandStrength,
  getUnseenCards,
} from './cards.js';
import {
  CALL_OPEN_RANGES,
  mapPositionGroup,
  RFI_RANGES,
  THREE_BET_VALUE_LP,
  toHandCode,
} from './preflopRanges.js';
import { getOpponentExploitProfile, type OpponentExploitProfile } from './stats.js';

export interface EquityResult {
  equity: number;
  rollouts: number;
  villainRangeCapped: boolean;
}

type PreflopRole = 'THREE_BETTOR' | 'OPEN_RAISER' | 'CALLER' | 'LIMP_OR_BB' | 'UNKNOWN';

interface PostflopStreetAction {
  street: 'FLOP' | 'TURN' | 'RIVER';
  action: ActionType;
  betToPotRatio: number;
  wasRaise: boolean;
}

interface OpponentHandStory {
  seat: PublicSeatState;
  position: TablePosition | undefined;
  profile: OpponentExploitProfile;
  preflopRole: PreflopRole;
  postflopActions: PostflopStreetAction[];
  aggressionCount: number;
}

function shuffleInPlace(arr: Card[], rng: () => number, countNeeded: number): void {
  const limit = Math.min(countNeeded, arr.length);
  for (let i = 0; i < limit; i++) {
    const j = i + Math.floor(rng() * (arr.length - i));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
}

function buildOpponentStories(observation: BotObservation): OpponentHandStory[] {
  const { publicState, opponentStats, seatPositionMap } = observation;
  const opponents = getRemainingOpponents(observation);
  const handLogs = publicState.actionLog.filter(
    (e) => e.handNumber === publicState.handNumber
  );

  // Track running pot estimate across actionLog to gauge bet sizing relative to pot
  let preflopRaiseCount = 0;
  let runningPot = publicState.smallBlind + publicState.bigBlind;
  let currentStreet: Street = 'PREFLOP';
  let streetRaiseCount = 0;
  let streetMaxBet = publicState.bigBlind;

  const stories = new Map<string, OpponentHandStory>();
  for (const opp of opponents) {
    stories.set(opp.playerId, {
      seat: opp,
      position: seatPositionMap[opp.seatIndex],
      profile: getOpponentExploitProfile(opponentStats[opp.playerId], opp.playerId),
      preflopRole: opp.seatIndex === publicState.bigBlindSeatIndex ? 'LIMP_OR_BB' : 'UNKNOWN',
      postflopActions: [],
      aggressionCount: 0,
    });
  }

  for (const entry of handLogs) {
    if (entry.street !== currentStreet) {
      currentStreet = entry.street;
      streetRaiseCount = 0;
      streetMaxBet = 0;
    }

    const story = stories.get(entry.playerId);
    const isAgg =
      entry.action === 'BET' ||
      entry.action === 'RAISE' ||
      (entry.action === 'ALL_IN' &&
        (entry.totalStreetBet !== undefined
          ? entry.totalStreetBet > streetMaxBet
          : !/\bcalls?\b/i.test(entry.message)));

    if (entry.totalStreetBet !== undefined && entry.totalStreetBet > streetMaxBet) {
      streetMaxBet = entry.totalStreetBet;
    }

    if (entry.street === 'PREFLOP') {
      if (isAgg) {
        preflopRaiseCount += 1;
        if (story) {
          story.aggressionCount += 1;
          story.preflopRole = preflopRaiseCount >= 2 ? 'THREE_BETTOR' : 'OPEN_RAISER';
        }
      } else if (entry.action === 'CALL' && story) {
        if (story.preflopRole === 'UNKNOWN' || story.preflopRole === 'LIMP_OR_BB') {
          story.preflopRole = preflopRaiseCount >= 1 ? 'CALLER' : 'LIMP_OR_BB';
        }
      }
    } else if (
      (entry.street === 'FLOP' || entry.street === 'TURN' || entry.street === 'RIVER') &&
      story
    ) {
      const wager = entry.amount ?? 0;
      const ratio = runningPot > 0 ? wager / runningPot : 0.5;
      const wasRaise =
        entry.action === 'RAISE' || (isAgg && streetRaiseCount >= 1);
      if (isAgg) {
        streetRaiseCount += 1;
        story.aggressionCount += 1;
      }
      story.postflopActions.push({
        street: entry.street,
        action: entry.action,
        betToPotRatio: ratio,
        wasRaise,
      });
    }

    if (entry.amount !== undefined && entry.amount > 0) {
      runningPot += entry.amount;
    }
  }

  return [...stories.values()];
}

/**
 * Fast preflop & postflop plausibility check for `high` bot opponent sampling.
 */
function getPlausibilityRequirements(story: OpponentHandStory): {
  minPreflopStrength: number;
  minPostflopMadeScore: number;
} {
  const posTightness = 1 - getPositionScore(story.position); // 0.05 BTN .. 0.85 UTG
  let minPreflopStrength = 0.12;
  switch (story.preflopRole) {
    case 'THREE_BETTOR':
      minPreflopStrength = 0.72;
      break;
    case 'OPEN_RAISER':
      minPreflopStrength = 0.44 + posTightness * 0.22;
      break;
    case 'CALLER':
      minPreflopStrength = 0.36;
      break;
    case 'LIMP_OR_BB':
      minPreflopStrength = 0.16;
      break;
    default:
      minPreflopStrength = story.aggressionCount > 0 ? 0.46 : 0.12;
  }

  let postflopAggBets = 0;
  let postflopRaises = 0;
  let postflopCalls = 0;
  for (const act of story.postflopActions) {
    if (act.action === 'BET' || act.action === 'RAISE' || act.action === 'ALL_IN') {
      postflopAggBets += 1;
      if (act.wasRaise) postflopRaises += 1;
    } else if (act.action === 'CALL') {
      postflopCalls += 1;
    }
  }

  let minPostflopMadeScore = 0;
  if (postflopRaises >= 1) {
    minPostflopMadeScore = 0.74;
  } else if (postflopAggBets >= 2) {
    minPostflopMadeScore = 0.62;
  } else if (postflopAggBets === 1) {
    minPostflopMadeScore = 0.42;
  } else if (postflopCalls >= 2) {
    minPostflopMadeScore = 0.38;
  }

  return { minPreflopStrength, minPostflopMadeScore };
}

function buildBasicWeightedRangeForHigh(
  story: OpponentHandStory,
  unseen: Card[],
  communityCards: Card[],
  rng: () => number,
  sampleSize = 150
): WeightedCombo[] {
  const n = unseen.length;
  const totalPairs = (n * (n - 1)) / 2;
  const targetSamples = Math.min(totalPairs, sampleSize);

  const selectedPairs: [Card, Card][] = [];
  if (totalPairs <= targetSamples) {
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        selectedPairs.push([unseen[i], unseen[j]]);
      }
    }
  } else {
    const usedPairIds = new Set<number>();
    while (selectedPairs.length < targetSamples) {
      const idx = Math.floor(rng() * totalPairs);
      if (usedPairIds.has(idx)) continue;
      usedPairIds.add(idx);
      let i = 0;
      let rem = idx;
      while (rem >= n - 1 - i) {
        rem -= n - 1 - i;
        i += 1;
      }
      selectedPairs.push([unseen[i], unseen[i + 1 + rem]]);
    }
  }

  const { minPreflopStrength, minPostflopMadeScore } = getPlausibilityRequirements(story);
  const raw: Array<{ c1: Card; c2: Card; weight: number }> = [];
  let totalWeight = 0;

  for (const [c1, c2] of selectedPairs) {
    const pre = getPreflopHandStrength([c1, c2]);
    let w = pre >= minPreflopStrength ? 1.0 : pre >= minPreflopStrength - 0.1 ? 0.35 : 0.08;

    if (minPostflopMadeScore > 0 && communityCards.length >= 3) {
      const { madeScore, hasDraw } = scoreComboOnStreetBoard(c1, c2, communityCards);
      if (madeScore >= minPostflopMadeScore) {
        w *= 2.4;
      } else if (hasDraw && communityCards.length < 5) {
        w *= 1.3;
      } else if (madeScore >= minPostflopMadeScore - 0.14) {
        w *= 0.45;
      } else {
        // Small bluff allowance (smaller on river)
        w *= communityCards.length === 5 ? 0.08 : 0.15;
      }
    }

    raw.push({ c1, c2, weight: w });
    totalWeight += w;
  }

  const combos: WeightedCombo[] = [];
  let acc = 0;
  for (const item of raw) {
    acc += item.weight / Math.max(1e-9, totalWeight);
    combos.push({
      c1: item.c1,
      c2: item.c2,
      k1: cardKey(item.c1),
      k2: cardKey(item.c2),
      cumWeight: acc,
    });
  }
  if (combos.length > 0) {
    combos[combos.length - 1].cumWeight = 1;
  }
  return combos;
}

/**
 * High-tier Monte Carlo equity estimation (400+ rollouts).
 * Draws ONLY from unseen deck cards = 52 minus bot's holeCards and communityCards.
 */
export function estimateEquityHigh(
  observation: BotObservation,
  rng: () => number,
  rollouts = 420
): EquityResult {
  const { holeCards, publicState } = observation;
  const community = publicState.communityCards;
  const unseen = getUnseenCards(holeCards, community);
  const stories = buildOpponentStories(observation);

  if (stories.length === 0) {
    return { equity: 1, rollouts: 0, villainRangeCapped: true };
  }

  const totalRollouts = Math.max(350, Math.min(550, Math.round(rollouts)));
  const boardNeeded = Math.max(0, 5 - community.length);
  const modeledStories = stories.slice(0, 3);
  const ranges = modeledStories.map((s) =>
    buildBasicWeightedRangeForHigh(s, unseen, community, rng, modeledStories.length > 1 ? 130 : 170)
  );

  const workDeck = [...unseen];
  let totalEquity = 0;

  for (let r = 0; r < totalRollouts; r++) {
    const usedKeys = new Set<string>();
    const oppHands: [Card, Card][] = [];

    for (let o = 0; o < ranges.length; o++) {
      const range = ranges[o];
      let chosen: WeightedCombo | null = null;
      for (let attempt = 0; attempt < 8; attempt++) {
        const candidate = sampleFromCdf(range, rng());
        if (!usedKeys.has(candidate.k1) && !usedKeys.has(candidate.k2)) {
          chosen = candidate;
          break;
        }
      }
      if (chosen) {
        usedKeys.add(chosen.k1);
        usedKeys.add(chosen.k2);
        oppHands.push([chosen.c1, chosen.c2]);
      } else {
        const avail = workDeck.filter((c) => !usedKeys.has(cardKey(c)));
        const idx1 = Math.floor(rng() * avail.length);
        const c1 = avail[idx1];
        const idx2 = Math.floor(rng() * (avail.length - 1));
        const c2 = avail[idx2 >= idx1 ? idx2 + 1 : idx2];
        usedKeys.add(cardKey(c1));
        usedKeys.add(cardKey(c2));
        oppHands.push([c1, c2]);
      }
    }

    const fullBoard: Card[] = [...community];
    if (boardNeeded > 0) {
      const remainingPool = workDeck.filter((c) => !usedKeys.has(cardKey(c)));
      shuffleInPlace(remainingPool, rng, boardNeeded);
      for (let b = 0; b < boardNeeded; b++) {
        fullBoard.push(remainingPool[b]);
      }
    }

    const heroEval = evaluateBestHand([...holeCards, ...fullBoard]);
    let heroBeaten = false;
    let tieCount = 0;

    for (let o = 0; o < oppHands.length; o++) {
      const oppEval = evaluateBestHand([...oppHands[o], ...fullBoard]);
      const cmp = compareEvaluatedHands(heroEval, oppEval);
      if (cmp < 0) {
        heroBeaten = true;
        break;
      } else if (cmp === 0) {
        tieCount += 1;
      }
    }

    if (!heroBeaten) {
      totalEquity += 1 / (1 + tieCount);
    }
  }

  const villainRangeCapped = stories.every(
    (s) => s.preflopRole !== 'THREE_BETTOR' && s.aggressionCount === 0
  );

  return {
    equity: totalEquity / totalRollouts,
    rollouts: totalRollouts,
    villainRangeCapped,
  };
}

/**
 * Evaluates fast strength + draw presence of a candidate combo on a street board.
 */
function scoreComboOnStreetBoard(c1: Card, c2: Card, streetBoard: Card[]): {
  madeScore: number; // 0..1
  hasDraw: boolean;
} {
  const evalHand = evaluateBestHand([c1, c2, ...streetBoard]);
  const boardRankSet = new Set(streetBoard.map((c) => c.rank));
  const maxBoardRank = Math.max(...streetBoard.map((c) => c.rank));
  const isPocket = c1.rank === c2.rank;
  const matchesBoard = boardRankSet.has(c1.rank) || boardRankSet.has(c2.rank);

  let madeScore = 0.1;
  switch (evalHand.categoryRank) {
    case 10:
    case 9:
    case 8:
    case 7:
      madeScore = 0.96;
      break;
    case 6:
      madeScore = c1.suit === evalHand.bestFive[0].suit || c2.suit === evalHand.bestFive[0].suit ? 0.9 : 0.35;
      break;
    case 5:
      madeScore = 0.86;
      break;
    case 4:
      madeScore = isPocket || matchesBoard ? 0.84 : 0.2;
      break;
    case 3:
      madeScore = isPocket || (boardRankSet.has(c1.rank) && boardRankSet.has(c2.rank)) ? 0.78 : 0.45;
      break;
    case 2:
      if (isPocket) {
        madeScore = c1.rank > maxBoardRank ? 0.7 : 0.44;
      } else if (matchesBoard) {
        const hitRank = boardRankSet.has(c1.rank) ? c1.rank : c2.rank;
        const kicker = boardRankSet.has(c1.rank) ? c2.rank : c1.rank;
        if (hitRank === maxBoardRank) {
          madeScore = kicker >= 10 ? 0.68 : 0.56;
        } else {
          madeScore = 0.42;
        }
      } else {
        madeScore = 0.14;
      }
      break;
    default:
      madeScore = Math.max(c1.rank, c2.rank) === 14 ? 0.22 : 0.1;
  }

  let hasDraw = false;
  if (streetBoard.length < 5 && evalHand.categoryRank < 5) {
    const suitCounts = new Map<string, number>();
    for (const c of [c1, c2, ...streetBoard]) {
      suitCounts.set(c.suit, (suitCounts.get(c.suit) ?? 0) + 1);
    }
    if (
      (suitCounts.get(c1.suit) ?? 0) >= 4 ||
      (suitCounts.get(c2.suit) ?? 0) >= 4
    ) {
      hasDraw = true;
    } else {
      // Quick connectedness check for straight draw
      const ranks: number[] = [c1.rank, c2.rank, ...streetBoard.map((c) => c.rank)];
      const rankSet = new Set<number>(ranks);
      if (rankSet.has(14)) rankSet.add(1);
      for (let start = 1; start <= 10; start++) {
        let count = 0;
        let heroContrib = 0;
        for (let r = start; r < start + 5; r++) {
          if (rankSet.has(r)) {
            count += 1;
            const checkRank = r === 1 ? 14 : r;
            if (c1.rank === checkRank || c2.rank === checkRank) heroContrib += 1;
          }
        }
        if (count === 4 && heroContrib >= 1) {
          hasDraw = true;
          break;
        }
      }
    }
  }

  return { madeScore, hasDraw };
}

interface WeightedCombo {
  c1: Card;
  c2: Card;
  k1: string;
  k2: string;
  cumWeight: number;
}

function buildWeightedRangeForOpponent(
  story: OpponentHandStory,
  unseen: Card[],
  communityCards: Card[],
  rng: () => number,
  sampleSize = 220
): { combos: WeightedCombo[]; avgMadeScore: number } {
  const n = unseen.length;
  const totalPairs = (n * (n - 1)) / 2;
  const targetSamples = Math.min(totalPairs, sampleSize);

  // Sample distinct pairs uniformly via index reservoir / stride + jitter
  const selectedPairs: [Card, Card][] = [];
  if (totalPairs <= targetSamples) {
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        selectedPairs.push([unseen[i], unseen[j]]);
      }
    }
  } else {
    const usedPairIds = new Set<number>();
    while (selectedPairs.length < targetSamples) {
      const idx = Math.floor(rng() * totalPairs);
      if (usedPairIds.has(idx)) continue;
      usedPairIds.add(idx);
      // Map linear index idx to (i, j) with 0 <= i < j < n
      let i = 0;
      let rem = idx;
      while (rem >= n - 1 - i) {
        rem -= n - 1 - i;
        i += 1;
      }
      const j = i + 1 + rem;
      selectedPairs.push([unseen[i], unseen[j]]);
    }
  }

  const flopBoard = communityCards.slice(0, 3);
  const turnBoard = communityCards.slice(0, 4);
  const riverBoard = communityCards.slice(0, 5);

  const posScore = getPositionScore(story.position);
  const posGroup = mapPositionGroup(story.position);
  const rfiKey = posGroup === 'BB' ? 'BTN' : posGroup;
  const { vpip, pfr, af, isCallingStation, isManiac, isNit } = story.profile;

  const rawWeighted: Array<{ c1: Card; c2: Card; weight: number; madeScore: number }> = [];
  let sumMade = 0;
  let totalWeight = 0;

  for (const [c1, c2] of selectedPairs) {
    const preStrength = getPreflopHandStrength([c1, c2]);
    const handCode = toHandCode([c1, c2]);
    const suited = c1.suit === c2.suit;
    const isWheelA = suited && Math.max(c1.rank, c2.rank) === 14 && Math.min(c1.rank, c2.rank) <= 5;
    let weight = 0.05;

    // 1. 169-grid Positional + Tendency Preflop Range Weighting
    if (story.preflopRole === 'THREE_BETTOR') {
      const tightAdj = isNit ? 0.08 : isManiac ? -0.1 : 0;
      if (THREE_BET_VALUE_LP.has(handCode) || preStrength >= 0.82 + tightAdj) {
        weight = 1.0;
      } else if (isWheelA || (suited && preStrength >= 0.6)) {
        weight = isManiac ? 0.65 : 0.35;
      } else {
        weight = isManiac ? 0.18 : 0.03;
      }
    } else if (story.preflopRole === 'OPEN_RAISER') {
      const openCutoff = Math.max(0.28, 0.72 - posScore * 0.28 - (pfr - 0.18) * 0.6);
      if (RFI_RANGES[rfiKey].has(handCode) || preStrength >= openCutoff) {
        weight = 1.0;
      } else if (preStrength >= openCutoff - 0.12 && suited) {
        weight = 0.45;
      } else {
        weight = 0.05;
      }
    } else if (story.preflopRole === 'CALLER') {
      const callCutoff = Math.max(0.22, 0.56 - (vpip - 0.25) * 0.7);
      if (preStrength >= 0.91 && pfr >= 0.14) {
        weight = 0.22;
      } else if (CALL_OPEN_RANGES[posGroup].has(handCode) || preStrength >= callCutoff) {
        weight = 0.95;
      } else if (suited && preStrength >= callCutoff - 0.12) {
        weight = 0.4;
      } else {
        weight = isCallingStation ? 0.28 : 0.04;
      }
    } else {
      const limpCutoff = Math.max(0.12, 0.48 - (vpip - 0.28) * 0.75);
      if (preStrength >= 0.91 && pfr >= 0.14) {
        weight = 0.2;
      } else if (preStrength >= limpCutoff) {
        weight = 0.9;
      } else {
        weight = isCallingStation ? 0.35 : 0.1;
      }
    }

    // 2. Street-by-street postflop action narrowing
    let latestScore = preStrength;
    for (const act of story.postflopActions) {
      const streetBoard =
        act.street === 'FLOP' && flopBoard.length === 3
          ? flopBoard
          : act.street === 'TURN' && turnBoard.length === 4
            ? turnBoard
            : act.street === 'RIVER' && riverBoard.length === 5
              ? riverBoard
              : null;

      if (!streetBoard) continue;
      const { madeScore, hasDraw } = scoreComboOnStreetBoard(c1, c2, streetBoard);
      latestScore = madeScore;

      const isAgg =
        act.action === 'BET' || act.action === 'RAISE' || act.action === 'ALL_IN';

      if (isAgg) {
        const bluffFactor = Math.min(0.65, 0.12 + Math.max(0, af - 1.2) * 0.12);
        if (act.wasRaise || act.betToPotRatio >= 0.65) {
          // Polarized big bet / raise
          if (madeScore >= 0.72) weight *= 2.1;
          else if (madeScore >= 0.56) weight *= 1.1;
          else if (hasDraw && act.street !== 'RIVER') weight *= 1.5;
          else weight *= bluffFactor;
        } else {
          // Small / medium bet
          if (madeScore >= 0.55) weight *= 1.7;
          else if (hasDraw && act.street !== 'RIVER') weight *= 1.3;
          else weight *= 0.4 + bluffFactor * 0.5;
        }
      } else if (act.action === 'CALL') {
        // Calling caps nuts slightly, strengthens medium pairs + draws
        if (madeScore >= 0.84) weight *= 0.65;
        else if (madeScore >= 0.4) weight *= 1.6;
        else if (hasDraw && act.street !== 'RIVER') weight *= 1.5;
        else weight *= isCallingStation ? 0.65 : 0.16;
      } else if (act.action === 'CHECK') {
        if (madeScore >= 0.78) weight *= isManiac ? 0.25 : 0.4;
        else if (madeScore >= 0.36) weight *= 1.15;
        else weight *= 1.0;
      }
    }

    rawWeighted.push({ c1, c2, weight, madeScore: latestScore });
    totalWeight += weight;
    sumMade += weight * latestScore;
  }

  const combos: WeightedCombo[] = [];
  let running = 0;
  for (const item of rawWeighted) {
    running += item.weight / Math.max(1e-9, totalWeight);
    combos.push({
      c1: item.c1,
      c2: item.c2,
      k1: cardKey(item.c1),
      k2: cardKey(item.c2),
      cumWeight: running,
    });
  }
  if (combos.length > 0) {
    combos[combos.length - 1].cumWeight = 1;
  }

  return {
    combos,
    avgMadeScore: totalWeight > 0 ? sumMade / totalWeight : 0.5,
  };
}

function sampleFromCdf(combos: WeightedCombo[], r: number): WeightedCombo {
  let lo = 0;
  let hi = combos.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (combos[mid].cumWeight < r) {
      lo = mid + 1;
    } else {
      hi = mid;
    }
  }
  return combos[lo];
}

/**
 * Cracked-tier weighted-range Monte Carlo equity simulation (600-800 rollouts).
 * Narrowed street-by-street against opponent actions + 169-hand positional ranges + live opponentStats.
 */
export function estimateEquityCracked(
  observation: BotObservation,
  rng: () => number,
  rollouts = 650
): EquityResult {
  const { holeCards, publicState } = observation;
  const community = publicState.communityCards;
  const unseen = getUnseenCards(holeCards, community);
  const stories = buildOpponentStories(observation);

  if (stories.length === 0) {
    return { equity: 1, rollouts: 0, villainRangeCapped: true };
  }

  // Prioritize the most threatening/active opponents in multi-way pots for fast accuracy
  const sortedStories = [...stories].sort((a, b) => {
    const scoreA = a.aggressionCount * 2 + (a.preflopRole === 'THREE_BETTOR' ? 3 : 0);
    const scoreB = b.aggressionCount * 2 + (b.preflopRole === 'THREE_BETTOR' ? 3 : 0);
    return scoreB - scoreA;
  });

  const modeledStories = sortedStories.slice(0, 3);
  const modeledRanges = modeledStories.map((story) =>
    buildWeightedRangeForOpponent(story, unseen, community, rng, modeledStories.length > 1 ? 180 : 250)
  );

  const totalRollouts = Math.max(450, Math.min(800, Math.round(rollouts)));
  const boardNeeded = Math.max(0, 5 - community.length);
  const workDeck = [...unseen];
  let totalEquity = 0;

  for (let r = 0; r < totalRollouts; r++) {
    const usedKeys = new Set<string>();
    const oppHands: [Card, Card][] = [];

    for (let o = 0; o < modeledRanges.length; o++) {
      const range = modeledRanges[o].combos;
      let chosen: WeightedCombo | null = null;
      for (let attempt = 0; attempt < 8; attempt++) {
        const candidate = sampleFromCdf(range, rng());
        if (!usedKeys.has(candidate.k1) && !usedKeys.has(candidate.k2)) {
          chosen = candidate;
          break;
        }
      }
      if (chosen) {
        usedKeys.add(chosen.k1);
        usedKeys.add(chosen.k2);
        oppHands.push([chosen.c1, chosen.c2]);
      } else {
        // Fallback non-colliding cards from unseen pool
        const avail = workDeck.filter((c) => !usedKeys.has(cardKey(c)));
        const idx1 = Math.floor(rng() * avail.length);
        const c1 = avail[idx1];
        const idx2 = Math.floor(rng() * (avail.length - 1));
        const c2 = avail[idx2 >= idx1 ? idx2 + 1 : idx2];
        usedKeys.add(cardKey(c1));
        usedKeys.add(cardKey(c2));
        oppHands.push([c1, c2]);
      }
    }

    const fullBoard: Card[] = [...community];
    if (boardNeeded > 0) {
      const remainingPool = workDeck.filter((c) => !usedKeys.has(cardKey(c)));
      shuffleInPlace(remainingPool, rng, boardNeeded);
      for (let b = 0; b < boardNeeded; b++) {
        fullBoard.push(remainingPool[b]);
      }
    }

    const heroEval = evaluateBestHand([...holeCards, ...fullBoard]);
    let heroBeaten = false;
    let tieCount = 0;

    for (let o = 0; o < oppHands.length; o++) {
      const oppEval = evaluateBestHand([...oppHands[o], ...fullBoard]);
      const cmp = compareEvaluatedHands(heroEval, oppEval);
      if (cmp < 0) {
        heroBeaten = true;
        break;
      } else if (cmp === 0) {
        tieCount += 1;
      }
    }

    if (!heroBeaten) {
      totalEquity += 1 / (1 + tieCount);
    }
  }

  const villainRangeCapped =
    modeledStories.every((s) => s.preflopRole !== 'THREE_BETTOR') &&
    modeledRanges.every((r) => r.avgMadeScore < 0.62);

  return {
    equity: totalEquity / totalRollouts,
    rollouts: totalRollouts,
    villainRangeCapped,
  };
}

/**
 * Helper to determine if hero was the last preflop aggressor (for C-bet logic).
 */
export function wasHeroLastPreflopAggressor(observation: BotObservation): boolean {
  const { publicState, botPlayerId } = observation;
  const preflopLogs = publicState.actionLog.filter(
    (e) => e.handNumber === publicState.handNumber && e.street === 'PREFLOP'
  );
  let lastAggId: string | null = null;
  let maxBet = publicState.bigBlind;
  for (const e of preflopLogs) {
    const isAgg =
      e.action === 'BET' ||
      e.action === 'RAISE' ||
      (e.action === 'ALL_IN' &&
        (e.totalStreetBet !== undefined
          ? e.totalStreetBet > maxBet
          : !/\bcalls?\b/i.test(e.message)));
    if (isAgg) {
      lastAggId = e.playerId;
    }
    if (e.totalStreetBet !== undefined && e.totalStreetBet > maxBet) {
      maxBet = e.totalStreetBet;
    }
  }
  return lastAggId === botPlayerId;
}

/**
 * Finds the primary active aggressor / opponent in the current hand (for Cracked exploit reads).
 */
export function getPrimaryOpponentProfile(
  observation: BotObservation
): OpponentExploitProfile | null {
  const opponents = getRemainingOpponents(observation);
  if (opponents.length === 0) return null;

  const { publicState, opponentStats } = observation;
  const handLogs = publicState.actionLog.filter(
    (e) => e.handNumber === publicState.handNumber
  );

  let lastAggressorId: string | null = null;
  for (let i = handLogs.length - 1; i >= 0; i--) {
    const e = handLogs[i];
    if (
      (e.action === 'BET' || e.action === 'RAISE' || e.action === 'ALL_IN') &&
      opponents.some((o) => o.playerId === e.playerId)
    ) {
      lastAggressorId = e.playerId;
      break;
    }
  }

  const target =
    (lastAggressorId ? opponents.find((o) => o.playerId === lastAggressorId) : undefined) ??
    opponents[0];

  return getOpponentExploitProfile(opponentStats[target.playerId], target.playerId);
}
