import { useState } from 'react';
import { AlertCircle, X } from 'lucide-react';
import type { BotDifficulty, TableSettings } from '@pokieer/shared';
import { usePokerSocket } from './hooks/usePokerSocket';
import { Header } from './components/Header';
import { LandingScreen } from './components/LandingScreen';
import { LobbyScreen } from './components/LobbyScreen';
import { PokerTableScreen } from './components/PokerTableScreen';
import { GuideModal } from './components/GuideModal';
import { soundEngine } from './utils/soundEngine';

export function App() {
  const {
    isConnected,
    isReconnecting,
    roomState,
    playerId,
    error,
    clearError,
    countdown,
    createRoom,
    joinRoom,
    leaveRoom,
    addBot,
    removeBot,
    updateBot,
    kickSeat,
    updateSettings,
    toggleReady,
    startGame,
    sendAction,
    rebuy,
    returnToLobby,
  } = usePokerSocket();

  const [guideOpen, setGuideOpen] = useState(false);
  const [beginnerAssistActive, setBeginnerAssistActive] = useState(true);
  const [isMuted, setIsMuted] = useState(() => soundEngine.isMuted());

  const handleToggleMute = () => {
    const nextMuted = soundEngine.toggleMuted();
    setIsMuted(nextMuted);
  };

  const handleCreateRoom = async (
    payload: {
      playerName: string;
      avatar: string;
      settings?: Partial<TableSettings>;
    },
    soloBotPreset?: { enabled: boolean; difficulty: BotDifficulty; count: number }
  ) => {
    const ack = await createRoom(payload);
    if (ack.ok && soloBotPreset?.enabled) {
      for (let i = 0; i < soloBotPreset.count; i++) {
        addBot({ difficulty: soloBotPreset.difficulty });
      }
    }
    return ack;
  };

  const isTableActive = roomState !== null && roomState.status !== 'LOBBY';

  return (
    <div
      className={`min-h-dvh bg-[#0b090d] text-stone-100 flex flex-col ${
        isTableActive ? 'h-dvh overflow-hidden' : ''
      }`}
    >
      {!isTableActive && (
        <Header
          isConnected={isConnected}
          roomState={roomState}
          onOpenGuide={() => setGuideOpen(true)}
          onLeaveRoom={leaveRoom}
          beginnerAssistActive={beginnerAssistActive}
          onToggleBeginnerAssist={() => setBeginnerAssistActive((v) => !v)}
          isMuted={isMuted}
          onToggleMute={handleToggleMute}
        />
      )}

      {/* Global Error Toast */}
      {error && (
        <div className="mx-auto mt-2 w-full max-w-2xl px-4">
          <div className="flex items-center justify-between gap-3 rounded-lg border border-rose-700/60 bg-rose-950/85 px-3.5 py-2 text-xs sm:text-sm text-rose-200 shadow-md">
            <div className="flex items-center gap-2">
              <AlertCircle className="h-4 w-4 text-rose-400 shrink-0" />
              <span>{error}</span>
            </div>
            <button
              type="button"
              onClick={clearError}
              className="rounded p-1 hover:bg-rose-900/60 text-rose-300 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {/* Main View */}
      <main className="flex-1 min-h-0 flex flex-col">
        {isReconnecting && !roomState ? (
          <div className="flex min-h-[60vh] flex-col items-center justify-center gap-3 text-stone-400">
            <div className="h-7 w-7 animate-spin rounded-full border-2 border-emerald-500 border-t-transparent" />
            <span className="text-sm font-medium">Reconnecting to your table...</span>
          </div>
        ) : !roomState ? (
          <LandingScreen
            isConnected={isConnected}
            onCreateRoom={handleCreateRoom}
            onJoinRoom={joinRoom}
          />
        ) : roomState.status === 'LOBBY' ? (
          <LobbyScreen
            roomState={roomState}
            viewerPlayerId={playerId}
            onAddBot={addBot}
            onRemoveBot={removeBot}
            onUpdateBot={updateBot}
            onKickSeat={kickSeat}
            onUpdateSettings={updateSettings}
            onToggleReady={toggleReady}
            onStartGame={startGame}
          />
        ) : (
          <PokerTableScreen
            roomState={roomState}
            viewerPlayerId={playerId}
            isConnected={isConnected}
            countdown={countdown}
            beginnerAssistActive={beginnerAssistActive}
            isMuted={isMuted}
            onToggleMute={handleToggleMute}
            onToggleBeginnerAssist={() => setBeginnerAssistActive((v) => !v)}
            onOpenGuide={() => setGuideOpen(true)}
            onLeaveRoom={leaveRoom}
            onSendAction={sendAction}
            onRebuy={rebuy}
            onReturnToLobby={returnToLobby}
          />
        )}
      </main>

      <GuideModal isOpen={guideOpen} onClose={() => setGuideOpen(false)} />
    </div>
  );
}
