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
import { estimateEquityHigh, wasHeroLastPreflopAggressor } from '../equity.js';
import { evaluatePreflopChart } from '../preflopRanges.js';

/**
 * High Bot ("Positional Range Charts + Equity + Texture-Calibrated C-Betting"):
 * - Explicit 169-hand positional RFI, calling, 3-betting, 4-betting & <15BB push/fold charts
 * - 420-rollout Monte Carlo equity simulations on unseen cards ONLY
 * - Board-texture geometric c-bet sizing (dry high ~32%, wet connected ~68%)
 * - Implied odds + balanced semi-bluffs with strong draws
 */
export function decideHighAction(
  observation: BotObservation,
  rng: () => number
): { action: PlayerActionRequest; reasoning: string } {
  const { holeCards, publicState, validActions, seatPositionMap, botSeatIndex } = observation;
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

  if (publicState.street === 'PREFLOP') {
    const chart = evaluatePreflopChart(holeCards, pos);

    // Short stack (< 15 BB) push/fold range chart
    if (ctx.effectiveStackBB <= 15) {
      if (chart.shouldPushShortStack || strength >= 0.72 - posScore * 0.14) {
        return {
          action: finalizeAction({ type: 'ALL_IN' }, validActions),
          reasoning: `High: <15BB push chart ${chart.handCode} in ${chart.posGroup}`,
        };
      }
      if (validActions.canCheck) {
        return {
          action: finalizeAction({ type: 'CHECK' }, validActions),
          reasoning: 'High: free check short-stacked',
        };
      }
      if (ctx.potOdds <= 0.25 && chart.shouldCallOpen) {
        return {
          action: finalizeAction({ type: 'CALL' }, validActions),
          reasoning: `High: pot-odds call short-stacked (${chart.handCode})`,
        };
      }
      return {
        action: finalizeAction({ type: 'FOLD' }, validActions),
        reasoning: 'High: fold short-stacked',
      };
    }

    // Unopened / limped pot
    if (ctx.isPreflopUnopenedOrLimped) {
      const openSizeBB = (isIP ? 2.4 : 3.0) + ctx.preflopLimpersCount * 0.9;

      if (validActions.canCheck) {
        if (
          validActions.canRaise &&
          (chart.shouldValue3Bet || (chart.shouldBluff3Bet && rng() < 0.28))
        ) {
          return {
            action: finalizeAction(
              { type: 'RAISE', amount: Math.round(ctx.bigBlind * (3.0 + ctx.preflopLimpersCount * 0.8)) },
              validActions
            ),
            reasoning: `High: BB iso-raise vs limpers (${chart.handCode})`,
          };
        }
        return {
          action: finalizeAction({ type: 'CHECK' }, validActions),
          reasoning: 'High: check BB option',
        };
      }

      if (
        (ctx.preflopLimpersCount === 0 && chart.shouldOpenRFI) ||
        (ctx.preflopLimpersCount >= 1 && (chart.shouldCallOpen || chart.shouldValue3Bet))
      ) {
        return {
          action: finalizeAction(
            { type: 'RAISE', amount: Math.round(ctx.bigBlind * openSizeBB) },
            validActions
          ),
          reasoning: `High: 169-chart RFI open ${chart.handCode} from ${chart.posGroup}`,
        };
      }

      // SB complete / BTN over-limp with playable speculative material
      if (
        (pos === 'SB' && ctx.toCall <= ctx.bigBlind * 0.6 && isPlayableSpeculative(holeCards) && strength >= 0.44) ||
        (ctx.preflopLimpersCount >= 1 && isIP && isPlayableSpeculative(holeCards) && strength >= 0.48 && ctx.toCall <= ctx.bigBlind)
      ) {
        return {
          action: finalizeAction({ type: 'CALL' }, validActions),
          reasoning: `High: cheap speculative complete/over-limp (${chart.handCode})`,
        };
      }

      return {
        action: finalizeAction({ type: 'FOLD' }, validActions),
        reasoning: `High: chart fold ${chart.handCode} in ${chart.posGroup}`,
      };
    }

    // Facing a single open raise
    if (ctx.facingRaiseCount <= 1) {
      if (
        validActions.canRaise &&
        (chart.shouldValue3Bet || (chart.shouldBluff3Bet && posScore >= 0.5 && rng() < 0.22))
      ) {
        const mult = isIP ? 3.0 : 3.7;
        return {
          action: finalizeAction(
            { type: 'RAISE', amount: Math.round(ctx.currentBet * mult) },
            validActions
          ),
          reasoning: `High: ${chart.shouldValue3Bet ? 'value' : 'polarized'} 3-bet ${chart.handCode} from ${chart.posGroup}`,
        };
      }

      const affordable = ctx.toCall <= ctx.bigBlind * (pos === 'BB' ? 4.2 : 3.5);
      if (
        affordable &&
        (chart.shouldCallOpen ||
          (pos === 'BB' && isPlayableSpeculative(holeCards) && ctx.potOdds <= 0.32))
      ) {
        return {
          action: finalizeAction({ type: 'CALL' }, validActions),
          reasoning: `High: positional call vs open (${chart.handCode} in ${chart.posGroup})`,
        };
      }

      return {
        action: finalizeAction({ type: 'FOLD' }, validActions),
        reasoning: `High: fold ${chart.handCode} vs open in ${chart.posGroup}`,
      };
    }

    // Facing 3-bet+
    if (chart.shouldValue4Bet || (chart.shouldBluff4Bet && posScore >= 0.6 && rng() < 0.28)) {
      if (validActions.canRaise && ctx.facingRaiseCount <= 2) {
        return {
          action: finalizeAction(
            { type: 'RAISE', amount: Math.round(ctx.currentBet * 2.35) },
            validActions
          ),
          reasoning: `High: 4-bet ${chart.handCode}`,
        };
      }
      return {
        action: finalizeAction({ type: 'CALL' }, validActions),
        reasoning: `High: call 4-bet+ (${chart.handCode})`,
      };
    }

    if ((chart.shouldCall3Bet || strength >= (isIP ? 0.78 : 0.84)) && ctx.potOdds <= 0.34) {
      return {
        action: finalizeAction({ type: 'CALL' }, validActions),
        reasoning: `High: defend vs 3-bet (${chart.handCode})`,
      };
    }

    return {
      action: finalizeAction({ type: 'FOLD' }, validActions),
      reasoning: `High: fold ${chart.handCode} vs 3-bet+`,
    };
  }

  // POSTFLOP: 420-rollout Monte Carlo equity + Board Texture Geometric Sizing
  const analysis = analyzePostflopHand(holeCards, publicState.communityCards);
  const mc = estimateEquityHigh(observation, rng, 420);
  const isAggressor = wasHeroLastPreflopAggressor(observation);
  const oppCount = opponents.length;

  let impliedBonus = 0;
  if (
    publicState.street !== 'RIVER' &&
    (analysis.hasFlushDraw || analysis.hasOESD || analysis.hasGutshot)
  ) {
    const drawQuality = analysis.hasNutFlushDraw || analysis.hasOESD ? 0.65 : 0.35;
    const texturePenalty =
      analysis.texture.isPaired || analysis.texture.fourFlushOnBoard ? 0.45 : 1.0;
    impliedBonus =
      Math.min(ctx.effectiveStack * 0.45, ctx.pot * 0.8) * drawQuality * texturePenalty;
  }
  const effectiveRequiredEquity =
    ctx.toCall > 0 ? ctx.toCall / Math.max(1, ctx.pot + impliedBonus + ctx.toCall) : 0;

  // CHECKED TO HERO
  if (!ctx.facingBet) {
    const street: 'FLOP' | 'TURN' | 'RIVER' =
      publicState.street === 'TURN'
        ? 'TURN'
        : publicState.street === 'RIVER'
          ? 'RIVER'
          : 'FLOP';
    const geoSize = computeGeometricCBetFraction(
      analysis.texture,
      street,
      street === 'RIVER' && (mc.equity >= 0.82 || analysis.madeTier === 'MONSTER')
    );

    if (mc.equity >= 0.72) {
      return {
        action: finalizeAction(
          { type: 'BET', amount: computePotFractionBetTo(observation, Math.max(0.5, geoSize)) },
          validActions
        ),
        reasoning: `High: value bet (MC equity ${(mc.equity * 100).toFixed(0)}%)`,
      };
    }

    if (mc.equity >= 0.57 && analysis.hasTopPairOrBetter) {
      return {
        action: finalizeAction(
          { type: 'BET', amount: computePotFractionBetTo(observation, geoSize) },
          validActions
        ),
        reasoning: `High: protection/value bet on ${analysis.texture.boardClass}`,
      };
    }

    if (publicState.street === 'FLOP' && isAggressor) {
      const cbetFreq = analysis.texture.isDry
        ? oppCount === 1
          ? 0.72
          : 0.34
        : oppCount === 1
          ? 0.46
          : 0.22;

      if (
        analysis.hasFlushDraw ||
        analysis.hasOESD ||
        (analysis.overcardsCount === 2 && oppCount === 1) ||
        rng() < cbetFreq
      ) {
        return {
          action: finalizeAction(
            { type: 'BET', amount: computePotFractionBetTo(observation, geoSize) },
            validActions
          ),
          reasoning: `High: geometric ${analysis.texture.boardClass} c-bet (${Math.round(geoSize * 100)}% pot)`,
        };
      }
    }

    if (
      publicState.street !== 'RIVER' &&
      (analysis.hasFlushDraw || analysis.hasOESD) &&
      (isIP || oppCount === 1) &&
      rng() < 0.52
    ) {
      return {
        action: finalizeAction(
          { type: 'BET', amount: computePotFractionBetTo(observation, 0.66) },
          validActions
        ),
        reasoning: 'High: semi-bluff with strong draw',
      };
    }

    if (
      publicState.street === 'RIVER' &&
      oppCount === 1 &&
      mc.equity < 0.26 &&
      (analysis.blocksNutFlush || analysis.blockerScore >= 0.35) &&
      rng() < 0.22
    ) {
      return {
        action: finalizeAction(
          { type: 'BET', amount: computePotFractionBetTo(observation, 0.75) },
          validActions
        ),
        reasoning: 'High: blocker-assisted river bluff',
      };
    }

    return {
      action: finalizeAction({ type: 'CHECK' }, validActions),
      reasoning: `High: check (MC equity ${(mc.equity * 100).toFixed(0)}%)`,
    };
  }

  // FACING A BET POSTFLOP
  if (mc.equity >= 0.8 && validActions.canRaise && ctx.facingRaiseCount <= 1) {
    if (publicState.street !== 'RIVER' || mc.equity >= 0.86 || rng() < 0.55) {
      return {
        action: finalizeAction(
          { type: 'RAISE', amount: computePotFractionBetTo(observation, 0.75) },
          validActions
        ),
        reasoning: `High: value raise (MC equity ${(mc.equity * 100).toFixed(0)}%)`,
      };
    }
  }

  if (
    publicState.street !== 'RIVER' &&
    ctx.facingRaiseCount <= 1 &&
    validActions.canRaise &&
    (analysis.hasNutFlushDraw ||
      (analysis.hasFlushDraw && analysis.hasOESD) ||
      (analysis.hasOESD && analysis.overcardsCount >= 1)) &&
    rng() < 0.38
  ) {
    return {
      action: finalizeAction(
        { type: 'RAISE', amount: computePotFractionBetTo(observation, 0.75) },
        validActions
      ),
      reasoning: 'High: semi-bluff raise with strong equity draw',
    };
  }

  const safetyMargin = publicState.street === 'RIVER' ? 0.01 : -0.018;
  if (mc.equity >= effectiveRequiredEquity + safetyMargin) {
    if (
      publicState.street === 'RIVER' &&
      ctx.facingRaiseCount >= 2 &&
      mc.equity < 0.64 &&
      analysis.madeTier !== 'MONSTER'
    ) {
      return {
        action: finalizeAction({ type: 'FOLD' }, validActions),
        reasoning: 'High: fold vs heavy river raise',
      };
    }
    return {
      action: finalizeAction({ type: 'CALL' }, validActions),
      reasoning: `High: +EV call (MC ${(mc.equity * 100).toFixed(0)}% >= req ${(effectiveRequiredEquity * 100).toFixed(0)}%)`,
    };
  }

  return {
    action: finalizeAction({ type: 'FOLD' }, validActions),
    reasoning: `High: fold (MC ${(mc.equity * 100).toFixed(0)}% < req ${(effectiveRequiredEquity * 100).toFixed(0)}%)`,
  };
}
