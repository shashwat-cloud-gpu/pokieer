import type { Card, EvaluatedHand } from './cards.js';

export type Street = 'PREFLOP' | 'FLOP' | 'TURN' | 'RIVER' | 'SHOWDOWN';

export type ActionType = 'FOLD' | 'CHECK' | 'CALL' | 'BET' | 'RAISE' | 'ALL_IN';

export interface PlayerActionRequest {
  type: ActionType;
  /**
   * Target bet amount.
   * NOTE: For BET and RAISE, `amount` is ALWAYS the total street bet `toAmount`,
   * never an incremental delta.
   */
  amount?: number;
}

export interface ValidActions {
  canFold: boolean;
  canCheck: boolean;
  canCall: boolean;
  callAmount: number;
  canBet: boolean;
  canRaise: boolean;
  minBetOrRaiseTo: number;
  maxBetOrRaiseTo: number;
  canAllIn: boolean;
  allInAmount: number;
}

export interface Pot {
  id: string;
  amount: number;
  eligibleSeatIndexes: number[];
}

export type SeatStatus = 'ACTIVE' | 'FOLDED' | 'ALL_IN' | 'SITTING_OUT' | 'BUSTED';

export type BotDifficulty = 'easy' | 'mid' | 'high' | 'cracked';

export interface PublicSeatState {
  seatIndex: number;
  playerId: string;
  name: string;
  avatar: string;
  chips: number;
  currentStreetBet: number;
  totalHandContribution: number;
  status: SeatStatus;
  hasActedThisStreet: boolean;
  isConnected: boolean;
  isBot: boolean;
  botDifficulty?: BotDifficulty;
  hasHoleCards: boolean;
  /**
   * NEVER contains other players' unrevealed holeCards.
   * Populated only for the viewing player or at showdown for eligible hands.
   */
  holeCards: [Card, Card] | null;
  evaluatedHand?: EvaluatedHand;
}

export interface ServerSeatState extends PublicSeatState {
  /** Server-only full seat representation. */
}

export interface ActionLogEntry {
  id: string;
  handNumber: number;
  street: Street;
  seatIndex: number;
  playerId: string;
  playerName: string;
  action: ActionType;
  amount?: number;
  totalStreetBet?: number;
  isAllIn?: boolean;
  timestamp: number;
  message: string;
}

export interface PotPayout {
  potId: string;
  amount: number;
  winnerSeatIndexes: number[];
  winnerPlayerIds: string[];
  winningHand?: EvaluatedHand;
}

export interface ShowdownResult {
  payouts: PotPayout[];
  revealedHands: Record<
    number,
    {
      holeCards: [Card, Card];
      evaluatedHand: EvaluatedHand;
    }
  >;
  wonWithoutShowdown: boolean;
}

export interface PublicGameState {
  handNumber: number;
  street: Street;
  handInProgress: boolean;
  dealerSeatIndex: number;
  smallBlindSeatIndex: number;
  bigBlindSeatIndex: number;
  activeSeatIndex: number | null;
  smallBlind: number;
  bigBlind: number;
  currentBet: number;
  minRaiseDelta: number;
  lastFullRaiseSeatIndex: number | null;
  communityCards: Card[];
  pots: Pot[];
  totalPot: number;
  seats: PublicSeatState[];
  actionLog: ActionLogEntry[];
  showdownResult: ShowdownResult | null;
  turnDeadlineAt: number | null;
  validActionsForViewer: ValidActions | null;
}

export interface ServerGameState
  extends Omit<PublicGameState, 'seats' | 'validActionsForViewer'> {
  seats: ServerSeatState[];
  deck: Card[];
  deckCursor: number;
  actedSinceLastFullRaise: number[];
  streetRaiseCount: number;
  isHeadsUp: boolean;
}
