import { useCallback, useEffect, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import type {
  BotDifficulty,
  ClientToServerEvents,
  PlayerActionRequest,
  RoomJoinAck,
  RoomState,
  ServerToClientEvents,
  TableSettings,
} from '@pokieer/shared';

const SERVER_URL =
  import.meta.env.VITE_SERVER_URL ||
  (import.meta.env.DEV ? 'http://localhost:3001' : window.location.origin);
const STORAGE_KEY = 'pokieer_session_v1';

interface StoredSession {
  roomCode: string;
  playerId: string;
}

function loadSession(): StoredSession | null {
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredSession>;
    if (typeof parsed.roomCode === 'string' && typeof parsed.playerId === 'string') {
      const invitedRoom = new URLSearchParams(window.location.search)
        .get('room')
        ?.trim()
        .toUpperCase();
      if (invitedRoom && invitedRoom !== parsed.roomCode) {
        return null;
      }
      return { roomCode: parsed.roomCode, playerId: parsed.playerId };
    }
  } catch {
    // Ignore malformed storage
  }
  return null;
}

function saveSession(session: StoredSession | null): void {
  try {
    if (!session) {
      window.sessionStorage.removeItem(STORAGE_KEY);
      return;
    }
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(session));
  } catch {
    // Ignore storage quota errors
  }
}

export type PokerSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

export interface CountdownState {
  secondsRemaining: number;
  nextHandNumber: number;
}

export function usePokerSocket() {
  const socketRef = useRef<PokerSocket | null>(null);
  const [isConnected, setIsConnected] = useState(false);
  const [isReconnecting, setIsReconnecting] = useState(() => loadSession() !== null);
  const [roomState, setRoomState] = useState<RoomState | null>(null);
  const [playerId, setPlayerId] = useState<string | null>(() => loadSession()?.playerId ?? null);
  const [error, setError] = useState<string | null>(null);
  const [countdown, setCountdown] = useState<CountdownState | null>(null);

  const clearError = useCallback(() => setError(null), []);

  useEffect(() => {
    const socket: PokerSocket = io(SERVER_URL, {
      transports: ['websocket', 'polling'],
      autoConnect: true,
    });
    socketRef.current = socket;

    socket.on('connect', () => {
      setIsConnected(true);
      const saved = loadSession();
      if (saved) {
        setIsReconnecting(true);
        socket.emit('room:reconnect', saved, (ack) => {
          setIsReconnecting(false);
          if (ack.ok && ack.playerId && ack.roomCode) {
            setPlayerId(ack.playerId);
            saveSession({ roomCode: ack.roomCode, playerId: ack.playerId });
          } else {
            saveSession(null);
            setPlayerId(null);
            setRoomState(null);
          }
        });
      } else {
        setIsReconnecting(false);
      }
    });

    socket.on('disconnect', () => {
      setIsConnected(false);
    });

    socket.on('room:state', (nextState) => {
      setRoomState(nextState);
      if (nextState.status !== 'BETWEEN_HANDS') {
        setCountdown(null);
      }
    });

    socket.on('room:error', (payload) => {
      if (payload.code === 'KICKED') {
        saveSession(null);
        setPlayerId(null);
        setRoomState(null);
        setCountdown(null);
      }
      setError(payload.message || 'An unexpected room error occurred.');
    });

    socket.on('game:countdown', (payload) => {
      setCountdown(payload);
    });

    return () => {
      socket.disconnect();
      socketRef.current = null;
    };
  }, []);

  const createRoom = useCallback(
    (payload: {
      playerName: string;
      avatar: string;
      settings?: Partial<TableSettings>;
    }): Promise<RoomJoinAck> => {
      return new Promise((resolve) => {
        const socket = socketRef.current;
        if (!socket) {
          resolve({ ok: false, error: 'Not connected to server.' });
          return;
        }
        setError(null);
        socket.emit('room:create', payload, (ack) => {
          if (ack.ok && ack.roomCode && ack.playerId) {
            setPlayerId(ack.playerId);
            saveSession({ roomCode: ack.roomCode, playerId: ack.playerId });
          } else if (ack.error) {
            setError(ack.error);
          }
          resolve(ack);
        });
      });
    },
    []
  );

  const joinRoom = useCallback(
    (payload: {
      roomCode: string;
      playerName: string;
      avatar: string;
      asSpectator?: boolean;
    }): Promise<RoomJoinAck> => {
      return new Promise((resolve) => {
        const socket = socketRef.current;
        if (!socket) {
          resolve({ ok: false, error: 'Not connected to server.' });
          return;
        }
        setError(null);
        socket.emit(
          'room:join',
          { ...payload, roomCode: payload.roomCode.trim().toUpperCase() },
          (ack) => {
            if (ack.ok && ack.roomCode && ack.playerId) {
              setPlayerId(ack.playerId);
              saveSession({ roomCode: ack.roomCode, playerId: ack.playerId });
            } else if (ack.error) {
              setError(ack.error);
            }
            resolve(ack);
          }
        );
      });
    },
    []
  );

  const leaveRoom = useCallback(() => {
    socketRef.current?.emit('room:leave');
    saveSession(null);
    setPlayerId(null);
    setRoomState(null);
    setCountdown(null);
  }, []);

  const addBot = useCallback(
    (payload: {
      seatIndex?: number;
      difficulty: BotDifficulty;
      name?: string;
      avatar?: string;
    }) => {
      socketRef.current?.emit('lobby:add_bot', payload);
    },
    []
  );

  const removeBot = useCallback((seatIndex: number) => {
    socketRef.current?.emit('lobby:remove_bot', { seatIndex });
  }, []);

  const updateBot = useCallback(
    (payload: { seatIndex: number; difficulty?: BotDifficulty; name?: string }) => {
      socketRef.current?.emit('lobby:update_bot', payload);
    },
    []
  );

  const kickSeat = useCallback((seatIndex: number) => {
    socketRef.current?.emit('lobby:kick_seat', { seatIndex });
  }, []);

  const updateSettings = useCallback((payload: Partial<TableSettings>) => {
    socketRef.current?.emit('lobby:update_settings', payload);
  }, []);

  const toggleReady = useCallback(() => {
    socketRef.current?.emit('lobby:toggle_ready');
  }, []);

  const startGame = useCallback(() => {
    socketRef.current?.emit('lobby:start_game');
  }, []);

  const sendAction = useCallback((action: PlayerActionRequest) => {
    socketRef.current?.emit('game:action', action);
  }, []);

  const rebuy = useCallback(() => {
    socketRef.current?.emit('game:rebuy');
  }, []);

  const returnToLobby = useCallback(() => {
    socketRef.current?.emit('game:return_to_lobby');
  }, []);

  return {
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
  };
}
