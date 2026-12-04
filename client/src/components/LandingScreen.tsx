import { useEffect, useState } from 'react';
import {
  Bot,
  Eye,
  PlusCircle,
  Settings2,
  Users,
} from 'lucide-react';
import {
  BOT_DIFFICULTY_PROFILES,
  DEFAULT_TABLE_SETTINGS,
  PLAYER_AVATARS,
  type BotDifficulty,
  type RoomJoinAck,
  type TableSettings,
} from '@pokieer/shared';

interface LandingScreenProps {
  isConnected: boolean;
  onCreateRoom: (
    payload: {
      playerName: string;
      avatar: string;
      settings?: Partial<TableSettings>;
    },
    soloBotPreset?: { enabled: boolean; difficulty: BotDifficulty; count: number }
  ) => Promise<RoomJoinAck>;
  onJoinRoom: (payload: {
    roomCode: string;
    playerName: string;
    avatar: string;
    asSpectator?: boolean;
  }) => Promise<RoomJoinAck>;
}

export function LandingScreen({
  isConnected,
  onCreateRoom,
  onJoinRoom,
}: LandingScreenProps) {
  const [mode, setMode] = useState<'create' | 'join'>('create');
  const [nickname, setNickname] = useState('');
  const [avatar, setAvatar] = useState(PLAYER_AVATARS[0]);
  const [roomCode, setRoomCode] = useState('');
  const [asSpectator, setAsSpectator] = useState(false);

  const [soloMode, setSoloMode] = useState(false);
  const [soloBotCount, setSoloBotCount] = useState(3);
  const [soloBotDifficulty, setSoloBotDifficulty] = useState<BotDifficulty>('mid');

  const [showCustomSettings, setShowCustomSettings] = useState(false);
  const [settings, setSettings] = useState<TableSettings>({
    ...DEFAULT_TABLE_SETTINGS,
  });
  const [bigBlindInput, setBigBlindInput] = useState(
    String(DEFAULT_TABLE_SETTINGS.bigBlind)
  );

  const [submitting, setSubmitting] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const invitedRoom = params.get('room');
    if (invitedRoom) {
      setRoomCode(invitedRoom.toUpperCase().slice(0, 6));
      setMode('join');
    }
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    const trimmedName = nickname.trim();
    if (!trimmedName) {
      setLocalError('Please enter a nickname to sit at the table.');
      return;
    }

    setSubmitting(true);
    try {
      if (mode === 'create') {
        const res = await onCreateRoom(
          {
            playerName: trimmedName,
            avatar,
            settings: showCustomSettings ? settings : undefined,
          },
          soloMode
            ? { enabled: true, difficulty: soloBotDifficulty, count: soloBotCount }
            : undefined
        );
        if (!res.ok && res.error) {
          setLocalError(res.error);
        }
      } else {
        const code = roomCode.trim().toUpperCase();
        if (code.length < 4) {
          setLocalError('Please enter a valid 6-character room code.');
          setSubmitting(false);
          return;
        }
        const res = await onJoinRoom({
          roomCode: code,
          playerName: trimmedName,
          avatar,
          asSpectator,
        });
        if (!res.ok && res.error) {
          setLocalError(res.error);
        }
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto flex max-w-4xl flex-col items-center justify-center px-4 py-5 sm:py-7">
      {/* Compact Friendly Header */}
      <div className="mb-5 text-center">
        <h1 className="text-2xl sm:text-4xl font-extrabold tracking-tight text-stone-100">
          No-Limit Texas Hold&apos;em
        </h1>
        <p className="mt-1.5 max-w-lg mx-auto text-xs sm:text-sm text-stone-400">
          Host a private 9-seat table with friends, practice solo against bots, or open Rules &amp; Hands anytime.
        </p>
      </div>

      {/* Main Card */}
      <div className="w-full max-w-xl rounded-xl border border-stone-800 bg-[#181a1f] shadow-xl overflow-hidden">
        {/* Mode Tabs */}
        <div className="grid grid-cols-2 border-b border-stone-800 bg-[#14161a]">
          <button
            type="button"
            onClick={() => {
              setMode('create');
              setLocalError(null);
            }}
            className={`flex items-center justify-center gap-2 py-3 text-sm font-bold transition-colors cursor-pointer ${
              mode === 'create'
                ? 'border-b-2 border-emerald-500 bg-emerald-950/30 text-emerald-300'
                : 'text-stone-400 hover:text-stone-200'
            }`}
          >
            <PlusCircle className="h-4 w-4" />
            Create Room
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('join');
              setLocalError(null);
            }}
            className={`flex items-center justify-center gap-2 py-3 text-sm font-bold transition-colors cursor-pointer ${
              mode === 'join'
                ? 'border-b-2 border-amber-500 bg-amber-950/30 text-amber-300'
                : 'text-stone-400 hover:text-stone-200'
            }`}
          >
            <Users className="h-4 w-4" />
            Join Room
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-4 sm:p-5 space-y-4">
          {/* Nickname */}
          <div>
            <label className="block text-xs font-semibold text-stone-300 mb-1">
              Your Nickname
            </label>
            <input
              type="text"
              maxLength={18}
              value={nickname}
              onChange={(e) => setNickname(e.target.value)}
              placeholder="e.g. Alex"
              className="w-full rounded-lg border border-stone-700 bg-[#121417] px-3 py-2 text-sm text-white placeholder-stone-500 focus:border-emerald-500 focus:outline-none"
            />
          </div>

          {/* Avatar Picker */}
          <div>
            <label className="block text-xs font-semibold text-stone-300 mb-1.5">
              Choose Avatar
            </label>
            <div className="grid grid-cols-6 sm:grid-cols-12 gap-1.5">
              {PLAYER_AVATARS.map((av) => (
                <button
                  key={av}
                  type="button"
                  onClick={() => setAvatar(av)}
                  className={`flex h-9 items-center justify-center rounded-md text-lg transition-all cursor-pointer ${
                    avatar === av
                      ? 'bg-emerald-900/50 ring-2 ring-emerald-500'
                      : 'bg-[#121417] border border-stone-800 hover:border-stone-600'
                  }`}
                >
                  {av}
                </button>
              ))}
            </div>
          </div>

          {mode === 'join' ? (
            <>
              <div>
                <label className="block text-xs font-semibold text-stone-300 mb-1">
                  Room Code
                </label>
                <input
                  type="text"
                  maxLength={6}
                  value={roomCode}
                  onChange={(e) => setRoomCode(e.target.value.toUpperCase())}
                  placeholder="6-CHAR CODE"
                  className="w-full rounded-lg border border-stone-700 bg-[#121417] px-3 py-2 font-mono text-base font-bold tracking-[0.25em] uppercase text-amber-400 placeholder-stone-600 focus:border-amber-500 focus:outline-none"
                />
              </div>

              <label className="flex items-center gap-2.5 rounded-lg border border-stone-800 bg-[#14161a] px-3 py-2 cursor-pointer hover:border-stone-700">
                <input
                  type="checkbox"
                  checked={asSpectator}
                  onChange={(e) => setAsSpectator(e.target.checked)}
                  className="h-4 w-4 rounded border-stone-600 bg-stone-900 text-amber-500"
                />
                <Eye className="h-4 w-4 text-stone-400" />
                <span className="text-xs sm:text-sm text-stone-300">
                  Join as Spectator (watch without taking a seat)
                </span>
              </label>
            </>
          ) : (
            <div className="space-y-2.5">
              {/* Quick-Start Solo vs Bots Preset */}
              <div className="rounded-lg border border-stone-800 bg-[#14161a] p-3">
                <label className="flex items-center justify-between cursor-pointer">
                  <div className="flex items-center gap-2.5">
                    <Bot className="h-4 w-4 text-amber-400" />
                    <div>
                      <div className="text-xs sm:text-sm font-semibold text-stone-100">
                        Quick-Start Solo vs Bots
                      </div>
                      <div className="text-[11px] text-stone-400">
                        Fill seats with bots right away
                      </div>
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={soloMode}
                    onChange={(e) => setSoloMode(e.target.checked)}
                    className="h-4 w-4 rounded border-stone-600 bg-stone-900 text-emerald-500"
                  />
                </label>

                {soloMode && (
                  <div className="mt-2.5 pt-2.5 border-t border-stone-800 grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-semibold text-stone-400 mb-1">
                        Bot Count ({soloBotCount})
                      </label>
                      <input
                        type="range"
                        min={1}
                        max={8}
                        value={soloBotCount}
                        onChange={(e) => setSoloBotCount(Number(e.target.value))}
                        className="w-full accent-emerald-500"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-stone-400 mb-1">
                        Bot Difficulty
                      </label>
                      <select
                        value={soloBotDifficulty}
                        onChange={(e) =>
                          setSoloBotDifficulty(e.target.value as BotDifficulty)
                        }
                        className="w-full rounded-md border border-stone-700 bg-[#121417] px-2.5 py-1.5 text-xs text-white focus:border-emerald-500 focus:outline-none"
                      >
                        {(Object.keys(BOT_DIFFICULTY_PROFILES) as BotDifficulty[]).map(
                          (diff) => (
                            <option key={diff} value={diff}>
                              {BOT_DIFFICULTY_PROFILES[diff].label} —{' '}
                              {BOT_DIFFICULTY_PROFILES[diff].tagline}
                            </option>
                          )
                        )}
                      </select>
                    </div>
                  </div>
                )}
              </div>

              {/* Custom Table Settings Collapsible */}
              <div className="rounded-lg border border-stone-800 bg-[#14161a] overflow-hidden">
                <button
                  type="button"
                  onClick={() => setShowCustomSettings((v) => !v)}
                  className="flex w-full items-center justify-between px-3 py-2 text-xs font-semibold text-stone-300 hover:bg-stone-800/40 cursor-pointer"
                >
                  <span className="flex items-center gap-2">
                    <Settings2 className="h-3.5 w-3.5 text-emerald-400" />
                    Table Rules &amp; Blinds
                  </span>
                  <span className="text-stone-400 font-normal">
                    {showCustomSettings ? 'Hide' : '1,000 chips • 10/20 blinds'}
                  </span>
                </button>

                {showCustomSettings && (
                  <div className="border-t border-stone-800 p-3 grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
                    <div>
                      <label className="block text-stone-400 mb-1">Starting Chips</label>
                      <input
                        type="number"
                        min={100}
                        max={100000}
                        step={100}
                        value={settings.startingChips}
                        onChange={(e) =>
                          setSettings((s) => ({
                            ...s,
                            startingChips: Math.max(100, Number(e.target.value) || 1000),
                          }))
                        }
                        className="w-full rounded-md border border-stone-700 bg-[#121417] px-2 py-1.5 text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-stone-400 mb-1">Turn Timer</label>
                      <select
                        value={settings.turnTimerSeconds}
                        onChange={(e) =>
                          setSettings((s) => ({
                            ...s,
                            turnTimerSeconds: Number(e.target.value),
                          }))
                        }
                        className="w-full rounded-md border border-stone-700 bg-[#121417] px-2 py-1.5 text-white"
                      >
                        <option value={15}>15s</option>
                        <option value={30}>30s</option>
                        <option value={45}>45s</option>
                        <option value={60}>60s</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-stone-400 mb-1">Small Blind</label>
                      <input
                        type="number"
                        min={1}
                        value={settings.smallBlind}
                        onChange={(e) => {
                          const sb = Math.max(1, Number(e.target.value) || 10);
                          setSettings((s) => ({
                            ...s,
                            smallBlind: sb,
                            bigBlind: Math.max(sb * 2, s.bigBlind),
                          }));
                        }}
                        className="w-full rounded-md border border-stone-700 bg-[#121417] px-2 py-1.5 text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-stone-400 mb-1">Big Blind</label>
                      <input
                        type="number"
                        min={2}
                        value={bigBlindInput}
                        onChange={(e) => {
                          setBigBlindInput(e.target.value);
                          const parsed = Number(e.target.value);
                          if (!Number.isNaN(parsed) && parsed >= settings.smallBlind) {
                            setSettings((s) => ({ ...s, bigBlind: Math.round(parsed) }));
                          }
                        }}
                        onBlur={() => {
                          const clamped = Math.max(
                            settings.smallBlind * 2,
                            Math.round(Number(bigBlindInput) || settings.smallBlind * 2)
                          );
                          setBigBlindInput(String(clamped));
                          setSettings((s) => ({ ...s, bigBlind: clamped }));
                        }}
                        className="w-full rounded-md border border-stone-700 bg-[#121417] px-2 py-1.5 text-white"
                      />
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {localError && (
            <div className="rounded-lg border border-rose-700/60 bg-rose-950/60 px-3 py-2 text-xs font-medium text-rose-200">
              {localError}
            </div>
          )}

          <button
            type="submit"
            disabled={!isConnected || submitting}
            className={`w-full rounded-lg py-2.5 text-sm font-bold transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
              mode === 'create'
                ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                : 'bg-amber-500 hover:bg-amber-400 text-neutral-950'
            }`}
          >
            {!isConnected
              ? 'Connecting to Server...'
              : submitting
              ? 'Entering Room...'
              : mode === 'create'
              ? soloMode
                ? `Create Room & Seat ${soloBotCount} Bots`
                : 'Create Private Room'
              : asSpectator
              ? 'Spectate Table'
              : 'Join Table'}
          </button>
        </form>
      </div>
    </div>
  );
}
