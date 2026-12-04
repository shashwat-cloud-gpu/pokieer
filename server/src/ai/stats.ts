import type { ActionLogEntry, OpponentSessionStats } from '@pokieer/shared';

export function createInitialOpponentStats(playerId: string): OpponentSessionStats {
  return {
    playerId,
    handsPlayed: 0,
    vpipHands: 0,
    pfrHands: 0,
    aggressiveActions: 0,
    passiveActions: 0,
    facedCBetCount: 0,
    foldedToCBetCount: 0,
    facedThreeBetCount: 0,
    foldedToThreeBetCount: 0,
  };
}

function cloneStats(stats: OpponentSessionStats): OpponentSessionStats {
  return { ...stats };
}

function isForcedBlindLog(entry: ActionLogEntry): boolean {
  return /posts?\s+(small|big)?\s*blind/i.test(entry.message);
}

function isAggressiveEntry(entry: ActionLogEntry, currentMaxStreetBet: number): boolean {
  if (entry.action === 'BET' || entry.action === 'RAISE') {
    return true;
  }
  if (entry.action === 'ALL_IN') {
    if (entry.totalStreetBet !== undefined) {
      return entry.totalStreetBet > currentMaxStreetBet;
    }
    return !/\bcalls?\b/i.test(entry.message);
  }
  return false;
}

/**
 * Purely derives session opponent statistics from public `ActionLogEntry[]` ONLY.
 * Never mutates input `statsMap` or any nested stat objects.
 */
export function updateOpponentStatsFromActionLog(
  statsMap: Record<string, OpponentSessionStats>,
  actionLog: ActionLogEntry[],
  dealtPlayerIds: string[]
): Record<string, OpponentSessionStats> {
  const nextMap: Record<string, OpponentSessionStats> = {};
  for (const [id, existing] of Object.entries(statsMap)) {
    nextMap[id] = cloneStats(existing);
  }

  const ensureStats = (playerId: string): OpponentSessionStats => {
    if (!nextMap[playerId]) {
      nextMap[playerId] = createInitialOpponentStats(playerId);
    }
    return nextMap[playerId];
  };

  const uniqueDealtIds = new Set(dealtPlayerIds);
  for (const playerId of uniqueDealtIds) {
    const s = ensureStats(playerId);
    s.handsPlayed += 1;
  }

  // Group entries by handNumber preserving chronological order
  const handsOrder: number[] = [];
  const entriesByHand = new Map<number, ActionLogEntry[]>();
  for (const entry of actionLog) {
    if (isForcedBlindLog(entry)) {
      continue;
    }
    if (!entriesByHand.has(entry.handNumber)) {
      entriesByHand.set(entry.handNumber, []);
      handsOrder.push(entry.handNumber);
    }
    entriesByHand.get(entry.handNumber)!.push(entry);
  }

  for (const handNumber of handsOrder) {
    const handEntries = entriesByHand.get(handNumber)!;

    const vpipSeen = new Set<string>();
    const pfrSeen = new Set<string>();
    const preflopContributors = new Set<string>();
    const facedThreeBetSeen = new Set<string>();
    const facedCBetSeen = new Set<string>();

    let currentStreet = handEntries[0]?.street ?? 'PREFLOP';
    let streetMaxBet = 0;

    let preflopRaiseCount = 0;
    let lastPreflopAggressorId: string | null = null;
    let threeBetActive = false;
    let threeBettorId: string | null = null;

    let flopBetOccurred = false;
    let cBetActive = false;
    let cBettorId: string | null = null;

    for (const entry of handEntries) {
      const stats = ensureStats(entry.playerId);

      if (entry.street !== currentStreet) {
        currentStreet = entry.street;
        streetMaxBet = 0;
      }

      const aggressive = isAggressiveEntry(entry, streetMaxBet);

      // Overall aggressive vs passive action counters
      if (aggressive) {
        stats.aggressiveActions += 1;
      } else if (entry.action === 'CALL' || entry.action === 'ALL_IN') {
        stats.passiveActions += 1;
      }

      if (entry.street === 'PREFLOP') {
        // Check facing 3-bet BEFORE updating preflop raise state
        if (
          threeBetActive &&
          preflopRaiseCount === 2 &&
          entry.playerId !== threeBettorId &&
          preflopContributors.has(entry.playerId) &&
          !facedThreeBetSeen.has(entry.playerId)
        ) {
          facedThreeBetSeen.add(entry.playerId);
          stats.facedThreeBetCount += 1;
          if (entry.action === 'FOLD') {
            stats.foldedToThreeBetCount += 1;
          }
        }

        // VPIP: any voluntary money put in pot preflop
        if (
          entry.action === 'CALL' ||
          entry.action === 'BET' ||
          entry.action === 'RAISE' ||
          entry.action === 'ALL_IN'
        ) {
          if (!vpipSeen.has(entry.playerId)) {
            vpipSeen.add(entry.playerId);
            stats.vpipHands += 1;
          }
          preflopContributors.add(entry.playerId);
        }

        // PFR & raise tracking
        if (aggressive) {
          if (!pfrSeen.has(entry.playerId)) {
            pfrSeen.add(entry.playerId);
            stats.pfrHands += 1;
          }
          preflopRaiseCount += 1;
          lastPreflopAggressorId = entry.playerId;

          if (preflopRaiseCount === 2) {
            threeBetActive = true;
            threeBettorId = entry.playerId;
          } else if (preflopRaiseCount >= 3) {
            threeBetActive = false;
          }
        }
      } else if (entry.street === 'FLOP') {
        if (!flopBetOccurred) {
          if (aggressive) {
            flopBetOccurred = true;
            if (lastPreflopAggressorId === entry.playerId) {
              cBetActive = true;
              cBettorId = entry.playerId;
            }
          }
        } else if (cBetActive) {
          if (entry.playerId !== cBettorId && !facedCBetSeen.has(entry.playerId)) {
            facedCBetSeen.add(entry.playerId);
            stats.facedCBetCount += 1;
            if (entry.action === 'FOLD') {
              stats.foldedToCBetCount += 1;
            }
          }
          if (aggressive) {
            // C-bet was raised; subsequent folds face a raise, not the initial c-bet
            cBetActive = false;
          }
        }
      }

      if (entry.totalStreetBet !== undefined && entry.totalStreetBet > streetMaxBet) {
        streetMaxBet = entry.totalStreetBet;
      } else if (entry.amount !== undefined && entry.amount > streetMaxBet && aggressive) {
        streetMaxBet = entry.amount;
      }
    }
  }

  return nextMap;
}

