import type { BotObservation, PlayerActionRequest } from '@pokieer/shared';
import {
  computePotFractionBetTo,
  finalizeAction,
  getBettingContext,
  getRemainingOpponents,
} from '../actionHelpers.js';
import { analyzePostflopHand, computeGeometricCBetFraction } from '../board.js';
import {
  getPositionScore,
  getPreflopHandStrength,
  isInPositionPostflop,
  isPlayableSpeculative,
} from '../cards.js';
import {
  estimateEquityCracked,
  getPrimaryOpponentProfile,
  wasHeroLastPreflopAggressor,
} from '../equity.js';
import { evaluatePreflopChart } from '../preflopRanges.js';
import { getOpponentExploitProfile } from '../stats.js';

/**
 * Cracked Bot ("169-Range Charts + Street-Narrowed 650-Rollout MC + Blockers + Multi-Street Exploits"):
 * - Positional 169-hand RFI/3-bet/4-bet/<15BB push-fold charts dynamically bent by opponentStats
 * - 650-rollout weighted-range MC equity narrowed street-by-street
 * - Geometric c-bet sizing by board class (28-35% dry, 65-75% wet, 85-115% polarized river)
 * - Blocker-driven river bluffs (nut flush / straight blockers) & unblocking hero-calls
 * - Turn double-barreling, check-raise semibluffs on combo draws, and vulnerable top-pair protection
 */
