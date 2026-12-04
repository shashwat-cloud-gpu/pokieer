import type { Card, Suit } from '@pokieer/shared';
import { formatRank } from '../utils/cards';

export interface PlayingCardProps {
  card?: Card | null;
  faceDown?: boolean;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  highlighted?: boolean;
  dimmed?: boolean;
  animated?: boolean;
  dealDelayMs?: number;
  onClick?: () => void;
  className?: string;
}

/**
 * Fluid viewport-percentage sizing so cards scale naturally from 13" laptops
 * to 27" 1080p/1440p monitors while keeping exact 5:7 playing-card proportions.
 */
const SIZE_CLASSES: Record<NonNullable<PlayingCardProps['size']>, string> = {
  xs: 'w-8 sm:w-9 aspect-[5/7] rounded-[5px]',
  sm: 'w-[clamp(44px,3.25vw,66px)] aspect-[5/7] rounded-md',
  md: 'w-[clamp(56px,4.35vw,88px)] aspect-[5/7] rounded-lg',
  lg: 'w-[clamp(50px,5.25vw,108px)] aspect-[5/7] rounded-[10px]',
};

const SUIT_THEME: Record<
  Suit,
  { text: string; fill: string; softBg: string; tint: string }
> = {
  spades: {
    text: 'text-zinc-900',
    fill: '#18181b',
    softBg: 'rgba(24, 24, 27, 0.055)',
    tint: 'rgba(24, 24, 27, 0.25)',
  },
  hearts: {
    text: 'text-rose-700',
    fill: '#be123c',
    softBg: 'rgba(190, 18, 60, 0.065)',
    tint: 'rgba(190, 18, 60, 0.28)',
  },
  diamonds: {
    text: 'text-blue-700',
    fill: '#1d4ed8',
    softBg: 'rgba(29, 78, 216, 0.065)',
    tint: 'rgba(29, 78, 216, 0.28)',
  },
  clubs: {
    text: 'text-emerald-800',
    fill: '#047857',
    softBg: 'rgba(4, 120, 87, 0.065)',
    tint: 'rgba(4, 120, 87, 0.28)',
  },
};

function SuitGlyph({
  suit,
  color,
  className = 'w-3 h-3',
}: {
  suit: Suit;
  color: string;
  className?: string;
}) {
  switch (suit) {
    case 'spades':
      return (
        <svg viewBox="0 0 24 24" className={className} fill={color} aria-hidden="true">
          <path d="M12 2C9.1 6.3 4 10.1 4 14.4c0 2.7 2 4.5 4.4 4.5 1.2 0 2.2-.5 2.9-1.4-.2 1.8-.8 3.2-2.1 4.5h5.6c-1.3-1.3-1.9-2.7-2.1-4.5.7.9 1.7 1.4 2.9 1.4 2.4 0 4.4-1.8 4.4-4.5C20 10.1 14.9 6.3 12 2z" />
        </svg>
      );
    case 'hearts':
      return (
        <svg viewBox="0 0 24 24" className={className} fill={color} aria-hidden="true">
          <path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.94 0 3.7.99 4.5 2.45C12.8 3.99 14.56 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z" />
        </svg>
      );
    case 'diamonds':
      return (
        <svg viewBox="0 0 24 24" className={className} fill={color} aria-hidden="true">
          <path d="M12 2L20.5 12 12 22 3.5 12 12 2z" />
        </svg>
      );
    case 'clubs':
      return (
        <svg viewBox="0 0 24 24" className={className} fill={color} aria-hidden="true">
          <path d="M12 2.5a4.2 4.2 0 0 0-4.2 4.2c0 1.4.7 2.7 1.7 3.4A4.3 4.3 0 0 0 3.5 14a4.3 4.3 0 0 0 4.3 4.3c1.3 0 2.5-.6 3.3-1.5-.2 1.8-.8 3.3-2 4.7h5.8c-1.2-1.4-1.8-2.9-2-4.7.8.9 2 1.5 3.3 1.5a4.3 4.3 0 0 0 4.3-4.3 4.3 4.3 0 0 0-6-3.9c1-.7 1.7-2 1.7-3.4A4.2 4.2 0 0 0 12 2.5z" />
        </svg>
      );
  }
}

