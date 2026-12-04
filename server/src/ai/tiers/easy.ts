import type { BotObservation, PlayerActionRequest } from '@pokieer/shared';
import {
  computePotFractionBetTo,
  finalizeAction,
  getBettingContext,
} from '../actionHelpers.js';
import { analyzePostflopHand } from '../board.js';
import { getPreflopHandStrength, isPlayableSpeculative } from '../cards.js';

/**
 * Easy Bot ("Casual / Calling Station"):
 * - High VPIP (~55-65%)
 * - Chases weak draws regardless of pot odds
 * - Rarely 3-bets or bluffs
 * - Mostly checks/calls with any pair or high card
 * - Predictable ~50% pot bet sizing
 */
export function decideEasyAction(
  observation: BotObservation,
  rng: () => number
): { action: PlayerActionRequest; reasoning: string } {
  const { holeCards, publicState, validActions } = observation;
  const ctx = getBettingContext(observation);
  const preflopStrength = getPreflopHandStrength(holeCards);

  if (publicState.street === 'PREFLOP') {
    const hi = Math.max(holeCards[0].rank, holeCards[1].rank);
    const lo = Math.min(holeCards[0].rank, holeCards[1].rank);
    const isSuited = holeCards[0].suit === holeCards[1].suit;
    const isPair = hi === lo;
    const isEasyPlayable =
      isPair ||
      hi === 14 ||
      (hi === 13 && (isSuited || lo >= 7)) ||
      (isSuited && (hi >= 9 || hi - lo <= 2)) ||
      (hi >= 11 && lo >= 8) ||
      isPlayableSpeculative(holeCards) ||
      preflopStrength >= 0.42;

    if (ctx.isPreflopUnopenedOrLimped) {
      // Unopened or already BB checking option
      if (validActions.canCheck) {
        if (preflopStrength >= 0.84 && validActions.canRaise && rng() < 0.6) {
          return {
            action: finalizeAction(
              { type: 'RAISE', amount: ctx.bigBlind * 2.5 },
              validActions
            ),
            reasoning: 'Easy: predictable open raise with premium',
          };
        }
        return {
          action: finalizeAction({ type: 'CHECK' }, validActions),
          reasoning: 'Easy: passive check preflop',
        };
      }

      // Facing limp/open pot where Easy wants to enter (~58-63% VPIP)
      if (isEasyPlayable || rng() < 0.08) {
        // Rarely raises; prefers limping/calling predictably
        if (preflopStrength >= 0.82 && validActions.canRaise && rng() < 0.55) {
          return {
            action: finalizeAction(
              { type: 'RAISE', amount: ctx.bigBlind * 2.5 },
              validActions
            ),
            reasoning: 'Easy: predictable open raise with strong hand',
          };
        }
        return {
          action: finalizeAction({ type: 'CALL' }, validActions),
          reasoning: 'Easy: loose passive preflop call/limp',
        };
      }

      return {
        action: finalizeAction({ type: 'FOLD' }, validActions),
        reasoning: 'Easy: fold weakest preflop trash',
      };
    }

    // Facing a raise/bet preflop
    // Very rarely 3-bets (~3% total: only AA/KK/AKs sometimes)
    if (
      ctx.facingRaiseCount <= 1 &&
      preflopStrength >= 0.92 &&
      validActions.canRaise &&
      rng() < 0.35
    ) {
      return {
        action: finalizeAction(
          { type: 'RAISE', amount: ctx.currentBet * 2.5 },
          validActions
        ),
        reasoning: 'Easy: rare 3-bet with top premium',
      };
    }

    // Facing 3-bet+ or giant shove
    if (ctx.facingRaiseCount >= 2 || ctx.toCall > ctx.bigBlind * 8) {
      if (preflopStrength >= 0.72 || (isPair && ctx.toCall <= ctx.bigBlind * 12)) {
        return {
          action: finalizeAction({ type: 'CALL' }, validActions),
          reasoning: 'Easy: call 3-bet with good pair/broadway',
        };
      }
      if (isEasyPlayable && ctx.toCall <= ctx.bigBlind * 5 && rng() < 0.4) {
        return {
          action: finalizeAction({ type: 'CALL' }, validActions),
          reasoning: 'Easy: loose call vs raise',
        };
      }
      return {
        action: finalizeAction({ type: 'FOLD' }, validActions),
        reasoning: 'Easy: fold weak hand to heavy preflop aggression',
      };
    }

    // Facing a single open raise: calls very wide (~58% VPIP overall)
    if (isEasyPlayable || (ctx.toCall <= ctx.bigBlind * 2.5 && rng() < 0.2)) {
      return {
        action: finalizeAction({ type: 'CALL' }, validActions),
        reasoning: 'Easy: loose calling-station call preflop',
      };
    }

    return {
      action: finalizeAction({ type: 'FOLD' }, validActions),
      reasoning: 'Easy: fold unplayable preflop hand',
    };
  }

  // POSTFLOP
  const analysis = analyzePostflopHand(holeCards, publicState.communityCards);
  const hasAnyDraw =
    analysis.hasFlushDraw ||
    analysis.hasOESD ||
    analysis.hasGutshot ||
    analysis.hasBackdoorFlushDraw ||
    analysis.overcardsCount >= 1;
  const hiRank = Math.max(holeCards[0].rank, holeCards[1].rank);

  if (!ctx.facingBet) {
    if (analysis.madeTier === 'MONSTER') {
      if (rng() < 0.7) {
        return {
          action: finalizeAction(
            { type: 'BET', amount: computePotFractionBetTo(observation, 0.5) },
            validActions
          ),
          reasoning: 'Easy: predictable half-pot bet with monster',
        };
      }
      return {
        action: finalizeAction({ type: 'CHECK' }, validActions),
        reasoning: 'Easy: passive check with monster',
      };
    }

    if (analysis.madeTier === 'STRONG') {
      if (rng() < 0.5) {
        return {
          action: finalizeAction(
            { type: 'BET', amount: computePotFractionBetTo(observation, 0.5) },
            validActions
          ),
          reasoning: 'Easy: predictable half-pot bet with strong hand',
        };
      }
      return {
        action: finalizeAction({ type: 'CHECK' }, validActions),
        reasoning: 'Easy: passive check with strong hand',
      };
    }

    if (analysis.madeTier === 'MEDIUM' && rng() < 0.22) {
      return {
        action: finalizeAction(
          { type: 'BET', amount: computePotFractionBetTo(observation, 0.45) },
          validActions
        ),
        reasoning: 'Easy: occasional bet with medium pair',
      };
    }

    // Very rarely bluffs
    if (publicState.street === 'RIVER' && analysis.madeTier === 'AIR' && rng() < 0.04) {
      return {
        action: finalizeAction(
          { type: 'BET', amount: computePotFractionBetTo(observation, 0.5) },
          validActions
        ),
        reasoning: 'Easy: rare river bluff',
      };
    }

    return {
      action: finalizeAction({ type: 'CHECK' }, validActions),
      reasoning: 'Easy: default passive check',
    };
  }

  // FACING BET POSTFLOP
  if (analysis.madeTier === 'MONSTER') {
    if (validActions.canRaise && rng() < 0.45) {
      return {
        action: finalizeAction(
          { type: 'RAISE', amount: computePotFractionBetTo(observation, 0.5) },
          validActions
        ),
        reasoning: 'Easy: predictable raise with monster',
      };
    }
    return {
      action: finalizeAction({ type: 'CALL' }, validActions),
      reasoning: 'Easy: passive call with monster',
    };
  }

  if (analysis.madeTier === 'STRONG') {
    if (validActions.canRaise && rng() < 0.15) {
      return {
        action: finalizeAction(
          { type: 'RAISE', amount: computePotFractionBetTo(observation, 0.5) },
          validActions
        ),
        reasoning: 'Easy: occasional raise with strong hand',
      };
    }
    return {
      action: finalizeAction({ type: 'CALL' }, validActions),
      reasoning: 'Easy: call with strong hand',
    };
  }

  // Calling station: calls with ANY pair regardless of bet size
  if (analysis.hasAnyHeroPair || analysis.madeTier === 'MEDIUM') {
    if (ctx.toCall > ctx.pot * 1.8 && analysis.madeTier === 'WEAK_MADE' && rng() < 0.35) {
      return {
        action: finalizeAction({ type: 'FOLD' }, validActions),
        reasoning: 'Easy: fold weak pair vs massive overbet',
      };
    }
    return {
      action: finalizeAction({ type: 'CALL' }, validActions),
      reasoning: 'Easy: calling station calls with any pair',
    };
  }

  // Chases weak draws regardless of pot odds on Flop/Turn
  if (publicState.street !== 'RIVER' && hasAnyDraw) {
    if (rng() < 0.88) {
      return {
        action: finalizeAction({ type: 'CALL' }, validActions),
        reasoning: 'Easy: chase draw regardless of pot odds',
      };
    }
  }

  // Sticky with Ace-high / King-high
  if (hiRank >= 13 && publicState.street !== 'RIVER' && rng() < 0.55) {
    return {
      action: finalizeAction({ type: 'CALL' }, validActions),
      reasoning: 'Easy: sticky call with high card',
    };
  }

  if (publicState.street === 'RIVER' && hiRank === 14 && rng() < 0.2) {
    return {
      action: finalizeAction({ type: 'CALL' }, validActions),
      reasoning: 'Easy: occasional stubborn Ace-high river call',
    };
  }

  return {
    action: finalizeAction({ type: 'FOLD' }, validActions),
    reasoning: 'Easy: fold unimproved hand on river',
  };
}
