import { useMemo, useState, type CSSProperties } from 'react';
import {
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  Clock,
  Coins,
  History,
  Layers,
  Lightbulb,
  RefreshCw,
  Trophy,
  X,
} from 'lucide-react';
import type {
  Card,
  HandCategory,
  PlayerActionRequest,
  PublicSeatState,
  RoomState,
} from '@pokieer/shared';
import { evaluateBestHand } from '@pokieer/shared/evaluator';
import type { CountdownState } from '../hooks/usePokerSocket';
import { PlayingCard } from './PlayingCard';
import { SeatPod } from './SeatPod';
import { ActionBar } from './ActionBar';
import { HandHierarchyPanel } from './HandHierarchyPanel';
import { formatChips, isCardInList } from '../utils/cards';

interface PokerTableScreenProps {
  roomState: RoomState;
  viewerPlayerId: string | null;
  countdown: CountdownState | null;
  beginnerAssistActive: boolean;
  onSendAction: (action: PlayerActionRequest) => void;
  onRebuy: () => void;
  onReturnToLobby: () => void;
}

interface SeatSlotConfig {
  style: CSSProperties;
  cardsPlacement: 'above' | 'below';
}

/**
 * Anchor-safe oval seat slots clockwise from bottom-center (index 0).
 * Top-row seats anchor from `top` with `cardsPlacement: 'below'` so hole cards
 * point inward toward the felt and never clip under the header on any monitor.
 */
const OVAL_SLOTS: SeatSlotConfig[] = [
  // 0: Bottom center (Viewer)
  {
    style: { left: '50%', bottom: '2px', transform: 'translateX(-50%)' },
    cardsPlacement: 'above',
  },
  // 1: Bottom-left
  {
    style: { left: '12%', bottom: '7%', transform: 'translateX(-50%)' },
    cardsPlacement: 'above',
  },
  // 2: Mid-left
  {
    style: { left: '6px', top: '50%', transform: 'translateY(-50%)' },
    cardsPlacement: 'above',
  },
  // 3: Top-left
  {
    style: { left: '12%', top: '5%', transform: 'translateX(-50%)' },
    cardsPlacement: 'below',
  },
  // 4: Top-center-left
  {
    style: { left: '37%', top: '2px', transform: 'translateX(-50%)' },
    cardsPlacement: 'below',
  },
  // 5: Top-center-right
  {
    style: { left: '63%', top: '2px', transform: 'translateX(-50%)' },
    cardsPlacement: 'below',
  },
  // 6: Top-right
  {
    style: { left: '88%', top: '5%', transform: 'translateX(-50%)' },
    cardsPlacement: 'below',
  },
  // 7: Mid-right
  {
    style: { right: '6px', top: '50%', transform: 'translateY(-50%)' },
    cardsPlacement: 'above',
  },
  // 8: Bottom-right
  {
    style: { left: '88%', bottom: '7%', transform: 'translateX(-50%)' },
    cardsPlacement: 'above',
  },
];

function getOvalSlotMap(seatCount: number): number[] {
  switch (seatCount) {
    case 2:
      return [0, 4];
    case 3:
      return [0, 3, 6];
    case 4:
      return [0, 2, 4, 7];
    case 5:
      return [0, 2, 4, 5, 7];
    case 6:
      return [0, 1, 3, 4, 6, 8];
    case 7:
      return [0, 1, 3, 4, 5, 6, 8];
    case 8:
      return [0, 1, 2, 3, 5, 6, 7, 8];
    default:
      return [0, 1, 2, 3, 4, 5, 6, 7, 8];
  }
}

/**
 * Detects flush / straight draw potential from the viewer's own visible cards before the river.
 */