function RoyalCourtArt({
  rank,
  suit,
  color,
  softBg,
}: {
  rank: number;
  suit: Suit;
  color: string;
  softBg: string;
}) {
  const crownPath =
    rank === 13
      ? 'M5 15L3.5 7l4.5 3.5L12 5l4 5.5L20.5 7 19 15H5zm0 2h14v2H5v-2z'
      : rank === 12
      ? 'M4.5 15.5L3 8l4.5 3L12 5.5 16.5 11 21 8l-1.5 7.5h-15zm1.5 2h12v1.8H6v-1.8z'
      : 'M12 4l6 4.5-1.8 7.5H7.8L6 8.5 12 4zm-3.5 13.5h7v1.8h-7v-1.8z';

  return (
    <div
      className="relative flex flex-col items-center justify-center w-[46%] h-[62%] rounded-[4px] border border-[#b48a3c]/40 overflow-hidden"
      style={{ backgroundColor: softBg }}
    >
      {/* Subtle geometric court filigree */}
      <svg
        viewBox="0 0 40 60"
        className="pointer-events-none absolute inset-0 w-full h-full opacity-25"
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        <path
          d="M0 30 L20 6 L40 30 L20 54 Z"
          fill="none"
          stroke="#b48a3c"
          strokeWidth="0.9"
        />
        <line x1="0" y1="30" x2="40" y2="30" stroke="#b48a3c" strokeWidth="0.5" />
      </svg>

      <div className="relative flex flex-col items-center justify-center gap-0.5">
        <svg viewBox="0 0 24 24" className="w-[38%] min-w-[14px] max-w-[24px]" fill="#a97822">
          <path d={crownPath} />
        </svg>
        <SuitGlyph suit={suit} color={color} className="w-[42%] min-w-[14px] max-w-[26px]" />
        <svg
          viewBox="0 0 24 24"
          className="w-[32%] min-w-[11px] max-w-[18px] rotate-180 opacity-75"
          fill="#a97822"
        >
          <path d={crownPath} />
        </svg>
      </div>
    </div>
  );
}

function AceMedallion({
  suit,
  color,
  softBg,
}: {
  suit: Suit;
  color: string;
  softBg: string;
}) {
  return (
    <div className="relative flex items-center justify-center w-[52%] aspect-square">
      <svg
        viewBox="0 0 64 64"
        className="absolute inset-0 w-full h-full"
        aria-hidden="true"
      >
        <circle cx="32" cy="32" r="29" fill={softBg} stroke="#b48a3c" strokeOpacity="0.45" strokeWidth="1" />
        <circle
          cx="32"
          cy="32"
          r="24"
          fill="none"
          stroke="#b48a3c"
          strokeOpacity="0.35"
          strokeWidth="0.8"
          strokeDasharray="2.5 2"
        />
        <path
          d="M32 4 L35 10 L32 13 L29 10 Z M32 60 L35 54 L32 51 L29 54 Z M4 32 L10 29 L13 32 L10 35 Z M60 32 L54 29 L51 32 L54 35 Z"
          fill="#b48a3c"
          fillOpacity="0.5"
        />
      </svg>
      <SuitGlyph suit={suit} color={color} className="relative w-[50%] h-[50%]" />
    </div>
  );
}

