import type {
  ActionLogEntry,
  ActionType,
  BotDifficulty,
  BotObservation,
  Card,
  OpponentSessionStats,
  PlayerActionRequest,
  Pot,
  PublicGameState,
  PublicSeatState,
  ServerGameState,
  ServerSeatState,
  ShowdownResult,
  Street,
  ValidActions,
} from '@pokieer/shared';
import { createDeck, shuffleDeck } from './deck.js';
import {
  calculatePots,
  refundUncalledExcess,
  resolveFoldWin,
  resolveShowdownPots,
  sumPots,
} from './pots.js';
import {
  findNextClockwiseSeat,
  getDealtSeatsClockwise,
  getSeatPositionMap,
  sortSeatsByIndex,
} from './positions.js';

export interface EnginePlayerInput {
  seatIndex: number;
  playerId: string;
  name: string;
  avatar: string;
  chips: number;
  isBot: boolean;
  botDifficulty?: BotDifficulty;
  isConnected?: boolean;
}

export interface StartHandConfig {
  handNumber: number;
  players: EnginePlayerInput[];
  dealerSeatIndex: number;
  smallBlind: number;
  bigBlind: number;
}

const EMPTY_VALID_ACTIONS: ValidActions = {
  canFold: false,
  canCheck: false,
  canCall: false,
  callAmount: 0,
  canBet: false,
  canRaise: false,
  minBetOrRaiseTo: 0,
  maxBetOrRaiseTo: 0,
  canAllIn: false,
  allInAmount: 0,
};

function cloneCard(card: Card): Card {
  return { rank: card.rank, suit: card.suit };
}

function clonePot(pot: Pot): Pot {
  return {
    id: pot.id,
    amount: pot.amount,
    eligibleSeatIndexes: [...pot.eligibleSeatIndexes],
  };
}

function cloneSeat(seat: ServerSeatState): ServerSeatState {
  return {
    ...seat,
    holeCards: seat.holeCards ? [cloneCard(seat.holeCards[0]), cloneCard(seat.holeCards[1])] : null,
    evaluatedHand: seat.evaluatedHand
      ? {
          ...seat.evaluatedHand,
          tieBreakers: [...seat.evaluatedHand.tieBreakers],
          bestFive: seat.evaluatedHand.bestFive.map(cloneCard) as [Card, Card, Card, Card, Card],
        }
      : undefined,
  };
}

function cloneShowdownResult(result: ShowdownResult | null): ShowdownResult | null {
  if (!result) {
    return null;
  }
  const revealedHands: ShowdownResult['revealedHands'] = {};
  for (const [key, entry] of Object.entries(result.revealedHands)) {
    const seatIdx = Number(key);
    revealedHands[seatIdx] = {
      holeCards: [cloneCard(entry.holeCards[0]), cloneCard(entry.holeCards[1])],
      evaluatedHand: {
        ...entry.evaluatedHand,
        tieBreakers: [...entry.evaluatedHand.tieBreakers],
        bestFive: entry.evaluatedHand.bestFive.map(cloneCard) as [Card, Card, Card, Card, Card],
      },
    };
  }
  return {
    wonWithoutShowdown: result.wonWithoutShowdown,
    payouts: result.payouts.map((p) => ({
      ...p,
      winnerSeatIndexes: [...p.winnerSeatIndexes],
      winnerPlayerIds: [...p.winnerPlayerIds],
      winningHand: p.winningHand
        ? {
            ...p.winningHand,
            tieBreakers: [...p.winningHand.tieBreakers],
            bestFive: p.winningHand.bestFive.map(cloneCard) as [Card, Card, Card, Card, Card],
          }
        : undefined,
    })),
    revealedHands,
  };
}

function cloneServerState(state: ServerGameState): ServerGameState {
  return {
    ...state,
    communityCards: state.communityCards.map(cloneCard),
    pots: state.pots.map(clonePot),
    seats: state.seats.map(cloneSeat),
    actionLog: state.actionLog.map((entry) => ({ ...entry })),
    showdownResult: cloneShowdownResult(state.showdownResult),
    deck: state.deck.map(cloneCard),
    actedSinceLastFullRaise: [...state.actedSinceLastFullRaise],
  };
}

