import { useEffect, useRef, useState } from 'react';
import { Lightbulb } from 'lucide-react';
import type { PlayerActionRequest, ValidActions } from '@pokieer/shared';
import { formatChips } from '../utils/cards';

interface ActionBarProps {
  validActions: ValidActions;
  totalPot: number;
  currentStreetBet: number;
  bigBlind: number;
  turnDeadlineAt: number | null;
  turnTimerSeconds: number;
  assistSummary?: {
    handLabel: string;
    potOddsPct: number | null;
    callAmount: number;
  } | null;
  onAction: (action: PlayerActionRequest) => void;
}

export function ActionBar({
  validActions,
  totalPot,
  currentStreetBet,
  bigBlind,
  turnDeadlineAt,
  turnTimerSeconds,
  assistSummary = null,
  onAction,
}: ActionBarProps) {
  const canBetOrRaise = validActions.canBet || validActions.canRaise;
  const minTo = validActions.minBetOrRaiseTo;
  const maxTo = validActions.maxBetOrRaiseTo;

  const [betToAmount, setBetToAmount] = useState<number>(minTo);
  const [secondsLeft, setSecondsLeft] = useState<number>(turnTimerSeconds);

  const clampAmount = (val: number) =>
    Math.max(minTo, Math.min(maxTo, Math.round(val)));

  useEffect(() => {
    setBetToAmount(minTo);
  }, [minTo, maxTo]);

  useEffect(() => {
    if (!turnDeadlineAt || turnTimerSeconds <= 0) {
      setSecondsLeft(turnTimerSeconds);
      return;
    }
    const update = () => {
      setSecondsLeft(Math.max(0, (turnDeadlineAt - Date.now()) / 1000));
    };
    update();
    const id = window.setInterval(update, 80);
    return () => window.clearInterval(id);
  }, [turnDeadlineAt, turnTimerSeconds]);

  const betToRef = useRef(betToAmount);
  betToRef.current = betToAmount;
  const validRef = useRef(validActions);
  validRef.current = validActions;
  const onActionRef = useRef(onAction);
  onActionRef.current = onAction;

  // Keyboard shortcuts: F = Fold, C = Check/Call, R = Raise/Bet, Up/Down = adjust sizing
  useEffect(() => {
    const stepSize = Math.max(1, bigBlind || Math.round((maxTo - minTo) / 20));
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isInputFocused =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT';
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      const va = validRef.current;
      const key = e.key.toLowerCase();

      if (key === 'arrowup' || key === 'arrowdown') {
        if (!va.canBet && !va.canRaise) return;
        e.preventDefault();
        const delta = key === 'arrowup' ? stepSize : -stepSize;
        setBetToAmount((prev) =>
          Math.max(va.minBetOrRaiseTo, Math.min(va.maxBetOrRaiseTo, Math.round(prev + delta)))
        );
        return;
      }

      if (isInputFocused) return;

      if (key === 'f' && va.canFold) {
        e.preventDefault();
        onActionRef.current({ type: 'FOLD' });
      } else if (key === 'c') {
        if (va.canCheck) {
          e.preventDefault();
          onActionRef.current({ type: 'CHECK' });
        } else if (va.canCall) {
          e.preventDefault();
          onActionRef.current({ type: 'CALL' });
        }
      } else if (key === 'r') {
        if (va.canBet || va.canRaise) {
          e.preventDefault();
          const clamped = Math.max(
            va.minBetOrRaiseTo,
            Math.min(va.maxBetOrRaiseTo, Math.round(betToRef.current))
          );
          onActionRef.current({
            type: va.canBet ? 'BET' : 'RAISE',
            amount: clamped,
          });
        } else if (va.canAllIn) {
          e.preventDefault();
          onActionRef.current({ type: 'ALL_IN' });
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [bigBlind, minTo, maxTo]);

  const halfPotTo = clampAmount(
    currentStreetBet +
      validActions.callAmount +
      Math.max(1, Math.round((totalPot + validActions.callAmount) * 0.5))
  );
  const fullPotTo = clampAmount(
    currentStreetBet +
      validActions.callAmount +
      Math.max(1, totalPot + validActions.callAmount)
  );

  const actionType = validActions.canBet ? 'BET' : 'RAISE';
  const clampedBet = clampAmount(betToAmount);
  const sliderPct =
    maxTo > minTo ? ((clampedBet - minTo) / (maxTo - minTo)) * 100 : 100;
  const timerPct =
    turnDeadlineAt && turnTimerSeconds > 0
      ? Math.max(0, Math.min(100, (secondsLeft / turnTimerSeconds) * 100))
      : 0;

  return (
    <div
      data-testid="action-dock"
      className="animate-panel-reveal relative overflow-hidden rounded-2xl border border-[#d4a853]/30 bg-[#0d0e13]/82 px-3.5 py-2.5 shadow-[0_18px_48px_rgba(0,0,0,0.84)] backdrop-blur-md"
    >
      {/* Integrated Thin Gold Turn-Timer Bar along Top Edge */}
      {turnDeadlineAt && (
        <div className="pointer-events-none absolute top-0 inset-x-0 h-[2.5px] bg-white/[0.06]">
          <div
            className="h-full transition-[width] duration-100 ease-linear"
            style={{
              width: `${timerPct}%`,
              background:
                timerPct > 42
                  ? 'linear-gradient(90deg, #c99538 0%, #f3d488 100%)'
                  : timerPct > 20
                    ? '#f59e0b'
                    : '#ef4444',
            }}
          />
        </div>
      )}

      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
        {/* Primary Actions + Inline Hand / Odds Assist */}
        <div className="flex flex-wrap md:flex-nowrap items-center gap-2">
          {validActions.canFold && (
            <button
              type="button"
              onClick={() => onAction({ type: 'FOLD' })}
              title="Fold hand (Shortcut: F)"
              className="group btn-tactile inline-flex items-center gap-1.5 rounded-xl border border-rose-500/25 bg-rose-950/65 hover:bg-rose-900/80 px-3.5 py-1.5 text-xs sm:text-sm font-semibold text-rose-200 cursor-pointer"
            >
              <span>Fold</span>
              <kbd className="hidden sm:inline rounded bg-black/35 px-1 py-0.2 text-[9px] font-mono text-rose-300/65 opacity-45 group-hover:opacity-100 transition-opacity">
                F
              </kbd>
            </button>
          )}

          {validActions.canCheck && (
            <button
              type="button"
              onClick={() => onAction({ type: 'CHECK' })}
              title="Check (Shortcut: C)"
              className="group btn-tactile inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.09] hover:bg-white/[0.16] px-4 py-1.5 text-xs sm:text-sm font-semibold text-stone-100 cursor-pointer"
            >
              <span>Check</span>
              <kbd className="hidden sm:inline rounded bg-black/35 px-1 py-0.2 text-[9px] font-mono text-stone-300/65 opacity-45 group-hover:opacity-100 transition-opacity">
                C
              </kbd>
            </button>
          )}

          {validActions.canCall && (
            <button
              type="button"
              onClick={() => onAction({ type: 'CALL' })}
              title="Call current bet (Shortcut: C)"
              className="group btn-tactile inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 border border-emerald-400/25 px-4 py-1.5 text-xs sm:text-sm font-bold text-white shadow-sm cursor-pointer tabular-nums"
            >
              <span>Call {formatChips(validActions.callAmount)}</span>
              <kbd className="hidden sm:inline rounded bg-black/25 px-1 py-0.2 text-[9px] font-mono text-emerald-100/70 opacity-50 group-hover:opacity-100 transition-opacity">
                C
              </kbd>
            </button>
          )}

          {validActions.canAllIn && !canBetOrRaise && (
            <button
              type="button"
              onClick={() => onAction({ type: 'ALL_IN' })}
              title="Move All-In (Shortcut: R)"
              className="group btn-tactile inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-b from-[#f0ca76] to-[#c99538] hover:brightness-105 px-4 py-1.5 text-xs sm:text-sm font-bold text-neutral-950 shadow-sm cursor-pointer tabular-nums"
            >
              <span>All-In ({formatChips(validActions.allInAmount)})</span>
              <kbd className="hidden sm:inline rounded bg-black/15 px-1 py-0.2 text-[9px] font-mono text-neutral-900/70 opacity-55 group-hover:opacity-100 transition-opacity">
                R
              </kbd>
            </button>
          )}

          {assistSummary && (
            <div className="hidden sm:inline-flex items-center gap-1.5 pl-2 border-l border-white/10 text-[11px] text-stone-300">
              <Lightbulb className="h-3 w-3 text-[#d4a853] shrink-0" />
              <span className="font-medium text-[#e5be6d] truncate max-w-[160px]">
                {assistSummary.handLabel}
              </span>
              {assistSummary.potOddsPct !== null && (
                <span className="font-mono text-emerald-300/90 tabular-nums">
                  · {assistSummary.potOddsPct.toFixed(0)}% odds
                </span>
              )}
            </div>
          )}
        </div>

        {/* Sleek Bet Sizing Controls */}
        {canBetOrRaise && (
          <div
            className="flex flex-wrap sm:flex-nowrap items-center gap-2 flex-1 justify-end"
            title="Adjust sizing with Up/Down arrows"
          >
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => setBetToAmount(minTo)}
                className="btn-tactile rounded-lg border border-white/10 bg-white/[0.05] hover:bg-white/[0.12] px-2 py-1 text-[11px] font-medium text-stone-300 whitespace-nowrap cursor-pointer"
              >
                Min
              </button>
              <button
                type="button"
                onClick={() => setBetToAmount(halfPotTo)}
                className="btn-tactile rounded-lg border border-white/10 bg-white/[0.05] hover:bg-white/[0.12] px-2 py-1 text-[11px] font-medium text-stone-300 whitespace-nowrap cursor-pointer"
              >
                ½ Pot
              </button>
              <button
                type="button"
                onClick={() => setBetToAmount(fullPotTo)}
                className="btn-tactile rounded-lg border border-white/10 bg-white/[0.05] hover:bg-white/[0.12] px-2 py-1 text-[11px] font-medium text-stone-300 whitespace-nowrap cursor-pointer"
              >
                Pot
              </button>
              <button
                type="button"
                onClick={() => setBetToAmount(maxTo)}
                className="btn-tactile rounded-lg border border-rose-500/25 bg-rose-500/15 hover:bg-rose-500/25 px-2 py-1 text-[11px] font-semibold text-rose-300 whitespace-nowrap cursor-pointer"
              >
                All-In
              </button>
            </div>

            <div className="flex items-center gap-2 flex-1 min-w-[130px] max-w-[200px]">
              <input
                type="range"
                aria-label="Raise amount slider"
                min={minTo}
                max={maxTo}
                step={1}
                value={clampedBet}
                onChange={(e) => setBetToAmount(clampAmount(Number(e.target.value)))}
                style={{
                  background: `linear-gradient(90deg, #d4a853 ${sliderPct}%, rgba(255,255,255,0.12) ${sliderPct}%)`,
                }}
                className="casino-range w-full cursor-pointer"
              />
              <input
                type="number"
                aria-label="Raise amount input"
                min={minTo}
                max={maxTo}
                value={betToAmount}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  if (!Number.isNaN(val)) {
                    setBetToAmount(val);
                  }
                }}
                onBlur={() => setBetToAmount((v) => clampAmount(v))}
                className="w-16 rounded-lg border border-white/10 bg-black/45 px-2 py-1 text-right font-mono text-xs font-bold text-[#f3d488] focus:outline-none focus:ring-1 focus:ring-[#d4a853] tabular-nums"
              />
            </div>

            <button
              type="button"
              onClick={() => {
                onAction({ type: actionType, amount: clampedBet });
              }}
              title="Submit bet/raise (Shortcut: R · Sizing: ↑/↓)"
              className="group btn-tactile inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-b from-[#f0ca76] to-[#c99538] hover:brightness-105 border border-[#fae1a4]/40 px-4 py-1.5 text-xs sm:text-sm font-bold text-neutral-950 shadow-[0_4px_16px_rgba(212,168,83,0.28)] cursor-pointer whitespace-nowrap tabular-nums"
            >
              <span>
                {validActions.canBet ? 'Bet' : 'Raise to'} {formatChips(clampedBet)}
              </span>
              <kbd className="hidden sm:inline rounded bg-black/15 px-1 py-0.2 text-[9px] font-mono text-neutral-900/75 opacity-55 group-hover:opacity-100 transition-opacity">
                R
              </kbd>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
