import { useState } from 'react';
import {
  Bot,
  Check,
  CheckCircle2,
  Copy,
  Crown,
  Eye,
  Lightbulb,
  Play,
  Plus,
  Settings2,
  Trash2,
  UserX,
  Users,
} from 'lucide-react';
import {
  BOT_DIFFICULTY_PROFILES,
  type BotDifficulty,
  type LobbySeat,
  type RoomState,
  type TableSettings,
} from '@pokieer/shared';
import { formatChips } from '../utils/cards';

interface LobbyScreenProps {
  roomState: RoomState;
  viewerPlayerId: string | null;
  onAddBot: (payload: { seatIndex?: number; difficulty: BotDifficulty }) => void;
  onRemoveBot: (seatIndex: number) => void;
  onUpdateBot: (payload: { seatIndex: number; difficulty?: BotDifficulty }) => void;
  onKickSeat: (seatIndex: number) => void;
  onUpdateSettings: (settings: Partial<TableSettings>) => void;
  onToggleReady: () => void;
  onStartGame: () => void;
}

export const BOT_BADGE_STYLES: Record<BotDifficulty, string> = {
  easy: 'border-emerald-600/50 bg-emerald-950/60 text-emerald-300',
  mid: 'border-sky-600/50 bg-sky-950/60 text-sky-300',
  high: 'border-amber-600/50 bg-amber-950/60 text-amber-300',
  cracked: 'border-rose-600/50 bg-rose-950/60 text-rose-300',
};