function getActiveSeats(seats: readonly ServerSeatState[]): ServerSeatState[] {
  return seats.filter((s) => s.status === 'ACTIVE' && s.chips > 0);
}

function getNonFoldedSeats(seats: readonly ServerSeatState[]): ServerSeatState[] {
  return seats.filter(
    (s) => s.status !== 'FOLDED' && s.status !== 'BUSTED' && s.status !== 'SITTING_OUT'
  );
}

function seatNeedsAction(state: ServerGameState, seat: ServerSeatState, activeCount: number): boolean {
  if (seat.status !== 'ACTIVE' || seat.chips <= 0) {
    return false;
  }
  if (seat.currentStreetBet < state.currentBet) {
    return true;
  }
  if (activeCount >= 2 && !state.actedSinceLastFullRaise.includes(seat.seatIndex)) {
    return true;
  }
  return false;
}

function findNextActingSeat(state: ServerGameState, afterSeatIndex: number): number | null {
  const activeCount = getActiveSeats(state.seats).length;
  const next = findNextClockwiseSeat(state.seats, afterSeatIndex, (seat) =>
    seatNeedsAction(state, seat, activeCount)
  );
  return next ? next.seatIndex : null;
}

function dealCommunityCards(state: ServerGameState, count: number): void {
  for (let i = 0; i < count; i++) {
    if (state.deckCursor >= state.deck.length) {
      throw new Error('Deck exhausted while dealing community cards');
    }
    state.communityCards.push(cloneCard(state.deck[state.deckCursor]));
    state.deckCursor += 1;
  }
}

function resetStreetBettingFields(state: ServerGameState): void {
  state.currentBet = 0;
  state.minRaiseDelta = state.bigBlind;
  state.lastFullRaiseSeatIndex = null;
  state.actedSinceLastFullRaise = [];
  state.streetRaiseCount = 0;
  for (const seat of state.seats) {
    seat.currentStreetBet = 0;
    seat.hasActedThisStreet = false;
  }
}

function finalizeToShowdown(state: ServerGameState): void {
  refundUncalledExcess(state.seats);
  state.pots = calculatePots(state.seats);
  state.totalPot = sumPots(state.pots);
  resetStreetBettingFields(state);

  const cardsRemaining = 5 - state.communityCards.length;
  if (cardsRemaining > 0) {
    dealCommunityCards(state, cardsRemaining);
  }

  state.street = 'SHOWDOWN';
  state.handInProgress = false;
  state.activeSeatIndex = null;
  state.turnDeadlineAt = null;
  state.showdownResult = resolveShowdownPots(
    state.seats,
    state.communityCards,
    state.pots,
    state.dealerSeatIndex
  );
}

function advanceStreetOrShowdown(state: ServerGameState): void {
  const activeCount = getActiveSeats(state.seats).length;
  const nonFolded = getNonFoldedSeats(state.seats);

  if (nonFolded.length <= 1) {
    // Should already be handled by fold-win check, defensive guard
    if (nonFolded.length === 1) {
      state.pots = calculatePots(state.seats);
      state.totalPot = sumPots(state.pots);
      state.showdownResult = resolveFoldWin(state.seats, nonFolded[0], state.pots);
    }
    resetStreetBettingFields(state);
    state.street = 'SHOWDOWN';
    state.handInProgress = false;
    state.activeSeatIndex = null;
    state.turnDeadlineAt = null;
    return;
  }

  // All-in runout or river completed -> showdown
  if (activeCount <= 1 || state.street === 'RIVER' || state.street === 'SHOWDOWN') {
    finalizeToShowdown(state);
    return;
  }

  resetStreetBettingFields(state);

  const nextStreetMap: Record<'PREFLOP' | 'FLOP' | 'TURN', Street> = {
    PREFLOP: 'FLOP',
    FLOP: 'TURN',
    TURN: 'RIVER',
  };
  const nextStreet = nextStreetMap[state.street];
  state.street = nextStreet;

  if (nextStreet === 'FLOP') {
    dealCommunityCards(state, 3);
  } else if (nextStreet === 'TURN' || nextStreet === 'RIVER') {
    dealCommunityCards(state, 1);
  }

  const firstPostflop = findNextClockwiseSeat(
    state.seats,
    state.dealerSeatIndex,
    (s) => s.status === 'ACTIVE' && s.chips > 0
  );
  state.activeSeatIndex = firstPostflop ? firstPostflop.seatIndex : null;
}

