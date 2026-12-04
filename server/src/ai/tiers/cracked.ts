import type { BotObservation, PlayerActionRequest } from '@pokieer/shared';
import {
  computePotFractionBetTo,
  finalizeAction,
  getBettingContext,
  getRemainingOpponents,
} from '../actionHelpers.js';
import { analyzePostflopHand } from '../board.js';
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
import { getOpponentExploitProfile } from '../stats.js';

/**
 * Cracked Bot ("Range-Based + Exploitative + Balanced"):
 * - Reads live observation.opponentStats (VPIP, PFR, AF, Fold-to-C-Bet, Fold-to-3-Bet)
 *   to exploit calling stations, over-folders/nits, and maniacs/high-aggression players
 * - Street-by-street weighted opponent hand range narrowing + 400-rollout MC equity
 * - Minimum Defense Frequency (MDF = pot / (pot + bet)) vs large bets
 * - Polarized river sizing with balanced bluff-to-value ratios based on bet size
 * - Occasional monster check-raises/traps and randomized mixed strategies (rng)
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

  // Aggregate table/blind/primary opponent exploit tendencies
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
    const hi = Math.max(holeCards[0].rank, holeCards[1].rank);
    const lo = Math.min(holeCards[0].rank, holeCards[1].rank);
    const isSuited = holeCards[0].suit === holeCards[1].suit;
    const isWheelSuitedA = isSuited && hi === 14 && lo <= 5;
    const isSuitedConnector = isSuited && hi - lo <= 2 && lo >= 5;

    // Short stack (< 13 BB): exploit-adjusted push/fold
    if (ctx.effectiveStackBB <= 13) {
      const exploitPushShift =
        (avgFoldToThreeBet - 0.5) * 0.14 - (tableAnyStation ? 0.04 : 0);
      const pushThreshold = Math.max(0.42, 0.67 - posScore * 0.17 - exploitPushShift);
      if (strength >= pushThreshold) {
        return {
          action: finalizeAction({ type: 'ALL_IN' }, validActions),
          reasoning: `Cracked: exploitative short-stack jam (pos ${pos ?? 'seat'})`,
        };
      }
      if (validActions.canCheck) {
        return {
          action: finalizeAction({ type: 'CHECK' }, validActions),
          reasoning: 'Cracked: check BB short-stacked',
        };
      }
      if (ctx.potOdds <= 0.27 && strength >= 0.49) {
        return {
          action: finalizeAction({ type: 'CALL' }, validActions),
          reasoning: 'Cracked: pot-odds short-stack call',
        };
      }
      return {
        action: finalizeAction({ type: 'FOLD' }, validActions),
        reasoning: 'Cracked: fold short-stacked',
      };
    }

    // Unopened or limped pot
    if (ctx.isPreflopUnopenedOrLimped) {
      // Exploit: steal wider vs over-folders/nits, tighten pure bluffs vs stations when limps exist
      const stealBonus = tableAnyOverFolder ? 0.04 : 0;
      const limpPenalty = Math.min(0.08, ctx.preflopLimpersCount * 0.03);
      const openThreshold = 0.76 - posScore * 0.28 - stealBonus + limpPenalty;
      const openSizeBB = (isIP ? (tableAnyStation ? 2.9 : 2.4) : 3.0) + ctx.preflopLimpersCount * 0.95;

      if (validActions.canCheck) {
        // BB check option vs limpers: isolate stations hard with value, mix suited blockers
        const isoCutoff = tableAnyStation ? 0.68 : 0.73;
        if (
          validActions.canRaise &&
          (strength >= isoCutoff || (isWheelSuitedA && rng() < 0.3))
        ) {
          return {
            action: finalizeAction(
              { type: 'RAISE', amount: Math.round(ctx.bigBlind * (3.2 + ctx.preflopLimpersCount * 0.8)) },
              validActions
            ),
            reasoning: 'Cracked: exploitative BB iso-raise vs limpers',
          };
        }
        return {
          action: finalizeAction({ type: 'CHECK' }, validActions),
          reasoning: 'Cracked: check BB option',
        };
      }

      if (strength >= openThreshold || (isWheelSuitedA && posScore >= 0.55)) {
        return {
          action: finalizeAction(
            { type: 'RAISE', amount: Math.round(ctx.bigBlind * openSizeBB) },
            validActions
          ),
          reasoning: `Cracked: positional + exploitative open in ${pos ?? 'seat'}`,
        };
      }

      if (
        (pos === 'SB' && ctx.toCall <= ctx.bigBlind * 0.6 && (isSuitedConnector || strength >= 0.45)) ||
        (ctx.preflopLimpersCount >= 1 && isIP && (isSuitedConnector || isPlayableSpeculative(holeCards)) && strength >= 0.48 && ctx.toCall <= ctx.bigBlind)
      ) {
        return {
          action: finalizeAction({ type: 'CALL' }, validActions),
          reasoning: 'Cracked: SB defend / cheap IP over-limp with playable hand',
        };
      }

      return {
        action: finalizeAction({ type: 'FOLD' }, validActions),
        reasoning: `Cracked: disciplined fold in ${pos ?? 'seat'}`,
      };
    }

    // Facing a single open raise
    if (ctx.facingRaiseCount <= 1) {
      const oppIsStation = primaryOpp?.isCallingStation ?? false;
      const oppIsOverFolder = (primaryOpp?.foldToThreeBet ?? 0.5) >= 0.6 || (primaryOpp?.isNit ?? false);
      const oppIsManiac = primaryOpp?.isManiac ?? false;

      // Vs Calling Station: merged linear value 3-bet (don't 3-bet bluff!)
      // Vs Over-Folder: expand polarized 3-bet bluffs with blockers (A2s-A5s, K9s-KJs)
      // Vs Maniac: trap AA/KK occasionally (20%) to induce 4-bet/bluffs, 3-bet value wider!
      const value3BetCutoff = oppIsStation ? 0.77 : oppIsManiac ? 0.79 : 0.84;
      const trapPremium =
        oppIsManiac && strength >= 0.95 && isIP && rng() < 0.22;

      const bluff3BetProb = oppIsStation
        ? 0.05
        : oppIsOverFolder
          ? 0.62
          : 0.34;
      const isBluff3BetHand =
        isWheelSuitedA || (isSuited && hi >= 12 && lo >= 9) || (isSuitedConnector && posScore >= 0.6);

      if (
        !trapPremium &&
        validActions.canRaise &&
        (strength >= value3BetCutoff || (isBluff3BetHand && rng() < bluff3BetProb))
      ) {
        const mult = isIP ? 3.0 : 3.8;
        return {
          action: finalizeAction(
            { type: 'RAISE', amount: Math.round(ctx.currentBet * mult) },
            validActions
          ),
          reasoning: `Cracked: exploitative 3-bet (station=${oppIsStation}, overFolder=${oppIsOverFolder})`,
        };
      }

      // Calling range: defend wider vs maniacs and in BB, tighter vs nits
      const nitPenalty = primaryOpp?.isNit ? 0.07 : 0;
      const maniacDiscount = oppIsManiac ? 0.06 : 0;
      const callCutoff =
        (pos === 'BB' ? 0.43 : isIP ? 0.54 : 0.66) + nitPenalty - maniacDiscount;

      const maxCallBB = pos === 'BB' ? 4.5 : 3.8;
      if (
        ctx.toCall <= ctx.bigBlind * maxCallBB &&
        (strength >= callCutoff ||
          (isSuitedConnector && ctx.effectiveStack >= ctx.toCall * 12) ||
          (pos === 'BB' && isPlayableSpeculative(holeCards) && ctx.potOdds <= 0.34))
      ) {
        return {
          action: finalizeAction({ type: 'CALL' }, validActions),
          reasoning: 'Cracked: range-balanced preflop call',
        };
      }

      return {
        action: finalizeAction({ type: 'FOLD' }, validActions),
        reasoning: 'Cracked: fold vs preflop raise',
      };
    }

    // Facing 3-bet+
    const oppIsManiac = primaryOpp?.isManiac ?? false;
    const oppIsNit = primaryOpp?.isNit ?? false;
    const fourBetCutoff = oppIsManiac ? 0.87 : oppIsNit ? 0.96 : 0.91;
    const fourBetBluffHand = isWheelSuitedA && posScore >= 0.55;

    if (
      validActions.canRaise &&
      ctx.facingRaiseCount <= 2 &&
      (strength >= fourBetCutoff || (!oppIsNit && fourBetBluffHand && rng() < 0.25))
    ) {
      return {
        action: finalizeAction(
          { type: 'RAISE', amount: Math.round(ctx.currentBet * 2.3) },
          validActions
        ),
        reasoning: 'Cracked: balanced/exploitative 4-bet',
      };
    }

    const call3BetCutoff = oppIsManiac ? 0.68 : oppIsNit ? 0.86 : isIP ? 0.74 : 0.8;
    if (strength >= call3BetCutoff && ctx.potOdds <= (oppIsManiac ? 0.42 : 0.35)) {
      return {
        action: finalizeAction({ type: 'CALL' }, validActions),
        reasoning: 'Cracked: defend vs 3-bet adjusted for villain tendencies',
      };
    }

    return {
      action: finalizeAction({ type: 'FOLD' }, validActions),
      reasoning: 'Cracked: fold vs 3-bet+',
    };
  }

  // POSTFLOP: Weighted street-by-street range MC equity (400 rollouts) + Exploits + MDF + Polarized River
  const analysis = analyzePostflopHand(holeCards, publicState.communityCards);
  const mc = estimateEquityCracked(observation, rng, 400);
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
    // Occasional monster check-raise trap OOP vs aggressive players on Flop/Turn
    if (
      publicState.street !== 'RIVER' &&
      !isIP &&
      analysis.madeTier === 'MONSTER' &&
      (oppAF >= 1.75 || !isAggressor) &&
      !analysis.texture.flushPossible &&
      rng() < 0.28
    ) {
      return {
        action: finalizeAction({ type: 'CHECK' }, validActions),
        reasoning: 'Cracked: slow-play monster to check-raise aggressive opponent',
      };
    }

    // RIVER POLARIZED STRATEGY & EXPLOIT VALUE SIZING
    if (publicState.street === 'RIVER') {
      // Very strong / Nutted hand -> Polarized large bet (or massive vs calling station!)
      if (mc.equity >= 0.8 || analysis.madeTier === 'MONSTER') {
        const polarizedFraction = anyStationInHand
          ? 1.05
          : mc.equity >= 0.88 && rng() < 0.55
            ? 1.15
            : 0.82;
        return {
          action: finalizeAction(
            { type: 'BET', amount: computePotFractionBetTo(observation, polarizedFraction) },
            validActions
          ),
          reasoning: `Cracked: polarized river value bet ${(polarizedFraction * 100).toFixed(0)}% pot (equity ${(mc.equity * 100).toFixed(0)}%)`,
        };
      }

      // Thin value bet (much thinner vs calling stations!)
      const thinValueThreshold = anyStationInHand ? 0.5 : 0.59;
      if (mc.equity >= thinValueThreshold && (analysis.hasAnyHeroPair || mc.equity >= 0.62)) {
        const thinFraction = anyStationInHand ? 0.68 : 0.44;
        return {
          action: finalizeAction(
            { type: 'BET', amount: computePotFractionBetTo(observation, thinFraction) },
            validActions
          ),
          reasoning: `Cracked: ${anyStationInHand ? 'exploitative thin value vs station' : 'merged thin river value'} (equity ${(mc.equity * 100).toFixed(0)}%)`,
        };
      }

      // Balanced Polarized River Bluff based on bet size alpha = bet/pot:
      // Optimal bluff share among bets = alpha / (1 + 2 * alpha)
      if (mc.equity < 0.28 && analysis.madeTier === 'AIR') {
        const bluffSize = 0.85;
        const gtoBluffShare = bluffSize / (1 + 2 * bluffSize); // ~0.315
        // Scale bluff frequency by blockers, capped villain range, and villain fold tendencies
        let bluffProb = gtoBluffShare * 0.72;
        if (analysis.blockerScore >= 0.45) bluffProb += 0.14;
        if (mc.villainRangeCapped) bluffProb += 0.1;
        if (oppIsOverFolder) bluffProb += 0.18;
        if (anyStationInHand) bluffProb = 0.04; // Don't bluff calling stations!
        if (oppCount > 1) bluffProb *= 0.45;

        if (rng() < Math.min(0.65, Math.max(0.03, bluffProb))) {
          return {
            action: finalizeAction(
              { type: 'BET', amount: computePotFractionBetTo(observation, bluffSize) },
              validActions
            ),
            reasoning: `Cracked: balanced/blocker polarized river bluff (size ${(bluffSize * 100).toFixed(0)}% pot)`,
          };
        }
      }

      return {
        action: finalizeAction({ type: 'CHECK' }, validActions),
        reasoning: `Cracked: river showdown check (MC equity ${(mc.equity * 100).toFixed(0)}%)`,
      };
    }

    // FLOP / TURN WHEN CHECKED TO
    // High equity value bet
    if (mc.equity >= 0.73) {
      const frac = analysis.texture.isDry ? 0.5 : 0.78;
      return {
        action: finalizeAction(
          { type: 'BET', amount: computePotFractionBetTo(observation, frac) },
          validActions
        ),
        reasoning: `Cracked: value bet (MC equity ${(mc.equity * 100).toFixed(0)}%)`,
      };
    }

    // Medium-strong value bet (thinner vs calling stations)
    const valueCutoff = anyStationInHand ? 0.54 : 0.6;
    if (mc.equity >= valueCutoff && analysis.hasTopPairOrBetter) {
      const frac = anyStationInHand ? 0.72 : analysis.texture.isDry ? 0.42 : 0.65;
      return {
        action: finalizeAction(
          { type: 'BET', amount: computePotFractionBetTo(observation, frac) },
          validActions
        ),
        reasoning: `Cracked: value/protection bet (equity ${(mc.equity * 100).toFixed(0)}%)`,
      };
    }

    // Exploitative & texture-aware C-Bet on Flop
    if (publicState.street === 'FLOP' && isAggressor) {
      let cbetFreq = analysis.texture.isDry ? 0.76 : 0.48;
      if (oppIsOverFolder && !anyStationInHand) cbetFreq = Math.min(0.92, cbetFreq + 0.16);
      if (anyStationInHand) cbetFreq = analysis.hasAnyHeroPair || analysis.hasFlushDraw || analysis.hasOESD ? 0.85 : 0.22;
      if (oppCount > 1) cbetFreq *= 0.6;

      const cbetSize = anyStationInHand && analysis.hasTopPairOrBetter
        ? 0.72
        : analysis.texture.isDry
          ? 0.35
          : 0.66;

      if (analysis.hasFlushDraw || analysis.hasOESD || rng() < cbetFreq) {
        return {
          action: finalizeAction(
            { type: 'BET', amount: computePotFractionBetTo(observation, cbetSize) },
            validActions
          ),
          reasoning: 'Cracked: exploitative/texture-aware c-bet',
        };
      }
    }

    // Turn semi-bluffs & capped-range attack vs over-folders
    if (publicState.street === 'TURN') {
      if (
        (analysis.hasFlushDraw || analysis.hasOESD) &&
        (isIP || oppCount === 1) &&
        rng() < (anyStationInHand ? 0.3 : 0.58)
      ) {
        return {
          action: finalizeAction(
            { type: 'BET', amount: computePotFractionBetTo(observation, 0.7) },
            validActions
          ),
          reasoning: 'Cracked: turn semi-bluff barrel',
        };
      }

      if (
        oppCount === 1 &&
        mc.villainRangeCapped &&
        !anyStationInHand &&
        rng() < (oppIsOverFolder ? 0.45 : 0.24)
      ) {
        return {
          action: finalizeAction(
            { type: 'BET', amount: computePotFractionBetTo(observation, 0.72) },
            validActions
          ),
          reasoning: 'Cracked: attack capped villain range on turn',
        };
      }
    }

    return {
      action: finalizeAction({ type: 'CHECK' }, validActions),
      reasoning: `Cracked: check (MC equity ${(mc.equity * 100).toFixed(0)}%)`,
    };
  }

  // 2. FACING A BET POSTFLOP (MDF + Exploitative + Balanced Check-Raise)
  // Monster check-raise / raise mix
  if ((mc.equity >= 0.78 || analysis.madeTier === 'MONSTER') && validActions.canRaise && ctx.facingRaiseCount <= 1) {
    const raiseProb = oppIsStationHU ? 0.85 : oppIsManiac ? 0.55 : 0.7;
    if (rng() < raiseProb) {
      return {
        action: finalizeAction(
          { type: 'RAISE', amount: computePotFractionBetTo(observation, 0.8) },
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

  // Balanced semi-bluff raise on Flop/Turn
  if (
    publicState.street !== 'RIVER' &&
    ctx.facingRaiseCount <= 1 &&
    validActions.canRaise &&
    (analysis.hasNutFlushDraw ||
      (analysis.hasFlushDraw && analysis.hasOESD) ||
      (analysis.hasOESD && analysis.overcardsCount >= 1)) &&
    rng() < (oppIsOverFolder ? 0.48 : oppIsStationHU ? 0.16 : 0.34)
  ) {
    return {
      action: finalizeAction(
        { type: 'RAISE', amount: computePotFractionBetTo(observation, 0.78) },
        validActions
      ),
      reasoning: 'Cracked: balanced semi-bluff raise',
    };
  }

  // Implied odds adjustment on Flop/Turn
  let impliedBonus = 0;
  if (
    publicState.street !== 'RIVER' &&
    (analysis.hasFlushDraw || analysis.hasOESD || analysis.hasGutshot)
  ) {
    const drawQuality = analysis.hasNutFlushDraw || analysis.hasOESD ? 0.7 : 0.35;
    const texturePenalty =
      analysis.texture.isPaired || analysis.texture.fourFlushOnBoard ? 0.45 : 1.0;
    impliedBonus =
      Math.min(ctx.effectiveStack * 0.5, ctx.pot * 0.85) * drawQuality * texturePenalty;
  }
  const effectiveRequiredEquity =
    ctx.toCall > 0 ? ctx.toCall / Math.max(1, ctx.pot + impliedBonus + ctx.toCall) : 0;

  // Exploitative adjustment vs Nit/Tight vs Maniac
  const villainAdjust = primaryOpp?.isNit
    ? 0.06 // Nits rarely bluff big -> require higher equity
    : oppIsTight && publicState.street === 'RIVER'
      ? 0.04
      : oppIsManiac
        ? -0.05 // Maniacs over-bluff -> call lighter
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
      reasoning: `Cracked: +EV range call (MC ${(mc.equity * 100).toFixed(0)}% >= req ${((effectiveRequiredEquity + villainAdjust) * 100).toFixed(0)}%)`,
    };
  }

  // Minimum Defense Frequency (MDF = pot / (pot + bet)) bluff-catching defense vs large bets!
  // Prevents aggressive opponents from profitably over-bluffing us on Turn/River.
  if (
    ctx.toCall >= ctx.pot * 0.45 &&
    !primaryOpp?.isNit &&
    !(oppIsTight && publicState.street === 'RIVER') &&
    ctx.facingRaiseCount <= 1 &&
    (analysis.hasAnyHeroPair || analysis.blockerScore >= 0.4)
  ) {
    const gapBelowReq = effectiveRequiredEquity - mc.equity;
    if (gapBelowReq <= 0.08) {
      const mdfDefenseChance = Math.max(
        0.15,
        Math.min(0.75, ctx.mdf * (oppIsManiac ? 1.15 : 0.85) - gapBelowReq * 2.5)
      );
      if (rng() < mdfDefenseChance) {
        return {
          action: finalizeAction({ type: 'CALL' }, validActions),
          reasoning: `Cracked: MDF bluff-catch (MDF ${(ctx.mdf * 100).toFixed(0)}%, MC ${(mc.equity * 100).toFixed(0)}%)`,
        };
      }
    }
  }

  return {
    action: finalizeAction({ type: 'FOLD' }, validActions),
    reasoning: `Cracked: fold (MC ${(mc.equity * 100).toFixed(0)}% < req ${((effectiveRequiredEquity + villainAdjust) * 100).toFixed(0)}%)`,
  };
}
