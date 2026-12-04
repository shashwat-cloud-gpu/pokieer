import { useState } from 'react';
import { ArrowDown, Check, ChevronRight } from 'lucide-react';
import {
  HAND_RANKINGS_REFERENCE,
  type Card,
  type HandCategory,
} from '@pokieer/shared';
import { PlayingCard } from './PlayingCard';

interface HandHierarchyPanelProps {
  currentCategory?: HandCategory | null;
  currentLabel?: string | null;
  preflopNote?: string | null;
  drawCategories?: HandCategory[];
  compact?: boolean;
}

interface LadderTier {
  category: HandCategory;
  label: string;
  rankOrder: number; // 1 = weakest (High Card) .. 10 = strongest (Royal Flush)
  displayRank: string;
  summary: string;
  sampleHand: [Card, Card, Card, Card, Card];
}

const REFERENCE_BY_CATEGORY = new Map(
  HAND_RANKINGS_REFERENCE.map((item) => [item.category, item])
);

const LADDER_TIERS: LadderTier[] = [
  {
    category: 'HIGH_CARD',
    label: 'High Card',
    rankOrder: 1,
    displayRank: '#10',
    summary: 'No pair or combo. Highest single card plays.',
    sampleHand: REFERENCE_BY_CATEGORY.get('HIGH_CARD')!.sampleHand,
  },
  {
    category: 'ONE_PAIR',
    label: 'One Pair',
    rankOrder: 2,
    displayRank: '#09',
    summary: 'Two cards of matching rank. Beats High Card.',
    sampleHand: REFERENCE_BY_CATEGORY.get('ONE_PAIR')!.sampleHand,
  },
  {
    category: 'TWO_PAIR',
    label: 'Two Pair',
    rankOrder: 3,
    displayRank: '#08',
    summary: 'Two distinct pairs + kicker. Beats One Pair & below.',
    sampleHand: REFERENCE_BY_CATEGORY.get('TWO_PAIR')!.sampleHand,
  },
  {
    category: 'THREE_OF_A_KIND',
    label: 'Three of a Kind',
    rankOrder: 4,
    displayRank: '#07',
    summary: 'Three cards of one rank. Beats Two Pair & below.',
    sampleHand: REFERENCE_BY_CATEGORY.get('THREE_OF_A_KIND')!.sampleHand,
  },
  {
    category: 'STRAIGHT',
    label: 'Straight',
    rankOrder: 5,
    displayRank: '#06',
    summary: 'Five consecutive cards of mixed suits.',
    sampleHand: REFERENCE_BY_CATEGORY.get('STRAIGHT')!.sampleHand,
  },
  {
    category: 'FLUSH',
    label: 'Flush',
    rankOrder: 6,
    displayRank: '#05',
    summary: 'Any five cards of the same suit.',
    sampleHand: REFERENCE_BY_CATEGORY.get('FLUSH')!.sampleHand,
  },
  {
    category: 'FULL_HOUSE',
    label: 'Full House',
    rankOrder: 7,
    displayRank: '#04',
    summary: 'Three of a kind paired with two of another rank.',
    sampleHand: REFERENCE_BY_CATEGORY.get('FULL_HOUSE')!.sampleHand,
  },
  {
    category: 'FOUR_OF_A_KIND',
    label: 'Four of a Kind',
    rankOrder: 8,
    displayRank: '#03',
    summary: 'All four cards of one rank + kicker.',
    sampleHand: REFERENCE_BY_CATEGORY.get('FOUR_OF_A_KIND')!.sampleHand,
  },
  {
    category: 'STRAIGHT_FLUSH',
    label: 'Straight Flush',
    rankOrder: 9,
    displayRank: '#02',
    summary: 'Five suited consecutive cards (e.g., 9-8-7-6-5 suited).',
    sampleHand: REFERENCE_BY_CATEGORY.get('STRAIGHT_FLUSH')!.sampleHand,
  },
  {
    category: 'ROYAL_FLUSH',
    label: 'Royal Flush',
    rankOrder: 10,
    displayRank: '#01',
    summary: 'A-K-Q-J-10 all of the same suit. Unbeatable #1 hand.',
    sampleHand: REFERENCE_BY_CATEGORY.get('ROYAL_FLUSH')!.sampleHand,
  },
];