function postBlind(seat: ServerSeatState, blindAmount: number): number {
  const posted = Math.min(seat.chips, blindAmount);
  seat.chips -= posted;
  seat.currentStreetBet += posted;
  seat.totalHandContribution += posted;
  if (seat.chips === 0) {
    seat.status = 'ALL_IN';
  }
  return posted;
}

function formatActionMessage(
  playerName: string,
  actionType: ActionType,
  added: number,
  totalStreetBet: number,
  isAllIn: boolean
): string {
  switch (actionType) {
    case 'FOLD':
      return `${playerName} folds`;
    case 'CHECK':
      return `${playerName} checks`;
    case 'CALL':
      return isAllIn ? `${playerName} calls ${added} (All-In)` : `${playerName} calls ${added}`;
    case 'BET':
      return isAllIn ? `${playerName} bets ${totalStreetBet} (All-In)` : `${playerName} bets ${totalStreetBet}`;
    case 'RAISE':
      return isAllIn
        ? `${playerName} raises to ${totalStreetBet} (All-In)`
        : `${playerName} raises to ${totalStreetBet}`;
    case 'ALL_IN':
      return `${playerName} goes All-In (${totalStreetBet})`;
  }
}

/**
 * Initialize and deal a new Texas Hold'em hand.
 */
