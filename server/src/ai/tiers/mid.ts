import type { BotObservation, PlayerActionRequest } from '@pokieer/shared';
import {
  computePotFractionBetTo,
  finalizeAction,
  getBettingContext,
  getRemainingOpponents,
} from '../actionHelpers.js';
import { analyzePostflopHand } from '../board.js';
import { computeChenScore } from '../cards.js';
import { wasHeroLastPreflopAggressor } from '../equity.js';

/**
 * Mid Bot ("Tight-Aggressive Basics"):
 * - Pre-flop Chen-style starting hand buckets
 * - Folds weak hands early
 * - Bets strong made hands (top pair+)
 * - Calculates basic pot odds on draws
 * - Rarely bluffs rivers
 */
export function decideMidAction(
  observation: BotObservation,
  rng: () => number
): { action: PlayerActionRequest; reasoning: string } {
  const { holeCards, publicState, validActions } = observation;
  const ctx = getBettingContext(observation);

  if (publicState.street === 'PREFLOP') {
    const chen = computeChenScore(holeCards);
    const isPair = holeCards[0].rank === holeCards[1].rank;

    // Short stack push/fold basics (< 10 BB)
    if (ctx.effectiveStackBB <= 10) {
      if (chen >= 9 || (isPair && holeCards[0].rank >= 6)) {
        return {
          action: finalizeAction({ type: 'ALL_IN' }, validActions),
          reasoning: `Mid: short-stack push with Chen ${chen}`,
        };
      }
      if (validActions.canCheck) {
        return {
          action: finalizeAction({ type: 'CHECK' }, validActions),
          reasoning: 'Mid: free BB check short-stacked',
        };
      }
      return {
        action: finalizeAction({ type: 'FOLD' }, validActions),
        reasoning: `Mid: short-stack fold with Chen ${chen}`,
      };
    }

    // Unopened / limped pot or BB option
    if (ctx.isPreflopUnopenedOrLimped) {
      const limpAdd = ctx.preflopLimpersCount * ctx.bigBlind;
      if (validActions.canCheck) {
        // Big blind check option after limpers
        if (chen >= 10 && validActions.canRaise) {
          return {
            action: finalizeAction(
              { type: 'RAISE', amount: Math.round(ctx.bigBlind * 3 + limpAdd) },
              validActions
            ),
            reasoning: `Mid: iso-raise from BB with Chen ${chen}`,
          };
        }
        return {
          action: finalizeAction({ type: 'CHECK' }, validActions),
          reasoning: 'Mid: check BB option',
        };
      }

      // First-in or facing limps: Chen >= 7 opens cleanly; Chen 6 opens ~55% (tighter vs multiple limpers)
      const neededChen = ctx.preflopLimpersCount >= 2 ? 8 : 7;
      if (chen >= neededChen || (chen >= 6 && ctx.preflopLimpersCount === 0 && rng() < 0.55)) {
        const openTo = Math.round(ctx.bigBlind * 2.75 + limpAdd);
        return {
          action: finalizeAction({ type: 'RAISE', amount: openTo }, validActions),
          reasoning: `Mid: TAG open raise with Chen ${chen}`,
        };
      }

      // Speculative small pocket pairs (22-44 have Chen 5) or playable Chen 6 can limp behind when someone already limped
      if ((isPair || (chen >= 6 && ctx.preflopLimpersCount >= 1)) && ctx.toCall <= ctx.bigBlind && rng() < 0.5) {
        return {
          action: finalizeAction({ type: 'CALL' }, validActions),
          reasoning: 'Mid: set-mine / limp behind cheaply',
        };
      }

      return {
        action: finalizeAction({ type: 'FOLD' }, validActions),
        reasoning: `Mid: fold weak Chen ${chen} early`,
      };
    }

    // Facing open raise (1 raise so far)
    if (ctx.facingRaiseCount <= 1) {
      // Premium Chen >= 12 -> 3-bet!
      if (chen >= 12 && validActions.canRaise) {
        const threeBetTo = Math.round(ctx.currentBet * 3);
        return {
          action: finalizeAction({ type: 'RAISE', amount: threeBetTo }, validActions),
          reasoning: `Mid: 3-bet premium Chen ${chen}`,
        };
      }

      // Strong Chen >= 9 -> call single raise (occasionally 3-bet Chen 11)
      if (chen >= 11 && validActions.canRaise && rng() < 0.35) {
        return {
          action: finalizeAction(
            { type: 'RAISE', amount: Math.round(ctx.currentBet * 3) },
            validActions
          ),
          reasoning: `Mid: 3-bet strong Chen ${chen}`,
        };
      }

      if (chen >= 8 && ctx.toCall <= ctx.bigBlind * 5) {
        return {
          action: finalizeAction({ type: 'CALL' }, validActions),
          reasoning: `Mid: call single raise with Chen ${chen}`,
        };
      }

      // Playable Chen >= 6 or small pair set-mining when cheap
      if ((chen >= 6 || isPair) && ctx.toCall <= ctx.bigBlind * 3.2 && ctx.effectiveStack >= ctx.toCall * 7) {
        return {
          action: finalizeAction({ type: 'CALL' }, validActions),
          reasoning: `Mid: call small raise with playable/pair Chen ${chen}`,
        };
      }

      return {
        action: finalizeAction({ type: 'FOLD' }, validActions),
        reasoning: `Mid: fold Chen ${chen} facing open raise`,
      };
    }

    // Facing 3-bet+
    if (chen >= 14) {
      if (validActions.canRaise && ctx.facingRaiseCount <= 2) {
        return {
          action: finalizeAction(
            { type: 'RAISE', amount: Math.round(ctx.currentBet * 2.4) },
            validActions
          ),
          reasoning: `Mid: 4-bet super premium Chen ${chen}`,
        };
      }
      return {
        action: finalizeAction({ type: 'CALL' }, validActions),
        reasoning: `Mid: call heavy preflop action with Chen ${chen}`,
      };
    }
    if (chen >= 11 && ctx.toCall <= ctx.pot * 0.65) {
      return {
        action: finalizeAction({ type: 'CALL' }, validActions),
        reasoning: `Mid: call 3-bet with strong Chen ${chen}`,
      };
    }

    return {
      action: finalizeAction({ type: 'FOLD' }, validActions),
      reasoning: `Mid: fold Chen ${chen} vs 3-bet+`,
    };
  }

  // POSTFLOP
  const analysis = analyzePostflopHand(holeCards, publicState.communityCards);
  const opponentsCount = getRemainingOpponents(observation).length;
  const isAggressor = wasHeroLastPreflopAggressor(observation);

  if (!ctx.facingBet) {
    // Monster or Strong made hand (top pair good kicker+) -> bet for value!
    if (analysis.madeTier === 'MONSTER' || analysis.madeTier === 'STRONG') {
      const sizing = analysis.texture.isDry ? 0.58 : 0.72;
      return {
        action: finalizeAction(
          { type: 'BET', amount: computePotFractionBetTo(observation, sizing) },
          validActions
        ),
        reasoning: `Mid: value bet ${analysis.pairLabel}`,
      };
    }

    // Top pair weak kicker -> bet on flop/turn, sometimes check river for pot control
    if (analysis.hasTopPairOrBetter) {
      if (publicState.street !== 'RIVER' || rng() < 0.55) {
        return {
          action: finalizeAction(
            { type: 'BET', amount: computePotFractionBetTo(observation, 0.55) },
            validActions
          ),
          reasoning: 'Mid: value/protection bet with top pair',
        };
      }
      return {
        action: finalizeAction({ type: 'CHECK' }, validActions),
        reasoning: 'Mid: pot-control river check with weak top pair',
      };
    }

    // Simple flop c-bet when preflop aggressor against 1-2 opponents
    if (
      publicState.street === 'FLOP' &&
      isAggressor &&
      opponentsCount <= 2 &&
      (analysis.hasFlushDraw || analysis.hasOESD || rng() < 0.55)
    ) {
      return {
        action: finalizeAction(
          { type: 'BET', amount: computePotFractionBetTo(observation, 0.55) },
          validActions
        ),
        reasoning: 'Mid: standard preflop-aggressor flop c-bet',
      };
    }

    // Semi-bluff occasionally with strong draws on turn
    if (
      publicState.street === 'TURN' &&
      (analysis.hasFlushDraw || analysis.hasOESD) &&
      opponentsCount === 1 &&
      rng() < 0.35
    ) {
      return {
        action: finalizeAction(
          { type: 'BET', amount: computePotFractionBetTo(observation, 0.6) },
          validActions
        ),
        reasoning: 'Mid: turn semi-bluff with strong draw',
      };
    }

    // Rarely bluffs rivers (< 4%)
    if (publicState.street === 'RIVER' && analysis.madeTier === 'AIR' && rng() < 0.035) {
      return {
        action: finalizeAction(
          { type: 'BET', amount: computePotFractionBetTo(observation, 0.65) },
          validActions
        ),
        reasoning: 'Mid: rare river bluff',
      };
    }

    return {
      action: finalizeAction({ type: 'CHECK' }, validActions),
      reasoning: 'Mid: check medium/weak hand',
    };
  }

  // FACING A BET POSTFLOP
  if (analysis.madeTier === 'MONSTER') {
    if (validActions.canRaise && (publicState.street !== 'RIVER' || rng() < 0.8)) {
      return {
        action: finalizeAction(
          { type: 'RAISE', amount: computePotFractionBetTo(observation, 0.75) },
          validActions
        ),
        reasoning: `Mid: raise for value with ${analysis.pairLabel}`,
      };
    }
    return {
      action: finalizeAction({ type: 'CALL' }, validActions),
      reasoning: `Mid: call with monster ${analysis.pairLabel}`,
    };
  }

  if (analysis.madeTier === 'STRONG' || analysis.hasTopPairOrBetter) {
    // Raise top pair+ occasionally on flop/turn if facing single bet, else call
    if (
      analysis.madeTier === 'STRONG' &&
      ctx.facingRaiseCount <= 1 &&
      publicState.street !== 'RIVER' &&
      validActions.canRaise &&
      rng() < 0.3
    ) {
      return {
        action: finalizeAction(
          { type: 'RAISE', amount: computePotFractionBetTo(observation, 0.65) },
          validActions
        ),
        reasoning: 'Mid: raise strong top-pair/overpair for value',
      };
    }

    // Watch out if facing massive raise on scary 4-flush/4-straight river with just 1 pair
    if (
      publicState.street === 'RIVER' &&
      ctx.facingRaiseCount >= 2 &&
      (analysis.pairLabel === 'TOP_PAIR' || analysis.pairLabel === 'OVERPAIR') &&
      (analysis.texture.fourFlushOnBoard || analysis.texture.fourStraightOnBoard)
    ) {
      return {
        action: finalizeAction({ type: 'FOLD' }, validActions),
        reasoning: 'Mid: fold one pair vs raise on 4-flush/4-straight river',
      };
    }

    return {
      action: finalizeAction({ type: 'CALL' }, validActions),
      reasoning: `Mid: call with ${analysis.pairLabel}`,
    };
  }

  // Basic Pot Odds calculation on Draws (Flop / Turn)
  if (
    publicState.street !== 'RIVER' &&
    (analysis.hasFlushDraw || analysis.hasOESD || analysis.hasGutshot)
  ) {
    if (analysis.rawDrawEquity >= ctx.potOdds) {
      return {
        action: finalizeAction({ type: 'CALL' }, validActions),
        reasoning: `Mid: call draw (equity ${(analysis.rawDrawEquity * 100).toFixed(1)}% >= pot odds ${(ctx.potOdds * 100).toFixed(1)}%)`,
      };
    }
    return {
      action: finalizeAction({ type: 'FOLD' }, validActions),
      reasoning: `Mid: fold draw (equity ${(analysis.rawDrawEquity * 100).toFixed(1)}% < pot odds ${(ctx.potOdds * 100).toFixed(1)}%)`,
    };
  }

  // Medium pair (2nd pair): call small/medium bets on flop/turn, fold large bets & river pressure
  if (analysis.madeTier === 'MEDIUM') {
    if (publicState.street !== 'RIVER' && ctx.potOdds <= 0.28 && ctx.facingRaiseCount <= 1) {
      return {
        action: finalizeAction({ type: 'CALL' }, validActions),
        reasoning: 'Mid: call affordable bet with second pair',
      };
    }
    if (publicState.street === 'RIVER' && ctx.potOdds <= 0.22 && ctx.facingRaiseCount <= 1 && rng() < 0.45) {
      return {
        action: finalizeAction({ type: 'CALL' }, validActions),
        reasoning: 'Mid: call small river bet with medium pair',
      };
    }
  }

  return {
    action: finalizeAction({ type: 'FOLD' }, validActions),
    reasoning: 'Mid: disciplined fold facing bet',
  };
}