export function LobbyScreen({
  roomState,
  viewerPlayerId,
  onAddBot,
  onRemoveBot,
  onUpdateBot,
  onKickSeat,
  onUpdateSettings,
  onToggleReady,
  onStartGame,
}: LobbyScreenProps) {
  const [copied, setCopied] = useState(false);
  const [newBotDifficulty, setNewBotDifficulty] = useState<BotDifficulty>('mid');
  const [bigBlindDraft, setBigBlindDraft] = useState<string | null>(null);

  const isHost = roomState.hostPlayerId === viewerPlayerId;
  const viewerSeat = roomState.seats.find(
    (s): s is LobbySeat => s !== null && s.playerId === viewerPlayerId
  );
  const seatedCount = roomState.seats.filter((s) => s !== null).length;
  const emptySeatCount = 9 - seatedCount;
  const canStart = isHost && seatedCount >= 2;

  const handleCopyInvite = async () => {
    const url = `${window.location.origin}/?room=${roomState.roomCode}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      window.prompt('Copy invite link:', url);
    }
  };

  return (
    <div className="mx-auto max-w-7xl px-3 sm:px-5 py-4 space-y-4">
      {/* Top Room Banner */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-stone-800 bg-[#181a1f] px-4 py-3 shadow-md">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold text-emerald-400">
            <Users className="h-3.5 w-3.5" />
            Table Lobby • {seatedCount}/9 Seated
          </div>
          <div className="mt-0.5 flex flex-wrap items-center gap-3">
            <span className="text-xl sm:text-2xl font-black tracking-[0.2em] font-mono text-amber-400">
              {roomState.roomCode}
            </span>
            <button
              type="button"
              onClick={handleCopyInvite}
              className="inline-flex items-center gap-1.5 rounded-lg border border-stone-700 bg-[#121417] hover:bg-stone-800 px-3 py-1 text-xs font-semibold text-stone-200 transition-colors cursor-pointer"
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-400" />
                  <span className="text-emerald-300">Invite Link Copied</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5 text-amber-400" />
                  <span>Copy Invite Link</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Action Controls */}
        <div className="flex flex-wrap items-center gap-2">
          {viewerSeat && (
            <button
              type="button"
              onClick={onToggleReady}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs sm:text-sm font-bold border transition-colors cursor-pointer ${
                viewerSeat.isReady
                  ? 'border-emerald-600/60 bg-emerald-950/60 text-emerald-200'
                  : 'border-stone-700 bg-[#121417] hover:bg-stone-800 text-stone-200'
              }`}
            >
              <CheckCircle2
                className={`h-4 w-4 ${
                  viewerSeat.isReady ? 'text-emerald-400' : 'text-stone-400'
                }`}
              />
              {viewerSeat.isReady ? 'Ready' : 'Mark Ready'}
            </button>
          )}

          {isHost ? (
            <button
              type="button"
              disabled={!canStart}
              onClick={onStartGame}
              className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:bg-stone-800 disabled:text-stone-500 px-4 py-2 text-xs sm:text-sm font-bold text-white shadow transition-colors cursor-pointer disabled:cursor-not-allowed"
            >
              <Play className="h-4 w-4 fill-current" />
              {seatedCount < 2 ? 'Need 2+ Players' : 'Start Game'}
            </button>
          ) : (
            <div className="rounded-lg border border-stone-800 bg-[#121417] px-3.5 py-2 text-xs font-medium text-stone-400">
              Waiting for host to start...
            </div>
          )}
        </div>
      </div>

      {/* Main Grid: 9-Seat Roster + Settings */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* 9-Seat Roster */}
        <div className="lg:col-span-8 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm sm:text-base font-bold text-stone-100 flex items-center gap-2">
              <span>Table Seats</span>
              <span className="rounded-full bg-stone-800 px-2 py-0.5 text-xs text-stone-300">
                {seatedCount} / 9
              </span>
            </h2>

            {isHost && emptySeatCount > 0 && (
              <div className="flex items-center gap-2">
                <select
                  value={newBotDifficulty}
                  onChange={(e) => setNewBotDifficulty(e.target.value as BotDifficulty)}
                  className="rounded-lg border border-stone-700 bg-[#181a1f] px-2.5 py-1.5 text-xs font-medium text-white focus:border-emerald-500 focus:outline-none"
                >
                  {(Object.keys(BOT_DIFFICULTY_PROFILES) as BotDifficulty[]).map((d) => (
                    <option key={d} value={d}>
                      {BOT_DIFFICULTY_PROFILES[d].label} Bot
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => onAddBot({ difficulty: newBotDifficulty })}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-600/50 bg-emerald-950/50 hover:bg-emerald-900/50 px-3 py-1.5 text-xs font-bold text-emerald-200 transition-colors cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add Bot
                </button>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-2.5">
            {roomState.seats.map((seat, idx) => {
              if (!seat) {
                return (
                  <div
                    key={idx}
                    className="flex flex-col items-center justify-between rounded-lg border border-dashed border-stone-800 bg-[#15171b] p-3 min-h-[96px]"
                  >
                    <div className="flex w-full items-center justify-between text-xs text-stone-500">
                      <span className="font-mono">Seat {idx + 1}</span>
                      <span>Empty</span>
                    </div>
                    {isHost ? (
                      <button
                        type="button"
                        onClick={() =>
                          onAddBot({ seatIndex: idx, difficulty: newBotDifficulty })
                        }
                        className="mt-1.5 inline-flex items-center gap-1.5 rounded-md border border-stone-700 bg-[#1e2127] hover:border-emerald-600/60 hover:text-emerald-200 px-2.5 py-1 text-xs font-semibold text-stone-300 transition-colors cursor-pointer"
                      >
                        <Bot className="h-3.5 w-3.5" />
                        Add {BOT_DIFFICULTY_PROFILES[newBotDifficulty].label} Bot
                      </button>
                    ) : (
                      <span className="text-xs text-stone-600 my-auto">Open Seat</span>
                    )}
                    <div className="h-0.5" />
                  </div>
                );
              }

              const isViewer = seat.playerId === viewerPlayerId;
              const diff = seat.botDifficulty ?? 'mid';

              return (
                <div
                  key={seat.playerId}
                  className={`relative flex flex-col justify-between rounded-lg border p-3 min-h-[96px] transition-colors ${
                    isViewer
                      ? 'border-emerald-600/60 bg-emerald-950/25'
                      : 'border-stone-800 bg-[#181a1f]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-stone-800 text-lg border border-stone-700">
                        {seat.avatar}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate font-bold text-sm text-stone-100">
                            {seat.name}
                          </span>
                          {isViewer && (
                            <span className="rounded bg-emerald-600/25 px-1.5 py-0.5 text-[10px] font-bold text-emerald-300">
                              YOU
                            </span>
                          )}
                        </div>
                        <div className="text-xs font-mono text-amber-300/90">
                          {formatChips(seat.chips)} chips
                        </div>
                      </div>
                    </div>

                    <span className="text-[11px] font-mono text-stone-500">
                      #{idx + 1}
                    </span>
                  </div>

                  {/* Badges & Host Controls */}
                  <div className="mt-2.5 flex flex-wrap items-center justify-between gap-1.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {seat.isHost && (
                        <span className="inline-flex items-center gap-1 rounded border border-amber-500/40 bg-amber-950/50 px-1.5 py-0.5 text-[10px] font-bold text-amber-300">
                          <Crown className="h-3 w-3" />
                          Host
                        </span>
                      )}

                      {seat.isBot ? (
                        isHost ? (
                          <select
                            value={diff}
                            onChange={(e) =>
                              onUpdateBot({
                                seatIndex: idx,
                                difficulty: e.target.value as BotDifficulty,
                              })
                            }
                            aria-label={`Difficulty for ${seat.name}`}
                            className={`rounded border px-1.5 py-0.5 text-[11px] font-bold focus:outline-none cursor-pointer ${BOT_BADGE_STYLES[diff]}`}
                          >
                            {(Object.keys(BOT_DIFFICULTY_PROFILES) as BotDifficulty[]).map(
                              (d) => (
                                <option
                                  key={d}
                                  value={d}
                                  className="bg-stone-900 text-white"
                                >
                                  {BOT_DIFFICULTY_PROFILES[d].label}
                                </option>
                              )
                            )}
                          </select>
                        ) : (
                          <span
                            className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-bold ${BOT_BADGE_STYLES[diff]}`}
                          >
                            <Bot className="h-3 w-3" />
                            {BOT_DIFFICULTY_PROFILES[diff].label}
                          </span>
                        )
                      ) : (
                        <span
                          className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-bold ${
                            seat.isReady
                              ? 'border-emerald-600/50 bg-emerald-950/50 text-emerald-300'
                              : 'border-stone-700 bg-stone-800 text-stone-400'
                          }`}
                        >
                          {seat.isReady ? 'Ready' : 'Not Ready'}
                        </span>
                      )}
                    </div>

                    {isHost && !isViewer && (
                      <div className="flex items-center gap-1">
                        {seat.isBot ? (
                          <button
                            type="button"
                            onClick={() => onRemoveBot(idx)}
                            title="Remove Bot"
                            className="rounded p-1 text-stone-400 hover:bg-rose-950/60 hover:text-rose-300 transition-colors cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => onKickSeat(idx)}
                            title="Kick Player"
                            className="rounded p-1 text-stone-400 hover:bg-rose-950/60 hover:text-rose-300 transition-colors cursor-pointer"
                          >
                            <UserX className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {roomState.spectators.length > 0 && (
            <div className="rounded-lg border border-stone-800 bg-[#15171b] p-3">
              <div className="flex items-center gap-2 text-xs font-semibold text-stone-400 mb-1.5">
                <Eye className="h-3.5 w-3.5" />
                Spectators ({roomState.spectators.length})
              </div>
              <div className="flex flex-wrap gap-2">
                {roomState.spectators.map((sp) => (
                  <span
                    key={sp.playerId}
                    className="inline-flex items-center gap-1.5 rounded border border-stone-700 bg-stone-800 px-2 py-0.5 text-xs text-stone-200"
                  >
                    <span>{sp.avatar}</span>
                    <span>{sp.name}</span>
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Table Settings Panel */}
        <div className="lg:col-span-4">
          <div className="rounded-xl border border-stone-800 bg-[#181a1f] p-4 shadow-md space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm sm:text-base font-bold text-stone-100 flex items-center gap-2">
                <Settings2 className="h-4 w-4 text-amber-400" />
                Table Settings
              </h2>
              {!isHost && (
                <span className="text-[11px] font-medium text-stone-500">
                  Host Controlled
                </span>
              )}
            </div>

            <div className="space-y-2.5 text-xs sm:text-sm">
              <div>
                <label className="block text-xs font-medium text-stone-400 mb-1">
                  Starting Chips
                </label>
                <select
                  disabled={!isHost}
                  value={roomState.settings.startingChips}
                  onChange={(e) =>
                    onUpdateSettings({ startingChips: Number(e.target.value) })
                  }
                  className="w-full rounded-lg border border-stone-700 bg-[#121417] px-2.5 py-1.5 text-sm text-white disabled:opacity-60 focus:border-emerald-500 focus:outline-none"
                >
                  <option value={500}>500 chips (Short)</option>
                  <option value={1000}>1,000 chips (Standard)</option>
                  <option value={2500}>2,500 chips (Deep)</option>
                  <option value={5000}>5,000 chips (Tournament)</option>
                  <option value={10000}>10,000 chips (High Roller)</option>
                </select>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-xs font-medium text-stone-400 mb-1">
                    Small Blind
                  </label>
                  <input
                    type="number"
                    min={1}
                    disabled={!isHost}
                    value={roomState.settings.smallBlind}
                    onChange={(e) => {
                      const sb = Math.max(1, Number(e.target.value) || 10);
                      onUpdateSettings({
                        smallBlind: sb,
                        bigBlind: Math.max(sb * 2, roomState.settings.bigBlind),
                      });
                    }}
                    className="w-full rounded-lg border border-stone-700 bg-[#121417] px-2.5 py-1.5 text-sm text-white disabled:opacity-60 focus:border-emerald-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-stone-400 mb-1">
                    Big Blind
                  </label>
                  <input
                    type="number"
                    min={2}
                    disabled={!isHost}
                    value={bigBlindDraft ?? String(roomState.settings.bigBlind)}
                    onChange={(e) => setBigBlindDraft(e.target.value)}
                    onBlur={() => {
                      if (bigBlindDraft === null) return;
                      const clamped = Math.max(
                        roomState.settings.smallBlind * 2,
                        Math.round(
                          Number(bigBlindDraft) || roomState.settings.smallBlind * 2
                        )
                      );
                      setBigBlindDraft(null);
                      onUpdateSettings({ bigBlind: clamped });
                    }}
                    className="w-full rounded-lg border border-stone-700 bg-[#121417] px-2.5 py-1.5 text-sm text-white disabled:opacity-60 focus:border-emerald-500 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-xs font-medium text-stone-400 mb-1">
                    Blind Escalation
                  </label>
                  <select
                    disabled={!isHost}
                    value={roomState.settings.blindEscalationMinutes ?? 'off'}
                    onChange={(e) =>
                      onUpdateSettings({
                        blindEscalationMinutes:
                          e.target.value === 'off' ? null : Number(e.target.value),
                      })
                    }
                    className="w-full rounded-lg border border-stone-700 bg-[#121417] px-2 py-1.5 text-xs sm:text-sm text-white disabled:opacity-60 focus:border-emerald-500 focus:outline-none"
                  >
                    <option value="off">Off (Fixed)</option>
                    <option value={5}>Every 5 min</option>
                    <option value={10}>Every 10 min</option>
                    <option value={15}>Every 15 min</option>
                    <option value={20}>Every 20 min</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-stone-400 mb-1">
                    Turn Timer
                  </label>
                  <select
                    disabled={!isHost}
                    value={roomState.settings.turnTimerSeconds}
                    onChange={(e) =>
                      onUpdateSettings({ turnTimerSeconds: Number(e.target.value) })
                    }
                    className="w-full rounded-lg border border-stone-700 bg-[#121417] px-2 py-1.5 text-xs sm:text-sm text-white disabled:opacity-60 focus:border-emerald-500 focus:outline-none"
                  >
                    <option value={15}>15 seconds</option>
                    <option value={30}>30 seconds</option>
                    <option value={45}>45 seconds</option>
                    <option value={60}>60 seconds</option>
                  </select>
                </div>
              </div>

              <div className="space-y-2 pt-2 border-t border-stone-800">
                <label className="flex items-center justify-between rounded-lg border border-stone-800 bg-[#14161a] px-3 py-2 cursor-pointer">
                  <div>
                    <div className="text-xs font-semibold text-stone-100">Allow Re-buy</div>
                    <div className="text-[11px] text-stone-400">
                      Busted players can re-buy starting stack
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    disabled={!isHost}
                    checked={roomState.settings.allowRebuy}
                    onChange={(e) => onUpdateSettings({ allowRebuy: e.target.checked })}
                    className="h-4 w-4 rounded border-stone-600 bg-stone-900 text-emerald-500"
                  />
                </label>

                <label className="flex items-center justify-between rounded-lg border border-stone-800 bg-[#14161a] px-3 py-2 cursor-pointer">
                  <div className="flex items-center gap-2">
                    <Lightbulb className="h-4 w-4 text-amber-400 shrink-0" />
                    <div>
                      <div className="text-xs font-semibold text-stone-100">
                        Hand Helper (Beginner Assist)
                      </div>
                      <div className="text-[11px] text-stone-400">
                        Live best-5 hand &amp; pot odds display
                      </div>
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    disabled={!isHost}
                    checked={roomState.settings.beginnerAssistEnabled}
                    onChange={(e) =>
                      onUpdateSettings({ beginnerAssistEnabled: e.target.checked })
                    }
                    className="h-4 w-4 rounded border-stone-600 bg-stone-900 text-amber-500"
                  />
                </label>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