export function startHand(config: StartHandConfig): ServerGameState {
  if (!Number.isInteger(config.handNumber) || config.handNumber < 1) {
    throw new Error(`Invalid handNumber: ${config.handNumber}`);
  }
  if (!Number.isInteger(config.smallBlind) || config.smallBlind <= 0) {
    throw new Error(`smallBlind must be a positive integer, received ${config.smallBlind}`);
  }
  if (!Number.isInteger(config.bigBlind) || config.bigBlind < config.smallBlind) {
    throw new Error(`bigBlind (${config.bigBlind}) must be >= smallBlind (${config.smallBlind})`);
  }
  if (!Array.isArray(config.players) || config.players.length < 2 || config.players.length > 9) {
    throw new Error(`Expected 2 to 9 players, received ${config.players?.length ?? 0}`);
  }

  const seenSeats = new Set<number>();
  const seenIds = new Set<string>();
  const seats: ServerSeatState[] = [];

  for (const p of config.players) {
    if (!Number.isInteger(p.seatIndex) || p.seatIndex < 0) {
      throw new Error(`Invalid seatIndex: ${p.seatIndex}`);
    }
    if (seenSeats.has(p.seatIndex)) {
      throw new Error(`Duplicate seatIndex: ${p.seatIndex}`);
    }
    if (!p.playerId || seenIds.has(p.playerId)) {
      throw new Error(`Invalid or duplicate playerId: ${p.playerId}`);
    }
    if (!Number.isInteger(p.chips) || p.chips < 0) {
      throw new Error(`Invalid chips (${p.chips}) for player ${p.playerId}`);
    }
    seenSeats.add(p.seatIndex);
    seenIds.add(p.playerId);

    seats.push({
      seatIndex: p.seatIndex,
      playerId: p.playerId,
      name: p.name,
      avatar: p.avatar,
      chips: p.chips,
      currentStreetBet: 0,
      totalHandContribution: 0,
      status: p.chips > 0 ? 'ACTIVE' : 'BUSTED',
      hasActedThisStreet: false,
      isConnected: p.isConnected ?? true,
      isBot: p.isBot,
      botDifficulty: p.botDifficulty,
      hasHoleCards: false,
      holeCards: null,
    });
  }

  const sortedSeats = sortSeatsByIndex(seats);
  const fundedSeats = sortedSeats.filter((s) => s.status === 'ACTIVE');

  if (fundedSeats.length < 2) {
    throw new Error(`Need at least 2 players with chips > 0, found ${fundedSeats.length}`);
  }

  // Resolve dealer seat among funded seats (fallback clockwise if requested dealer busted).
  const exactDealer = fundedSeats.find((s) => s.seatIndex === config.dealerSeatIndex);
  const dealerSeat =
    exactDealer ??
    findNextClockwiseSeat(fundedSeats, config.dealerSeatIndex, () => true)!;

  const isHeadsUp = fundedSeats.length === 2;
  const smallBlindSeat = isHeadsUp
    ? dealerSeat
    : findNextClockwiseSeat(fundedSeats, dealerSeat.seatIndex, () => true)!;
  const bigBlindSeat = findNextClockwiseSeat(fundedSeats, smallBlindSeat.seatIndex, () => true)!;

  const deck = shuffleDeck(createDeck());
  let deckCursor = 0;

  // Deal 2 hole cards one card at a time clockwise starting at small blind.
  const dealOrder = getDealtSeatsClockwise(fundedSeats, smallBlindSeat.seatIndex);
  const firstCardBySeat = new Map<number, Card>();
  const secondCardBySeat = new Map<number, Card>();

  for (const seat of dealOrder) {
    firstCardBySeat.set(seat.seatIndex, cloneCard(deck[deckCursor++]));
  }
  for (const seat of dealOrder) {
    secondCardBySeat.set(seat.seatIndex, cloneCard(deck[deckCursor++]));
  }
  for (const seat of dealOrder) {
    seat.holeCards = [firstCardBySeat.get(seat.seatIndex)!, secondCardBySeat.get(seat.seatIndex)!];
    seat.hasHoleCards = true;
  }

  // Post blinds
  const sbPosted = postBlind(smallBlindSeat, config.smallBlind);
  const bbPosted = postBlind(bigBlindSeat, config.bigBlind);
  const currentBet = Math.max(sbPosted, bbPosted);

  const pots = calculatePots(sortedSeats);
  const state: ServerGameState = {
    handNumber: config.handNumber,
    street: 'PREFLOP',
    handInProgress: true,
    dealerSeatIndex: dealerSeat.seatIndex,
    smallBlindSeatIndex: smallBlindSeat.seatIndex,
    bigBlindSeatIndex: bigBlindSeat.seatIndex,
    activeSeatIndex: null,
    smallBlind: config.smallBlind,
    bigBlind: config.bigBlind,
    currentBet,
    minRaiseDelta: config.bigBlind,
    lastFullRaiseSeatIndex: null,
    communityCards: [],
    pots,
    totalPot: sumPots(pots),
    seats: sortedSeats,
    actionLog: [],
    showdownResult: null,
    turnDeadlineAt: null,
    deck,
    deckCursor,
    actedSinceLastFullRaise: [],
    streetRaiseCount: 0,
    isHeadsUp,
  };

  // Pre-flop first to act:
  // Heads-Up -> Dealer/SB acts first; Multi-Way -> UTG (left of BB) acts first.
  const preflopAnchor = isHeadsUp ? dealerSeat.seatIndex - 1 : bigBlindSeat.seatIndex;
  const activeCount = getActiveSeats(state.seats).length;
  const firstCandidate = findNextClockwiseSeat(state.seats, preflopAnchor, (seat) =>
    seatNeedsAction(state, seat, activeCount)
  );

  if (!firstCandidate) {
    // All funded players (or all but one who already covered currentBet) are all-in from blinds.
    finalizeToShowdown(state);
    return state;
  }

  state.activeSeatIndex = firstCandidate.seatIndex;
  return state;
}

