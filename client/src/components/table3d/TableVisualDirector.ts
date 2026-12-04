import type { PublicGameState } from '@pokieer/shared';
import { soundEngine } from '../../utils/soundEngine';
import { decomposeChips, type ChipDenom } from './chipUtils';
import {
  getCenterPotPos,
  getPotClusterPos,
  getSlotForVisualSeat,
  orderSeatsForViewer,
  type SeatSlot3D,
} from './tableLayout';

export interface ChipFlight {
  id: string;
  kind: 'bet' | 'sweep' | 'payout';
  from: [number, number, number];
  to: [number, number, number];
  chips: ChipDenom[];
  isStackPush: boolean;
  startTime: number;
  durationMs: number;
  arcHeight: number;
}

export interface ActionPill {
  label: string;
  tone: 'fold' | 'check' | 'call' | 'raise' | 'allin';
  expiresAt: number;
}

export interface CameraPulse {
  type: 'allin' | 'showdown';
  startTime: number;
  durationMs: number;
}

export interface VisualDirectorSnapshot {
  flights: ChipFlight[];
  holeDealStartBySeat: Map<number, number>;
  foldStartBySeat: Map<number, number>;
  communityDealStart: number[];
  showdownFlipStart: number | null;
  cameraPulse: CameraPulse | null;
  actionPillsBySeat: Map<number, ActionPill>;
}

let flightCounter = 0;
function nextFlightId(prefix: string): string {
  flightCounter += 1;
  return `${prefix}-${flightCounter}`;
}

function getSeatSlotMap(
  game: PublicGameState,
  viewerPlayerId: string | null
): Map<number, SeatSlot3D> {
  const ordered = orderSeatsForViewer(game.seats, viewerPlayerId);
  const map = new Map<number, SeatSlot3D>();
  ordered.forEach((seat, visualIdx) => {
    map.set(seat.seatIndex, getSlotForVisualSeat(visualIdx, ordered.length));
  });
  return map;
}

export class TableVisualDirector {
  private prevState: PublicGameState | null = null;
  private prevViewerId: string | null = null;
  private processedLogIds = new Set<string>();

  private flights: ChipFlight[] = [];
  private holeDealStartBySeat = new Map<number, number>();
  private foldStartBySeat = new Map<number, number>();
  private communityDealStart: number[] = [];
  private showdownFlipStart: number | null = null;
  private cameraPulse: CameraPulse | null = null;
  private actionPillsBySeat = new Map<number, ActionPill>();

  public reset(): void {
    this.prevState = null;
    this.prevViewerId = null;
    this.processedLogIds.clear();
    this.flights = [];
    this.holeDealStartBySeat.clear();
    this.foldStartBySeat.clear();
    this.communityDealStart = [];
    this.showdownFlipStart = null;
    this.cameraPulse = null;
    this.actionPillsBySeat.clear();
  }

  public pruneExpired(now = performance.now()): void {
    this.flights = this.flights.filter((f) => now < f.startTime + f.durationMs + 40);
    if (this.cameraPulse && now > this.cameraPulse.startTime + this.cameraPulse.durationMs) {
      this.cameraPulse = null;
    }
    for (const [seatIdx, pill] of this.actionPillsBySeat.entries()) {
      if (now > pill.expiresAt) {
        this.actionPillsBySeat.delete(seatIdx);
      }
    }
  }

  /**
   * Idempotent synchronous ingest: safe to call inside useMemo during render so
   * 3D cards & chips receive updated animations on the exact frame state arrives.
   */
  public ingestIfNeeded(next: PublicGameState, viewerPlayerId: string | null): void {
    if (this.prevState === next && this.prevViewerId === viewerPlayerId) {
      return;
    }
    this.ingest(next, viewerPlayerId);
  }