function detectDrawCategories(
  cards: Card[],
  currentCategory: HandCategory | null
): HandCategory[] {
  if (cards.length < 5 || cards.length >= 7) return [];
  const draws: HandCategory[] = [];

  const suitCounts = new Map<string, number>();
  for (const c of cards) {
    suitCounts.set(c.suit, (suitCounts.get(c.suit) ?? 0) + 1);
  }
  const hasFlushDraw = Array.from(suitCounts.values()).some((n) => n === 4);
  if (
    hasFlushDraw &&
    currentCategory !== 'FLUSH' &&
    currentCategory !== 'FULL_HOUSE' &&
    currentCategory !== 'FOUR_OF_A_KIND' &&
    currentCategory !== 'STRAIGHT_FLUSH' &&
    currentCategory !== 'ROYAL_FLUSH'
  ) {
    draws.push('FLUSH');
  }

  const rankSet = new Set<number>(cards.map((c) => c.rank));
  if (rankSet.has(14)) rankSet.add(1);
  let hasStraightDraw = false;
  for (let low = 1; low <= 10; low++) {
    let present = 0;
    for (let r = low; r < low + 5; r++) {
      if (rankSet.has(r)) present++;
    }
    if (present === 4) {
      hasStraightDraw = true;
      break;
    }
  }
  if (
    hasStraightDraw &&
    currentCategory !== 'STRAIGHT' &&
    currentCategory !== 'FLUSH' &&
    currentCategory !== 'FULL_HOUSE' &&
    currentCategory !== 'FOUR_OF_A_KIND' &&
    currentCategory !== 'STRAIGHT_FLUSH' &&
    currentCategory !== 'ROYAL_FLUSH'
  ) {
    draws.push('STRAIGHT');
  }

  return draws;
}