/**
 * Compute all legal actions for `seatIndex` in `state`.
 */
export function getValidActions(state: ServerGameState, seatIndex: number): ValidActions {
  if (!state.handInProgress || state.street === 'SHOWDOWN' || state.activeSeatIndex !== seatIndex) {
    return { ...EMPTY_VALID_ACTIONS };
  }

  const seat = state.seats.find((s) => s.seatIndex === seatIndex);
  if (!seat || seat.status !== 'ACTIVE' || seat.chips <= 0) {
    return { ...EMPTY_VALID_ACTIONS };
  }

  const toCall = Math.max(0, state.currentBet - seat.currentStreetBet);
  const maxStreetBet = seat.currentStreetBet + seat.chips;
  const otherActiveWithChips = state.seats.some(
    (s) => s.seatIndex !== seatIndex && s.status === 'ACTIVE' && s.chips > 0
  );
  const bettingReopened = !state.actedSinceLastFullRaise.includes(seatIndex);

  const canCheck = toCall === 0;
  const canFold = toCall > 0;
  const canCall = toCall > 0;
  const callAmount = canCall ? Math.min(toCall, seat.chips) : 0;

  let canBet = false;
  let canRaise = false;
  let minBetOrRaiseTo = 0;
  let maxBetOrRaiseTo = 0;
  let canAllIn = false;
  let allInAmount = 0;

  if (seat.chips <= toCall) {
    // Calling already puts the player all-in; cannot bet/raise more.
    canAllIn = true;
    allInAmount = seat.chips;
  } else if (otherActiveWithChips) {
    if (state.currentBet === 0) {
      // Opening bet postflop
      canBet = true;
      minBetOrRaiseTo = Math.min(maxStreetBet, state.bigBlind);
      maxBetOrRaiseTo = maxStreetBet;
      canAllIn = true;
      allInAmount = seat.chips;
    } else if (bettingReopened) {
      // Facing a bet/raise and allowed to raise
      const fullRaiseTo = state.currentBet + state.minRaiseDelta;
      if (maxStreetBet >= fullRaiseTo) {
        canRaise = true;
        minBetOrRaiseTo = fullRaiseTo;
        maxBetOrRaiseTo = maxStreetBet;
      }
      // Even if stack < fullRaiseTo, player may go all-in for an incomplete all-in raise
      canAllIn = true;
      allInAmount = seat.chips;
    }
  }

  return {
    canFold,
    canCheck,
    canCall,
    callAmount,
    canBet,
    canRaise,
    minBetOrRaiseTo,
    maxBetOrRaiseTo,
    canAllIn,
    allInAmount,
  };
}

/**
 * Apply a validated player action to `state`, returning a new immutable `ServerGameState`.
 */
