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
import { estimateEquityHigh, wasHeroLastPreflopAggressor } from '../equity.js';

/**
 * High Bot ("Position & Equity-Aware"):
 * - Position-adjusted opening/calling ranges (UTG/MP tight, CO/BTN wider)
 * - Fast Monte Carlo equity simulations (300-500 rollouts) on unseen cards ONLY
 * - Pot odds + basic implied odds
 * - Board-texture-aware c-bets
 * - Mixes semi-bluffs with strong flush/straight draws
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
    const hi = Math.max(holeCards[0].rank, holeCards[1].rank);
    const lo = Math.min(holeCards[0].rank, holeCards[1].rank);
    const isSuited = holeCards[0].suit === holeCards[1].suit;
    const isWheelSuitedA = isSuited && hi === 14 && lo <= 5;

    // Short stack push/fold awareness (< 12 BB)
    if (ctx.effectiveStackBB <= 12) {
      const pushThreshold = 0.68 - posScore * 0.16;
      if (strength >= pushThreshold) {
        return {
          action: finalizeAction({ type: 'ALL_IN' }, validActions),
          reasoning: `High: short-stack push in ${pos ?? 'seat'} (strength ${strength.toFixed(2)})`,
        };
      }
      if (validActions.canCheck) {
        return {
          action: finalizeAction({ type: 'CHECK' }, validActions),
          reasoning: 'High: free check short-stacked',
        };
      }
      if (ctx.potOdds <= 0.24 && strength >= 0.52) {
        return {
          action: finalizeAction({ type: 'CALL' }, validActions),
          reasoning: 'High: pot-odds call short-stacked',
        };
      }
      return {
        action: finalizeAction({ type: 'FOLD' }, validActions),
        reasoning: 'High: fold short-stacked',
      };
    }

    // Unopened / limped pot
    if (ctx.isPreflopUnopenedOrLimped) {
      // Position-adjusted RFI threshold: UTG ~0.72, MP ~0.66, CO ~0.55, BTN ~0.50
      const limpPenalty = Math.min(0.08, ctx.preflopLimpersCount * 0.03);
      const openThreshold = 0.77 - posScore * 0.28 + limpPenalty;
      const openSizeBB = (isIP ? 2.5 : 3.0) + ctx.preflopLimpersCount * 0.9;

      if (validActions.canCheck) {
        // BB check option vs limpers: iso-raise strong + occasional suited wheel bluffs
        if (
          validActions.canRaise &&
          (strength >= 0.74 || (isWheelSuitedA && rng() < 0.25))
        ) {
          return {
            action: finalizeAction(
              { type: 'RAISE', amount: Math.round(ctx.bigBlind * (3.0 + ctx.preflopLimpersCount * 0.8)) },
              validActions
            ),
            reasoning: 'High: BB iso-raise vs limpers',
          };
        }
        return {
          action: finalizeAction({ type: 'CHECK' }, validActions),
          reasoning: 'High: check BB option',
        };
      }

      if (strength >= openThreshold || (isWheelSuitedA && posScore >= 0.6)) {
        return {
          action: finalizeAction(
            { type: 'RAISE', amount: Math.round(ctx.bigBlind * openSizeBB) },
            validActions
          ),
          reasoning: `High: position-aware open in ${pos ?? 'seat'}`,
        };
      }

      // SB complete / BTN over-limp with playable suited/connected hands when cheap
      if (
        (pos === 'SB' && ctx.toCall <= ctx.bigBlind * 0.6 && isPlayableSpeculative(holeCards) && strength >= 0.45) ||
        (ctx.preflopLimpersCount >= 1 && isIP && isPlayableSpeculative(holeCards) && strength >= 0.48 && ctx.toCall <= ctx.bigBlind)
      ) {
        return {
          action: finalizeAction({ type: 'CALL' }, validActions),
          reasoning: 'High: cheap over-limp / SB complete with playable speculative hand',
        };
      }

      return {
        action: finalizeAction({ type: 'FOLD' }, validActions),
        reasoning: `High: tight fold in ${pos ?? 'seat'}`,
      };
    }

    // Facing a single open raise
    if (ctx.facingRaiseCount <= 1) {
      const valueThreeBetCutoff = posScore >= 0.7 ? 0.83 : 0.86;
      const bluffThreeBetCandidate =
        (isWheelSuitedA || (isSuited && hi >= 12 && lo >= 10)) && posScore >= 0.6;

      if (
        validActions.canRaise &&
        (strength >= valueThreeBetCutoff || (bluffThreeBetCandidate && rng() < 0.16))
      ) {
        const mult = isIP ? 3.0 : 3.7;
        return {
          action: finalizeAction(
            { type: 'RAISE', amount: Math.round(ctx.currentBet * mult) },
            validActions
          ),
          reasoning: `High: ${strength >= valueThreeBetCutoff ? 'value' : 'polarized'} 3-bet from ${pos ?? 'seat'}`,
        };
      }

      // BB defends wider due to pot odds closing action
      const callCutoff =
        pos === 'BB'
          ? 0.47
          : isIP
            ? 0.58
            : 0.69;

      const affordable = ctx.toCall <= ctx.bigBlind * (pos === 'BB' ? 4.0 : 3.5);
      if (
        affordable &&
        (strength >= callCutoff ||
          (pos === 'BB' && isPlayableSpeculative(holeCards) && ctx.potOdds <= 0.32))
      ) {
        return {
          action: finalizeAction({ type: 'CALL' }, validActions),
          reasoning: `High: position-aware preflop call in ${pos ?? 'seat'}`,
        };
      }

      return {
        action: finalizeAction({ type: 'FOLD' }, validActions),
        reasoning: `High: fold vs open raise in ${pos ?? 'seat'}`,
      };
    }

    // Facing 3-bet+
    if (strength >= 0.92 || (strength >= 0.89 && posScore >= 0.65 && rng() < 0.4)) {
      if (validActions.canRaise && ctx.facingRaiseCount <= 2) {
        return {
          action: finalizeAction(
            { type: 'RAISE', amount: Math.round(ctx.currentBet * 2.35) },
            validActions
          ),
          reasoning: 'High: 4-bet premium hand',
        };
      }
      return {
        action: finalizeAction({ type: 'CALL' }, validActions),
        reasoning: 'High: call 4-bet+ with premium',
      };
    }

    if (strength >= (isIP ? 0.8 : 0.85) && ctx.potOdds <= 0.33) {
      return {
        action: finalizeAction({ type: 'CALL' }, validActions),
        reasoning: 'High: defend vs 3-bet with strong hand & position/odds',
      };
    }

    return {
      action: finalizeAction({ type: 'FOLD' }, validActions),
      reasoning: 'High: disciplined fold vs 3-bet+',
    };
  }

  // POSTFLOP: Monte Carlo equity (350 rollouts on unseen cards) + Board Texture + Implied Odds
  const analysis = analyzePostflopHand(holeCards, publicState.communityCards);
  const mc = estimateEquityHigh(observation, rng, 350);
  const isAggressor = wasHeroLastPreflopAggressor(observation);
  const oppCount = opponents.length;

  // Compute pot odds + implied odds adjustment for draws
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
    // High equity value bet
    if (mc.equity >= 0.72) {
      const fraction = analysis.texture.isDry ? 0.52 : 0.75;
      return {
        action: finalizeAction(
          { type: 'BET', amount: computePotFractionBetTo(observation, fraction) },
          validActions
        ),
        reasoning: `High: value bet (MC equity ${(mc.equity * 100).toFixed(0)}%)`,
      };
    }

    if (mc.equity >= 0.57 && analysis.hasTopPairOrBetter) {
      const fraction = analysis.texture.isDry ? 0.45 : 0.64;
      return {
        action: finalizeAction(
          { type: 'BET', amount: computePotFractionBetTo(observation, fraction) },
          validActions
        ),
        reasoning: `High: protection/value bet (MC equity ${(mc.equity * 100).toFixed(0)}%)`,
      };
    }

    // Board-texture-aware Flop C-bet when preflop aggressor
    if (publicState.street === 'FLOP' && isAggressor) {
      const cbetFreq = analysis.texture.isDry
        ? oppCount === 1
          ? 0.66
          : 0.3
        : oppCount === 1
          ? 0.44
          : 0.2;
      const cbetSize = analysis.texture.isDry ? 0.38 : 0.68;

      if (
        analysis.hasFlushDraw ||
        analysis.hasOESD ||
        (analysis.overcardsCount === 2 && oppCount === 1) ||
        rng() < cbetFreq
      ) {
        return {
          action: finalizeAction(
            { type: 'BET', amount: computePotFractionBetTo(observation, cbetSize) },
            validActions
          ),
          reasoning: `High: texture-aware ${analysis.texture.isDry ? 'dry-board small' : 'wet-board'} c-bet`,
        };
      }
    }

    // Mix semi-bluffs with strong flush/straight draws on Flop/Turn
    if (
      publicState.street !== 'RIVER' &&
      (analysis.hasFlushDraw || analysis.hasOESD) &&
      (isIP || oppCount === 1) &&
      rng() < 0.48
    ) {
      return {
        action: finalizeAction(
          { type: 'BET', amount: computePotFractionBetTo(observation, 0.65) },
          validActions
        ),
        reasoning: 'High: semi-bluff with strong draw',
      };
    }

    // River selective bluff with blockers when checked to IP
    if (
      publicState.street === 'RIVER' &&
      oppCount === 1 &&
      mc.equity < 0.26 &&
      analysis.blockerScore >= 0.35 &&
      rng() < 0.2
    ) {
      return {
        action: finalizeAction(
          { type: 'BET', amount: computePotFractionBetTo(observation, 0.68) },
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
  // Monster / high equity raise
  if (mc.equity >= 0.81 && validActions.canRaise && ctx.facingRaiseCount <= 1) {
    if (publicState.street !== 'RIVER' || mc.equity >= 0.88 || rng() < 0.5) {
      return {
        action: finalizeAction(
          { type: 'RAISE', amount: computePotFractionBetTo(observation, 0.72) },
          validActions
        ),
        reasoning: `High: value raise (MC equity ${(mc.equity * 100).toFixed(0)}%)`,
      };
    }
  }

  // Mix semi-bluff raises with combo draws / nut flush draws / OESD
  if (
    publicState.street !== 'RIVER' &&
    ctx.facingRaiseCount <= 1 &&
    validActions.canRaise &&
    (analysis.hasNutFlushDraw ||
      (analysis.hasFlushDraw && analysis.hasOESD) ||
      (analysis.hasOESD && analysis.overcardsCount >= 1)) &&
    rng() < 0.34
  ) {
    return {
      action: finalizeAction(
        { type: 'RAISE', amount: computePotFractionBetTo(observation, 0.75) },
        validActions
      ),
      reasoning: 'High: semi-bluff raise with strong equity draw',
    };
  }

  // Equity vs Pot Odds + Implied Odds call decision
  const safetyMargin = publicState.street === 'RIVER' ? 0.015 : -0.015;
  if (mc.equity >= effectiveRequiredEquity + safetyMargin) {
    // Avoid calling a 3-bet+ on the river with weak 1-pair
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
