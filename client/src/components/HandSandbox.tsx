import { useMemo, useState } from 'react';
import { Shuffle, Trophy, Scale } from 'lucide-react';
import type { Card } from '@pokieer/shared';
import { compareEvaluatedHands, evaluateBestHand } from '@pokieer/shared/evaluator';
import { PlayingCard } from './PlayingCard';
import {
  ALL_RANKS,
  ALL_SUITS,
  FULL_DECK,
  formatRank,
  getSuitSymbol,
  isCardInList,
  isSameCard,
} from '../utils/cards';

type SlotTarget =
  | { group: 'playerA'; index: number }
  | { group: 'playerB'; index: number }
  | { group: 'board'; index: number };

const INITIAL_A: [Card, Card] = [
  { rank: 14, suit: 'spades' },
  { rank: 13, suit: 'hearts' },
];
const INITIAL_B: [Card, Card] = [
  { rank: 14, suit: 'diamonds' },
  { rank: 12, suit: 'clubs' },
];
const INITIAL_BOARD: [Card, Card, Card, Card, Card] = [
  { rank: 14, suit: 'clubs' },
  { rank: 10, suit: 'spades' },
  { rank: 7, suit: 'hearts' },
  { rank: 4, suit: 'diamonds' },
  { rank: 2, suit: 'spades' },
];