export function applyAction(
  state: ServerGameState,
  seatIndex: number,
  action: PlayerActionRequest
): ServerGameState {
  if (!state.handInProgress || state.street === 'SHOWDOWN') {
    throw new Error('Cannot apply action when hand is not in progress');
  }
  if (state.activeSeatIndex !== seatIndex) {
    throw new Error(
      `It is seat ${state.activeSeatIndex}'s turn, not seat ${seatIndex}'s turn`
    );
  }

  const valid = getValidActions(state, seatIndex);
  const next = cloneServerState(state);
  const seat = next.seats.find((s) => s.seatIndex === seatIndex);
  if (!seat || seat.status !== 'ACTIVE') {
    throw new Error(`Seat ${seatIndex} is not active`);
  }

  const actingStreet = next.street;
  let added = 0;

  switch (action.type) {
    case 'FOLD': {
      if (!valid.canFold) {
        throw new Error(`Seat ${seatIndex} cannot FOLD when able to CHECK`);
      }
      seat.status = 'FOLDED';
      seat.hasActedThisStreet = true;
      if (!next.actedSinceLastFullRaise.includes(seatIndex)) {
        next.actedSinceLastFullRaise.push(seatIndex);
      }
      break;
    }

    case 'CHECK': {
      if (!valid.canCheck) {
        throw new Error(`Seat ${seatIndex} cannot CHECK when facing bet of ${next.currentBet}`);
      }
      seat.hasActedThisStreet = true;
      if (!next.actedSinceLastFullRaise.includes(seatIndex)) {
        next.actedSinceLastFullRaise.push(seatIndex);
      }
      break;
    }

    case 'CALL': {
      if (!valid.canCall) {
        throw new Error(`Seat ${seatIndex} cannot CALL when no bet is faced`);
      }
      added = valid.callAmount;
      seat.chips -= added;
      seat.currentStreetBet += added;
      seat.totalHandContribution += added;
      seat.hasActedThisStreet = true;
      if (seat.chips === 0) {
        seat.status = 'ALL_IN';
      }
      if (!next.actedSinceLastFullRaise.includes(seatIndex)) {
        next.actedSinceLastFullRaise.push(seatIndex);
      }
      break;
    }

    case 'BET': {
      if (!valid.canBet) {
        throw new Error(`Seat ${seatIndex} cannot BET (currentBet=${next.currentBet})`);
      }
      const toAmount = action.amount;
      if (
        typeof toAmount !== 'number' ||
        !Number.isInteger(toAmount) ||
        toAmount < valid.minBetOrRaiseTo ||
        toAmount > valid.maxBetOrRaiseTo
      ) {
        throw new Error(
          `Invalid BET amount ${String(toAmount)}; expected integer in [${valid.minBetOrRaiseTo}, ${valid.maxBetOrRaiseTo}]`
        );
      }

      added = toAmount - seat.currentStreetBet;
      seat.chips -= added;
      seat.currentStreetBet = toAmount;
      seat.totalHandContribution += added;
      seat.hasActedThisStreet = true;
      if (seat.chips === 0) {
        seat.status = 'ALL_IN';
      }

      const increment = toAmount - next.currentBet;
      next.currentBet = toAmount;
      next.streetRaiseCount += 1;

      if (increment >= next.minRaiseDelta) {
        next.minRaiseDelta = increment;
        next.lastFullRaiseSeatIndex = seatIndex;
        next.actedSinceLastFullRaise = [seatIndex];
      } else if (!next.actedSinceLastFullRaise.includes(seatIndex)) {
        next.actedSinceLastFullRaise.push(seatIndex);
      }
      break;
    }

    case 'RAISE': {
      const toAmount = action.amount;
      const maxStreetBet = seat.currentStreetBet + seat.chips;
      const isAllInIncompleteRaise =
        !valid.canRaise &&
        valid.canAllIn &&
        typeof toAmount === 'number' &&
        toAmount === maxStreetBet &&
        maxStreetBet > next.currentBet;

      if (!valid.canRaise && !isAllInIncompleteRaise) {
        throw new Error(`Seat ${seatIndex} cannot RAISE`);
      }
      if (
        typeof toAmount !== 'number' ||
        !Number.isInteger(toAmount) ||
        (!isAllInIncompleteRaise &&
          (toAmount < valid.minBetOrRaiseTo || toAmount > valid.maxBetOrRaiseTo))
      ) {
        throw new Error(
          `Invalid RAISE amount ${String(toAmount)}; expected integer in [${valid.minBetOrRaiseTo}, ${valid.maxBetOrRaiseTo}]`
        );
      }

      added = toAmount - seat.currentStreetBet;
      seat.chips -= added;
      seat.currentStreetBet = toAmount;
      seat.totalHandContribution += added;
      seat.hasActedThisStreet = true;
      if (seat.chips === 0) {
        seat.status = 'ALL_IN';
      }

      const increment = toAmount - next.currentBet;
      next.currentBet = toAmount;
      next.streetRaiseCount += 1;

      if (increment >= next.minRaiseDelta) {
        next.minRaiseDelta = increment;
        next.lastFullRaiseSeatIndex = seatIndex;
        next.actedSinceLastFullRaise = [seatIndex];
      } else if (!next.actedSinceLastFullRaise.includes(seatIndex)) {
        next.actedSinceLastFullRaise.push(seatIndex);
      }
      break;
    }

    case 'ALL_IN': {
      if (!valid.canAllIn) {
        throw new Error(`Seat ${seatIndex} cannot go ALL_IN`);
      }
      added = seat.chips;
      const toAmount = seat.currentStreetBet + added;
      seat.chips = 0;
      seat.currentStreetBet = toAmount;
      seat.totalHandContribution += added;
      seat.hasActedThisStreet = true;
      seat.status = 'ALL_IN';

      if (toAmount > next.currentBet) {
        const increment = toAmount - next.currentBet;
        next.currentBet = toAmount;
        next.streetRaiseCount += 1;

        if (increment >= next.minRaiseDelta) {
          next.minRaiseDelta = increment;
          next.lastFullRaiseSeatIndex = seatIndex;
          next.actedSinceLastFullRaise = [seatIndex];
        } else if (!next.actedSinceLastFullRaise.includes(seatIndex)) {
          next.actedSinceLastFullRaise.push(seatIndex);
        }
      } else if (!next.actedSinceLastFullRaise.includes(seatIndex)) {
        next.actedSinceLastFullRaise.push(seatIndex);
      }
      break;
    }

    default: {
      throw new Error(`Unsupported action type: ${String((action as { type?: unknown }).type)}`);
    }
  }

  const isAllIn = seat.status === 'ALL_IN';
  const logEntry: ActionLogEntry = {
    id: `${next.handNumber}-${actingStreet}-${next.actionLog.length + 1}`,
    handNumber: next.handNumber,
    street: actingStreet,
    seatIndex: seat.seatIndex,
    playerId: seat.playerId,
    playerName: seat.name,
    action: action.type,
    ...(action.type !== 'FOLD' && action.type !== 'CHECK'
      ? { amount: added, totalStreetBet: seat.currentStreetBet }
      : {}),
    ...(isAllIn ? { isAllIn: true } : {}),
    timestamp: Date.now(),
    message: formatActionMessage(seat.name, action.type, added, seat.currentStreetBet, isAllIn),
  };
  next.actionLog.push(logEntry);

  next.pots = calculatePots(next.seats);
  next.totalPot = sumPots(next.pots);
  next.turnDeadlineAt = null;

  // Check if all other players folded
  const nonFolded = getNonFoldedSeats(next.seats);
  if (nonFolded.length === 1) {
    next.showdownResult = resolveFoldWin(next.seats, nonFolded[0], next.pots);
    resetStreetBettingFields(next);
    next.street = 'SHOWDOWN';
    next.handInProgress = false;
    next.activeSeatIndex = null;
    return next;
  }

  // Check if another active player still needs to act on this street
  const nextActive = findNextActingSeat(next, seatIndex);
  if (nextActive !== null) {
    next.activeSeatIndex = nextActive;
    return next;
  }

  // Current betting street complete -> advance street or runout / showdown
  advanceStreetOrShowdown(next);
  return next;
}

