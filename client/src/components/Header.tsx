import { useState } from 'react';
import {
  BookOpen,
  Check,
  Copy,
  Lightbulb,
  LogOut,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { RoomState } from '@pokieer/shared';
import { formatChips } from '../utils/cards';

interface HeaderProps {
  isConnected: boolean;
  roomState: RoomState | null;
  onOpenGuide: () => void;
  onLeaveRoom: () => void;
  beginnerAssistActive: boolean;
  onToggleBeginnerAssist: () => void;
  isMuted?: boolean;
  onToggleMute?: () => void;
}

export function Header({
  isConnected,
  roomState,
  onOpenGuide,
  onLeaveRoom,
  beginnerAssistActive,
  onToggleBeginnerAssist,
  isMuted = false,
  onToggleMute,
}: HeaderProps) {
  const [copied, setCopied] = useState(false);

  const handleCopyInvite = async () => {
    if (!roomState) return;
    const url = `${window.location.origin}/?room=${roomState.roomCode}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      window.prompt('Copy invite link:', url);
    }
  };

  const showBeginnerToggle =
    roomState !== null &&
    roomState.status !== 'LOBBY' &&
    roomState.settings.beginnerAssistEnabled;

  const game = roomState?.gameState ?? null;

  return (
    <header className="sticky top-0 z-40 border-b border-white/[0.07] bg-[#0f1116]/95 backdrop-blur-md">
      <div className="mx-auto flex w-full max-w-[2000px] flex-wrap items-center justify-between gap-2 px-3 sm:px-6 min-h-12 py-1.5 sm:py-0">
        {/* Left: Refined Brand Mark + Quiet Room Pill */}
        <div className="flex items-center gap-2 sm:gap-3 shrink-0">
          <div className="flex items-center gap-2 shrink-0">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#145338] border border-[#d4a853]/35 shadow-inner text-[#f3e6c4] text-sm font-bold">
              ♠
            </div>
            <div className="flex items-baseline gap-1.5">
              <span className="hidden sm:inline text-[15px] font-bold tracking-tight text-stone-100">
                Pokiee<span className="text-[#d4a853]">R</span>
              </span>
              <span
                className={`hidden sm:inline-block h-1.5 w-1.5 rounded-full ${
                  isConnected ? 'bg-emerald-400' : 'bg-rose-500 animate-pulse'
                }`}
                title={isConnected ? 'Server connected' : 'Reconnecting'}
              />
            </div>
          </div>

          {roomState && (
            <div className="flex items-center divide-x divide-white/[0.08] rounded-lg bg-white/[0.04] border border-white/[0.07] shrink-0">
              <span className="px-2 sm:px-2.5 py-1 font-mono text-xs font-bold tracking-[0.14em] text-[#e5be6d]">
                {roomState.roomCode}
              </span>
              <button
                type="button"
                onClick={handleCopyInvite}
                title="Copy invite link"
                className="btn-tactile flex items-center gap-1 px-2 sm:px-2.5 py-1 text-[11px] font-medium text-stone-300 hover:bg-white/[0.06] hover:text-white cursor-pointer"
              >
                {copied ? (
                  <>
                    <Check className="h-3 w-3 text-emerald-400" />
                    <span className="hidden sm:inline text-emerald-300">Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3 w-3 text-stone-400" />
                    <span className="hidden sm:inline">Invite</span>
                  </>
                )}
              </button>
            </div>
          )}
        </div>

        {/* Center: Clean Live Hand & Blinds Plaque (desktop in-game) */}
        {game && roomState?.status !== 'LOBBY' && (
          <div className="hidden md:flex items-center gap-3 text-xs text-stone-400">
            <span className="font-medium text-stone-300 tabular-nums">
              Hand #{game.handNumber}
            </span>
            <span className="h-3 w-px bg-white/10" />
            <span className="font-mono text-stone-300 tabular-nums">
              Blinds <strong className="text-[#e5be6d]">{formatChips(game.smallBlind)}/{formatChips(game.bigBlind)}</strong>
            </span>
            {roomState && roomState.blindLevel > 1 && (
              <>
                <span className="h-3 w-px bg-white/10" />
                <span className="text-[#e5be6d] font-medium">
                  Lv.{roomState.blindLevel}
                </span>
              </>
            )}
          </div>
        )}

        {/* Right: Cohesive Quiet Toolbar */}
        <div className="flex items-center gap-1.5 shrink-0">
          {onToggleMute && (
            <button
              type="button"
              onClick={onToggleMute}
              title={isMuted ? 'Unmute Table Audio' : 'Mute Table Audio'}
              aria-pressed={isMuted}
              className={`btn-tactile flex items-center gap-1 rounded-lg border px-2 py-1 text-xs font-medium cursor-pointer ${
                isMuted
                  ? 'border-white/[0.07] bg-white/[0.03] text-stone-400 hover:text-stone-200'
                  : 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/18'
              }`}
            >
              {isMuted ? (
                <VolumeX className="h-3.5 w-3.5" />
              ) : (
                <Volume2 className="h-3.5 w-3.5" />
              )}
              <span className="hidden xl:inline">{isMuted ? 'Muted' : 'Audio'}</span>
            </button>
          )}

          {showBeginnerToggle && (
            <button
              type="button"
              onClick={onToggleBeginnerAssist}
              aria-pressed={beginnerAssistActive}
              className={`btn-tactile flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium border cursor-pointer ${
                beginnerAssistActive
                  ? 'border-[#d4a853]/40 bg-[#d4a853]/12 text-[#f0d18a]'
                  : 'border-white/[0.07] bg-white/[0.03] text-stone-400 hover:text-stone-200 hover:bg-white/[0.06]'
              }`}
            >
              <Lightbulb className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Assist</span>
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  beginnerAssistActive ? 'bg-[#d4a853]' : 'bg-stone-600'
                }`}
              />
            </button>
          )}

          <button
            type="button"
            onClick={onOpenGuide}
            className="btn-tactile flex items-center gap-1.5 rounded-lg border border-white/[0.07] bg-white/[0.03] hover:bg-white/[0.08] px-2.5 py-1 text-xs font-medium text-stone-200 cursor-pointer"
          >
            <BookOpen className="h-3.5 w-3.5 text-emerald-400" />
            <span>Rules &amp; Hands</span>
          </button>

          {roomState && (
            <button
              type="button"
              onClick={onLeaveRoom}
              title="Leave Table"
              className="btn-tactile flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium text-stone-400 hover:bg-rose-500/15 hover:text-rose-200 cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Leave</span>
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