  public ingest(next: PublicGameState, viewerPlayerId: string | null): void {
    const now = performance.now();
    this.pruneExpired(now);

    const prev = this.prevState;
    this.prevViewerId = viewerPlayerId;
    const slotBySeat = getSeatSlotMap(next, viewerPlayerId);

    const isNewHand = !prev || prev.handNumber !== next.handNumber;

    if (isNewHand) {
      this.processedLogIds.clear();
      this.flights = [];
      this.holeDealStartBySeat.clear();
      this.foldStartBySeat.clear();
      this.communityDealStart = [];
      this.showdownFlipStart = null;
      this.actionPillsBySeat.clear();

      const dealtSeats = next.seats.filter((s) => s.hasHoleCards);
      dealtSeats.forEach((seat, idx) => {
        const delay = idx * 65;
        this.holeDealStartBySeat.set(seat.seatIndex, now + delay);
        if (next.handInProgress) {
          soundEngine.playCardFlick(delay);
        }
      });

      let blindSoundPlayed = false;
      for (const seat of next.seats) {
        if (seat.currentStreetBet > 0) {
          const slot = slotBySeat.get(seat.seatIndex);
          if (slot) {
            this.flights.push({
              id: nextFlightId('blind'),
              kind: 'bet',
              from: slot.stackPos,
              to: slot.betPos,
              chips: decomposeChips(seat.currentStreetBet, 8),
              isStackPush: false,
              startTime: now + 120,
              durationMs: 360,
              arcHeight: 0.2,
            });
            if (!blindSoundPlayed && next.handInProgress) {
              soundEngine.playChipClack(2, false);
              blindSoundPlayed = true;
            }
          }
        }
      }

      for (let i = 0; i < next.communityCards.length; i++) {
        this.communityDealStart[i] = now - 800;
      }

      if (next.showdownResult && !next.showdownResult.wonWithoutShowdown) {
        this.showdownFlipStart = now - 800;
      }

      this.prevState = next;
      return;
    }

    if (this.flights.length >= 6) {
      for (const f of this.flights) {
        f.durationMs = Math.min(f.durationMs, 180);
      }
      if (this.flights.length > 16) {
        this.flights = this.flights.slice(-12);
      }
    }

    const newLogs = next.actionLog.filter((entry) => !this.processedLogIds.has(entry.id));
    for (const entry of newLogs) {
      this.processedLogIds.add(entry.id);
      const seat = next.seats.find((s) => s.seatIndex === entry.seatIndex);
      const slot = slotBySeat.get(entry.seatIndex);

      if (entry.action === 'CHECK') {
        soundEngine.playCheckTap();
        this.actionPillsBySeat.set(entry.seatIndex, {
          label: 'CHECK',
          tone: 'check',
          expiresAt: now + 2200,
        });
      } else if (entry.action === 'FOLD') {
        soundEngine.playFoldThud();
        this.foldStartBySeat.set(entry.seatIndex, now);
        this.actionPillsBySeat.set(entry.seatIndex, {
          label: 'FOLD',
          tone: 'fold',
          expiresAt: now + 2200,
        });
      } else if (
        entry.action === 'CALL' ||
        entry.action === 'BET' ||
        entry.action === 'RAISE' ||
        entry.action === 'ALL_IN'
      ) {
        const added = entry.amount ?? 0;
        const isAllIn = Boolean(entry.isAllIn || entry.action === 'ALL_IN');
        const isLargeBet = added >= next.bigBlind * 4 || isAllIn;

        if (slot && added > 0) {
          this.flights.push({
            id: nextFlightId('bet'),
            kind: 'bet',
            from: slot.stackPos,
            to: slot.betPos,
            chips: decomposeChips(added, isLargeBet ? 18 : 10),
            isStackPush: isLargeBet,
            startTime: now,
            durationMs: isLargeBet ? 420 : 330,
            arcHeight: isLargeBet ? 0.14 : 0.24,
          });
          soundEngine.playChipClack(isLargeBet ? 4 : 2, isLargeBet);
        }

        if (isAllIn) {
          this.cameraPulse = { type: 'allin', startTime: now, durationMs: 650 };
          this.actionPillsBySeat.set(entry.seatIndex, {
            label: `ALL-IN ${seat?.currentStreetBet ?? added}`,
            tone: 'allin',
            expiresAt: now + 2800,
          });
        } else if (entry.action === 'CALL') {
          this.actionPillsBySeat.set(entry.seatIndex, {
            label: `CALL ${added}`,
            tone: 'call',
            expiresAt: now + 2200,
          });
        } else if (entry.action === 'BET') {
          this.actionPillsBySeat.set(entry.seatIndex, {
            label: `BET ${entry.totalStreetBet ?? added}`,
            tone: 'raise',
            expiresAt: now + 2200,
          });
        } else {
          this.actionPillsBySeat.set(entry.seatIndex, {
            label: `RAISE ${entry.totalStreetBet ?? added}`,
            tone: 'raise',
            expiresAt: now + 2200,
          });
        }
      }
    }

    const streetChanged = prev.street !== next.street;
    if (streetChanged) {
      const centerPotPos = getCenterPotPos(next.seats.length);
      let sweptAny = false;
      for (const prevSeat of prev.seats) {
        if (prevSeat.currentStreetBet > 0) {
          const slot = slotBySeat.get(prevSeat.seatIndex);
          if (slot) {
            this.flights.push({
              id: nextFlightId('sweep'),
              kind: 'sweep',
              from: slot.betPos,
              to: centerPotPos,
              chips: decomposeChips(prevSeat.currentStreetBet, 10),
              isStackPush: true,
              startTime: now,
              durationMs: 380,
              arcHeight: 0.14,
            });
            sweptAny = true;
          }
        }
      }
      if (sweptAny) {
        soundEngine.playChipClack(4, true);
      }
    }

    if (next.communityCards.length > prev.communityCards.length) {
      const startIdx = prev.communityCards.length;
      for (let i = startIdx; i < next.communityCards.length; i++) {
        const offset = (i - startIdx) * 110;
        this.communityDealStart[i] = now + offset;
        soundEngine.playCardFlick(offset);
      }
    }

    if (!prev.showdownResult && next.showdownResult) {
      if (!next.showdownResult.wonWithoutShowdown) {
        this.showdownFlipStart = now;
        this.cameraPulse = { type: 'showdown', startTime: now, durationMs: 850 };
        soundEngine.playCardFlick(60);
      }

      const payouts = next.showdownResult.payouts;
      payouts.forEach((payout, potIdx) => {
        const potOrigin = getPotClusterPos(potIdx, payouts.length, next.seats.length);
        const winnerCount = Math.max(1, payout.winnerSeatIndexes.length);
        const share = Math.floor(payout.amount / winnerCount);
        payout.winnerSeatIndexes.forEach((winnerSeatIdx, wIdx) => {
          const slot = slotBySeat.get(winnerSeatIdx);
          if (slot) {
            this.flights.push({
              id: nextFlightId('payout'),
              kind: 'payout',
              from: potOrigin,
              to: slot.stackPos,
              chips: decomposeChips(share, 14),
              isStackPush: true,
              startTime: now + 260 + potIdx * 120 + wIdx * 60,
              durationMs: 560,
              arcHeight: 0.18,
            });
          }
        });
      });

      soundEngine.playWinChime();
    }

    for (const seat of next.seats) {
      const prevSeat = prev.seats.find((s) => s.seatIndex === seat.seatIndex);
      if (
        prevSeat &&
        prevSeat.status !== 'FOLDED' &&
        seat.status === 'FOLDED' &&
        !this.foldStartBySeat.has(seat.seatIndex)
      ) {
        this.foldStartBySeat.set(seat.seatIndex, now);
      }
    }

    this.prevState = next;
  }

  public getSnapshot(now = performance.now()): VisualDirectorSnapshot {
    this.pruneExpired(now);
    return {
      flights: this.flights,
      holeDealStartBySeat: this.holeDealStartBySeat,
      foldStartBySeat: this.foldStartBySeat,
      communityDealStart: this.communityDealStart,
      showdownFlipStart: this.showdownFlipStart,
      cameraPulse: this.cameraPulse,
      actionPillsBySeat: this.actionPillsBySeat,
    };
  }
}