export function PlayingCard({
  card,
  faceDown = false,
  size = 'md',
  highlighted = false,
  dimmed = false,
  animated = false,
  dealDelayMs = 0,
  onClick,
  className = '',
}: PlayingCardProps) {
  const sizeClass = SIZE_CLASSES[size];
  const animClass = animated ? 'animate-card-deal' : '';
  const interactiveClass = onClick
    ? 'btn-tactile cursor-pointer hover:-translate-y-0.5'
    : 'transition-transform duration-200';

  if (faceDown || !card) {
    return (
      <div
        onClick={onClick}
        style={animated && dealDelayMs > 0 ? { animationDelay: `${dealDelayMs}ms` } : undefined}
        className={`relative select-none border border-[#d4a853]/45 bg-[#0e1513] shadow-[0_6px_14px_rgba(0,0,0,0.5)] flex items-center justify-center overflow-hidden ${sizeClass} ${animClass} ${interactiveClass} ${className}`}
      >
        {/* Bespoke Emerald-Obsidian & Champagne Gold Art-Deco Guilloché Back */}
        <svg
          viewBox="0 0 80 112"
          className="absolute inset-0 h-full w-full"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <defs>
            <linearGradient id="atelierBackBg" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#12382b" />
              <stop offset="52%" stopColor="#0a2019" />
              <stop offset="100%" stopColor="#071310" />
            </linearGradient>
            <pattern
              id="atelierLattice"
              width="10"
              height="10"
              patternUnits="userSpaceOnUse"
            >
              <path
                d="M5 0L10 5L5 10L0 5Z"
                fill="none"
                stroke="#d4a853"
                strokeOpacity="0.22"
                strokeWidth="0.6"
              />
              <circle cx="5" cy="5" r="0.8" fill="#d4a853" fillOpacity="0.24" />
            </pattern>
          </defs>
          <rect width="80" height="112" fill="url(#atelierBackBg)" />
          <rect
            x="5"
            y="5"
            width="70"
            height="102"
            rx="4"
            fill="url(#atelierLattice)"
            stroke="#d4a853"
            strokeOpacity="0.5"
            strokeWidth="0.9"
          />
          <rect
            x="8.5"
            y="8.5"
            width="63"
            height="95"
            rx="2.5"
            fill="none"
            stroke="#d4a853"
            strokeOpacity="0.26"
            strokeWidth="0.5"
          />
          <g transform="translate(40 56)">
            <circle r="13.5" fill="#091612" fillOpacity="0.92" stroke="#d4a853" strokeOpacity="0.65" strokeWidth="0.9" />
            <circle r="9.5" fill="none" stroke="#d4a853" strokeOpacity="0.35" strokeWidth="0.6" strokeDasharray="2 1.5" />
            <path d="M0 -6.5L5 0L0 6.5L-5 0Z" fill="none" stroke="#e8c77b" strokeOpacity="0.85" strokeWidth="0.8" />
            <circle r="1.8" fill="#e8c77b" />
          </g>
        </svg>
      </div>
    );
  }

  const rankStr = formatRank(card.rank);
  const theme = SUIT_THEME[card.suit];
  const isRoyal = card.rank >= 11 && card.rank <= 13;
  const isAce = card.rank === 14;

  const highlightClass = highlighted
    ? 'ring-2 ring-[#e5be6d] shadow-[0_10px_24px_rgba(212,168,83,0.45)] -translate-y-1.5 z-10'
    : 'border border-stone-300/95 shadow-[0_6px_14px_rgba(0,0,0,0.42)]';
  const dimClass = dimmed ? 'opacity-45 saturate-50' : '';

  // Compact xs layout (used inside HandHierarchyPanel preview)
  if (size === 'xs') {
    return (
      <div
        onClick={onClick}
        className={`relative select-none flex flex-col items-center justify-center gap-0.5 bg-gradient-to-b from-[#fffdf8] to-[#f1eadc] ${sizeClass} ${theme.text} ${highlightClass} ${dimClass} ${animClass} ${interactiveClass} ${className}`}
      >
        <div className="pointer-events-none absolute inset-[2px] rounded-[3px] border border-stone-300/60" />
        <span className="font-extrabold text-[11px] leading-none tabular-nums">
          {rankStr}
        </span>
        <SuitGlyph suit={card.suit} color={theme.fill} className="w-3.5 h-3.5" />
      </div>
    );
  }

  const cornerRankSize =
    size === 'sm'
      ? 'text-[11px] sm:text-xs'
      : size === 'md'
      ? 'text-[13px] sm:text-[15px] xl:text-base'
      : 'text-sm sm:text-base xl:text-lg';
  const cornerSuitSize =
    size === 'sm'
      ? 'w-2.5 h-2.5'
      : size === 'md'
      ? 'w-3 h-3 xl:w-3.5 xl:h-3.5'
      : 'w-3.5 h-3.5 xl:w-4 xl:h-4';

  return (
    <div
      onClick={onClick}
      style={animated && dealDelayMs > 0 ? { animationDelay: `${dealDelayMs}ms` } : undefined}
      className={`relative select-none overflow-hidden bg-gradient-to-br from-[#fffefa] via-[#faf5eb] to-[#eee5d5] flex flex-col justify-between p-[6%] ${sizeClass} ${theme.text} ${highlightClass} ${dimClass} ${animClass} ${interactiveClass} ${className}`}
    >
      {/* Subtle outer hairline frame & warm linen sheen */}
      <div
        className="pointer-events-none absolute inset-[3px] rounded-[inherit] border"
        style={{
          borderColor: highlighted
            ? 'rgba(212, 168, 83, 0.5)'
            : 'rgba(120, 113, 108, 0.16)',
        }}
      />
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'linear-gradient(128deg, rgba(255,255,255,0.68) 0%, transparent 45%, rgba(168,136,78,0.06) 100%)',
        }}
      />

      {/* Top-Left Corner Index (strictly inside outer 24% gutter — zero overlap with center frame) */}
      <div className="relative z-10 flex flex-col items-center leading-none self-start font-black tracking-tighter tabular-nums w-[22%]">
        <span className={cornerRankSize}>{rankStr}</span>
        <SuitGlyph suit={card.suit} color={theme.fill} className={`${cornerSuitSize} mt-[1px]`} />
      </div>

      {/* Safe Centered Bespoke Artwork */}
      <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
        {isAce ? (
          <AceMedallion suit={card.suit} color={theme.fill} softBg={theme.softBg} />
        ) : isRoyal ? (
          <RoyalCourtArt
            rank={card.rank}
            suit={card.suit}
            color={theme.fill}
            softBg={theme.softBg}
          />
        ) : (
          <div
            className="relative flex items-center justify-center rounded-full border border-stone-400/20"
            style={{
              width: '44%',
              aspectRatio: '1 / 1',
              backgroundColor: theme.softBg,
            }}
          >
            <SuitGlyph
              suit={card.suit}
              color={theme.fill}
              className="w-[56%] h-[56%] opacity-90"
            />
          </div>
        )}
      </div>

      {/* Bottom-Right Mirrored Corner Index */}
      <div className="relative z-10 flex flex-col items-center leading-none self-end rotate-180 font-black tracking-tighter tabular-nums w-[22%]">
        <span className={cornerRankSize}>{rankStr}</span>
        <SuitGlyph suit={card.suit} color={theme.fill} className={`${cornerSuitSize} mt-[1px]`} />
      </div>
    </div>
  );
}