export interface OpponentExploitProfile {
  playerId: string;
  handsPlayed: number;
  confidence: number;
  vpip: number;
  pfr: number;
  af: number;
  foldToCBet: number;
  foldToThreeBet: number;
  isCallingStation: boolean;
  isOverFolder: boolean;
  isNit: boolean;
  isManiac: boolean;
}

/**
 * Computes smoothed exploitative rates from OpponentSessionStats with Bayesian priors
 * so small sample sizes smoothly transition to live leak reads.
 */
export function getOpponentExploitProfile(
  stats: OpponentSessionStats | undefined,
  playerId = ''
): OpponentExploitProfile {
  const hands = stats?.handsPlayed ?? 0;
  // Prior: balanced regular (~26% VPIP, ~18% PFR, ~1.8 AF, ~45% FoldCBet, ~52% Fold3Bet)
  const priorHands = 6;
  const vpip = ((stats?.vpipHands ?? 0) + priorHands * 0.26) / (hands + priorHands);
  const pfr = ((stats?.pfrHands ?? 0) + priorHands * 0.18) / (hands + priorHands);

  const agg = (stats?.aggressiveActions ?? 0) + 3.6;
  const pas = (stats?.passiveActions ?? 0) + 2.0;
  const af = agg / Math.max(1, pas);

  const cbetPrior = 3;
  const facedCBet = stats?.facedCBetCount ?? 0;
  const foldToCBet =
    ((stats?.foldedToCBetCount ?? 0) + cbetPrior * 0.45) / (facedCBet + cbetPrior);

  const threeBetPrior = 3;
  const facedThreeBet = stats?.facedThreeBetCount ?? 0;
  const foldToThreeBet =
    ((stats?.foldedToThreeBetCount ?? 0) + threeBetPrior * 0.52) /
    (facedThreeBet + threeBetPrior);

  const confidence = Math.min(1, hands / 15);

  const rawVpip = hands >= 5 ? (stats?.vpipHands ?? 0) / hands : vpip;
  const rawAf =
    (stats?.aggressiveActions ?? 0) + (stats?.passiveActions ?? 0) >= 6
      ? (stats?.aggressiveActions ?? 0) / Math.max(1, stats?.passiveActions ?? 0)
      : af;

  const isCallingStation =
    (hands >= 6 && rawVpip >= 0.44 && rawAf <= 1.25) ||
    (facedCBet >= 3 && (stats?.foldedToCBetCount ?? 0) / facedCBet <= 0.28);

  const isOverFolder =
    (facedCBet >= 3 && (stats?.foldedToCBetCount ?? 0) / facedCBet >= 0.62) ||
    (facedThreeBet >= 2 && (stats?.foldedToThreeBetCount ?? 0) / facedThreeBet >= 0.68);

  const isNit = hands >= 8 && rawVpip <= 0.19;

  const isManiac =
    (hands >= 6 && rawVpip >= 0.4 && rawAf >= 2.5) ||
    (hands >= 8 && pfr >= 0.3 && rawAf >= 2.2);

  return {
    playerId: stats?.playerId ?? playerId,
    handsPlayed: hands,
    confidence,
    vpip,
    pfr,
    af,
    foldToCBet,
    foldToThreeBet,
    isCallingStation,
    isOverFolder,
    isNit,
    isManiac,
  };
}
