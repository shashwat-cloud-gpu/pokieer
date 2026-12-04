import { useEffect, useState } from 'react';
import { Trophy, WifiOff } from 'lucide-react';
import { BOT_DIFFICULTY_PROFILES, type PublicSeatState } from '@pokieer/shared';
import { formatChips } from '../../utils/cards';
import type { ActionPill } from './TableVisualDirector';

interface SeatHudPillProps {
  seat: PublicSeatState;
  isViewer: boolean;
  isActiveTurn: boolean;
  isDealer: boolean;
  isSmallBlind: boolean;
  isBigBlind: boolean;
  turnDeadlineAt: number | null;
  turnTimerSeconds: number;
  payoutAmount?: number;
  showdownHandLabel?: string;
  actionPill?: ActionPill;
  xPct: number;
  yPct: number;
  compact?: boolean;
}

const BOT_DOT_COLOR: Record<string, string> = {
  easy: 'bg-emerald-400',
  mid: 'bg-sky-400',
  high: 'bg-amber-400',
  cracked: 'bg-rose-400',
};

const ACTION_CALLOUT_COLORS: Record<ActionPill['tone'], string> = {
  fold: 'text-stone-400 bg-black/65',
  check: 'text-sky-300 bg-black/70',
  call: 'text-emerald-300 bg-black/70',
  raise: 'text-[#f3d488] bg-black/75',
  allin: 'text-rose-300 bg-rose-950/85',
};

export function SeatHudPill({
  seat,
  isViewer,
  isActiveTurn,
  isDealer,
  isSmallBlind,
  isBigBlind,
  turnDeadlineAt,
  turnTimerSeconds,
  payoutAmount,
  showdownHandLabel,
  actionPill,
  xPct,
  yPct,
  compact = false,
}: SeatHudPillProps) {
  const [secondsLeft, setSecondsLeft] = useState<number>(turnTimerSeconds);

  useEffect(() => {
    if (!isActiveTurn || !turnDeadlineAt) {
      setSecondsLeft(turnTimerSeconds);
      return;
    }

    const update = () => {
      setSecondsLeft(Math.max(0, (turnDeadlineAt - Date.now()) / 1000));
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

  // Keep Hero's low-profile nameplate cleanly in the lower-left foreground above Hero's stack
  // (6 o'clock viewer anchor), while opponents anchor directly at their 3D seat projections.
  const style = isViewer
    ? { left: `${Math.max(12, Math.min(24, xPct))}%`, top: `${Math.min(79, Math.max(68, yPct))}%` }
    : { left: `${xPct}%`, top: `${yPct}%` };

  return (
    <div
      data-testid={`seat-hud-${seat.seatIndex}`}
      data-player-id={seat.playerId}
      data-player-name={seat.name}
      data-is-viewer={isViewer ? 'true' : 'false'}
      style={style}
      className={`pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 z-20 flex flex-col items-center select-none transition-opacity duration-200 ${
        isFolded || isBusted ? 'opacity-50' : 'opacity-100'
      }`}
    >
      {/* Temporary Floating Action / Winner Callout */}
      <div className="mb-1 flex flex-wrap items-center justify-center gap-1 min-h-[18px]">
        {isWinner && (
          <span className="animate-panel-reveal inline-flex items-center gap-1 rounded-full bg-[#d4a853] px-2.5 py-0.5 text-[10px] font-bold tracking-wide text-neutral-950 shadow-lg">
            <Trophy className="h-2.5 w-2.5" />+{formatChips(payoutAmount)}
          </span>
        )}
        {showdownHandLabel && (
          <span className="rounded-full bg-black/75 px-2 py-0.5 text-[10px] font-medium text-emerald-300 backdrop-blur-md">
            {showdownHandLabel}
          </span>
        )}
        {!isWinner && actionPill && (
          <span
            className={`animate-panel-reveal rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider backdrop-blur-md transition-opacity duration-300 ${ACTION_CALLOUT_COLORS[actionPill.tone]}`}
          >
            {actionPill.label}
          </span>
        )}
        {!actionPill && isAllIn && (
          <span className="rounded-full bg-rose-600/90 px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider text-white">
            All-In
          </span>
        )}
      </div>

      {/* Sleek Low-Profile Translucent Nameplate with Thin Gold Turn-Timer Underline */}
      <div
        className={`relative overflow-hidden rounded-lg backdrop-blur-md transition-colors duration-200 ${
          compact && !isViewer
            ? 'px-2 py-1 min-w-[108px] sm:min-w-[120px]'
            : 'px-2.5 py-1.5 min-w-[124px] sm:min-w-[140px]'
        } ${
          isWinner
            ? 'bg-[#1c160c]/82 border-b-2 border-[#d4a853]'
            : isActiveTurn
              ? 'bg-black/72'
              : 'bg-black/48 border-b border-white/[0.08]'
        }`}
      >
        <div className="flex items-center gap-2">
          {/* Avatar */}
          <div className="relative flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-white/[0.06] text-xs">
            {seat.avatar}
            {!seat.isConnected && !seat.isBot && (
              <span className="absolute -bottom-1 -right-1 flex h-3 w-3 items-center justify-center rounded-full bg-rose-600 text-white">
                <WifiOff className="h-2 w-2" />
              </span>
            )}
          </div>

          {/* Name, Tier Dot & Tabular Stack */}
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <span className="truncate text-[11px] font-semibold tracking-tight text-stone-100 max-w-[78px] sm:max-w-[92px]">
                {seat.name}
              </span>
              {seat.isBot && seat.botDifficulty && (
                <span className="inline-flex items-center gap-1 text-[9px] font-medium text-stone-400">
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      BOT_DOT_COLOR[seat.botDifficulty] ?? 'bg-stone-400'
                    }`}
                  />
                  {BOT_DIFFICULTY_PROFILES[seat.botDifficulty].label}
                </span>
              )}
              {isDealer && (
                <span className="ml-auto inline-flex h-4 w-4 items-center justify-center rounded-full bg-[#f5efe0] text-[8.5px] font-black text-neutral-950">
                  D
                </span>
              )}
              {isSmallBlind && (
                <span className="rounded bg-sky-500/85 px-1 text-[8px] font-bold text-neutral-950">
                  SB
                </span>
              )}
              {isBigBlind && (
                <span className="rounded bg-amber-500/85 px-1 text-[8px] font-bold text-neutral-950">
                  BB
                </span>
              )}
            </div>

            <div className="flex items-center justify-between gap-2 leading-tight mt-0.5">
              <span className="text-[11px] font-mono font-semibold text-[#e5be6d] tabular-nums">
                {formatChips(seat.chips)}
              </span>
              {seat.currentStreetBet > 0 && (
                <span className="text-[10px] font-mono text-emerald-300/90 tabular-nums">
                  {formatChips(seat.currentStreetBet)}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Animated Thin Gold Turn-Timer Underline */}
        {isActiveTurn && (
          <div className="absolute bottom-0 inset-x-0 h-[2px] bg-white/10">
            <div
              className="h-full transition-[width] duration-100 ease-linear"
              style={{
                width: `${progressPct}%`,
                backgroundColor:
                  progressPct > 45 ? '#e5be6d' : progressPct > 20 ? '#f59e0b' : '#ef4444',
              }}
            />
          </div>
        )}
      </div>
    </div>
  );
}
