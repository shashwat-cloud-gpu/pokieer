import { useEffect, useState } from 'react';
import { Trophy, WifiOff } from 'lucide-react';
import type { Card, PublicSeatState } from '@pokieer/shared';
import { BOT_DIFFICULTY_PROFILES } from '@pokieer/shared';
import { PlayingCard } from './PlayingCard';
import { formatChips, isCardInList } from '../utils/cards';

interface SeatPodProps {
  seat: PublicSeatState;
  isViewer: boolean;
  isActiveTurn: boolean;
  isDealer: boolean;
  isSmallBlind: boolean;
  isBigBlind: boolean;
  turnDeadlineAt: number | null;
  turnTimerSeconds: number;
  highlightedCards?: Card[];
  payoutAmount?: number;
  showdownHandLabel?: string;
  /** Place cards below nameplate for top-row seats so they point inward and never clip. */
  cardsPlacement?: 'above' | 'below';
}

const BOT_DOT_COLOR: Record<string, string> = {
  easy: 'bg-emerald-400',
  mid: 'bg-sky-400',
  high: 'bg-amber-400',
  cracked: 'bg-rose-400',
};

export function SeatPod({
  seat,
  isViewer,
  isActiveTurn,
  isDealer,
  isSmallBlind,
  isBigBlind,
  turnDeadlineAt,
  turnTimerSeconds,
  highlightedCards = [],
  payoutAmount,
  showdownHandLabel,
  cardsPlacement = 'above',
}: SeatPodProps) {
  const [secondsLeft, setSecondsLeft] = useState<number>(turnTimerSeconds);

  useEffect(() => {
    if (!isActiveTurn || !turnDeadlineAt) {
      setSecondsLeft(turnTimerSeconds);
      return;
    }

    const update = () => {
      const remaining = Math.max(0, (turnDeadlineAt - Date.now()) / 1000);
      setSecondsLeft(remaining);
    };
    update();
    const id = window.setInterval(update, 100);
    return () => window.clearInterval(id);
  }, [isActiveTurn, turnDeadlineAt, turnTimerSeconds]);

  const progressPct =
    isActiveTurn && turnTimerSeconds > 0
      ? Math.max(0, Math.min(100, (secondsLeft / turnTimerSeconds) * 100))
      : 0;

  const isFolded = seat.status === 'FOLDED';
  const isBusted = seat.status === 'BUSTED';
  const isAllIn = seat.status === 'ALL_IN';
  const isWinner = typeof payoutAmount === 'number' && payoutAmount > 0;

  const timerColor =
    progressPct > 50 ? '#34d399' : progressPct > 25 ? '#d4a853' : '#ef4444';

  const holeCardsNode = seat.hasHoleCards ? (
    <div
      className={`flex items-center -space-x-2.5 z-10 transition-opacity duration-200 ${
        cardsPlacement === 'below' ? 'mt-1.5' : 'mb-1.5'
      } ${isFolded && !seat.holeCards ? 'opacity-30 scale-95' : 'opacity-100'}`}
    >
      {seat.holeCards ? (
        seat.holeCards.map((card, i) => {
          const isHighlighted =
            highlightedCards.length > 0 && isCardInList(card, highlightedCards);
          const isDimmed =
            highlightedCards.length > 0 && !isHighlighted && isWinner;
          return (
            <PlayingCard
              key={i}
              card={card}
              size={isViewer ? 'md' : 'sm'}
              highlighted={isHighlighted}
              dimmed={isDimmed}
              animated
              dealDelayMs={i * 55}
            />
          );
        })
      ) : (
        <>
          <PlayingCard faceDown size="sm" animated dealDelayMs={0} />
          <PlayingCard faceDown size="sm" animated dealDelayMs={55} />
        </>
      )}
    </div>
  ) : null;

  const statusLineNode = (
    <div className="mt-1 flex flex-wrap items-center justify-center gap-1 min-h-[18px]">
      {isWinner && (
        <span className="animate-panel-reveal inline-flex items-center gap-1 rounded-full bg-[#d4a853] px-2 py-0.5 text-[10px] font-bold text-neutral-950 shadow">
          <Trophy className="h-2.5 w-2.5" />
          +{formatChips(payoutAmount)}
        </span>
      )}

      {showdownHandLabel && (
        <span className="rounded-full border border-emerald-500/35 bg-emerald-950/90 px-2 py-0.5 text-[10px] font-medium text-emerald-300">
          {showdownHandLabel}
        </span>
      )}

      {seat.currentStreetBet > 0 && (
        <span className="inline-flex items-center gap-1 rounded-full border border-[#d4a853]/40 bg-[#0e1015]/95 px-2 py-0.5 text-[10px] font-mono font-semibold text-[#e5be6d] shadow">
          <span className="h-1.5 w-1.5 rounded-full bg-[#d4a853]" />
          {formatChips(seat.currentStreetBet)}
        </span>
      )}

      {isAllIn && (
        <span className="rounded-full bg-rose-600/90 px-2 py-0.5 text-[9px] font-bold tracking-wider uppercase text-white">
          All-In
        </span>
      )}
      {isBusted && (
        <span className="rounded-full bg-stone-800 px-2 py-0.5 text-[10px] font-medium text-stone-400">
          Busted
        </span>
      )}
      {seat.status === 'SITTING_OUT' && (
        <span className="rounded-full bg-stone-800 px-2 py-0.5 text-[10px] font-medium text-stone-400">
          Away
        </span>
      )}
      {!seat.isConnected && !seat.isBot && (
        <span className="rounded-full bg-rose-950/90 border border-rose-700/50 px-2 py-0.5 text-[10px] font-medium text-rose-300">
          Offline
        </span>
      )}
    </div>
  );

  return (
    <div
      className={`relative flex flex-col items-center select-none transition-opacity duration-200 ${
        isFolded || isBusted ? 'opacity-55' : 'opacity-100'
      }`}
    >
      {cardsPlacement === 'above' && holeCardsNode}

      {/* Main Pod */}
      <div className="relative z-20">
        {isActiveTurn && (
          <div
            className="absolute -inset-[2.5px] rounded-xl pointer-events-none"
            style={{
              background: `conic-gradient(${timerColor} ${progressPct}%, rgba(255,255,255,0.08) ${progressPct}% 100%)`,
              padding: '2.5px',
            }}
          >
            <div className="h-full w-full rounded-[10px] bg-[#13161c]" />
          </div>
        )}

        <div
          className={`relative flex items-center gap-2 rounded-xl border px-2.5 py-1.5 min-w-[144px] sm:min-w-[162px] xl:min-w-[174px] shadow-[0_8px_20px_rgba(0,0,0,0.5)] backdrop-blur-sm transition-colors duration-150 ${
            isWinner
              ? 'border-[#d4a853] bg-[#1c1810]/95'
              : isActiveTurn
              ? 'border-transparent bg-[#191d25]'
              : isViewer
              ? 'border-emerald-500/45 bg-[#141820]/95'
              : 'border-white/[0.09] bg-[#14171d]/92'
          }`}
        >
          {/* Avatar */}
          <div className="relative flex h-7 w-7 sm:h-8 sm:w-8 shrink-0 items-center justify-center rounded-lg bg-white/[0.06] border border-white/[0.08] text-base">
            {seat.avatar}
            {!seat.isConnected && !seat.isBot && (
              <span
                title="Disconnected"
                className="absolute -bottom-1 -right-1 flex h-3.5 w-3.5 items-center justify-center rounded-full bg-rose-600 text-white"
              >
                <WifiOff className="h-2 w-2" />
              </span>
            )}
          </div>

          {/* Name & Chips */}
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <span className="truncate text-xs font-semibold text-stone-100 max-w-[84px] xl:max-w-[96px]">
                {seat.name}
              </span>
              {seat.isBot && seat.botDifficulty && (
                <span
                  className="inline-flex items-center gap-1 text-[9px] font-medium text-stone-400"
                  title={`${BOT_DIFFICULTY_PROFILES[seat.botDifficulty].label} Bot`}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      BOT_DOT_COLOR[seat.botDifficulty] ?? 'bg-stone-400'
                    }`}
                  />
                  {BOT_DIFFICULTY_PROFILES[seat.botDifficulty].label}
                </span>
              )}
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] sm:text-xs font-mono font-semibold text-[#e5be6d] tabular-nums">
                {formatChips(seat.chips)}
              </span>
              {isFolded && (
                <span className="text-[9px] font-medium uppercase tracking-wider text-stone-500">
                  Fold
                </span>
              )}
            </div>
          </div>

          {/* Classic Casino Dealer Puck & Subtle Blind Chips */}
          <div className="absolute -top-2 -right-2 flex items-center gap-0.5">
            {isDealer && (
              <span
                title="Dealer Button"
                className="flex h-5 w-5 items-center justify-center rounded-full bg-[#f5efe0] text-[9px] font-black text-neutral-950 shadow-md ring-1 ring-[#d4a853]"
              >
                D
              </span>
            )}
            {isSmallBlind && (
              <span className="rounded-full bg-sky-500/90 px-1.5 py-0 text-[9px] font-bold text-neutral-950 shadow">
                SB
              </span>
            )}
            {isBigBlind && (
              <span className="rounded-full bg-amber-500/90 px-1.5 py-0 text-[9px] font-bold text-neutral-950 shadow">
                BB
              </span>
            )}
          </div>
        </div>
      </div>

      {cardsPlacement === 'below' && holeCardsNode}
      {statusLineNode}
    </div>
  );
}
