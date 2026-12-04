import type { BotDifficulty, PublicGameState } from './game.js';

export interface TableSettings {
  startingChips: number;
  smallBlind: number;
  bigBlind: number;
  blindEscalationMinutes: number | null;
  turnTimerSeconds: number;
  allowRebuy: boolean;
  beginnerAssistEnabled: boolean;
}

export interface LobbySeat {
  seatIndex: number;
  playerId: string;
  name: string;
  avatar: string;
  isBot: boolean;
  botDifficulty?: BotDifficulty;
  isHost: boolean;
  isReady: boolean;
  isConnected: boolean;
  chips: number;
  isSpectator?: boolean;
}

export type RoomStatus = 'LOBBY' | 'PLAYING' | 'BETWEEN_HANDS';

export interface RoomState {
  roomCode: string;
  status: RoomStatus;
  hostPlayerId: string;
  settings: TableSettings;
  seats: Array<LobbySeat | null>;
  spectators: Array<{
    playerId: string;
    name: string;
    avatar: string;
  }>;
  blindLevel: number;
  nextBlindIncreaseAt: number | null;
  gameState: PublicGameState | null;
}
