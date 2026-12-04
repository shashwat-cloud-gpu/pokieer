import type { Card, EvaluatedHand, Suit } from '@pokieer/shared';
import { evaluateBestHand } from '@pokieer/shared/evaluator';

export type BoardClass =
  | 'DRY_HIGH'
  | 'DRY_LOW'
  | 'PAIRED'
  | 'TWO_TONE_CONNECTED'
  | 'MONOTONE'
  | 'FOUR_STRAIGHT_OR_FLUSH';

export interface BoardTexture {
  isPaired: boolean;
  hasTripsOnBoard: boolean;
  flushPossible: boolean;
  fourFlushOnBoard: boolean;
  twoTone: boolean;
  rainbow: boolean;
  straightPossible: boolean;
  fourStraightOnBoard: boolean;
  highCardRank: number;
  wetnessScore: number;
  isDry: boolean;
  dominantSuit: Suit | null;
  boardClass: BoardClass;
}

export type MadeTier = 'MONSTER' | 'STRONG' | 'MEDIUM' | 'WEAK_MADE' | 'AIR';

export type PairLabel =
  | 'NONE'
  | 'BOARD_ONLY'
  | 'UNDERPAIR'
  | 'BOTTOM_PAIR'
  | 'SECOND_PAIR'
  | 'TOP_PAIR'
  | 'OVERPAIR'
  | 'TWO_PAIR'
  | 'TRIPS_OR_SET'
  | 'STRAIGHT'
  | 'FLUSH'
  | 'FULL_HOUSE_PLUS';

export interface PostflopHandAnalysis {
  evaluated: EvaluatedHand;
  texture: BoardTexture;
  madeTier: MadeTier;
  pairLabel: PairLabel;
  hasTopPairOrBetter: boolean;
  hasTopPairGoodKicker: boolean;
  hasAnyHeroPair: boolean;
  hasFlushDraw: boolean;
  hasNutFlushDraw: boolean;
  hasBackdoorFlushDraw: boolean;
  hasOESD: boolean;
  hasGutshot: boolean;
  overcardsCount: number;
  totalOuts: number;
  rawDrawEquity: number;
  blockerScore: number;
  blocksNutFlush: boolean;
  blocksStraight: boolean;
  unblocksMissedDraws: boolean;
  playsBoardOnly: boolean;
}

function getStraightWindowStats(ranks: number[]): {
  hasStraight: boolean;
  maxPresentInWindow: number;
} {
  const rankSet = new Set<number>(ranks);
  if (rankSet.has(14)) rankSet.add(1); // Wheel support

  let maxPresent = 0;
  let hasStraight = false;
  for (let start = 1; start <= 10; start++) {
    let count = 0;
    for (let r = start; r < start + 5; r++) {
      if (rankSet.has(r)) count += 1;
    }
    if (count > maxPresent) maxPresent = count;
    if (count === 5) hasStraight = true;
  }
  return { hasStraight, maxPresentInWindow: maxPresent };
}

