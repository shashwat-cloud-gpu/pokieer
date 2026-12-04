import type { BotDifficulty, PlayerActionRequest } from './game.js';
import type { RoomState, TableSettings } from './lobby.js';

export interface RoomJoinAck {
  ok: boolean;
  roomCode?: string;
  playerId?: string;
  error?: string;
}

export interface ClientToServerEvents {
  'room:create': (
    payload: {
      playerName: string;
      avatar: string;
      settings?: Partial<TableSettings>;
    },
    ack?: (response: RoomJoinAck) => void
  ) => void;

  'room:join': (
    payload: {
      roomCode: string;
      playerName: string;
      avatar: string;
      asSpectator?: boolean;
    },
    ack?: (response: RoomJoinAck) => void
  ) => void;

  'room:reconnect': (
    payload: {
      roomCode: string;
      playerId: string;
    },
    ack?: (response: RoomJoinAck) => void
  ) => void;

  'room:leave': () => void;

  'lobby:add_bot': (payload: {
    seatIndex?: number;
    difficulty: BotDifficulty;
    name?: string;
    avatar?: string;
  }) => void;

  'lobby:remove_bot': (payload: { seatIndex: number }) => void;

  'lobby:update_bot': (payload: {
    seatIndex: number;
    difficulty?: BotDifficulty;
    name?: string;
  }) => void;

  'lobby:kick_seat': (payload: { seatIndex: number }) => void;

  'lobby:update_settings': (payload: Partial<TableSettings>) => void;

  'lobby:toggle_ready': () => void;

  'lobby:start_game': () => void;

  'game:action': (payload: PlayerActionRequest) => void;

  'game:rebuy': () => void;

  'game:return_to_lobby': () => void;
}

export interface ServerToClientEvents {
  'room:state': (state: RoomState) => void;
  'room:error': (payload: { code: string; message: string }) => void;
  'game:countdown': (payload: { secondsRemaining: number; nextHandNumber: number }) => void;
}
