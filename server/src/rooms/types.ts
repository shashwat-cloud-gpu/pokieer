import type {
  LobbySeat,
  OpponentSessionStats,
  RoomStatus,
  ServerGameState,
  TableSettings,
} from '@pokieer/shared';

export interface CreatePokerServerOptions {
  /** Port for `.listen()`. Defaults to `Number(process.env.PORT ?? 3001)`. */
  port?: number;
  /** CORS origin config for Express and Socket.IO. Defaults to `true`. */
  corsOrigin?: string | boolean | string[];
  /** Skip artificial bot thinking delay (useful for automated tests). */
  zeroBotDelay?: boolean;
  /** Delay between showdown and dealing the next hand in milliseconds. Defaults to `4000`. */
  betweenHandsDelayMs?: number;
  /** Idle cleanup delay when all humans are disconnected, in milliseconds. Defaults to `600000`. */
  roomIdleCleanupMs?: number;
}

export interface InternalSpectator {
  playerId: string;
  name: string;
  avatar: string;
}

export interface SocketMeta {
  roomCode: string;
  playerId: string;
}

export interface InternalRoom {
  roomCode: string;
  status: RoomStatus;
  hostPlayerId: string;
  settings: TableSettings;
  seats: Array<LobbySeat | null>;
  spectators: InternalSpectator[];
  blindLevel: number;
  currentSmallBlind: number;
  currentBigBlind: number;
  nextBlindIncreaseAt: number | null;
  pendingBlindIncrements: number;
  handNumber: number;
  dealerSeatIndex: number;
  gameState: ServerGameState | null;
  opponentStats: Record<string, OpponentSessionStats>;
  pendingLeavePlayerIds: Set<string>;
  turnToken: number;
  turnTimer: NodeJS.Timeout | null;
  botTimer: NodeJS.Timeout | null;
  countdownTimer: NodeJS.Timeout | null;
  countdownInterval: NodeJS.Timeout | null;
  blindTimer: NodeJS.Timeout | null;
  idleCleanupTimer: NodeJS.Timeout | null;
  destroyed: boolean;
}