function getTierRankOrder(category: HandCategory | null | undefined): number | null {
  if (!category) return null;
  const match = LADDER_TIERS.find((t) => t.category === category);
  return match?.rankOrder ?? null;
}

export function HandHierarchyPanel({
  currentCategory = null,
  currentLabel = null,
  preflopNote = null,
  drawCategories = [],
  compact = false,
}: HandHierarchyPanelProps) {
  const [selectedCategory, setSelectedCategory] = useState<HandCategory | null>(null);

  const activeRankOrder = getTierRankOrder(currentCategory);
  const isRoyal = currentCategory === 'ROYAL_FLUSH';

  const inspectedTier = selectedCategory
    ? LADDER_TIERS.find((t) => t.category === selectedCategory) ?? null
    : null;

  return (
    <aside
      className={`flex h-full flex-col justify-between rounded-xl border border-white/[0.07] bg-[#13161c]/95 shadow-xl select-none overflow-hidden ${
        compact ? 'p-3 gap-2' : 'p-3.5 gap-2.5'
      }`}
      aria-label="Poker Hands Hierarchy"
    >
      {/* Clean Architectural Header */}
      <div className="shrink-0 flex items-center justify-between border-b border-white/[0.07] pb-2.5">
        <div>
          <h2 className="text-xs font-bold tracking-[0.14em] uppercase text-stone-100">
            Poker Hands
          </h2>
          <p className="text-[11px] text-stone-400 mt-0.5 flex items-center gap-1">
            <span>Weakest</span>
            <ArrowDown className="h-3 w-3 text-[#d4a853]" />
            <span className="text-[#e5be6d] font-medium">Strongest beats above</span>
          </p>
        </div>
        {activeRankOrder !== null && (
          <span className="rounded-md bg-[#d4a853]/15 border border-[#d4a853]/35 px-2 py-0.5 text-[10px] font-bold text-[#e5be6d] tabular-nums">
            Beats {activeRankOrder - 1}/9
          </span>
        )}
      </div>

      {/* Ladder Rows — Clean Strength Scale instead of heavy bubble pills */}
      <div className="relative flex-1 min-h-0 flex flex-col justify-evenly gap-1 pl-2">
        {/* Subtle vertical strength gradient spine */}
        <div
          className="pointer-events-none absolute left-0 top-2 bottom-2 w-[2px] rounded-full"
          style={{
            background:
              'linear-gradient(to bottom, rgba(168,162,158,0.22) 0%, rgba(16,185,129,0.5) 55%, rgba(212,168,83,0.95) 100%)',
          }}
        />

        {LADDER_TIERS.map((tier) => {
          const isCurrent =
            activeRankOrder !== null && tier.rankOrder === activeRankOrder;
          const isBeaten =
            activeRankOrder !== null && tier.rankOrder < activeRankOrder;
          const hasDraw = !isCurrent && drawCategories.includes(tier.category);
          const isSelected = selectedCategory === tier.category;

          // Subtle proportional strength bar width (10% -> 100%)
          const strengthPct = Math.round((tier.rankOrder / 10) * 100);

          return (
            <button
              key={tier.category}
              type="button"
              onClick={() =>
                setSelectedCategory((prev) =>
                  prev === tier.category ? null : tier.category
                )
              }
              title={`${tier.label}: ${tier.summary}`}
              className={`btn-tactile group relative flex w-full flex-1 max-h-10 items-center justify-between gap-2 rounded-lg px-2.5 py-1 text-left cursor-pointer ${
                isCurrent
                  ? 'bg-[#d4a853]/14 border border-[#d4a853]/55 text-white shadow-sm'
                  : isSelected
                  ? 'bg-white/[0.08] border border-white/20 text-white'
                  : hasDraw
                  ? 'bg-emerald-500/10 border border-emerald-500/35 text-emerald-100 hover:bg-emerald-500/15'
                  : isBeaten
                  ? 'border border-transparent text-stone-500 hover:bg-white/[0.04] hover:text-stone-300'
                  : 'border border-transparent text-stone-200 hover:bg-white/[0.05] hover:border-white/[0.06]'
              }`}
            >
              {/* Subtle background strength fill on current/selected */}
              <span
                className="pointer-events-none absolute left-0 bottom-0 h-[1.5px] rounded-full transition-opacity duration-200"
                style={{
                  width: `${strengthPct}%`,
                  backgroundColor: isCurrent
                    ? '#d4a853'
                    : hasDraw
                    ? '#34d399'
                    : 'rgba(255,255,255,0.08)',
                  opacity: isBeaten ? 0.25 : 0.75,
                }}
              />

              <span className="flex items-center gap-2 min-w-0">
                <span
                  className={`font-mono text-[10px] w-4 shrink-0 tabular-nums ${
                    isCurrent
                      ? 'text-[#e5be6d] font-bold'
                      : hasDraw
                      ? 'text-emerald-400 font-bold'
                      : isBeaten
                      ? 'text-stone-600'
                      : 'text-stone-500'
                  }`}
                >
                  {isBeaten ? (
                    <Check className="h-3 w-3 text-emerald-500/70" />
                  ) : (
                    tier.displayRank
                  )}
                </span>
                <span
                  className={`truncate text-xs font-semibold tracking-wide ${
                    isBeaten ? 'line-through decoration-stone-600/60' : ''
                  }`}
                >
                  {tier.label}
                </span>
              </span>

              <span className="shrink-0 flex items-center gap-1">
                {isCurrent ? (
                  <span className="rounded px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider bg-[#d4a853] text-neutral-950">
                    {isRoyal ? 'Royal' : 'Yours'}
                  </span>
                ) : hasDraw ? (
                  <span className="rounded border border-emerald-500/45 bg-emerald-500/15 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-emerald-300">
                    Draw
                  </span>
                ) : (
                  <ChevronRight
                    className={`h-3 w-3 transition-transform duration-150 ${
                      isSelected
                        ? 'rotate-90 text-stone-300'
                        : 'text-stone-600 opacity-0 group-hover:opacity-100'
                    }`}
                  />
                )}
              </span>
            </button>
          );
        })}
      </div>

      {/* Footer: Current Hand Summary or Interactive Tier Sample */}
      <div className="shrink-0 rounded-lg border border-white/[0.07] bg-[#0e1015] p-2.5 text-[11px] text-stone-300">
        {inspectedTier ? (
          <div className="animate-panel-reveal space-y-2">
            <div className="flex items-center justify-between gap-1">
              <span className="font-bold text-[#e5be6d] uppercase tracking-wider text-[10px]">
                {inspectedTier.label}
              </span>
              <button
                type="button"
                onClick={() => setSelectedCategory(null)}
                className="text-[10px] text-stone-400 hover:text-white cursor-pointer"
              >
                Dismiss
              </button>
            </div>
            <p className="text-[11px] leading-snug text-stone-300">
              {inspectedTier.summary}
            </p>
            <div className="flex items-center justify-between gap-1 pt-0.5">
              {inspectedTier.sampleHand.map((card, i) => (
                <PlayingCard key={i} card={card} size="xs" />
              ))}
            </div>
          </div>
        ) : currentLabel ? (
          <div>
            <div className="text-[10px] uppercase tracking-wider text-stone-500">
              Current Best Hand
            </div>
            <div className="font-semibold text-[#e5be6d] leading-snug mt-0.5">
              {currentLabel}
            </div>
            {drawCategories.length > 0 && (
              <div className="mt-1 text-[10px] text-emerald-300">
                Live draw: {drawCategories.map((d) => d.replace(/_/g, ' ')).join(', ')}
              </div>
            )}
          </div>
        ) : preflopNote ? (
          <div>
            <div className="text-[10px] uppercase tracking-wider text-stone-500">
              Starting Hand
            </div>
            <div className="font-semibold text-stone-200 mt-0.5">{preflopNote}</div>
          </div>
        ) : (
          <div className="text-stone-400 leading-snug">
            Click any rank above to preview example cards and what it beats.
          </div>
        )}
      </div>
    </aside>
  );
}