export function PokerTableScreen({
  roomState,
  viewerPlayerId,
  countdown,
  beginnerAssistActive,
  onSendAction,
  onRebuy,
  onReturnToLobby,
}: PokerTableScreenProps) {
  const [showLog, setShowLog] = useState(false);
  const [showMobileHierarchy, setShowMobileHierarchy] = useState(false);

  const game = roomState.gameState;
  const isHost = roomState.hostPlayerId === viewerPlayerId;

  const viewerSeat = useMemo(
    () => game?.seats.find((s) => s.playerId === viewerPlayerId) ?? null,
    [game, viewerPlayerId]
  );

  const lobbyViewerSeat = useMemo(
    () =>
      roomState.seats.find(
        (s) => s !== null && s.playerId === viewerPlayerId
      ) ?? null,
    [roomState.seats, viewerPlayerId]
  );

  const orderedSeats = useMemo(() => {
    if (!game) return [];
    const seats = game.seats;
    const viewerIdx = seats.findIndex((s) => s.playerId === viewerPlayerId);
    if (viewerIdx <= 0) return seats;
    return [...seats.slice(viewerIdx), ...seats.slice(0, viewerIdx)];
  }, [game, viewerPlayerId]);

  const slotMap = useMemo(
    () => getOvalSlotMap(orderedSeats.length),
    [orderedSeats.length]
  );

  const activeSeat = useMemo(
    () =>
      game?.activeSeatIndex !== null && game?.activeSeatIndex !== undefined
        ? game.seats.find((s) => s.seatIndex === game.activeSeatIndex) ?? null
        : null,
    [game]
  );

  const showdownInfo = useMemo(() => {
    const payoutBySeat = new Map<number, number>();
    const winningCards: Card[] = [];

    if (!game?.showdownResult) {
      return { payoutBySeat, winningCards };
    }

    for (const payout of game.showdownResult.payouts) {
      const count = Math.max(1, payout.winnerSeatIndexes.length);
      const baseShare = Math.floor(payout.amount / count);
      const remainder = payout.amount % count;
      payout.winnerSeatIndexes.forEach((seatIdx, idx) => {
        const share = baseShare + (idx < remainder ? 1 : 0);
        payoutBySeat.set(seatIdx, (payoutBySeat.get(seatIdx) ?? 0) + share);
      });
      if (payout.winningHand?.bestFive) {
        for (const c of payout.winningHand.bestFive) {
          if (!isCardInList(c, winningCards)) {
            winningCards.push(c);
          }
        }
      }
    }
    return { payoutBySeat, winningCards };
  }, [game?.showdownResult]);

  const viewerEvaluation = useMemo(() => {
    if (!game || !viewerSeat?.holeCards) {
      return null;
    }
    const availableCards = [...viewerSeat.holeCards, ...game.communityCards];
    const evaluated =
      availableCards.length >= 5 ? evaluateBestHand(availableCards) : null;
    const isPocketPair =
      viewerSeat.holeCards[0].rank === viewerSeat.holeCards[1].rank;
    const isSuited =
      viewerSeat.holeCards[0].suit === viewerSeat.holeCards[1].suit;
    const preflopCategory: HandCategory | null =
      availableCards.length === 2 ? (isPocketPair ? 'ONE_PAIR' : 'HIGH_CARD') : null;
    const preflopNote =
      availableCards.length === 2
        ? isPocketPair
          ? 'Pocket Pair (Pre-Flop)'
          : isSuited
          ? 'Suited Hole Cards (Pre-Flop)'
          : 'Unpaired Hole Cards (Pre-Flop)'
        : null;

    const currentCategory = evaluated?.category ?? preflopCategory;
    const drawCategories = detectDrawCategories(availableCards, currentCategory);

    let potOddsPct: number | null = null;
    const callAmount = game.validActionsForViewer?.callAmount ?? 0;
    if (game.validActionsForViewer?.canCall && callAmount > 0) {
      potOddsPct = (callAmount / (game.totalPot + callAmount)) * 100;
    }

    return {
      evaluated,
      currentCategory,
      preflopNote,
      drawCategories,
      potOddsPct,
      callAmount,
    };
  }, [game, viewerSeat]);

  const showAssistBar =
    beginnerAssistActive &&
    roomState.settings.beginnerAssistEnabled &&
    viewerEvaluation !== null;

  if (!game) {
    return (
      <div className="flex flex-1 items-center justify-center text-stone-400">
        Loading table state...
      </div>
    );
  }

  const boardHighlightedCards: Card[] =
    showdownInfo.winningCards.length > 0
      ? showdownInfo.winningCards
      : showAssistBar && viewerEvaluation?.evaluated
      ? viewerEvaluation.evaluated.bestFive
      : [];

  const canRebuy =
    roomState.settings.allowRebuy &&
    lobbyViewerSeat !== null &&
    !lobbyViewerSeat.isBot &&
    !lobbyViewerSeat.isSpectator &&
    lobbyViewerSeat.chips <= 0 &&
    roomState.status !== 'LOBBY';

  const renderSeat = (
    seat: PublicSeatState,
    cardsPlacement: 'above' | 'below' = 'above'
  ) => {
    const isViewer = seat.playerId === viewerPlayerId;
    const isActiveTurn = game.activeSeatIndex === seat.seatIndex;
    const payout = showdownInfo.payoutBySeat.get(seat.seatIndex);
    const revealed = game.showdownResult?.revealedHands[seat.seatIndex];

    let seatHighlighted: Card[] = [];
    if (game.showdownResult && payout && payout > 0) {
      const winnerPayout = game.showdownResult.payouts.find((p) =>
        p.winnerSeatIndexes.includes(seat.seatIndex)
      );
      seatHighlighted = winnerPayout?.winningHand?.bestFive ?? [];
    } else if (isViewer && showAssistBar && viewerEvaluation?.evaluated) {
      seatHighlighted = viewerEvaluation.evaluated.bestFive;
    }

    return (
      <SeatPod
        seat={seat}
        isViewer={isViewer}
        isActiveTurn={isActiveTurn}
        isDealer={game.dealerSeatIndex === seat.seatIndex}
        isSmallBlind={game.smallBlindSeatIndex === seat.seatIndex}
        isBigBlind={game.bigBlindSeatIndex === seat.seatIndex}
        turnDeadlineAt={game.turnDeadlineAt}
        turnTimerSeconds={roomState.settings.turnTimerSeconds}
        highlightedCards={seatHighlighted}
        payoutAmount={payout}
        showdownHandLabel={revealed?.evaluatedHand.shortLabel}
        cardsPlacement={cardsPlacement}
      />
    );
  };

  return (
    <div className="w-full max-w-[2000px] mx-auto flex-1 min-h-0 flex flex-col px-3 sm:px-5 py-2.5 gap-2.5">
      {/* Main 3-Zone Full-Screen Workspace */}
      <div className="flex-1 min-h-0 flex flex-col lg:flex-row items-stretch gap-3.5">
        {/* LEFT: Fluid-Width Poker Hands Ladder (~16% of monitor width) */}
        <div className="hidden lg:block w-[clamp(228px,16.5vw,308px)] shrink-0 h-full min-h-0">
          <HandHierarchyPanel
            currentCategory={viewerEvaluation?.currentCategory}
            currentLabel={viewerEvaluation?.evaluated?.label}
            preflopNote={viewerEvaluation?.preflopNote}
            drawCategories={viewerEvaluation?.drawCategories}
          />
        </div>

        {/* Mobile/Tablet Hierarchy Drawer */}
        {showMobileHierarchy && (
          <div className="fixed inset-0 z-50 flex lg:hidden bg-black/75">
            <div className="w-72 max-w-[85vw] bg-[#13161c] border-r border-white/10 p-3 overflow-y-auto">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-bold uppercase tracking-wider text-stone-300">
                  Hand Rankings
                </span>
                <button
                  type="button"
                  onClick={() => setShowMobileHierarchy(false)}
                  className="rounded p-1 text-stone-400 hover:text-white cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <HandHierarchyPanel
                compact
                currentCategory={viewerEvaluation?.currentCategory}
                currentLabel={viewerEvaluation?.evaluated?.label}
                preflopNote={viewerEvaluation?.preflopNote}
                drawCategories={viewerEvaluation?.drawCategories}
              />
            </div>
            <div
              className="flex-1"
              onClick={() => setShowMobileHierarchy(false)}
            />
          </div>
        )}

        {/* CENTER: Quiet Table Controls + Full-Stage Felt + Steady Action Dock */}
        <div className="flex-1 min-w-0 min-h-0 flex flex-col justify-between gap-2">
          {/* Quiet Top Bar */}
          <div className="shrink-0 flex flex-wrap items-center justify-between gap-2">
            {/* Mobile-only Hand & Blinds summary (desktop shows this cleanly in Header) */}
            <div className="flex md:hidden items-center gap-2 text-xs text-stone-300">
              <span className="font-semibold">Hand #{game.handNumber}</span>
              <span className="text-stone-600">•</span>
              <span className="font-mono text-[#e5be6d]">
                {formatChips(game.smallBlind)}/{formatChips(game.bigBlind)}
              </span>
            </div>
            <div className="hidden md:block" />

            <div className="flex items-center gap-1.5">
              {canRebuy && (
                <button
                  type="button"
                  onClick={onRebuy}
                  className="btn-tactile inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 px-3 py-1 text-xs font-semibold text-white shadow cursor-pointer"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Re-buy ({formatChips(roomState.settings.startingChips)})
                </button>
              )}

              <button
                type="button"
                onClick={() => setShowMobileHierarchy((v) => !v)}
                className="lg:hidden btn-tactile inline-flex items-center gap-1.5 rounded-lg border border-white/[0.08] bg-white/[0.04] hover:bg-white/[0.08] px-2.5 py-1 text-xs font-medium text-stone-200 cursor-pointer"
              >
                <Layers className="h-3.5 w-3.5 text-[#d4a853]" />
                <span>Hands</span>
              </button>

              {isHost && (
                <button
                  type="button"
                  onClick={onReturnToLobby}
                  className="btn-tactile inline-flex items-center gap-1.5 rounded-lg border border-white/[0.08] bg-white/[0.04] hover:bg-white/[0.08] px-2.5 py-1 text-xs font-medium text-stone-300 cursor-pointer"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  <span>Lobby</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => setShowLog((v) => !v)}
                className={`btn-tactile inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium cursor-pointer ${
                  showLog
                    ? 'border-emerald-500/45 bg-emerald-500/12 text-emerald-200'
                    : 'border-white/[0.08] bg-white/[0.04] hover:bg-white/[0.08] text-stone-300'
                }`}
              >
                <History className="h-3.5 w-3.5 text-emerald-400" />
                <span className="hidden sm:inline">History</span>
                {showLog ? (
                  <ChevronUp className="h-3.5 w-3.5" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5" />
                )}
              </button>
            </div>
          </div>

          {/* Mobile Opponent Grid (< md) */}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 md:hidden">
            {orderedSeats
              .filter((s) => s.playerId !== viewerPlayerId)
              .map((seat) => (
                <div key={seat.playerId} className="flex justify-center">
                  {renderSeat(seat, 'above')}
                </div>
              ))}
          </div>

          {/* Responsive Fluid-Percentage Oval Felt Stage */}
          <div className="relative flex-1 min-h-[240px] md:min-h-[320px] flex items-center justify-center">
            <div className="relative w-full h-full max-w-[1440px] md:py-[clamp(48px,7vh,88px)] md:px-[clamp(68px,6.8vw,140px)]">
              {/* Padded Leather Rail + Woven Emerald Baize */}
              <div className="felt-rail relative h-full w-full rounded-[44px] md:rounded-[9999px] p-3 sm:p-4">
                <div className="felt-surface relative h-full w-full rounded-[36px] md:rounded-[9999px] flex flex-col items-center justify-center px-4 py-5 border border-white/[0.07] overflow-hidden">
                  {/* Subtle Recessed Inner Felt Line & Quiet Club Watermark */}
                  <div className="pointer-events-none absolute inset-4 md:inset-6 rounded-[28px] md:rounded-[9999px] border border-[#d4a853]/18" />
                  <div className="pointer-events-none select-none absolute top-[17%] text-[10px] sm:text-xs font-bold tracking-[0.4em] uppercase text-white/[0.07]">
                    PokieeR • No-Limit Hold&apos;em
                  </div>

                  {/* Street & Pot Indicator */}
                  <div className="relative z-10 flex flex-wrap items-center justify-center gap-2.5 mb-3">
                    <span className="text-[11px] font-bold uppercase tracking-[0.2em] text-emerald-200/75">
                      {game.street}
                    </span>
                    <span className="h-3 w-px bg-white/15" />
                    <div className="inline-flex items-center gap-1.5 rounded-full border border-[#d4a853]/45 bg-black/55 px-3.5 py-0.5 shadow-md">
                      <Coins className="h-3.5 w-3.5 text-[#d4a853]" />
                      <span className="text-[11px] font-medium text-stone-300">Pot</span>
                      <span className="font-mono text-sm sm:text-base font-bold text-[#e5be6d] tabular-nums">
                        {formatChips(game.totalPot)}
                      </span>
                    </div>
                  </div>

                  {/* Main / Side Pots */}
                  {game.pots.length > 1 && (
                    <div className="relative z-10 flex flex-wrap items-center justify-center gap-1.5 mb-2.5">
                      {game.pots.map((pot, idx) => (
                        <span
                          key={pot.id}
                          className="rounded-full bg-black/55 border border-white/10 px-2.5 py-0.5 text-[11px] font-mono text-stone-200 tabular-nums"
                        >
                          {idx === 0 ? 'Main' : `Side ${idx}`}:{' '}
                          <strong className="text-[#e5be6d]">{formatChips(pot.amount)}</strong>
                        </span>
                      ))}
                    </div>
                  )}

                  {/* Community Cards (fluid viewport-percentage sizing + staggered deal) */}
                  <div className="relative z-10 flex items-center justify-center gap-2 sm:gap-3 xl:gap-3.5 min-h-[clamp(90px,7.5vw,154px)]">
                    {game.communityCards.length === 0 ? (
                      <div className="rounded-full border border-white/[0.08] bg-black/25 px-4 py-1.5 text-xs font-medium tracking-wider uppercase text-emerald-100/55">
                        Pre-Flop Action
                      </div>
                    ) : (
                      game.communityCards.map((card, i) => {
                        const isHighlighted =
                          boardHighlightedCards.length > 0 &&
                          isCardInList(card, boardHighlightedCards);
                        const isDimmed =
                          game.showdownResult !== null &&
                          boardHighlightedCards.length > 0 &&
                          !isHighlighted;
                        return (
                          <PlayingCard
                            key={`${card.rank}-${card.suit}-${i}`}
                            card={card}
                            size="lg"
                            highlighted={isHighlighted}
                            dimmed={isDimmed}
                            animated
                            dealDelayMs={i < 3 ? i * 65 : 0}
                          />
                        );
                      })
                    )}
                  </div>

                  {/* Showdown Summary Banner */}
                  {game.showdownResult && (
                    <div className="animate-panel-reveal relative z-10 mt-3 max-w-lg rounded-xl border border-[#d4a853]/45 bg-[#0c0e13]/90 px-4 py-2 text-center shadow-2xl backdrop-blur-sm">
                      {game.showdownResult.payouts.map((p, idx) => {
                        const winnerNames = p.winnerSeatIndexes
                          .map((sIdx) => game.seats.find((s) => s.seatIndex === sIdx)?.name)
                          .filter(Boolean)
                          .join(' & ');
                        return (
                          <div key={`${p.potId}-${idx}`} className="text-xs sm:text-sm">
                            <span className="inline-flex items-center gap-1 font-bold text-[#e5be6d]">
                              <Trophy className="h-3.5 w-3.5" />
                              {winnerNames}
                            </span>{' '}
                            <span className="text-stone-300">
                              {p.winnerSeatIndexes.length > 1 ? 'split' : 'won'}{' '}
                              <strong className="font-mono text-white tabular-nums">
                                {formatChips(p.amount)}
                              </strong>
                            </span>
                            {p.winningHand && (
                              <span className="text-xs font-medium text-emerald-300 ml-1.5">
                                — {p.winningHand.label}
                              </span>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* Between-Hand Countdown */}
                  {countdown && countdown.secondsRemaining > 0 && (
                    <div className="relative z-10 mt-2 inline-flex items-center gap-1.5 rounded-full bg-black/60 border border-white/10 px-3 py-0.5 text-[11px] font-medium text-emerald-200 tabular-nums">
                      <Clock className="h-3 w-3 text-emerald-400" />
                      Next hand #{countdown.nextHandNumber} in {countdown.secondsRemaining}s
                    </div>
                  )}
                </div>
              </div>

              {/* Desktop Anchor-Safe Oval Seat Pods */}
              <div className="hidden md:block">
                {orderedSeats.map((seat, visualIdx) => {
                  const slotIdx = slotMap[visualIdx] ?? visualIdx;
                  const slot = OVAL_SLOTS[slotIdx];
                  const style: CSSProperties =
                    orderedSeats.length === 2 && visualIdx === 1
                      ? { left: '50%', top: '2px', transform: 'translateX(-50%)' }
                      : slot.style;

                  return (
                    <div
                      key={seat.playerId}
                      className="absolute z-20"
                      style={style}
                    >
                      {renderSeat(seat, slot.cardsPlacement)}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Mobile Viewer Seat (< md) */}
          {viewerSeat && (
            <div className="flex justify-center md:hidden">
              {renderSeat(viewerSeat, 'above')}
            </div>
          )}

          {/* Steady Bottom Action & Assist Dock */}
          <div className="shrink-0 space-y-1.5">
            {showAssistBar && viewerEvaluation && (
              <div className="rounded-lg border border-white/[0.06] bg-[#13161c]/90 px-3.5 py-1.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2">
                  <Lightbulb className="h-3.5 w-3.5 text-[#d4a853] shrink-0" />
                  <span className="text-stone-400">Hand:</span>
                  {viewerEvaluation.evaluated ? (
                    <span className="font-semibold text-[#e5be6d]">
                      {viewerEvaluation.evaluated.label}
                    </span>
                  ) : viewerEvaluation.preflopNote ? (
                    <span className="font-semibold text-emerald-300">
                      {viewerEvaluation.preflopNote}
                    </span>
                  ) : (
                    <span className="text-stone-300">Waiting for cards</span>
                  )}
                </div>

                {viewerEvaluation.potOddsPct !== null && (
                  <div className="text-[11px] text-stone-300 tabular-nums">
                    Pot Odds:{' '}
                    <strong className="font-mono text-emerald-300">
                      {viewerEvaluation.potOddsPct.toFixed(1)}%
                    </strong>{' '}
                    <span className="text-stone-400">
                      ({formatChips(viewerEvaluation.callAmount)} to win{' '}
                      {formatChips(game.totalPot + viewerEvaluation.callAmount)})
                    </span>
                  </div>
                )}
              </div>
            )}

            {game.validActionsForViewer && viewerSeat ? (
              <ActionBar
                validActions={game.validActionsForViewer}
                totalPot={game.totalPot}
                currentStreetBet={viewerSeat.currentStreetBet}
                onAction={onSendAction}
              />
            ) : (
              <div className="w-full rounded-xl border border-white/[0.06] bg-[#13161c]/90 px-4 py-2.5 flex items-center justify-between text-xs text-stone-400">
                <span>
                  {game.showdownResult
                    ? 'Showdown complete'
                    : activeSeat
                    ? `Waiting for ${activeSeat.name} to act…`
                    : 'Preparing next hand…'}
                </span>
                {viewerSeat && (
                  <span className="font-mono text-stone-300 tabular-nums">
                    Stack:{' '}
                    <strong className="text-[#e5be6d]">
                      {formatChips(viewerSeat.chips)}
                    </strong>
                  </span>
                )}
              </div>
            )}
          </div>
        </div>

        {/* RIGHT: Collapsible Action History Log */}
        {showLog && (
          <aside className="animate-panel-reveal w-full lg:w-[clamp(240px,17vw,300px)] shrink-0 h-full min-h-0 rounded-xl border border-white/[0.07] bg-[#13161c]/95 shadow-xl overflow-hidden flex flex-col">
            <div className="flex items-center justify-between border-b border-white/[0.07] px-3.5 py-2.5 shrink-0">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-stone-300">
                <History className="h-3.5 w-3.5 text-emerald-400" />
                Action History
              </div>
              <span className="text-[11px] font-mono text-stone-500 tabular-nums">
                {game.actionLog.length}
              </span>
            </div>
            <div className="flex-1 overflow-y-auto p-2.5 space-y-1.5 text-xs">
              {game.actionLog.length === 0 ? (
                <div className="py-8 text-center text-stone-500">
                  No actions yet this hand.
                </div>
              ) : (
                [...game.actionLog].reverse().map((entry) => (
                  <div
                    key={entry.id}
                    className="rounded-lg border border-white/[0.05] bg-[#0e1015] px-2.5 py-1.5"
                  >
                    <div className="text-[10px] text-stone-500 mb-0.5">
                      Hand #{entry.handNumber} • {entry.street}
                    </div>
                    <div className="text-stone-200">{entry.message}</div>
                  </div>
                ))
              )}
            </div>
          </aside>
        )}
      </div>
    </div>
  );
}
