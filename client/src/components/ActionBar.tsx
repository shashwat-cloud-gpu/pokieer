import { useEffect, useState } from 'react';
import type { PlayerActionRequest, ValidActions } from '@pokieer/shared';
import { formatChips } from '../utils/cards';

interface ActionBarProps {
  validActions: ValidActions;
  totalPot: number;
  currentStreetBet: number;
  onAction: (action: PlayerActionRequest) => void;
}

export function ActionBar({
  validActions,
  totalPot,
  currentStreetBet,
  onAction,
}: ActionBarProps) {
  const canBetOrRaise = validActions.canBet || validActions.canRaise;
  const minTo = validActions.minBetOrRaiseTo;
  const maxTo = validActions.maxBetOrRaiseTo;

  const [betToAmount, setBetToAmount] = useState<number>(minTo);

  useEffect(() => {
    setBetToAmount(minTo);
  }, [minTo, maxTo]);

  const clampAmount = (val: number) =>
    Math.max(minTo, Math.min(maxTo, Math.round(val)));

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

  return (
    <div className="animate-panel-reveal w-full rounded-xl border border-white/[0.08] bg-[#13161c]/95 px-3.5 py-2.5 sm:px-4 shadow-xl backdrop-blur-md">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
        {/* Primary Action Buttons */}
        <div className="flex flex-wrap items-center gap-2">
          {validActions.canFold && (
            <button
              type="button"
              onClick={() => onAction({ type: 'FOLD' })}
              className="btn-tactile rounded-lg border border-rose-500/35 bg-rose-500/12 hover:bg-rose-500/22 px-4 py-2 text-xs sm:text-sm font-semibold text-rose-200 cursor-pointer"
            >
              Fold
            </button>
          )}

          {validActions.canCheck && (
            <button
              type="button"
              onClick={() => onAction({ type: 'CHECK' })}
              className="btn-tactile rounded-lg border border-white/10 bg-white/[0.06] hover:bg-white/[0.12] px-4 py-2 text-xs sm:text-sm font-semibold text-stone-100 cursor-pointer"
            >
              Check
            </button>
          )}

          {validActions.canCall && (
            <button
              type="button"
              onClick={() => onAction({ type: 'CALL' })}
              className="btn-tactile rounded-lg bg-emerald-600 hover:bg-emerald-500 px-4 py-2 text-xs sm:text-sm font-bold text-white shadow-sm cursor-pointer tabular-nums"
            >
              Call {formatChips(validActions.callAmount)}
            </button>
          )}

          {validActions.canAllIn && !canBetOrRaise && (
            <button
              type="button"
              onClick={() => onAction({ type: 'ALL_IN' })}
              className="btn-tactile rounded-lg bg-[#d4a853] hover:bg-[#e2b968] px-4 py-2 text-xs sm:text-sm font-bold text-neutral-950 shadow-sm cursor-pointer tabular-nums"
            >
              All-In ({formatChips(validActions.allInAmount)})
            </button>
          )}
        </div>

        {/* Bet / Raise Controls */}
        {canBetOrRaise && (
          <div className="flex flex-col sm:flex-row sm:items-center gap-2 flex-1 lg:max-w-2xl justify-end">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setBetToAmount(minTo)}
                className="btn-tactile rounded-md border border-white/[0.08] bg-white/[0.04] hover:bg-white/[0.09] px-2.5 py-1.5 text-xs font-medium text-stone-300 cursor-pointer"
              >
                Min
              </button>
              <button
                type="button"
                onClick={() => setBetToAmount(halfPotTo)}
                className="btn-tactile rounded-md border border-white/[0.08] bg-white/[0.04] hover:bg-white/[0.09] px-2.5 py-1.5 text-xs font-medium text-stone-300 cursor-pointer"
              >
                ½ Pot
              </button>
              <button
                type="button"
                onClick={() => setBetToAmount(fullPotTo)}
                className="btn-tactile rounded-md border border-white/[0.08] bg-white/[0.04] hover:bg-white/[0.09] px-2.5 py-1.5 text-xs font-medium text-stone-300 cursor-pointer"
              >
                Pot
              </button>
              <button
                type="button"
                onClick={() => setBetToAmount(maxTo)}
                className="btn-tactile rounded-md border border-rose-500/35 bg-rose-500/10 hover:bg-rose-500/20 px-2.5 py-1.5 text-xs font-semibold text-rose-300 cursor-pointer"
              >
                All-In
              </button>
            </div>

            <div className="flex items-center gap-2 flex-1 min-w-[160px]">
              <input
                type="range"
                min={minTo}
                max={maxTo}
                step={1}
                value={betToAmount}
                onChange={(e) => setBetToAmount(clampAmount(Number(e.target.value)))}
                className="w-full accent-[#d4a853] cursor-pointer"
              />
              <input
                type="number"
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
                className="w-20 rounded-md border border-white/10 bg-[#0b0d11] px-2 py-1.5 text-right font-mono text-xs sm:text-sm font-bold text-[#e5be6d] focus:border-[#d4a853] focus:outline-none tabular-nums"
              />
            </div>

            <button
              type="button"
              onClick={() => {
                const target = clampAmount(betToAmount);
                onAction({ type: actionType, amount: target });
              }}
              className="btn-tactile rounded-lg bg-[#d4a853] hover:bg-[#e2b968] px-4 py-2 text-xs sm:text-sm font-bold text-neutral-950 cursor-pointer whitespace-nowrap tabular-nums"
            >
              {validActions.canBet ? 'Bet' : 'Raise to'} {formatChips(clampAmount(betToAmount))}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
