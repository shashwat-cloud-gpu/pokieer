import type {
  BotObservation,
  PlayerActionRequest,
  PublicSeatState,
  ValidActions,
} from '@pokieer/shared';

/**
 * Finds the bot's own PublicSeatState cleanly even with sparse seat indexes.
 */
export function getBotSeat(observation: BotObservation): PublicSeatState {
  const seat = observation.publicState.seats.find(
    (s) => s.seatIndex === observation.botSeatIndex
  );
  if (!seat) {
    throw new Error(
      `Bot seatIndex ${observation.botSeatIndex} not found in publicState.seats`
    );
  }
  return seat;
}

/**
 * Returns active/all-in non-folded opponent seats (never accesses hidden holeCards).
 */
export function getRemainingOpponents(observation: BotObservation): PublicSeatState[] {
  return observation.publicState.seats.filter(
    (s) =>
      s.seatIndex !== observation.botSeatIndex &&
      (s.status === 'ACTIVE' || s.status === 'ALL_IN')
  );
}

/**
 * Returns opponents still capable of betting/acting (`status === 'ACTIVE'`).
 */
export function getActiveActingOpponents(observation: BotObservation): PublicSeatState[] {
  return observation.publicState.seats.filter(
    (s) => s.seatIndex !== observation.botSeatIndex && s.status === 'ACTIVE'
  );
}

/**
 * Computes incremental chips needed to call, effective remaining stack, pot odds, and SPR.
 */
export interface BettingContext {
  pot: number;
  bigBlind: number;
  currentBet: number;
  botStreetBet: number;
  botChips: number;
  toCall: number;
  effectiveStack: number;
  effectiveStackBB: number;
  potOdds: number;
  spr: number;
  mdf: number;
  facingBet: boolean;
  isPreflopUnopenedOrLimped: boolean;
  preflopLimpersCount: number;
  facingRaiseCount: number;
}

export function getBettingContext(observation: BotObservation): BettingContext {
  const { publicState, validActions } = observation;
  const botSeat = getBotSeat(observation);
  const bigBlind = Math.max(1, publicState.bigBlind);
  const pot = Math.max(0, publicState.totalPot);

  const toCall = validActions.canCall
    ? Math.max(0, validActions.callAmount)
    : validActions.canAllIn && !validActions.canCheck && publicState.currentBet > botSeat.currentStreetBet
      ? Math.min(botSeat.chips, publicState.currentBet - botSeat.currentStreetBet)
      : 0;

  const remainingOpps = getRemainingOpponents(observation);
  const maxOppChips = remainingOpps.reduce((max, s) => Math.max(max, s.chips), 0);
  const effectiveStack =
    remainingOpps.length > 0 ? Math.min(botSeat.chips, maxOppChips + Math.max(0, publicState.currentBet - botSeat.currentStreetBet)) : botSeat.chips;

  const effectiveStackBB = effectiveStack / bigBlind;
  const potOdds = toCall > 0 ? toCall / Math.max(1, pot + toCall) : 0;

  // Minimum Defense Frequency = potBeforeFacingBet / (potBeforeFacingBet + bet)
  // Since publicState.totalPot already includes the opponent's bet on this street,
  // totalPot / (totalPot + toCall) aligns with pot / (pot + call) where pot includes current wager,
  // and subtracting toCall yields classic pot_before_bet / (pot_before_bet + toCall).
  const potBeforeCall = Math.max(bigBlind, pot - toCall);
  const mdf = toCall > 0 ? potBeforeCall / Math.max(1, potBeforeCall + toCall) : 1;

  const spr = pot > 0 ? effectiveStack / pot : effectiveStack / bigBlind;

  // Count raises in current hand on current street from public actionLog
  const currentHandStreetLogs = publicState.actionLog.filter(
    (e) => e.handNumber === publicState.handNumber && e.street === publicState.street
  );
  let facingRaiseCount = 0;
  let preflopLimpersCount = 0;
  let runningStreetMax = publicState.street === 'PREFLOP' ? bigBlind : 0;
  for (const entry of currentHandStreetLogs) {
    if (entry.action === 'BET' || entry.action === 'RAISE') {
      facingRaiseCount += 1;
      if (entry.totalStreetBet !== undefined && entry.totalStreetBet > runningStreetMax) {
        runningStreetMax = entry.totalStreetBet;
      }
    } else if (
      entry.action === 'ALL_IN' &&
      entry.totalStreetBet !== undefined &&
      entry.totalStreetBet > runningStreetMax
    ) {
      facingRaiseCount += 1;
      runningStreetMax = entry.totalStreetBet;
    } else {
      if (
        publicState.street === 'PREFLOP' &&
        facingRaiseCount === 0 &&
        entry.action === 'CALL'
      ) {
        preflopLimpersCount += 1;
      }
      if (entry.totalStreetBet !== undefined && entry.totalStreetBet > runningStreetMax) {
        runningStreetMax = entry.totalStreetBet;
      }
    }
  }

  const isPreflopUnopenedOrLimped =
    publicState.street === 'PREFLOP' &&
    facingRaiseCount === 0 &&
    publicState.currentBet <= bigBlind;

  return {
    pot,
    bigBlind,
    currentBet: publicState.currentBet,
    botStreetBet: botSeat.currentStreetBet,
    botChips: botSeat.chips,
    toCall,
    effectiveStack,
    effectiveStackBB,
    potOdds,
    spr,
    mdf,
    facingBet: toCall > 0,
    isPreflopUnopenedOrLimped,
    preflopLimpersCount,
    facingRaiseCount,
  };
}