export function decideCrackedAction(
  observation: BotObservation,
  rng: () => number
): { action: PlayerActionRequest; reasoning: string } {
  const { holeCards, publicState, validActions, seatPositionMap, botSeatIndex, opponentStats } =
    observation;
  const ctx = getBettingContext(observation);
  const pos = seatPositionMap[botSeatIndex];
  const posScore = getPositionScore(pos);
  const strength = getPreflopHandStrength(holeCards);
  const opponents = getRemainingOpponents(observation);
  const isIP = isInPositionPostflop(
    botSeatIndex,
    publicState.dealerSeatIndex,
    opponents.map((o) => o.seatIndex),
    seatPositionMap
  );

  const primaryOpp = getPrimaryOpponentProfile(observation);
  const oppProfiles = opponents.map((o) =>
    getOpponentExploitProfile(opponentStats[o.playerId], o.playerId)
  );
  const tableAnyOverFolder = oppProfiles.some((p) => p.isOverFolder || p.isNit);
  const tableAnyStation = oppProfiles.some((p) => p.isCallingStation);
  const avgFoldToThreeBet =
    oppProfiles.length > 0
      ? oppProfiles.reduce((sum, p) => sum + p.foldToThreeBet, 0) / oppProfiles.length
      : 0.52;
  const avgFoldToCBet =
    oppProfiles.length > 0
      ? oppProfiles.reduce((sum, p) => sum + p.foldToCBet, 0) / oppProfiles.length
      : 0.45;

  if (publicState.street === 'PREFLOP') {
    const chart = evaluatePreflopChart(holeCards, pos);
    const hi = Math.max(holeCards[0].rank, holeCards[1].rank);
    const lo = Math.min(holeCards[0].rank, holeCards[1].rank);
    const isSuited = holeCards[0].suit === holeCards[1].suit;
    const isSuitedConnector = isSuited && hi - lo <= 2 && lo >= 5;

    // Short stack (< 15 BB): exploit-adjusted 169-chart push/fold
    if (ctx.effectiveStackBB <= 15) {
      const exploitPushShift =
        (avgFoldToThreeBet - 0.5) * 0.14 - (tableAnyStation ? 0.04 : 0);
      const pushThreshold = Math.max(0.42, 0.68 - posScore * 0.17 - exploitPushShift);
      if (chart.shouldPushShortStack || strength >= pushThreshold) {
        return {
          action: finalizeAction({ type: 'ALL_IN' }, validActions),
          reasoning: `Cracked: <15BB push ${chart.handCode} (${chart.posGroup})`,
        };
      }
      if (validActions.canCheck) {
        return {
          action: finalizeAction({ type: 'CHECK' }, validActions),
          reasoning: 'Cracked: check BB short-stacked',
        };
      }
      if (ctx.potOdds <= 0.28 && (chart.shouldCallOpen || strength >= 0.49)) {
        return {
          action: finalizeAction({ type: 'CALL' }, validActions),
          reasoning: `Cracked: pot-odds short-stack call (${chart.handCode})`,
        };
      }
      return {
        action: finalizeAction({ type: 'FOLD' }, validActions),
        reasoning: 'Cracked: fold short-stacked',
      };
    }

    // Unopened or limped pot
    if (ctx.isPreflopUnopenedOrLimped) {
      const openSizeBB =
        (isIP ? (tableAnyStation ? 3.0 : 2.4) : 3.0) + ctx.preflopLimpersCount * 0.95;

      if (validActions.canCheck) {
        const isoTrigger =
          chart.shouldValue3Bet ||
          (tableAnyStation && strength >= 0.67) ||
          (chart.shouldBluff3Bet && rng() < 0.34);
        if (validActions.canRaise && isoTrigger) {
          return {
            action: finalizeAction(
              { type: 'RAISE', amount: Math.round(ctx.bigBlind * (3.2 + ctx.preflopLimpersCount * 0.85)) },
              validActions
            ),
            reasoning: `Cracked: BB iso-raise ${chart.handCode} vs limpers`,
          };
        }
        return {
          action: finalizeAction({ type: 'CHECK' }, validActions),
          reasoning: 'Cracked: check BB option',
        };
      }

      const stealWide = tableAnyOverFolder && posScore >= 0.72 && strength >= 0.48;
      if (
        (ctx.preflopLimpersCount === 0 && (chart.shouldOpenRFI || stealWide)) ||
        (ctx.preflopLimpersCount >= 1 && (chart.shouldCallOpen || chart.shouldValue3Bet))
      ) {
        return {
          action: finalizeAction(
            { type: 'RAISE', amount: Math.round(ctx.bigBlind * openSizeBB) },
            validActions
          ),
          reasoning: `Cracked: positional open ${chart.handCode} (${chart.posGroup})`,
        };
      }

      if (
        (pos === 'SB' && ctx.toCall <= ctx.bigBlind * 0.6 && (isSuitedConnector || strength >= 0.45)) ||
        (ctx.preflopLimpersCount >= 1 && isIP && (isSuitedConnector || isPlayableSpeculative(holeCards)) && strength >= 0.48 && ctx.toCall <= ctx.bigBlind)
      ) {
        return {
          action: finalizeAction({ type: 'CALL' }, validActions),
          reasoning: `Cracked: SB defend / IP over-limp (${chart.handCode})`,
        };
      }

      return {
        action: finalizeAction({ type: 'FOLD' }, validActions),
        reasoning: `Cracked: disciplined fold ${chart.handCode} in ${chart.posGroup}`,
      };
    }

    // Facing a single open raise
    if (ctx.facingRaiseCount <= 1) {
      const oppIsStation = primaryOpp?.isCallingStation ?? false;
      const oppIsOverFolder =
        (primaryOpp?.foldToThreeBet ?? 0.5) >= 0.6 || (primaryOpp?.isNit ?? false);
      const oppIsManiac = primaryOpp?.isManiac ?? false;

      const trapPremium = oppIsManiac && strength >= 0.95 && isIP && rng() < 0.22;
      const bluff3BetProb = oppIsStation ? 0.04 : oppIsOverFolder ? 0.44 : 0.24;
      const linearValueVsStation = oppIsStation && strength >= 0.76;

      if (
        !trapPremium &&
        validActions.canRaise &&
        (chart.shouldValue3Bet ||
          linearValueVsStation ||
          (chart.shouldBluff3Bet && rng() < bluff3BetProb))
      ) {
        const mult = isIP ? 3.0 : 3.8;
        return {
          action: finalizeAction(
            { type: 'RAISE', amount: Math.round(ctx.currentBet * mult) },
            validActions
          ),
          reasoning: `Cracked: exploitative 3-bet ${chart.handCode} (station=${oppIsStation}, overFolder=${oppIsOverFolder})`,
        };
      }

      const maxCallBB = pos === 'BB' ? 4.5 : 3.8;
      const maniacCall = oppIsManiac && strength >= 0.52;
      if (
        ctx.toCall <= ctx.bigBlind * maxCallBB &&
        (chart.shouldCallOpen ||
          maniacCall ||
          (isSuitedConnector && ctx.effectiveStack >= ctx.toCall * 12) ||
          (pos === 'BB' && isPlayableSpeculative(holeCards) && ctx.potOdds <= 0.34))
      ) {
        return {
          action: finalizeAction({ type: 'CALL' }, validActions),
          reasoning: `Cracked: range call ${chart.handCode} in ${chart.posGroup}`,
        };
      }

      return {
        action: finalizeAction({ type: 'FOLD' }, validActions),
        reasoning: `Cracked: fold ${chart.handCode} vs open`,
      };
    }

    // Facing 3-bet+
    const oppIsManiac = primaryOpp?.isManiac ?? false;
    const oppIsNit = primaryOpp?.isNit ?? false;
    if (
      validActions.canRaise &&
      ctx.facingRaiseCount <= 2 &&
      (chart.shouldValue4Bet ||
        (oppIsManiac && strength >= 0.87) ||
        (!oppIsNit && chart.shouldBluff4Bet && rng() < 0.28))
    ) {
      return {
        action: finalizeAction(
          { type: 'RAISE', amount: Math.round(ctx.currentBet * 2.3) },
          validActions
        ),
        reasoning: `Cracked: 4-bet ${chart.handCode}`,
      };
    }

    const call3BetCutoff = oppIsManiac ? 0.68 : oppIsNit ? 0.86 : isIP ? 0.74 : 0.8;
    if (
      (chart.shouldCall3Bet || strength >= call3BetCutoff) &&
      ctx.potOdds <= (oppIsManiac ? 0.42 : 0.36)
    ) {
      return {
        action: finalizeAction({ type: 'CALL' }, validActions),
        reasoning: `Cracked: defend ${chart.handCode} vs 3-bet`,
      };
    }

    return {
      action: finalizeAction({ type: 'FOLD' }, validActions),
      reasoning: `Cracked: fold ${chart.handCode} vs 3-bet+`,
    };
  }

  // POSTFLOP: 650-rollout weighted street-by-street MC equity + Blockers + Multi-Street Aggression
  const analysis = analyzePostflopHand(holeCards, publicState.communityCards);
  const mc = estimateEquityCracked(observation, rng, 650);
  const isAggressor = wasHeroLastPreflopAggressor(observation);
  const oppCount = opponents.length;

  const oppIsStationHU = primaryOpp?.isCallingStation ?? false;
  const anyStationInHand = oppIsStationHU || tableAnyStation;
  const oppIsOverFolder =
    (primaryOpp?.isOverFolder ?? false) ||
    (primaryOpp?.isNit ?? false) ||
    (oppCount === 1 && avgFoldToCBet >= 0.58);
  const oppIsManiac = primaryOpp?.isManiac ?? false;
  const oppIsTight = (primaryOpp?.vpip ?? 0.26) <= 0.25;
  const oppAF = primaryOpp?.af ?? 1.6;

  // 1. CHECKED TO HERO
  if (!ctx.facingBet) {
    // Monster check-raise trap OOP vs aggressive players on dry/non-flush boards
    if (
      publicState.street !== 'RIVER' &&
      !isIP &&
      analysis.madeTier === 'MONSTER' &&
      (oppAF >= 1.7 || !isAggressor) &&
      !analysis.texture.flushPossible &&
      rng() < 0.26
    ) {
      return {
        action: finalizeAction({ type: 'CHECK' }, validActions),
        reasoning: 'Cracked: check-raise trap monster OOP',
      };
    }

    // RIVER POLARIZED STRATEGY & BLOCKER BLUFFING
    if (publicState.street === 'RIVER') {
      if (mc.equity >= 0.79 || analysis.madeTier === 'MONSTER') {
        const polarizedFraction = anyStationInHand
          ? 1.12
          : mc.equity >= 0.88 && rng() < 0.58
            ? 1.18
            : 0.86;
        return {
          action: finalizeAction(
            { type: 'BET', amount: computePotFractionBetTo(observation, polarizedFraction) },
            validActions
          ),
          reasoning: `Cracked: polarized river value ${(polarizedFraction * 100).toFixed(0)}% pot (eq ${(mc.equity * 100).toFixed(0)}%)`,
        };
      }

      const thinValueThreshold = anyStationInHand ? 0.49 : 0.58;
      if (mc.equity >= thinValueThreshold && (analysis.hasAnyHeroPair || mc.equity >= 0.62)) {
        const thinFraction = anyStationInHand ? 0.72 : 0.45;
        return {
          action: finalizeAction(
            { type: 'BET', amount: computePotFractionBetTo(observation, thinFraction) },
            validActions
          ),
          reasoning: `Cracked: ${anyStationInHand ? 'exploitative thin value vs station' : 'merged thin river value'}`,
        };
      }

      // Blocker-driven polarized river bluff (prioritizes nut-flush / straight blockers)
      if (mc.equity < 0.28 && analysis.madeTier === 'AIR') {
        const bluffSize = 0.88;
        const gtoBluffShare = bluffSize / (1 + 2 * bluffSize);
        let bluffProb = gtoBluffShare * 0.62;
        if (analysis.blocksNutFlush) bluffProb += 0.24;
        else if (analysis.blocksStraight || analysis.blockerScore >= 0.4) bluffProb += 0.14;
        if (mc.villainRangeCapped) bluffProb += 0.1;
        if (oppIsOverFolder) bluffProb += 0.18;
        if (anyStationInHand) bluffProb = 0.03; // Never bluff stations!
        if (oppCount > 1) bluffProb *= 0.42;

        if (rng() < Math.min(0.68, Math.max(0.02, bluffProb))) {
          return {
            action: finalizeAction(
              { type: 'BET', amount: computePotFractionBetTo(observation, bluffSize) },
              validActions
            ),
            reasoning: `Cracked: blocker river bluff (nutFlushBlock=${analysis.blocksNutFlush}, size ${Math.round(bluffSize * 100)}%)`,
          };
        }
      }

      return {
        action: finalizeAction({ type: 'CHECK' }, validActions),
        reasoning: `Cracked: river showdown check (MC equity ${(mc.equity * 100).toFixed(0)}%)`,
      };
    }

    // FLOP / TURN WHEN CHECKED TO
    const street: 'FLOP' | 'TURN' = publicState.street === 'TURN' ? 'TURN' : 'FLOP';
    const geoSize = computeGeometricCBetFraction(
      analysis.texture,
      street,
      false
    );

    if (mc.equity >= 0.72) {
      const frac = anyStationInHand ? Math.max(0.75, geoSize) : Math.max(0.5, geoSize);
      return {
        action: finalizeAction(
          { type: 'BET', amount: computePotFractionBetTo(observation, frac) },
          validActions
        ),
        reasoning: `Cracked: value bet (MC equity ${(mc.equity * 100).toFixed(0)}%)`,
      };
    }

    // Protection / Value Bet with Top Pair+ (larger on wet draw-heavy boards)
    const valueCutoff = anyStationInHand ? 0.52 : 0.58;
    if (mc.equity >= valueCutoff && analysis.hasTopPairOrBetter) {
      const frac = anyStationInHand
        ? 0.74
        : !analysis.texture.isDry
          ? Math.max(0.66, geoSize)
          : geoSize;
      return {
        action: finalizeAction(
          { type: 'BET', amount: computePotFractionBetTo(observation, frac) },
          validActions
        ),
        reasoning: `Cracked: protection/value bet on ${analysis.texture.boardClass}`,
      };
    }

    // Geometric Board-Texture Flop C-Bet
    if (publicState.street === 'FLOP' && isAggressor) {
      let cbetFreq = analysis.texture.isDry ? 0.78 : 0.48;
      if (oppIsOverFolder && !anyStationInHand) cbetFreq = Math.min(0.92, cbetFreq + 0.16);
      if (anyStationInHand) {
        cbetFreq =
          analysis.hasAnyHeroPair || analysis.hasFlushDraw || analysis.hasOESD ? 0.88 : 0.2;
      }
      if (oppCount > 1) cbetFreq *= 0.6;

      if (analysis.hasFlushDraw || analysis.hasOESD || rng() < cbetFreq) {
        return {
          action: finalizeAction(
            { type: 'BET', amount: computePotFractionBetTo(observation, geoSize) },
            validActions
          ),
          reasoning: `Cracked: geometric ${analysis.texture.boardClass} c-bet (${Math.round(geoSize * 100)}% pot)`,
        };
      }
    }

    // Turn Double-Barreling (Equity + Fold-Equity + Overcard Scare / Combo Draws)
    if (publicState.street === 'TURN') {
      const hasStrongSemiBluff = analysis.hasFlushDraw || analysis.hasOESD;
      const doubleBarrelCandidate =
        isAggressor &&
        oppCount === 1 &&
        !anyStationInHand &&
        (hasStrongSemiBluff || (analysis.overcardsCount >= 1 && analysis.blockerScore >= 0.25));

      if (
        hasStrongSemiBluff &&
        (isIP || oppCount === 1) &&
        rng() < (anyStationInHand ? 0.34 : 0.64)
      ) {
        return {
          action: finalizeAction(
            { type: 'BET', amount: computePotFractionBetTo(observation, 0.72) },
            validActions
          ),
          reasoning: 'Cracked: turn double-barrel semi-bluff',
        };
      }

      if (
        doubleBarrelCandidate &&
        mc.villainRangeCapped &&
        rng() < (oppIsOverFolder ? 0.55 : 0.32)
      ) {
        return {
          action: finalizeAction(
            { type: 'BET', amount: computePotFractionBetTo(observation, 0.74) },
            validActions
          ),
          reasoning: 'Cracked: turn double-barrel attacking capped villain range',
        };
      }
    }

    return {
      action: finalizeAction({ type: 'CHECK' }, validActions),
      reasoning: `Cracked: check (MC equity ${(mc.equity * 100).toFixed(0)}%)`,
    };
  }

  // 2. FACING A BET POSTFLOP
  if (
    (mc.equity >= 0.77 || analysis.madeTier === 'MONSTER') &&
    validActions.canRaise &&
    ctx.facingRaiseCount <= 1
  ) {
    const raiseProb = oppIsStationHU ? 0.88 : oppIsManiac ? 0.56 : 0.74;
    if (rng() < raiseProb) {
      return {
        action: finalizeAction(
          { type: 'RAISE', amount: computePotFractionBetTo(observation, 0.82) },
          validActions
        ),
        reasoning: `Cracked: value/check-raise with monster (MC equity ${(mc.equity * 100).toFixed(0)}%)`,
      };
    }
    return {
      action: finalizeAction({ type: 'CALL' }, validActions),
      reasoning: 'Cracked: mixed trap call with monster',
    };
  }

  // Check-Raise / IP Raise Semi-Bluff on Combo Draws & Nut Flush Draws
  if (
    publicState.street !== 'RIVER' &&
    ctx.facingRaiseCount <= 1 &&
    validActions.canRaise &&
    (analysis.hasNutFlushDraw ||
      (analysis.hasFlushDraw && analysis.hasOESD) ||
      (analysis.hasOESD && analysis.overcardsCount >= 1)) &&
    rng() < (oppIsOverFolder ? 0.52 : oppIsStationHU ? 0.16 : 0.38)
  ) {
    return {
      action: finalizeAction(
        { type: 'RAISE', amount: computePotFractionBetTo(observation, 0.78) },
        validActions
      ),
      reasoning: `Cracked: ${!isIP ? 'check-raise' : 'IP raise'} combo-draw semi-bluff`,
    };
  }

  let impliedBonus = 0;
  if (
    publicState.street !== 'RIVER' &&
    (analysis.hasFlushDraw || analysis.hasOESD || analysis.hasGutshot)
  ) {
    const drawQuality = analysis.hasNutFlushDraw || analysis.hasOESD ? 0.72 : 0.36;
    const texturePenalty =
      analysis.texture.isPaired || analysis.texture.fourFlushOnBoard ? 0.45 : 1.0;
    impliedBonus =
      Math.min(ctx.effectiveStack * 0.5, ctx.pot * 0.85) * drawQuality * texturePenalty;
  }
  const effectiveRequiredEquity =
    ctx.toCall > 0 ? ctx.toCall / Math.max(1, ctx.pot + impliedBonus + ctx.toCall) : 0;

  const villainAdjust = primaryOpp?.isNit
    ? 0.06
    : oppIsTight && publicState.street === 'RIVER'
      ? 0.04
      : oppIsManiac
        ? -0.05
        : 0;

  if (mc.equity >= effectiveRequiredEquity + villainAdjust) {
    if (
      publicState.street === 'RIVER' &&
      ctx.facingRaiseCount >= 2 &&
      mc.equity < 0.65 &&
      analysis.madeTier !== 'MONSTER' &&
      !oppIsManiac
    ) {
      return {
        action: finalizeAction({ type: 'FOLD' }, validActions),
        reasoning: 'Cracked: fold vs heavy river 3-bet/raise',
      };
    }
    return {
      action: finalizeAction({ type: 'CALL' }, validActions),
      reasoning: `Cracked: +EV call (MC ${(mc.equity * 100).toFixed(0)}% >= req ${((effectiveRequiredEquity + villainAdjust) * 100).toFixed(0)}%)`,
    };
  }

  // MDF + Unblocker Hero-Calling on River when Hero unblocks missed flush/straight draws
  if (
    ctx.toCall >= ctx.pot * 0.45 &&
    !primaryOpp?.isNit &&
    !(oppIsTight && publicState.street === 'RIVER') &&
    ctx.facingRaiseCount <= 1 &&
    (analysis.hasAnyHeroPair || analysis.blockerScore >= 0.4)
  ) {
    const gapBelowReq = effectiveRequiredEquity - mc.equity;
    const unblockerBonus =
      publicState.street === 'RIVER' && analysis.unblocksMissedDraws ? 0.14 : 0;
    if (gapBelowReq <= 0.09) {
      const mdfDefenseChance = Math.max(
        0.15,
        Math.min(
          0.78,
          ctx.mdf * (oppIsManiac ? 1.15 : 0.86) + unblockerBonus - gapBelowReq * 2.4
        )
      );
      if (rng() < mdfDefenseChance) {
        return {
          action: finalizeAction({ type: 'CALL' }, validActions),
          reasoning: `Cracked: MDF/unblocker bluff-catch (unblocksMissed=${analysis.unblocksMissedDraws}, MC ${(mc.equity * 100).toFixed(0)}%)`,
        };
      }
    }
  }

  return {
    action: finalizeAction({ type: 'FOLD' }, validActions),
    reasoning: `Cracked: fold (MC ${(mc.equity * 100).toFixed(0)}% < req ${((effectiveRequiredEquity + villainAdjust) * 100).toFixed(0)}%)`,
  };
}