export function HandSandbox() {
  const [playerA, setPlayerA] = useState<[Card, Card]>(INITIAL_A);
  const [playerB, setPlayerB] = useState<[Card, Card]>(INITIAL_B);
  const [board, setBoard] = useState<[Card, Card, Card, Card, Card]>(INITIAL_BOARD);
  const [activeSlot, setActiveSlot] = useState<SlotTarget | null>(null);

  const allSelectedCards = useMemo(
    () => [...playerA, ...playerB, ...board],
    [playerA, playerB, board]
  );

  const result = useMemo(() => {
    const evalA = evaluateBestHand([...playerA, ...board]);
    const evalB = evaluateBestHand([...playerB, ...board]);
    const cmp = compareEvaluatedHands(evalA, evalB);
    return { evalA, evalB, cmp };
  }, [playerA, playerB, board]);

  const handleRandomizeAll = () => {
    const shuffled = [...FULL_DECK];
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    setPlayerA([shuffled[0], shuffled[1]]);
    setPlayerB([shuffled[2], shuffled[3]]);
    setBoard([shuffled[4], shuffled[5], shuffled[6], shuffled[7], shuffled[8]]);
    setActiveSlot(null);
  };

  const handlePickCard = (card: Card) => {
    if (!activeSlot) return;

    // Prevent duplicate cards across all 9 slots
    const currentInSlot =
      activeSlot.group === 'playerA'
        ? playerA[activeSlot.index]
        : activeSlot.group === 'playerB'
        ? playerB[activeSlot.index]
        : board[activeSlot.index];

    if (isSameCard(card, currentInSlot)) {
      setActiveSlot(null);
      return;
    }

    if (isCardInList(card, allSelectedCards)) {
      return;
    }

    if (activeSlot.group === 'playerA') {
      const next: [Card, Card] = [...playerA] as [Card, Card];
      next[activeSlot.index] = card;
      setPlayerA(next);
    } else if (activeSlot.group === 'playerB') {
      const next: [Card, Card] = [...playerB] as [Card, Card];
      next[activeSlot.index] = card;
      setPlayerB(next);
    } else {
      const next: [Card, Card, Card, Card, Card] = [...board] as [
        Card,
        Card,
        Card,
        Card,
        Card,
      ];
      next[activeSlot.index] = card;
      setBoard(next);
    }
    setActiveSlot(null);
  };

  const aWins = result.cmp > 0;
  const bWins = result.cmp < 0;
  const isTie = result.cmp === 0;

  return (
    <div className="rounded-2xl border border-amber-400/30 bg-slate-950/80 p-4 sm:p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h4 className="text-sm sm:text-base font-bold text-white flex items-center gap-2">
            <Scale className="h-4 w-4 text-amber-400" />
            Hand Comparison Sandbox
          </h4>
          <p className="text-xs text-slate-400 mt-0.5">
            Click any card below to swap it, or randomize a deal. Duplicate cards are
            automatically prevented.
          </p>
        </div>

        <button
          type="button"
          onClick={handleRandomizeAll}
          className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/15 hover:bg-emerald-500/25 px-3 py-1.5 text-xs font-bold text-emerald-200 transition-colors cursor-pointer"
        >
          <Shuffle className="h-3.5 w-3.5" />
          Randomize Deal
        </button>
      </div>

      {/* Players & Board */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-center">
        {/* Player A */}
        <div
          className={`lg:col-span-3 rounded-xl border p-3 flex flex-col items-center gap-2 ${
            aWins || isTie
              ? 'border-amber-400/60 bg-amber-500/10'
              : 'border-slate-800 bg-slate-900/70'
          }`}
        >
          <div className="flex items-center gap-1.5 text-xs font-bold text-white">
            <span>Player A</span>
            {(aWins || isTie) && <Trophy className="h-3.5 w-3.5 text-amber-400" />}
          </div>
          <div className="flex items-center gap-2">
            {playerA.map((card, i) => {
              const isSelected =
                activeSlot?.group === 'playerA' && activeSlot.index === i;
              const isWinnerCard =
                (aWins || isTie) && isCardInList(card, result.evalA.bestFive);
              return (
                <div
                  key={i}
                  className={isSelected ? 'ring-2 ring-emerald-400 rounded-lg p-0.5' : ''}
                >
                  <PlayingCard
                    card={card}
                    size="sm"
                    highlighted={isWinnerCard}
                    onClick={() => setActiveSlot({ group: 'playerA', index: i })}
                  />
                </div>
              );
            })}
          </div>
          <div className="text-[11px] font-semibold text-center text-emerald-300">
            {result.evalA.label}
          </div>
        </div>

        {/* 5-Card Board */}
        <div className="lg:col-span-6 rounded-xl border border-emerald-500/30 bg-emerald-950/35 p-3 flex flex-col items-center gap-2">
          <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-300">
            5-Card Community Board
          </div>
          <div className="flex flex-wrap items-center justify-center gap-1.5 sm:gap-2">
            {board.map((card, i) => {
              const isSelected =
                activeSlot?.group === 'board' && activeSlot.index === i;
              const inWinnerBestFive =
                (aWins && isCardInList(card, result.evalA.bestFive)) ||
                (bWins && isCardInList(card, result.evalB.bestFive)) ||
                (isTie &&
                  (isCardInList(card, result.evalA.bestFive) ||
                    isCardInList(card, result.evalB.bestFive)));
              return (
                <div
                  key={i}
                  className={isSelected ? 'ring-2 ring-emerald-400 rounded-lg p-0.5' : ''}
                >
                  <PlayingCard
                    card={card}
                    size="sm"
                    highlighted={inWinnerBestFive}
                    onClick={() => setActiveSlot({ group: 'board', index: i })}
                  />
                </div>
              );
            })}
          </div>
        </div>

        {/* Player B */}
        <div
          className={`lg:col-span-3 rounded-xl border p-3 flex flex-col items-center gap-2 ${
            bWins || isTie
              ? 'border-amber-400/60 bg-amber-500/10'
              : 'border-slate-800 bg-slate-900/70'
          }`}
        >
          <div className="flex items-center gap-1.5 text-xs font-bold text-white">
            <span>Player B</span>
            {(bWins || isTie) && <Trophy className="h-3.5 w-3.5 text-amber-400" />}
          </div>
          <div className="flex items-center gap-2">
            {playerB.map((card, i) => {
              const isSelected =
                activeSlot?.group === 'playerB' && activeSlot.index === i;
              const isWinnerCard =
                (bWins || isTie) && isCardInList(card, result.evalB.bestFive);
              return (
                <div
                  key={i}
                  className={isSelected ? 'ring-2 ring-emerald-400 rounded-lg p-0.5' : ''}
                >
                  <PlayingCard
                    card={card}
                    size="sm"
                    highlighted={isWinnerCard}
                    onClick={() => setActiveSlot({ group: 'playerB', index: i })}
                  />
                </div>
              );
            })}
          </div>
          <div className="text-[11px] font-semibold text-center text-emerald-300">
            {result.evalB.label}
          </div>
        </div>
      </div>

      {/* Verdict Banner */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/90 px-4 py-2.5 text-xs sm:text-sm text-center">
        {aWins ? (
          <span>
            <strong className="text-amber-300">Player A wins</strong> with{' '}
            <strong className="text-white">{result.evalA.label}</strong> (beats{' '}
            {result.evalB.label}).
          </span>
        ) : bWins ? (
          <span>
            <strong className="text-amber-300">Player B wins</strong> with{' '}
            <strong className="text-white">{result.evalB.label}</strong> (beats{' '}
            {result.evalA.label}).
          </span>
        ) : (
          <span>
            <strong className="text-amber-300">Split Pot (Exact Tie)!</strong> Both
            players make <strong className="text-white">{result.evalA.label}</strong>.
          </span>
        )}
      </div>

      {/* Interactive 52-card Picker when a slot is selected */}
      {activeSlot && (
        <div className="rounded-xl border border-emerald-500/40 bg-slate-900 p-3 space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="font-bold text-emerald-300">
              Select replacement card for{' '}
              {activeSlot.group === 'board'
                ? `Board #${activeSlot.index + 1}`
                : `${activeSlot.group === 'playerA' ? 'Player A' : 'Player B'} Card #${
                    activeSlot.index + 1
                  }`}
            </span>
            <button
              type="button"
              onClick={() => setActiveSlot(null)}
              className="text-slate-400 hover:text-white cursor-pointer"
            >
              Cancel
            </button>
          </div>

          <div className="space-y-1.5">
            {ALL_SUITS.map((suit) => (
              <div key={suit} className="flex flex-wrap gap-1">
                {ALL_RANKS.map((rank) => {
                  const candidate: Card = { rank, suit };
                  const used = isCardInList(candidate, allSelectedCards);
                  return (
                    <button
                      key={`${rank}-${suit}`}
                      type="button"
                      disabled={used}
                      onClick={() => handlePickCard(candidate)}
                      className={`w-8 h-7 rounded text-[11px] font-bold border transition-colors ${
                        used
                          ? 'border-slate-800 bg-slate-950 text-slate-600 cursor-not-allowed'
                          : 'border-slate-700 bg-slate-800 hover:border-amber-400 hover:bg-slate-700 text-white cursor-pointer'
                      }`}
                    >
                      {formatRank(rank)}
                      {getSuitSymbol(suit)}
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