export function analyzeBoardTexture(communityCards: Card[]): BoardTexture {
  if (communityCards.length === 0) {
    return {
      isPaired: false,
      hasTripsOnBoard: false,
      flushPossible: false,
      fourFlushOnBoard: false,
      twoTone: false,
      rainbow: true,
      straightPossible: false,
      fourStraightOnBoard: false,
      highCardRank: 0,
      wetnessScore: 0,
      isDry: true,
      dominantSuit: null,
      boardClass: 'DRY_LOW',
    };
  }

  const rankCounts = new Map<number, number>();
  const suitCounts = new Map<Suit, number>();
  let highCardRank = 0;

  for (const card of communityCards) {
    rankCounts.set(card.rank, (rankCounts.get(card.rank) ?? 0) + 1);
    suitCounts.set(card.suit, (suitCounts.get(card.suit) ?? 0) + 1);
    if (card.rank > highCardRank) highCardRank = card.rank;
  }

  let maxRankCount = 0;
  for (const count of rankCounts.values()) {
    if (count > maxRankCount) maxRankCount = count;
  }

  let maxSuitCount = 0;
  let dominantSuit: Suit | null = null;
  for (const [suit, count] of suitCounts.entries()) {
    if (count > maxSuitCount) {
      maxSuitCount = count;
      dominantSuit = suit;
    }
  }

  const isPaired = maxRankCount >= 2;
  const hasTripsOnBoard = maxRankCount >= 3;
  const flushPossible = maxSuitCount >= 3;
  const fourFlushOnBoard = maxSuitCount >= 4;
  const twoTone = maxSuitCount === 2 && !flushPossible;
  const rainbow = maxSuitCount <= 1;

  const uniqueRanks = [...rankCounts.keys()];
  const straightWindow = getStraightWindowStats(uniqueRanks);
  const straightPossible = straightWindow.maxPresentInWindow >= 3;
  const fourStraightOnBoard = straightWindow.maxPresentInWindow >= 4;

  // Compute connectedness pairs within gap <= 3
  let closePairs = 0;
  for (let i = 0; i < uniqueRanks.length; i++) {
    for (let j = i + 1; j < uniqueRanks.length; j++) {
      const diff = Math.abs(uniqueRanks[i] - uniqueRanks[j]);
      if (diff <= 3 || (uniqueRanks[i] === 14 && uniqueRanks[j] <= 5) || (uniqueRanks[j] === 14 && uniqueRanks[i] <= 5)) {
        closePairs += 1;
      }
    }
  }

  let wetnessScore = 0;
  if (fourFlushOnBoard) wetnessScore += 0.45;
  else if (flushPossible) wetnessScore += 0.35;
  else if (twoTone) wetnessScore += 0.16;

  if (fourStraightOnBoard) wetnessScore += 0.38;
  else if (straightPossible) wetnessScore += 0.25;
  else if (closePairs >= 2) wetnessScore += 0.14;
  else if (closePairs === 1) wetnessScore += 0.07;

  if (highCardRank >= 10 && highCardRank <= 13 && uniqueRanks.filter((r) => r >= 9).length >= 2) {
    wetnessScore += 0.1;
  }

  // Paired boards are slightly less dynamic for straight draws unless 2-tone + connected
  if (isPaired) wetnessScore -= 0.08;

  wetnessScore = Math.max(0, Math.min(1, wetnessScore));

  let boardClass: BoardClass;
  if (fourFlushOnBoard || fourStraightOnBoard) {
    boardClass = 'FOUR_STRAIGHT_OR_FLUSH';
  } else if (flushPossible) {
    boardClass = 'MONOTONE';
  } else if (isPaired) {
    boardClass = 'PAIRED';
  } else if (wetnessScore >= 0.34 || straightPossible || (twoTone && closePairs >= 1)) {
    boardClass = 'TWO_TONE_CONNECTED';
  } else if (highCardRank >= 11) {
    boardClass = 'DRY_HIGH';
  } else {
    boardClass = 'DRY_LOW';
  }

  return {
    isPaired,
    hasTripsOnBoard,
    flushPossible,
    fourFlushOnBoard,
    twoTone,
    rainbow,
    straightPossible,
    fourStraightOnBoard,
    highCardRank,
    wetnessScore,
    isDry: wetnessScore < 0.34,
    dominantSuit: maxSuitCount >= 2 ? dominantSuit : null,
    boardClass,
  };
}

/**
 * Geometric c-bet / barrel pot fraction calibrated to board texture and street polarity:
 * - Dry high / paired boards: 28%-35% pot
 * - Wet connected / draw-heavy boards: 62%-75% pot
 * - Polarized river value/bluff: 82%-115% pot
 */
export function computeGeometricCBetFraction(
  texture: BoardTexture,
  street: 'FLOP' | 'TURN' | 'RIVER',
  isPolarized = false
): number {
  if (street === 'RIVER' && isPolarized) {
    return texture.boardClass === 'TWO_TONE_CONNECTED' ? 0.92 : 1.05;
  }
  switch (texture.boardClass) {
    case 'DRY_HIGH':
    case 'PAIRED':
      return street === 'FLOP' ? 0.32 : 0.55;
    case 'DRY_LOW':
      return street === 'FLOP' ? 0.42 : 0.6;
    case 'TWO_TONE_CONNECTED':
      return street === 'FLOP' ? 0.68 : 0.74;
    case 'MONOTONE':
      return street === 'FLOP' ? 0.36 : 0.62;
    case 'FOUR_STRAIGHT_OR_FLUSH':
      return 0.52;
  }
}

