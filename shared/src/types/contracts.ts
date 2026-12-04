import type { BotDecideOptions, BotDecision, BotObservation } from './bot.js';
import type { Card, EvaluatedHand } from './cards.js';

export type EvaluateBestHandFn = (cards: Card[]) => EvaluatedHand;

export type CompareEvaluatedHandsFn = (a: EvaluatedHand, b: EvaluatedHand) => number;

export type DecideBotActionFn = (
  observation: BotObservation,
  options?: BotDecideOptions
) => BotDecision;
