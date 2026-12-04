import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from 'react';
import {
  ArrowLeft,
  BookOpen,
  Box,
  Check,
  Clock,
  Copy,
  Eye,
  History,
  Layers,
  Lightbulb,
  LogOut,
  Palette,
  RefreshCw,
  Trophy,
  Volume2,
  VolumeX,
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
import { formatChips, formatRank, getSuitSymbol, isCardInList } from '../utils/cards';
import { PokerScene3D } from './table3d/PokerScene3D';
import { SeatHudPill } from './table3d/SeatHudPill';
import { TableVisualDirector } from './table3d/TableVisualDirector';
import type { ProjectedSeatScreenPos } from './table3d/CameraRig3D';
import {
  FELT_THEMES,
  orderSeatsForViewer,
  type CameraMode,
  type FeltTheme,
} from './table3d/tableLayout';

interface PokerTableScreenProps {
  roomState: RoomState;
  viewerPlayerId: string | null;
  isConnected: boolean;
  countdown: CountdownState | null;
  beginnerAssistActive: boolean;
  isMuted: boolean;
  onToggleMute: () => void;
  onToggleBeginnerAssist: () => void;
  onOpenGuide: () => void;
  onLeaveRoom: () => void;
  onSendAction: (action: PlayerActionRequest) => void;
  onRebuy: () => void;
  onReturnToLobby: () => void;
}

interface SeatSlotConfig {
  style: CSSProperties;
  cardsPlacement: 'above' | 'below';
}

const OVAL_SLOTS: SeatSlotConfig[] = [
  { style: { left: '50%', bottom: '2px', transform: 'translateX(-50%)' }, cardsPlacement: 'above' },
  { style: { left: '12%', bottom: '7%', transform: 'translateX(-50%)' }, cardsPlacement: 'above' },
  { style: { left: '6px', top: '50%', transform: 'translateY(-50%)' }, cardsPlacement: 'above' },
  { style: { left: '12%', top: '5%', transform: 'translateX(-50%)' }, cardsPlacement: 'below' },
  { style: { left: '37%', top: '2px', transform: 'translateX(-50%)' }, cardsPlacement: 'below' },
  { style: { left: '63%', top: '2px', transform: 'translateX(-50%)' }, cardsPlacement: 'below' },
  { style: { left: '88%', top: '5%', transform: 'translateX(-50%)' }, cardsPlacement: 'below' },
  { style: { right: '6px', top: '50%', transform: 'translateY(-50%)' }, cardsPlacement: 'above' },
  { style: { left: '88%', bottom: '7%', transform: 'translateX(-50%)' }, cardsPlacement: 'above' },
];

type PreActionChoice = 'CHECK_FOLD' | 'CHECK_ONLY' | 'CALL_ANY' | null;

const FELT_THEME_ORDER: FeltTheme[] = ['crimson', 'emerald', 'obsidian'];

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
  isConnected,
  countdown,
  beginnerAssistActive,
  isMuted,
  onToggleMute,
  onToggleBeginnerAssist,
  onOpenGuide,
  onLeaveRoom,
  onSendAction,
  onRebuy,
  onReturnToLobby,
}: PokerTableScreenProps) {
  const [showHandsDrawer, setShowHandsDrawer] = useState(false);
  const [showLogDrawer, setShowLogDrawer] = useState(false);
  const [copiedInvite, setCopiedInvite] = useState(false);
  const [viewMode, setViewMode] = useState<'3d' | '2d'>('3d');
  const [cameraMode, setCameraMode] = useState<CameraMode>('pov');
  const [feltTheme, setFeltTheme] = useState<FeltTheme>('crimson');
  const [fourColorDeck, setFourColorDeck] = useState(true);
  const [projectedSeats, setProjectedSeats] = useState<ProjectedSeatScreenPos[]>([]);
  const [preAction, setPreAction] = useState<PreActionChoice>(null);
  const preActionBetRef = useRef<number>(0);

  const directorRef = useRef<TableVisualDirector | null>(null);
  if (!directorRef.current) {
    directorRef.current = new TableVisualDirector();
  }
  const director = directorRef.current;

  const game = roomState.gameState;
  const isHost = roomState.hostPlayerId === viewerPlayerId;

  // Synchronously ingest incoming state snapshots before 3D scene reads director snapshot
  useMemo(() => {
    if (game) {
      director.ingestIfNeeded(game, viewerPlayerId);
    }
  }, [game, viewerPlayerId, director]);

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

  const orderedSeats = useMemo(
    () => (game ? orderSeatsForViewer(game.seats, viewerPlayerId) : []),
    [game, viewerPlayerId]
  );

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
          ? 'Pocket Pair'
          : isSuited
            ? 'Suited Hand'
            : 'Unpaired Hand'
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

  const handleFallbackTo2D = useCallback(() => {
    setViewMode('2d');
  }, []);

  const currentMaxStreetBet = useMemo(
    () =>
      game
        ? game.seats.reduce((max, s) => Math.max(max, s.currentStreetBet), 0)
        : 0,
    [game]
  );

  // Auto-cancel armed pre-actions when bet increases or hand finishes, and execute on Hero's turn
  useEffect(() => {
    if (!game || !viewerSeat) {
      if (preAction !== null) setPreAction(null);
      return;
    }

    const heroEligible =
      game.handInProgress &&
      !game.showdownResult &&
      viewerSeat.hasHoleCards &&
      viewerSeat.status === 'ACTIVE';

    if (!heroEligible) {
      if (preAction !== null) setPreAction(null);
      return;
    }

    if (preAction && currentMaxStreetBet > preActionBetRef.current) {
      setPreAction(null);
      return;
    }

    const va = game.validActionsForViewer;
    if (va && preAction) {
      const choice = preAction;
      setPreAction(null);
      if (choice === 'CHECK_FOLD') {
        if (va.canCheck) onSendAction({ type: 'CHECK' });
        else if (va.canFold) onSendAction({ type: 'FOLD' });
      } else if (choice === 'CHECK_ONLY') {
        if (va.canCheck) onSendAction({ type: 'CHECK' });
      } else if (choice === 'CALL_ANY') {
        if (va.canCheck) onSendAction({ type: 'CHECK' });
        else if (va.canCall) onSendAction({ type: 'CALL' });
        else if (va.canAllIn) onSendAction({ type: 'ALL_IN' });
      }
    }
  }, [game, viewerSeat, currentMaxStreetBet, preAction, onSendAction]);

  const togglePreAction = (choice: Exclude<PreActionChoice, null>) => {
    setPreAction((prev) => {
      if (prev === choice) return null;
      preActionBetRef.current = currentMaxStreetBet;
      return choice;
    });
  };

  const handleCopyInvite = async () => {
    const url = `${window.location.origin}/?room=${roomState.roomCode}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedInvite(true);
      setTimeout(() => setCopiedInvite(false), 1800);
    } catch {
      window.prompt('Copy invite link:', url);
    }
  };

  const cycleFeltTheme = () => {
    setFeltTheme((curr) => {
      const idx = FELT_THEME_ORDER.indexOf(curr);
      return FELT_THEME_ORDER[(idx + 1) % FELT_THEME_ORDER.length];
    });
  };

  if (!game) {
    return (
      <div className="flex flex-1 items-center justify-center bg-[#0b090d] text-stone-400">
        Loading table state...
      </div>
    );
  }

  const isFoldWin = Boolean(game.showdownResult?.wonWithoutShowdown);
  const isTrueShowdown = Boolean(game.showdownResult && !game.showdownResult.wonWithoutShowdown);

  const stageLabel = isFoldWin
    ? 'HAND WON'
    : isTrueShowdown
      ? 'SHOWDOWN'
      : game.street;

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

  const directorSnapshot = director.getSnapshot();
  const isHeroTurn = Boolean(game.validActionsForViewer && viewerSeat);

  const assistSummary =
    showAssistBar && viewerEvaluation
      ? {
          handLabel:
            viewerEvaluation.evaluated?.label ??
            viewerEvaluation.preflopNote ??
            'Waiting for cards',
          potOddsPct: viewerEvaluation.potOddsPct,
          callAmount: viewerEvaluation.callAmount,
        }
      : null;

  const render2DSeat = (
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
    <div className="relative flex-1 min-h-0 w-full overflow-hidden bg-[#0b090d] flex flex-col">
      {/* FULL-VIEWPORT 3D CASINO STAGE OR 2D FALLBACK */}
      {viewMode === '3d' ? (
        <div className="absolute inset-0">
          <PokerScene3D
            game={game}
            viewerPlayerId={viewerPlayerId}
            cameraMode={cameraMode}
            feltTheme={feltTheme}
            fourColorDeck={fourColorDeck}
            highlightedCards={boardHighlightedCards}
            isHeroTurn={isHeroTurn}
            director={director}
            onProjectedSeats={setProjectedSeats}
            onFallbackTo2D={handleFallbackTo2D}
          />

          {/* Low-Profile Projected Seat Plates */}
          <div className="pointer-events-none absolute inset-0 overflow-hidden">
            {projectedSeats.map((proj) => {
              const seat = game.seats.find((s) => s.seatIndex === proj.seatIndex);
              if (!seat) return null;
              const isActiveTurn = game.activeSeatIndex === seat.seatIndex;
              const payout = showdownInfo.payoutBySeat.get(seat.seatIndex);
              const revealed = game.showdownResult?.revealedHands[seat.seatIndex];
              const actionPill = directorSnapshot.actionPillsBySeat.get(seat.seatIndex);

              return (
                <SeatHudPill
                  key={seat.playerId}
                  seat={seat}
                  isViewer={proj.isViewer}
                  isActiveTurn={isActiveTurn}
                  isDealer={game.dealerSeatIndex === seat.seatIndex}
                  isSmallBlind={game.smallBlindSeatIndex === seat.seatIndex}
                  isBigBlind={game.bigBlindSeatIndex === seat.seatIndex}
                  turnDeadlineAt={game.turnDeadlineAt}
                  turnTimerSeconds={roomState.settings.turnTimerSeconds}
                  payoutAmount={payout}
                  showdownHandLabel={revealed?.evaluatedHand.shortLabel}
                  actionPill={actionPill}
                  xPct={proj.xPct}
                  yPct={proj.yPct}
                  compact={orderedSeats.length >= 7}
                />
              );
            })}
          </div>
        </div>
      ) : (
        /* Classic 2D Fallback Table View */
        <div className="flex-1 min-h-0 flex flex-col justify-between px-3 sm:px-6 pt-16 pb-28 overflow-y-auto">
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 md:hidden mb-2">
            {orderedSeats
              .filter((s) => s.playerId !== viewerPlayerId)
              .map((seat) => (
                <div key={seat.playerId} className="flex justify-center">
                  {render2DSeat(seat, 'above')}
                </div>
              ))}
          </div>

          <div className="relative flex-1 min-h-[260px] flex items-center justify-center">
            <div className="relative w-full h-full max-w-[1440px] md:py-[clamp(48px,7vh,88px)] md:px-[clamp(68px,6.8vw,140px)]">
              <div className="felt-rail relative h-full w-full rounded-[44px] md:rounded-[9999px] p-3 sm:p-4">
                <div className="felt-surface relative h-full w-full rounded-[36px] md:rounded-[9999px] flex flex-col items-center justify-center px-4 py-5 border border-white/[0.07] overflow-hidden">
                  <div className="pointer-events-none absolute inset-4 md:inset-6 rounded-[28px] md:rounded-[9999px] border border-[#d4a853]/18" />
                  <div className="pointer-events-none select-none absolute top-[17%] text-[10px] sm:text-xs font-bold tracking-[0.4em] uppercase text-white/[0.07]">
                    PokieeR • No-Limit Hold&apos;em
                  </div>

                  <div className="relative z-10 flex items-center justify-center gap-2 sm:gap-3 xl:gap-3.5 min-h-[clamp(90px,7.5vw,154px)] mt-8">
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
                          isTrueShowdown &&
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
                </div>
              </div>

              <div className="hidden md:block">
                {orderedSeats.map((seat, visualIdx) => {
                  const slotIdx = slotMap[visualIdx] ?? visualIdx;
                  const slot = OVAL_SLOTS[slotIdx];
                  const style: CSSProperties =
                    orderedSeats.length === 2 && visualIdx === 1
                      ? { left: '50%', top: '2px', transform: 'translateX(-50%)' }
                      : slot.style;
                  return (
                    <div key={seat.playerId} className="absolute z-20" style={style}>
                      {render2DSeat(seat, slot.cardsPlacement)}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {viewerSeat && (
            <div className="flex justify-center md:hidden mt-2">
              {render2DSeat(viewerSeat, 'above')}
            </div>
          )}
        </div>
      )}

      {/* WHISPER-THIN UNIFIED CORNER CHROME (Zero Double Stacked Toolbars) */}
      <div className="pointer-events-none absolute top-0 inset-x-0 z-30 flex items-start justify-between px-4 sm:px-6 pt-3">
        {/* Top-Left: Minimal Wordmark + Hairline Divider + Room Code Copy Trigger */}
        <div className="pointer-events-auto flex items-center gap-2.5 text-xs">
          <div className="flex items-center gap-1.5">
            <span className="text-[#d4a853] text-sm leading-none">♠</span>
            <span className="font-bold tracking-tight text-stone-100 text-sm">
              Pokiee<span className="text-[#d4a853]">R</span>
            </span>
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                isConnected ? 'bg-emerald-400' : 'bg-rose-500 animate-pulse'
              }`}
              title={isConnected ? 'Connected' : 'Reconnecting'}
            />
          </div>

          <span className="h-3.5 w-px bg-white/15" />

          <button
            type="button"
            onClick={handleCopyInvite}
            title="Copy room invite link"
            className="group inline-flex items-center gap-1.5 font-mono text-xs font-semibold tracking-[0.16em] text-[#e5be6d]/90 hover:text-[#f6d992] transition-colors cursor-pointer"
          >
            <span>{roomState.roomCode}</span>
            {copiedInvite ? (
              <Check className="h-3 w-3 text-emerald-400" />
            ) : (
              <Copy className="h-3 w-3 text-stone-400 group-hover:text-stone-200" />
            )}
          </button>
        </div>

        {/* Top-Center: Ultra-Clean Floating Pot Readout & Stage Caption */}
        <div className="pointer-events-none flex flex-col items-center text-center">
          <div
            data-testid="pot-readout"
            className="flex items-baseline gap-1.5 drop-shadow-[0_2px_10px_rgba(0,0,0,0.85)]"
          >
            <span className="text-[10px] font-semibold uppercase tracking-[0.24em] text-stone-400">
              POT
            </span>
            <span className="font-mono text-lg sm:text-xl font-bold text-[#f3d488] tabular-nums">
              {formatChips(game.totalPot)}
            </span>
          </div>
          <div
            data-testid="stage-caption"
            className="text-[10px] font-medium uppercase tracking-[0.2em] text-stone-400/90 tabular-nums"
          >
            {stageLabel} · Hand #{game.handNumber} · {formatChips(game.smallBlind)}/{formatChips(game.bigBlind)}
          </div>

          {game.pots.length > 1 && (
            <div className="mt-1 flex items-center gap-2 text-[10px] font-mono text-stone-300 tabular-nums">
              {game.pots.map((pot, idx) => (
                <span key={pot.id} className="bg-black/55 px-2 py-0.5 rounded-full">
                  {idx === 0 ? 'Main' : `Side ${idx}`}{' '}
                  <strong className="text-[#e5be6d]">{formatChips(pot.amount)}</strong>
                </span>
              ))}
            </div>
          )}

          {/* Winner / Showdown Announcement */}
          {game.showdownResult && (
            <div
              data-testid="hand-result-banner"
              className="animate-panel-reveal mt-1.5 rounded-full bg-black/72 px-4 py-1 text-xs shadow-xl backdrop-blur-md border border-[#d4a853]/30"
            >
              {game.showdownResult.payouts.map((p, idx) => {
                const winnerNames = p.winnerSeatIndexes
                  .map((sIdx) => game.seats.find((s) => s.seatIndex === sIdx)?.name)
                  .filter(Boolean)
                  .join(' & ');
                return (
                  <span key={`${p.potId}-${idx}`} className={idx > 0 ? 'ml-3' : ''}>
                    <span className="inline-flex items-center gap-1 font-bold text-[#e5be6d]">
                      <Trophy className="h-3 w-3" />
                      {winnerNames}
                    </span>{' '}
                    <span className="text-stone-200">
                      {p.winnerSeatIndexes.length > 1 ? 'splits' : 'wins'}{' '}
                      <strong className="font-mono tabular-nums">
                        {formatChips(p.amount)}
                      </strong>
                    </span>
                    {p.winningHand && (
                      <span className="text-emerald-300 ml-1">
                        — {p.winningHand.label}
                      </span>
                    )}
                  </span>
                );
              })}
            </div>
          )}

          {countdown && countdown.secondsRemaining > 0 && (
            <div className="mt-1 inline-flex items-center gap-1 text-[10px] font-medium text-emerald-300/90 tabular-nums">
              <Clock className="h-2.5 w-2.5" />
              Next hand #{countdown.nextHandNumber} in {countdown.secondsRemaining}s
            </div>
          )}
        </div>

        {/* Top-Right: Compact Icon-Only Controls */}
        <div className="pointer-events-auto flex items-center gap-1">
          {canRebuy && (
            <button
              type="button"
              onClick={onRebuy}
              title={`Re-buy ${formatChips(roomState.settings.startingChips)}`}
              className="btn-tactile mr-1 inline-flex items-center gap-1 rounded-full bg-emerald-600 hover:bg-emerald-500 px-2.5 py-1 text-[11px] font-semibold text-white cursor-pointer"
            >
              <RefreshCw className="h-3 w-3" />
              <span>Re-buy</span>
            </button>
          )}

          <button
            type="button"
            onClick={onToggleMute}
            title={isMuted ? 'Unmute Audio' : 'Mute Audio'}
            aria-label={isMuted ? 'Unmute Audio' : 'Mute Audio'}
            className={`p-1.5 rounded-full transition-colors cursor-pointer ${
              isMuted
                ? 'text-stone-500 hover:text-stone-200 hover:bg-white/10'
                : 'text-emerald-400 hover:bg-white/10'
            }`}
          >
            {isMuted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
          </button>

          {viewMode === '3d' && (
            <button
              type="button"
              onClick={() =>
                setCameraMode((m) => (m === 'pov' ? 'overhead' : 'pov'))
              }
              title={
                cameraMode === 'pov'
                  ? 'Switch to Elevated 3D View'
                  : 'Switch to Seated First-Person POV'
              }
              aria-label="Toggle Camera View"
              className="p-1.5 rounded-full text-stone-300 hover:text-[#e5be6d] hover:bg-white/10 transition-colors cursor-pointer"
            >
              <Eye className="h-4 w-4" />
            </button>
          )}

          {viewMode === '3d' && (
            <button
              type="button"
              onClick={cycleFeltTheme}
              title={`Felt Theme: ${FELT_THEMES[feltTheme].label} (click to switch)`}
              aria-label={`Felt Theme: ${FELT_THEMES[feltTheme].label}`}
              className="p-1.5 rounded-full hover:bg-white/10 transition-colors cursor-pointer flex items-center justify-center"
            >
              <span
                className="h-3.5 w-3.5 rounded-full ring-1 ring-[#d4a853]/70"
                style={{ backgroundColor: FELT_THEMES[feltTheme].swatch }}
              />
            </button>
          )}

          {viewMode === '3d' && (
            <button
              type="button"
              onClick={() => setFourColorDeck((v) => !v)}
              title={fourColorDeck ? '4-Color Deck (switch to 2-Color)' : '2-Color Deck (switch to 4-Color)'}
              aria-label="Toggle 4-Color Deck"
              className={`p-1.5 rounded-full transition-colors cursor-pointer ${
                fourColorDeck
                  ? 'text-sky-400 hover:bg-white/10'
                  : 'text-stone-400 hover:text-stone-200 hover:bg-white/10'
              }`}
            >
              <Palette className="h-4 w-4" />
            </button>
          )}

          <button
            type="button"
            onClick={() => setViewMode((v) => (v === '3d' ? '2d' : '3d'))}
            title={viewMode === '3d' ? 'Switch to 2D Classic Table' : 'Switch to 3D Casino Table'}
            aria-label="Toggle 2D or 3D View"
            className="p-1.5 rounded-full text-stone-300 hover:text-emerald-300 hover:bg-white/10 transition-colors cursor-pointer"
          >
            <Box className="h-4 w-4" />
          </button>

          {roomState.settings.beginnerAssistEnabled && (
            <button
              type="button"
              onClick={onToggleBeginnerAssist}
              title={beginnerAssistActive ? 'Hide Hand Helper' : 'Show Hand Helper'}
              aria-label="Toggle Hand Helper"
              className={`p-1.5 rounded-full transition-colors cursor-pointer ${
                beginnerAssistActive
                  ? 'text-[#e5be6d] hover:bg-white/10'
                  : 'text-stone-500 hover:text-stone-200 hover:bg-white/10'
              }`}
            >
              <Lightbulb className="h-4 w-4" />
            </button>
          )}

          <button
            type="button"
            onClick={() => setShowHandsDrawer((v) => !v)}
            title="Poker Hand Rankings (10 Tiers)"
            aria-label="Poker Hands"
            className={`p-1.5 rounded-full transition-colors cursor-pointer ${
              showHandsDrawer
                ? 'text-[#e5be6d] bg-white/15'
                : 'text-stone-300 hover:text-white hover:bg-white/10'
            }`}
          >
            <Layers className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={() => setShowLogDrawer((v) => !v)}
            title={`Action History (${game.actionLog.length})`}
            aria-label="Action History"
            className={`p-1.5 rounded-full transition-colors cursor-pointer ${
              showLogDrawer
                ? 'text-emerald-300 bg-white/15'
                : 'text-stone-300 hover:text-white hover:bg-white/10'
            }`}
          >
            <History className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={onOpenGuide}
            title="Rules & Interactive Guide"
            aria-label="Rules and Guide"
            className="p-1.5 rounded-full text-stone-300 hover:text-emerald-300 hover:bg-white/10 transition-colors cursor-pointer"
          >
            <BookOpen className="h-4 w-4" />
          </button>

          {isHost && (
            <button
              type="button"
              onClick={onReturnToLobby}
              title="Return to Lobby"
              aria-label="Return to Lobby"
              className="p-1.5 rounded-full text-stone-400 hover:text-stone-100 hover:bg-white/10 transition-colors cursor-pointer"
            >
              <ArrowLeft className="h-4 w-4" />
            </button>
          )}

          <button
            type="button"
            onClick={onLeaveRoom}
            title="Leave Table"
            aria-label="Leave Table"
            className="p-1.5 rounded-full text-stone-400 hover:text-rose-300 hover:bg-rose-500/15 transition-colors cursor-pointer"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* SCULPTED FLOATING CASINO DOCK (Anchored above bottom rail, compact clearance) */}
      <div className="pointer-events-none absolute bottom-3.5 inset-x-0 z-30 flex justify-center px-3">
        <div className="pointer-events-auto w-fit max-w-[min(96vw,960px)]">
          {game.validActionsForViewer && viewerSeat ? (
            <ActionBar
              validActions={game.validActionsForViewer}
              totalPot={game.totalPot}
              currentStreetBet={viewerSeat.currentStreetBet}
              bigBlind={game.bigBlind}
              turnDeadlineAt={game.turnDeadlineAt}
              turnTimerSeconds={roomState.settings.turnTimerSeconds}
              assistSummary={assistSummary}
              onAction={onSendAction}
            />
          ) : (
            <div
              data-testid="waiting-dock"
              className="animate-panel-reveal flex flex-wrap sm:flex-nowrap items-center justify-center gap-3 rounded-full border border-[#d4a853]/25 bg-[#0d0e13]/78 px-4 py-1.5 text-xs text-stone-300 shadow-[0_14px_40px_rgba(0,0,0,0.78)] backdrop-blur-md"
            >
              {/* Left: Animated turn dot + concise status */}
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className={`h-2 w-2 rounded-full shrink-0 ${
                    game.showdownResult
                      ? 'bg-emerald-400'
                      : activeSeat
                        ? 'bg-[#e5be6d] animate-pulse shadow-[0_0_8px_rgba(229,190,109,0.75)]'
                        : 'bg-stone-400 animate-pulse'
                  }`}
                />
                <span className="truncate font-medium text-stone-200 max-w-[175px]">
                  {game.showdownResult
                    ? isFoldWin
                      ? 'Hand awarded'
                      : 'Showdown complete'
                    : activeSeat
                      ? `Waiting for ${activeSeat.name}`
                      : 'Preparing next hand'}
                </span>
              </div>

              {/* Center: Live Hand Readout Pill */}
              {viewerSeat?.holeCards && (
                <div className="hidden sm:flex items-center gap-1.5 border-l border-white/12 pl-3">
                  <span className="inline-flex items-center gap-1 font-mono font-bold tracking-tight">
                    {viewerSeat.holeCards.map((c, idx) => {
                      const suitClass = fourColorDeck
                        ? c.suit === 'hearts'
                          ? 'text-rose-400'
                          : c.suit === 'diamonds'
                            ? 'text-sky-400'
                            : c.suit === 'clubs'
                              ? 'text-emerald-400'
                              : 'text-stone-100'
                        : c.suit === 'hearts' || c.suit === 'diamonds'
                          ? 'text-rose-400'
                          : 'text-stone-100';
                      return (
                        <span key={idx} className={suitClass}>
                          {formatRank(c.rank)}
                          {getSuitSymbol(c.suit)}
                        </span>
                      );
                    })}
                  </span>
                  {(viewerEvaluation?.evaluated?.label ?? viewerEvaluation?.preflopNote) && (
                    <span className="text-[11px] text-[#e5be6d]/90 font-medium">
                      · {viewerEvaluation?.evaluated?.label ?? viewerEvaluation?.preflopNote}
                    </span>
                  )}
                  {showAssistBar && viewerEvaluation?.potOddsPct !== null && viewerEvaluation?.potOddsPct !== undefined && (
                    <span className="text-[10px] font-mono text-emerald-300/90 tabular-nums">
                      ({viewerEvaluation.potOddsPct.toFixed(0)}%)
                    </span>
                  )}
                </div>
              )}

              {/* Right: Live Stack + Quick Pre-Action Toggles */}
              <div className="flex items-center gap-2 border-l border-white/12 pl-3">
                {viewerSeat && (
                  <span className="font-mono text-xs font-bold text-[#f3d488] tabular-nums shrink-0">
                    {formatChips(viewerSeat.chips)}
                  </span>
                )}

                {viewerSeat &&
                  game.handInProgress &&
                  !game.showdownResult &&
                  viewerSeat.hasHoleCards &&
                  viewerSeat.status === 'ACTIVE' && (
                    <div className="flex items-center gap-1">
                      {(
                        [
                          ['CHECK_FOLD', 'Check/Fold'],
                          ['CHECK_ONLY', 'Check'],
                          ['CALL_ANY', 'Call Any'],
                        ] as const
                      ).map(([choice, label]) => {
                        const armed = preAction === choice;
                        return (
                          <button
                            key={choice}
                            type="button"
                            onClick={() => togglePreAction(choice)}
                            className={`rounded-full px-2 py-0.5 text-[10px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                              armed
                                ? 'bg-[#d4a853] text-neutral-950 shadow-sm'
                                : 'bg-white/[0.06] text-stone-300 hover:bg-white/[0.14]'
                            }`}
                          >
                            {label}
                          </button>
                        );
                      })}
                    </div>
                  )}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* SLIDE-OVER DRAWER: POKER HANDS (ALL 10 RANKS) */}
      {showHandsDrawer && (
        <div className="fixed inset-0 z-50 flex">
          <div className="animate-panel-reveal relative w-80 max-w-[88vw] h-full bg-[#0d1016]/94 border-r border-white/12 p-3 backdrop-blur-xl shadow-2xl flex flex-col">
            <div className="flex items-center justify-between mb-2 shrink-0">
              <span className="text-xs font-bold uppercase tracking-wider text-stone-200">
                Poker Hand Rankings (10 Tiers)
              </span>
              <button
                type="button"
                onClick={() => setShowHandsDrawer(false)}
                aria-label="Close Hand Rankings"
                className="rounded-lg p-1 text-stone-400 hover:bg-white/10 hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex-1 min-h-0">
              <HandHierarchyPanel
                compact
                currentCategory={viewerEvaluation?.currentCategory}
                currentLabel={viewerEvaluation?.evaluated?.label}
                preflopNote={viewerEvaluation?.preflopNote}
                drawCategories={viewerEvaluation?.drawCategories}
              />
            </div>
          </div>
          <div
            className="flex-1 bg-black/50 backdrop-blur-[1px]"
            onClick={() => setShowHandsDrawer(false)}
          />
        </div>
      )}

      {/* SLIDE-OVER DRAWER: ACTION HISTORY */}
      {showLogDrawer && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div
            className="flex-1 bg-black/50 backdrop-blur-[1px]"
            onClick={() => setShowLogDrawer(false)}
          />
          <aside className="animate-panel-reveal w-80 max-w-[88vw] h-full bg-[#0d1016]/94 border-l border-white/12 backdrop-blur-xl shadow-2xl flex flex-col">
            <div className="flex items-center justify-between border-b border-white/[0.08] px-4 py-3 shrink-0">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-stone-200">
                <History className="h-3.5 w-3.5 text-emerald-400" />
                Action History
                <span className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] font-mono text-stone-400 tabular-nums">
                  {game.actionLog.length}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setShowLogDrawer(false)}
                aria-label="Close Action History"
                className="rounded-lg p-1 text-stone-400 hover:bg-white/10 hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-3 space-y-1.5 text-xs">
              {game.actionLog.length === 0 ? (
                <div className="py-10 text-center text-stone-500">
                  No actions yet this hand.
                </div>
              ) : (
                [...game.actionLog].reverse().map((entry) => (
                  <div
                    key={entry.id}
                    className="rounded-lg border border-white/[0.06] bg-[#080a0f]/80 px-3 py-2"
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
        </div>
      )}
    </div>
  );
}