/**
 * Project `ServerGameState` to a viewer-safe `PublicGameState`.
 * Strictly strips `deck` and redacts `holeCards` to `null` for every seat except
 * `viewerPlayerId` OR seats explicitly revealed in `showdownResult.revealedHands` at SHOWDOWN.
 */
export function toPublicGameState(
  state: ServerGameState,
  viewerPlayerId: string | null
): PublicGameState {
  const isShowdown = state.street === 'SHOWDOWN' && state.showdownResult !== null;

  const publicSeats: PublicSeatState[] = state.seats.map((seat) => {
    const isViewer = viewerPlayerId !== null && seat.playerId === viewerPlayerId;
    const isRevealedAtShowdown =
      isShowdown && Boolean(state.showdownResult!.revealedHands[seat.seatIndex]);
    const canSeeCards = (isViewer || isRevealedAtShowdown) && seat.holeCards !== null;

    return {
      seatIndex: seat.seatIndex,
      playerId: seat.playerId,
      name: seat.name,
      avatar: seat.avatar,
      chips: seat.chips,
      currentStreetBet: seat.currentStreetBet,
      totalHandContribution: seat.totalHandContribution,
      status: seat.status,
      hasActedThisStreet: seat.hasActedThisStreet,
      isConnected: seat.isConnected,
      isBot: seat.isBot,
      ...(seat.botDifficulty !== undefined ? { botDifficulty: seat.botDifficulty } : {}),
      hasHoleCards: seat.hasHoleCards,
      holeCards: canSeeCards
        ? [cloneCard(seat.holeCards![0]), cloneCard(seat.holeCards![1])]
        : null,
      ...(isRevealedAtShowdown && seat.evaluatedHand
        ? {
            evaluatedHand: {
              ...seat.evaluatedHand,
              tieBreakers: [...seat.evaluatedHand.tieBreakers],
              bestFive: seat.evaluatedHand.bestFive.map(cloneCard) as [
                Card,
                Card,
                Card,
                Card,
                Card,
              ],
            },
          }
        : {}),
    };
  });

  let validActionsForViewer: ValidActions | null = null;
  if (state.handInProgress && state.activeSeatIndex !== null && viewerPlayerId !== null) {
    const activeSeat = state.seats.find((s) => s.seatIndex === state.activeSeatIndex);
    if (activeSeat && activeSeat.playerId === viewerPlayerId) {
      validActionsForViewer = getValidActions(state, activeSeat.seatIndex);
    }
  }

  return {
    handNumber: state.handNumber,
    street: state.street,
    handInProgress: state.handInProgress,
    dealerSeatIndex: state.dealerSeatIndex,
    smallBlindSeatIndex: state.smallBlindSeatIndex,
    bigBlindSeatIndex: state.bigBlindSeatIndex,
    activeSeatIndex: state.activeSeatIndex,
    smallBlind: state.smallBlind,
    bigBlind: state.bigBlind,
    currentBet: state.currentBet,
    minRaiseDelta: state.minRaiseDelta,
    lastFullRaiseSeatIndex: state.lastFullRaiseSeatIndex,
    communityCards: state.communityCards.map(cloneCard),
    pots: state.pots.map(clonePot),
    totalPot: state.totalPot,
    seats: publicSeats,
    actionLog: state.actionLog.map((entry) => ({ ...entry })),
    showdownResult: cloneShowdownResult(state.showdownResult),
    turnDeadlineAt: state.turnDeadlineAt,
    validActionsForViewer,
  };
}

