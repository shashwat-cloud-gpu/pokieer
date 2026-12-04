import type { Card } from './cards.js';
import type {
  BotDifficulty,
  PlayerActionRequest,
  PublicGameState,
  ValidActions,
} from './game.js';

export type TablePosition =
  | 'BTN'
  | 'SB'
  | 'BB'
  | 'UTG'
  | 'UTG+1'
  | 'MP'
  | 'LJ'
  | 'HJ'
  | 'CO';

export interface OpponentSessionStats {
  playerId: string;
  handsPlayed: number;
  vpipHands: number;
  pfrHands: number;
  aggressiveActions: number;
  passiveActions: number;
  facedCBetCount: number;
  foldedToCBetCount: number;
  facedThreeBetCount: number;
  foldedToThreeBetCount: number;
}

/**
 * Observation passed to the bot decision engine.
 * STRICTLY NO deck, NO ServerGameState, and NO other seat holeCards.
 */
export interface BotObservation {
  botSeatIndex: number;
  botPlayerId: string;
  botDifficulty: BotDifficulty;
  holeCards: [Card, Card];
  publicState: Omit<PublicGameState, 'validActionsForViewer'>;
  validActions: ValidActions;
  opponentStats: Record<string, OpponentSessionStats>;
  seatPositionMap: Record<number, TablePosition>;
}

export interface BotDecision {
  action: PlayerActionRequest;
  thinkingDelayMs: number;
  reasoning?: string;
}

export interface BotDecideOptions {
  zeroDelay?: boolean;
  rng?: () => number;
}