export function analyzePostflopHand(
  holeCards: [Card, Card],
  communityCards: Card[]
): PostflopHandAnalysis {
  const allCards = [...holeCards, ...communityCards];
  const evaluated = evaluateBestHand(allCards);
  const texture = analyzeBoardTexture(communityCards);

  const boardRankCounts = new Map<number, number>();
  const boardSuitCounts = new Map<Suit, number>();
  for (const c of communityCards) {
    boardRankCounts.set(c.rank, (boardRankCounts.get(c.rank) ?? 0) + 1);
    boardSuitCounts.set(c.suit, (boardSuitCounts.get(c.suit) ?? 0) + 1);
  }

  const uniqueBoardRanksDesc = [...boardRankCounts.keys()].sort((a, b) => b - a);
  const maxBoardRank = uniqueBoardRanksDesc[0] ?? 0;
  const secondBoardRank = uniqueBoardRanksDesc[1] ?? 0;
  const boardPairsCount = [...boardRankCounts.values()].filter((v) => v >= 2).length;

  const [h1, h2] = holeCards;
  const isPocketPair = h1.rank === h2.rank;
  const holeMatches = [
    boardRankCounts.has(h1.rank),
    boardRankCounts.has(h2.rank),
  ];

  let playsBoardOnly = false;
  if (communityCards.length === 5) {
    const boardOnly = evaluateBestHand(communityCards);
    if (boardOnly.score === evaluated.score) {
      playsBoardOnly = true;
    }
  }

  let madeTier: MadeTier = 'AIR';
  let pairLabel: PairLabel = 'NONE';
  let hasTopPairOrBetter = false;
  let hasTopPairGoodKicker = false;
  let hasAnyHeroPair = false;

  switch (evaluated.category) {
    case 'ROYAL_FLUSH':
    case 'STRAIGHT_FLUSH':
    case 'FOUR_OF_A_KIND':
    case 'FULL_HOUSE': {
      pairLabel = 'FULL_HOUSE_PLUS';
      if (playsBoardOnly) {
        // E.g. Full house on board, hero holds low kicker
        madeTier = Math.max(h1.rank, h2.rank) === 14 ? 'MEDIUM' : 'WEAK_MADE';
      } else {
        madeTier = 'MONSTER';
        hasTopPairOrBetter = true;
        hasTopPairGoodKicker = true;
        hasAnyHeroPair = true;
      }
      break;
    }

    case 'FLUSH': {
      pairLabel = 'FLUSH';
      const flushSuit = evaluated.bestFive[0].suit;
      const heroFlushCards = holeCards
        .filter((c) => c.suit === flushSuit)
        .sort((a, b) => b.rank - a.rank);

      if (heroFlushCards.length === 0 || playsBoardOnly) {
        madeTier = 'WEAK_MADE';
      } else {
        const boardFlushCount = boardSuitCounts.get(flushSuit) ?? 0;
        const topHeroFlushRank = heroFlushCards[0].rank;
        // Check if hero has Nut or 2nd Nut flush
        const boardRanksOfSuit = new Set<number>(
          communityCards.filter((c) => c.suit === flushSuit).map((c) => c.rank)
        );
        let higherCardsMissing = 0;
        for (let r = 14; r > topHeroFlushRank; r--) {
          if (!boardRanksOfSuit.has(r)) higherCardsMissing += 1;
        }
        if (boardFlushCount <= 3) {
          madeTier = higherCardsMissing <= 2 ? 'MONSTER' : 'STRONG';
        } else {
          // 4-flush on board: Q+ flush is strong, smaller flush is medium
          madeTier = higherCardsMissing <= 1 ? 'MONSTER' : topHeroFlushRank >= 11 ? 'STRONG' : 'MEDIUM';
        }
        hasTopPairOrBetter = true;
        hasTopPairGoodKicker = true;
        hasAnyHeroPair = true;
      }
      break;
    }

    case 'STRAIGHT': {
      pairLabel = 'STRAIGHT';
      if (playsBoardOnly) {
        madeTier = 'WEAK_MADE';
      } else {
        madeTier = texture.fourStraightOnBoard && !texture.flushPossible ? 'STRONG' : texture.flushPossible ? 'STRONG' : 'MONSTER';
        hasTopPairOrBetter = true;
        hasTopPairGoodKicker = true;
        hasAnyHeroPair = true;
      }
      break;
    }

    case 'THREE_OF_A_KIND': {
      if (texture.hasTripsOnBoard && !isPocketPair && !holeMatches[0] && !holeMatches[1]) {
        // Board has trips, hero didn't connect
        pairLabel = 'BOARD_ONLY';
        madeTier = Math.max(h1.rank, h2.rank) === 14 ? 'WEAK_MADE' : 'AIR';
      } else if (isPocketPair && boardRankCounts.has(h1.rank)) {
        // Pocket pair hit a set!
        pairLabel = 'TRIPS_OR_SET';
        madeTier = 'MONSTER';
        hasTopPairOrBetter = true;
        hasTopPairGoodKicker = true;
        hasAnyHeroPair = true;
      } else {
        // Hero holds 1 card matching board pair (trips)
        pairLabel = 'TRIPS_OR_SET';
        const kicker = holeMatches[0] ? h2.rank : h1.rank;
        madeTier = kicker >= 12 ? 'MONSTER' : 'STRONG';
        hasTopPairOrBetter = true;
        hasTopPairGoodKicker = kicker >= 10;
        hasAnyHeroPair = true;
      }
      break;
    }

    case 'TWO_PAIR': {
      if (!texture.isPaired) {
        // Hero matched BOTH hole cards with board
        pairLabel = 'TWO_PAIR';
        madeTier = texture.fourFlushOnBoard || texture.fourStraightOnBoard ? 'STRONG' : 'MONSTER';
        hasTopPairOrBetter = true;
        hasTopPairGoodKicker = true;
        hasAnyHeroPair = true;
      } else if (boardPairsCount >= 2 && !holeMatches[0] && !holeMatches[1] && !isPocketPair) {
        // Two pair is entirely on the board
        pairLabel = 'BOARD_ONLY';
        madeTier = Math.max(h1.rank, h2.rank) === 14 ? 'WEAK_MADE' : 'AIR';
      } else if (isPocketPair) {
        hasAnyHeroPair = true;
        if (h1.rank > maxBoardRank) {
          pairLabel = 'OVERPAIR';
          madeTier = 'STRONG';
          hasTopPairOrBetter = true;
          hasTopPairGoodKicker = true;
        } else if (h1.rank > secondBoardRank) {
          pairLabel = 'SECOND_PAIR';
          madeTier = 'MEDIUM';
        } else {
          pairLabel = 'UNDERPAIR';
          madeTier = 'WEAK_MADE';
        }
      } else {
        // Board has 1 pair + hero paired one of its hole cards with a non-paired board card
        hasAnyHeroPair = true;
        const matchedRank = holeMatches[0] ? h1.rank : h2.rank;
        const kicker = holeMatches[0] ? h2.rank : h1.rank;
        const unpairedBoardRanks = uniqueBoardRanksDesc.filter(
          (r) => (boardRankCounts.get(r) ?? 0) === 1
        );
        const topUnpaired = unpairedBoardRanks[0] ?? maxBoardRank;
        if (matchedRank >= topUnpaired) {
          pairLabel = 'TOP_PAIR';
          hasTopPairOrBetter = true;
          hasTopPairGoodKicker = kicker >= 10;
          madeTier = kicker >= 10 ? 'STRONG' : 'MEDIUM';
        } else {
          pairLabel = 'SECOND_PAIR';
          madeTier = 'MEDIUM';
        }
      }
      break;
    }

    case 'ONE_PAIR': {
      if (texture.isPaired && !isPocketPair && !holeMatches[0] && !holeMatches[1]) {
        pairLabel = 'BOARD_ONLY';
        const hi = Math.max(h1.rank, h2.rank);
        madeTier = hi === 14 && Math.min(h1.rank, h2.rank) >= 10 ? 'WEAK_MADE' : 'AIR';
      } else if (isPocketPair) {
        hasAnyHeroPair = true;
        if (h1.rank > maxBoardRank) {
          pairLabel = 'OVERPAIR';
          madeTier = 'STRONG';
          hasTopPairOrBetter = true;
          hasTopPairGoodKicker = true;
        } else if (h1.rank > secondBoardRank) {
          pairLabel = 'SECOND_PAIR';
          madeTier = 'MEDIUM';
        } else {
          pairLabel = 'UNDERPAIR';
          madeTier = 'WEAK_MADE';
        }
      } else {
        hasAnyHeroPair = true;
        const matchedRank = holeMatches[0] ? h1.rank : h2.rank;
        const kicker = holeMatches[0] ? h2.rank : h1.rank;
        if (matchedRank === maxBoardRank) {
          pairLabel = 'TOP_PAIR';
          hasTopPairOrBetter = true;
          hasTopPairGoodKicker = kicker >= 10;
          madeTier = kicker >= 10 ? 'STRONG' : 'MEDIUM';
        } else if (matchedRank === secondBoardRank) {
          pairLabel = 'SECOND_PAIR';
          madeTier = 'MEDIUM';
        } else {
          pairLabel = 'BOTTOM_PAIR';
          madeTier = 'WEAK_MADE';
        }
      }
      break;
    }

    case 'HIGH_CARD': {
      pairLabel = 'NONE';
      const hi = Math.max(h1.rank, h2.rank);
      const lo = Math.min(h1.rank, h2.rank);
      madeTier = hi === 14 && lo >= 10 && texture.isDry ? 'WEAK_MADE' : 'AIR';
      break;
    }
  }

  // Draw detection (Flop and Turn only)
  let hasFlushDraw = false;
  let hasNutFlushDraw = false;
  let hasBackdoorFlushDraw = false;
  let hasOESD = false;
  let hasGutshot = false;
  let overcardsCount = 0;
  let totalOuts = 0;

  if (communityCards.length < 5) {
    const suitGroups = new Map<Suit, Card[]>();
    for (const c of allCards) {
      if (!suitGroups.has(c.suit)) suitGroups.set(c.suit, []);
      suitGroups.get(c.suit)!.push(c);
    }

    const flushDrawRanks = new Set<string>();
    for (const [suit, cards] of suitGroups.entries()) {
      const heroCountInSuit = holeCards.filter((c) => c.suit === suit).length;
      if (cards.length === 4 && heroCountInSuit >= 1 && evaluated.categoryRank < 6) {
        hasFlushDraw = true;
        // Check if hero has the highest unseen card of this suit
        const usedRanks = new Set(cards.map((c) => c.rank));
        const maxHeroSuitRank = Math.max(
          ...holeCards.filter((c) => c.suit === suit).map((c) => c.rank)
        );
        let highestUnseen = 14;
        while (usedRanks.has(highestUnseen as Card['rank']) && highestUnseen > 2) {
          highestUnseen -= 1;
        }
        if (maxHeroSuitRank > highestUnseen || maxHeroSuitRank === 14) {
          hasNutFlushDraw = true;
        }
        for (let r = 2; r <= 14; r++) {
          if (!usedRanks.has(r as Card['rank'])) {
            flushDrawRanks.add(`${r}-${suit}`);
          }
        }
      } else if (
        communityCards.length === 3 &&
        cards.length === 3 &&
        heroCountInSuit >= 1 &&
        evaluated.categoryRank < 6
      ) {
        hasBackdoorFlushDraw = true;
      }
    }

    // Straight draws (only count windows where hero contributes >= 1 card)
    const straightOutRanks = new Set<number>();
    if (evaluated.categoryRank < 5) {
      const boardSet = new Set<number>(communityCards.map((c) => c.rank));
      if (boardSet.has(14)) boardSet.add(1);

      const allRankSet = new Set<number>(allCards.map((c) => c.rank));
      if (allRankSet.has(14)) allRankSet.add(1);

      for (let start = 1; start <= 10; start++) {
        let present = 0;
        let boardOnlyPresent = 0;
        let missingRank = -1;
        for (let r = start; r < start + 5; r++) {
          if (allRankSet.has(r)) present += 1;
          else missingRank = r === 1 ? 14 : r;
          if (boardSet.has(r)) boardOnlyPresent += 1;
        }
        if (present === 4 && present > boardOnlyPresent && missingRank !== -1) {
          straightOutRanks.add(missingRank);
        }
      }

      if (straightOutRanks.size >= 2) {
        hasOESD = true;
      } else if (straightOutRanks.size === 1) {
        hasGutshot = true;
      }
    }

    // Overcards (when not already top pair+)
    if (!hasTopPairOrBetter) {
      if (h1.rank > maxBoardRank) overcardsCount += 1;
      if (h2.rank > maxBoardRank && h2.rank !== h1.rank) overcardsCount += 1;
      else if (h2.rank > maxBoardRank && isPocketPair) overcardsCount = 2;
    }

    // Estimate non-overlapping outs accurately
    const outKeys = new Set<string>(flushDrawRanks);
    const seenCardKeys = new Set(allCards.map((c) => `${c.rank}-${c.suit}`));
    const suits: Suit[] = ['spades', 'hearts', 'diamonds', 'clubs'];
    for (const rank of straightOutRanks) {
      for (const s of suits) {
        const key = `${rank}-${s}`;
        if (!seenCardKeys.has(key)) {
          outKeys.add(key);
        }
      }
    }
    totalOuts = outKeys.size;
    if (hasBackdoorFlushDraw && !hasFlushDraw) totalOuts += 1.5;
    if (!hasTopPairOrBetter && overcardsCount === 2) totalOuts += 2.5;
    else if (!hasTopPairOrBetter && overcardsCount === 1) totalOuts += 1;
  }

  const cardsToCome = communityCards.length === 3 ? 2 : communityCards.length === 4 ? 1 : 0;
  // Rule of 4 and 2 with diminishing factor for high out counts
  const rawDrawEquity =
    cardsToCome === 2
      ? Math.min(0.56, totalOuts * 0.038 - (totalOuts > 10 ? 0.03 : 0))
      : cardsToCome === 1
        ? Math.min(0.36, totalOuts * 0.0215)
        : 0;

  // Blocker intelligence: nut flush blockers, straight blockers, and unblocking missed draws
  let blockerScore = 0;
  let blocksNutFlush = false;
  let blocksStraight = false;
  const missedDrawSuits = new Set<Suit>();
  for (const [s, cnt] of boardSuitCounts.entries()) {
    if (cnt === 2) missedDrawSuits.add(s);
  }
  let blocksMissedFlush = false;

  for (const c of holeCards) {
    if (texture.dominantSuit && c.suit === texture.dominantSuit) {
      if (c.rank === 14) {
        blockerScore += 0.58;
        blocksNutFlush = true;
      } else if (c.rank === 13) {
        blockerScore += 0.38;
        blocksNutFlush = texture.flushPossible || texture.fourFlushOnBoard;
      } else if (c.rank >= 11) {
        blockerScore += 0.22;
      }
    }
    if (missedDrawSuits.has(c.suit)) {
      blocksMissedFlush = true;
    }
    if (c.rank === maxBoardRank) blockerScore += 0.25;
    else if (c.rank === 14) blockerScore += 0.2;

    if (texture.straightPossible || texture.fourStraightOnBoard) {
      if (uniqueBoardRanksDesc.some((br) => Math.abs(br - c.rank) <= 2)) {
        blocksStraight = true;
        blockerScore += 0.14;
      }
    }
  }
  blockerScore = Math.min(1, blockerScore);
  const unblocksMissedDraws = !blocksMissedFlush && !blocksStraight;

  return {
    evaluated,
    texture,
    madeTier,
    pairLabel,
    hasTopPairOrBetter,
    hasTopPairGoodKicker,
    hasAnyHeroPair,
    hasFlushDraw,
    hasNutFlushDraw,
    hasBackdoorFlushDraw,
    hasOESD,
    hasGutshot,
    overcardsCount,
    totalOuts,
    rawDrawEquity,
    blockerScore,
    blocksNutFlush,
    blocksStraight,
    unblocksMissedDraws,
    playsBoardOnly,
  };
}
