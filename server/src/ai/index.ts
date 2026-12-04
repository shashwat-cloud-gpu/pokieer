import type {
  BotDecideOptions,
  BotDecision,
  BotObservation,
  PlayerActionRequest,
} from '@pokieer/shared';
import { finalizeAction } from './actionHelpers.js';
import { createInitialOpponentStats, updateOpponentStatsFromActionLog } from './stats.js';
import { decideCrackedAction } from './tiers/cracked.js';
import { decideEasyAction } from './tiers/easy.js';
import { decideHighAction } from './tiers/high.js';
import { decideMidAction } from './tiers/mid.js';

export { createInitialOpponentStats, updateOpponentStatsFromActionLog };

/**
 * Pure observation-based bot decision engine.
 * ANTI-CHEAT INVARIANT: Only accepts `BotObservation` (never `ServerGameState`, `deck`, or hidden holeCards).
 */
export function decideBotAction(
  observation: BotObservation,
  options?: BotDecideOptions
): BotDecision {
  const rng = options?.rng ?? Math.random;

  const thinkingDelayMs = options?.zeroDelay
    ? 0
    : Math.min(1800, Math.max(600, Math.round(600 + rng() * 1200)));

  let rawResult: { action: PlayerActionRequest; reasoning: string };

  switch (observation.botDifficulty) {
    case 'easy':
      rawResult = decideEasyAction(observation, rng);
      break;
    case 'mid':
      rawResult = decideMidAction(observation, rng);
      break;
    case 'high':
      rawResult = decideHighAction(observation, rng);
      break;
    case 'cracked':
      rawResult = decideCrackedAction(observation, rng);
      break;
    default: {
      const exhaustiveCheck: never = observation.botDifficulty;
      throw new Error(`Unsupported botDifficulty: ${String(exhaustiveCheck)}`);
    }
  }

  // Final defensive legal-action guard
  const safeAction = finalizeAction(rawResult.action, observation.validActions);

  return {
    action: safeAction,
    thinkingDelayMs,
    reasoning: rawResult.reasoning,
  };
}