/**
 * Construct a sanitized `BotObservation` for `botSeatIndex` using `toPublicGameState`
 * so no deck state or unrevealed opponent hole cards ever leak to the AI layer.
 */
export function toBotObservation(
  state: ServerGameState,
  botSeatIndex: number,
  opponentStats: Record<string, OpponentSessionStats>
): BotObservation {
  const botSeat = state.seats.find((s) => s.seatIndex === botSeatIndex);
  if (!botSeat) {
    throw new Error(`Bot seat ${botSeatIndex} not found`);
  }
  if (!botSeat.holeCards) {
    throw new Error(`Bot seat ${botSeatIndex} has no hole cards`);
  }

  const publicWithValid = toPublicGameState(state, botSeat.playerId);
  const { validActionsForViewer, ...publicState } = publicWithValid;
  const validActions = validActionsForViewer ?? getValidActions(state, botSeatIndex);

  const clonedStats: Record<string, OpponentSessionStats> = {};
  for (const [playerId, stats] of Object.entries(opponentStats)) {
    clonedStats[playerId] = { ...stats };
  }

  return {
    botSeatIndex,
    botPlayerId: botSeat.playerId,
    botDifficulty: botSeat.botDifficulty ?? 'mid',
    holeCards: [cloneCard(botSeat.holeCards[0]), cloneCard(botSeat.holeCards[1])],
    publicState,
    validActions,
    opponentStats: clonedStats,
    seatPositionMap: getSeatPositionMap(state),
  };
}
