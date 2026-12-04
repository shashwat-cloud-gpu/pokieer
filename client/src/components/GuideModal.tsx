import { useState } from 'react';
import {
  Award,
  BookOpen,
  Bot,
  Layers,
  Lightbulb,
  Settings2,
  X,
} from 'lucide-react';
import {
  BOT_DIFFICULTY_PROFILES,
  HAND_RANKINGS_REFERENCE,
  type BotDifficulty,
} from '@pokieer/shared';
import { PlayingCard } from './PlayingCard';
import { HandSandbox } from './HandSandbox';
import { BOT_BADGE_STYLES } from './LobbyScreen';

interface GuideModalProps {
  isOpen: boolean;
  onClose: () => void;
}

type GuideTab = 'how-to-play' | 'hand-rankings' | 'features-bots';

export function GuideModal({ isOpen, onClose }: GuideModalProps) {
  const [activeTab, setActiveTab] = useState<GuideTab>('how-to-play');

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-2 sm:p-5 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="PokieeR Interactive Guide"
    >
      <div className="flex max-h-[92vh] w-full max-w-5xl flex-col rounded-2xl border border-slate-700/80 bg-slate-900 shadow-2xl overflow-hidden">
        {/* Modal Header */}
        <div className="flex items-center justify-between border-b border-slate-800 bg-slate-950/90 px-4 sm:px-6 py-3.5">
          <div className="flex items-center gap-2.5">
            <BookOpen className="h-5 w-5 text-emerald-400" />
            <div>
              <h2 className="text-base sm:text-lg font-extrabold text-white">
                PokieeR Interactive Poker Guide
              </h2>
              <p className="text-[11px] text-slate-400">
                Always accessible without leaving or disconnecting from your table
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close Guide"
            className="rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-700 p-1.5 text-slate-300 hover:text-white transition-colors cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Navigation Tabs */}
        <div className="grid grid-cols-3 border-b border-slate-800 bg-slate-950/50 text-xs sm:text-sm font-bold">
          <button
            type="button"
            onClick={() => setActiveTab('how-to-play')}
            className={`flex items-center justify-center gap-1.5 py-3 px-2 border-b-2 transition-colors cursor-pointer ${
              activeTab === 'how-to-play'
                ? 'border-emerald-400 bg-emerald-500/10 text-emerald-300'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <Layers className="h-4 w-4 shrink-0" />
            <span className="truncate">How to Play</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('hand-rankings')}
            className={`flex items-center justify-center gap-1.5 py-3 px-2 border-b-2 transition-colors cursor-pointer ${
              activeTab === 'hand-rankings'
                ? 'border-amber-400 bg-amber-500/10 text-amber-300'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <Award className="h-4 w-4 shrink-0" />
            <span className="truncate">Hand Rankings &amp; Sandbox</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('features-bots')}
            className={`flex items-center justify-center gap-1.5 py-3 px-2 border-b-2 transition-colors cursor-pointer ${
              activeTab === 'features-bots'
                ? 'border-sky-400 bg-sky-500/10 text-sky-300'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <Bot className="h-4 w-4 shrink-0" />
            <span className="truncate">Features &amp; Bots</span>
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-6">
          {activeTab === 'how-to-play' && <HowToPlayTab />}
          {activeTab === 'hand-rankings' && <HandRankingsTab />}
          {activeTab === 'features-bots' && <FeaturesAndBotsTab />}
        </div>
      </div>
    </div>
  );
}

function HowToPlayTab() {
  return (
    <div className="space-y-6 text-sm text-slate-300">
      <div className="rounded-xl border border-emerald-500/30 bg-emerald-950/25 p-4">
        <h3 className="text-base font-bold text-white mb-1">
          Goal of No-Limit Texas Hold&apos;em
        </h3>
        <p className="text-xs sm:text-sm text-slate-300">
          Make the strongest <strong>5-card poker hand</strong> using any combination of
          your <strong>2 private hole cards</strong> and the{' '}
          <strong>5 community cards</strong> on the board — or win the pot uncontested by
          getting all opponents to fold.
        </p>
      </div>

      {/* Positions & Blinds */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 space-y-1.5">
          <div className="flex items-center gap-2 font-bold text-white">
            <span className="flex h-6 w-6 items-center justify-center rounded-full bg-amber-400 text-xs font-black text-slate-950">
              D
            </span>
            Dealer Button
          </div>
          <p className="text-xs text-slate-400">
            Rotates clockwise after every hand. The Dealer acts last after the flop,
            giving them the strongest informational advantage.
          </p>
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 space-y-1.5">
          <div className="flex items-center gap-2 font-bold text-white">
            <span className="rounded-full bg-sky-500 px-2 py-0.5 text-[10px] font-black text-slate-950">
              SB
            </span>
            Small Blind
          </div>
          <p className="text-xs text-slate-400">
            Forced bet posted by the seat immediately left of the Dealer (in 2-player
            heads-up, the Dealer posts the Small Blind).
          </p>
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 space-y-1.5">
          <div className="flex items-center gap-2 font-bold text-white">
            <span className="rounded-full bg-indigo-500 px-2 py-0.5 text-[10px] font-black text-white">
              BB
            </span>
            Big Blind
          </div>
          <p className="text-xs text-slate-400">
            Forced full bet posted by the seat left of the Small Blind. Sets the minimum
            opening bet size for the hand.
          </p>
        </div>
      </div>

      {/* 4 Betting Streets */}
      <div className="space-y-3">
        <h3 className="text-base font-bold text-white">The 4 Betting Streets</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {[
            {
              title: '1. Pre-Flop',
              desc: 'Each player receives 2 private hole cards. Action starts left of the Big Blind.',
            },
            {
              title: '2. The Flop',
              desc: '3 face-up community cards are dealt to the center. A new betting round begins.',
            },
            {
              title: '3. The Turn',
              desc: 'A 4th community card is dealt face-up, followed by another betting round.',
            },
            {
              title: '4. The River',
              desc: 'The 5th and final community card is dealt. Final betting round before Showdown.',
            },
          ].map((street) => (
            <div
              key={street.title}
              className="rounded-xl border border-slate-800 bg-slate-950/60 p-3.5"
            >
              <div className="font-bold text-emerald-300 text-xs uppercase tracking-wider mb-1">
                {street.title}
              </div>
              <p className="text-xs text-slate-400">{street.desc}</p>
            </div>
          ))}
        </div>
      </div>

      {/* Actions */}
      <div className="space-y-3">
        <h3 className="text-base font-bold text-white">Player Actions</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 text-xs">
          {[
            {
              name: 'Fold',
              color: 'text-rose-300',
              desc: 'Forfeit your hand and any chips already in the pot.',
            },
            {
              name: 'Check',
              color: 'text-sky-300',
              desc: 'Pass the action with 0 bet when no bet faces you.',
            },
            {
              name: 'Call',
              color: 'text-emerald-300',
              desc: 'Match the current highest street bet to stay in the hand.',
            },
            {
              name: 'Bet',
              color: 'text-amber-300',
              desc: 'Place the first wager on a post-flop street.',
            },
            {
              name: 'Raise',
              color: 'text-amber-300',
              desc: 'Increase the current bet. In PokieeR, you choose your total street bet.',
            },
            {
              name: 'All-In',
              color: 'text-rose-400',
              desc: 'Wager all your remaining chips. Creates side pots if opponents have more chips.',
            },
          ].map((act) => (
            <div
              key={act.name}
              className="rounded-xl border border-slate-800 bg-slate-950/60 p-3"
            >
              <div className={`font-bold ${act.color} mb-0.5`}>{act.name}</div>
              <div className="text-slate-400">{act.desc}</div>
            </div>
          ))}
        </div>
      </div>

      {/* Side Pots & Showdown */}
      <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 space-y-2">
        <h3 className="text-sm font-bold text-white">All-In, Side Pots &amp; Showdown</h3>
        <p className="text-xs text-slate-400">
          If a player goes All-In for fewer chips than others bet, PokieeR automatically
          splits the chips into a <strong>Main Pot</strong> (which everyone who matched
          it can win) and one or more <strong>Side Pots</strong> (contested only by
          players who contributed to them). At <strong>Showdown</strong>, remaining
          players reveal their hole cards and the best 5-card hand wins each pot. Ties
          split the pot evenly!
        </p>
      </div>
    </div>
  );
}

function HandRankingsTab() {
  return (
    <div className="space-y-6">
      {/* 10 Hand Rankings */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-base font-bold text-white">
            5-Card Hand Rankings (#1 Strongest → #10 Weakest)
          </h3>
          <span className="text-xs text-slate-400">
            Higher ranked category always beats lower ranked category
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {HAND_RANKINGS_REFERENCE.map((item) => (
            <div
              key={item.category}
              className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-950/70 p-3"
            >
              <div className="space-y-1 min-w-0">
                <div className="flex items-center gap-2">
                  <span className="inline-flex h-5 w-7 items-center justify-center rounded bg-amber-400/20 text-[11px] font-black text-amber-300">
                    #{item.rank}
                  </span>
                  <span className="font-bold text-sm text-white">{item.name}</span>
                </div>
                <p className="text-xs text-slate-400">{item.description}</p>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                {item.sampleHand.map((card, i) => (
                  <PlayingCard key={i} card={card} size="xs" />
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Beat Order & Tie-Breakers */}
      <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 space-y-3">
        <h3 className="text-sm font-bold text-white">
          Tie-Breakers &amp; Best-5-of-7 Rules
        </h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs text-slate-400">
          <div className="rounded-lg border border-slate-800/80 bg-slate-900/70 p-3">
            <strong className="text-emerald-300 block mb-1">
              1. High Pair vs Low Pair
            </strong>
            Pair of Kings (K-K-9-5-2) always beats Pair of Jacks (J-J-A-Q-10), even
            though the Jacks have Ace-Queen kickers.
          </div>
          <div className="rounded-lg border border-slate-800/80 bg-slate-900/70 p-3">
            <strong className="text-emerald-300 block mb-1">2. Kicker Battles</strong>
            When two players share the same pair (e.g. A-K vs A-Q on an Ace-high board),
            the highest unpaired side card (&ldquo;kicker&rdquo;) breaks the tie.
          </div>
          <div className="rounded-lg border border-slate-800/80 bg-slate-900/70 p-3">
            <strong className="text-emerald-300 block mb-1">
              3. Only the Best 5 Cards Count
            </strong>
            You have 7 cards total (2 hole + 5 board), but poker hands are strictly 5
            cards. A 6th card never breaks a tie!
          </div>
          <div className="rounded-lg border border-slate-800/80 bg-slate-900/70 p-3">
            <strong className="text-emerald-300 block mb-1">
              4. Shared-Board Split Pots
            </strong>
            If the 5 community cards themselves form the best possible 5-card hand for
            both players (&ldquo;playing the board&rdquo;), the pot is split evenly.
          </div>
        </div>
      </div>

      {/* Interactive Hand Comparison Sandbox */}
      <HandSandbox />
    </div>
  );
}

function FeaturesAndBotsTab() {
  return (
    <div className="space-y-6 text-sm text-slate-300">
      {/* Bot Difficulty Profiles */}
      <div className="space-y-3">
        <h3 className="text-base font-bold text-white flex items-center gap-2">
          <Bot className="h-4 w-4 text-amber-400" />
          AI Bot Difficulty Levels
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {(Object.keys(BOT_DIFFICULTY_PROFILES) as BotDifficulty[]).map((diff) => {
            const profile = BOT_DIFFICULTY_PROFILES[diff];
            return (
              <div
                key={diff}
                className="rounded-xl border border-slate-800 bg-slate-950/70 p-4 space-y-1.5"
              >
                <div className="flex items-center justify-between">
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-xs font-bold ${BOT_BADGE_STYLES[diff]}`}
                  >
                    <Bot className="h-3.5 w-3.5" />
                    {profile.label}
                  </span>
                  <span className="text-xs font-semibold text-slate-400">
                    {profile.tagline}
                  </span>
                </div>
                <p className="text-xs text-slate-400 pt-1">{profile.description}</p>
              </div>
            );
          })}
        </div>
      </div>

      {/* Lobby & Table Features */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-4 space-y-2">
          <h4 className="font-bold text-white flex items-center gap-2 text-sm">
            <Settings2 className="h-4 w-4 text-emerald-400" />
            Lobby &amp; Table Controls
          </h4>
          <ul className="space-y-1.5 text-xs text-slate-400 list-disc list-inside">
            <li>
              <strong>Invite Links:</strong> Share the 6-character code or click{' '}
              <em>Copy Invite Link</em> to pre-fill the join screen for friends.
            </li>
            <li>
              <strong>Hot-Swap Bots:</strong> Hosts can add, remove, or change any
              bot&apos;s difficulty inline before starting.
            </li>
            <li>
              <strong>Blind Escalation:</strong> Optional timer doubles blinds
              automatically for tournament-style pacing.
            </li>
            <li>
              <strong>Re-buy:</strong> When enabled, busted players can reload their
              starting stack between hands.
            </li>
          </ul>
        </div>

        <div className="rounded-xl border border-amber-400/30 bg-amber-950/15 p-4 space-y-2">
          <h4 className="font-bold text-white flex items-center gap-2 text-sm">
            <Lightbulb className="h-4 w-4 text-amber-400" />
            Hand Helper (Beginner Assist)
          </h4>
          <p className="text-xs text-slate-300 leading-relaxed">
            When enabled in Table Settings, you can toggle <strong>Hand Helper</strong> in
            the top bar at any time during a hand:
          </p>
          <ul className="space-y-1.5 text-xs text-slate-400 list-disc list-inside">
            <li>
              Computes your live made hand using your 2 hole cards + community cards.
            </li>
            <li>
              Highlights the exact <strong>5 cards</strong> forming your best hand with a
              golden glow.
            </li>
            <li>
              Displays <strong>Pot Odds %</strong> whenever you face a bet so you know
              the exact equity needed to call profitably.
            </li>
          </ul>
        </div>
      </div>
    </div>
  );
}