/**
 * Computes a target total street bet `toAmount` from a desired pot fraction,
 * clamped within [validActions.minBetOrRaiseTo, validActions.maxBetOrRaiseTo].
 */
export function computePotFractionBetTo(
  observation: BotObservation,
  potFraction: number
): number {
  const { publicState, validActions } = observation;
  const botSeat = getBotSeat(observation);
  const toCall = validActions.canCall ? validActions.callAmount : 0;

  let desiredToAmount: number;
  if (validActions.canBet) {
    desiredToAmount = Math.round(Math.max(publicState.bigBlind, publicState.totalPot * potFraction));
  } else {
    // Facing a bet/raise: pot-sized raise = currentBet + (potAfterCall * potFraction)
    const potAfterCall = publicState.totalPot + toCall;
    desiredToAmount = Math.round(
      botSeat.currentStreetBet + toCall + potAfterCall * potFraction
    );
  }

  return clampToRange(
    desiredToAmount,
    validActions.minBetOrRaiseTo,
    validActions.maxBetOrRaiseTo
  );
}

/**
 * Clamps an integer between [min, max] safely even if min > max due to short-stack limits.
 */
export function clampToRange(value: number, min: number, max: number): number {
  const rounded = Math.round(value);
  if (max <= min) return Math.round(max);
  return Math.max(Math.round(min), Math.min(Math.round(max), rounded));
}

/**
 * Guarantees the returned PlayerActionRequest is 100% legal under `validActions`.
 * Enforces `BET`/`RAISE` `amount` as total street bet `toAmount` clamped in
 * `[validActions.minBetOrRaiseTo, validActions.maxBetOrRaiseTo]`.
 */
export function finalizeAction(
  requested: PlayerActionRequest,
  validActions: ValidActions
): PlayerActionRequest {
  const { type, amount } = requested;

  if (type === 'FOLD') {
    // Never fold if checking is free
    if (validActions.canCheck) {
      return { type: 'CHECK' };
    }
    if (validActions.canFold) {
      return { type: 'FOLD' };
    }
    if (validActions.canCall) {
      return { type: 'CALL' };
    }
    if (validActions.canAllIn) {
      return { type: 'ALL_IN', amount: validActions.allInAmount };
    }
    return { type: 'FOLD' };
  }

  if (type === 'CHECK') {
    if (validActions.canCheck) {
      return { type: 'CHECK' };
    }
    if (validActions.canCall) {
      return { type: 'CALL' };
    }
    if (validActions.canFold) {
      return { type: 'FOLD' };
    }
    if (validActions.canAllIn) {
      return { type: 'ALL_IN', amount: validActions.allInAmount };
    }
    return { type: 'CHECK' };
  }

  if (type === 'CALL') {
    if (validActions.canCall) {
      return { type: 'CALL' };
    }
    if (validActions.canCheck) {
      return { type: 'CHECK' };
    }
    if (validActions.canAllIn) {
      return { type: 'ALL_IN', amount: validActions.allInAmount };
    }
    if (validActions.canFold) {
      return { type: 'FOLD' };
    }
    return { type: 'CALL' };
  }

  if (type === 'ALL_IN') {
    if (validActions.canAllIn) {
      return { type: 'ALL_IN', amount: validActions.allInAmount };
    }
    if (validActions.canRaise) {
      return { type: 'RAISE', amount: Math.round(validActions.maxBetOrRaiseTo) };
    }
    if (validActions.canBet) {
      return { type: 'BET', amount: Math.round(validActions.maxBetOrRaiseTo) };
    }
    if (validActions.canCall) {
      return { type: 'CALL' };
    }
    if (validActions.canCheck) {
      return { type: 'CHECK' };
    }
    return { type: 'FOLD' };
  }

  // BET or RAISE
  const rawTarget = amount ?? validActions.minBetOrRaiseTo;
  const clampedTarget = clampToRange(
    rawTarget,
    validActions.minBetOrRaiseTo,
    validActions.maxBetOrRaiseTo
  );

  if (type === 'BET') {
    if (validActions.canBet) {
      return { type: 'BET', amount: clampedTarget };
    }
    if (validActions.canRaise) {
      return { type: 'RAISE', amount: clampedTarget };
    }
  } else if (type === 'RAISE') {
    if (validActions.canRaise) {
      return { type: 'RAISE', amount: clampedTarget };
    }
    if (validActions.canBet) {
      return { type: 'BET', amount: clampedTarget };
    }
  }

  // Fallback when betting/raising is disallowed (e.g., short stack or non-reopened raise)
  if (validActions.canAllIn) {
    return { type: 'ALL_IN', amount: validActions.allInAmount };
  }
  if (validActions.canCall) {
    return { type: 'CALL' };
  }
  if (validActions.canCheck) {
    return { type: 'CHECK' };
  }
  return { type: 'FOLD' };
}
