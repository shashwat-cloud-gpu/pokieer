import crypto from 'node:crypto';
import type { Server, Socket } from 'socket.io';
import {
  BOT_DEFAULT_NAMES,
  DEFAULT_TABLE_SETTINGS,
  PLAYER_AVATARS,
  type BotDifficulty,
  type ClientToServerEvents,
  type LobbySeat,
  type PlayerActionRequest,
  type RoomJoinAck,
  type RoomState,
  type ServerToClientEvents,
  type TableSettings,
} from '@pokieer/shared';
import {
  applyAction,
  getValidActions,
  startHand,
  toBotObservation,
  toPublicGameState,
  type EnginePlayerInput,
} from '../engine/index.js';
import {
  createInitialOpponentStats,
  decideBotAction,
  updateOpponentStatsFromActionLog,
} from '../ai/index.js';
import type { CreatePokerServerOptions, InternalRoom, SocketMeta } from './types.js';

type TypedIO = Server<ClientToServerEvents, ServerToClientEvents>;
type TypedSocket = Socket<ClientToServerEvents, ServerToClientEvents>;

const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ROOM_CODE_LENGTH = 6;
const MAX_SEATS = 9;
const VALID_BOT_DIFFICULTIES = new Set<BotDifficulty>(['easy', 'mid', 'high', 'cracked']);

function generateRoomCode(existingCodes: Set<string>): string {
  for (let attempt = 0; attempt < 100; attempt++) {
    let code = '';
    for (let i = 0; i < ROOM_CODE_LENGTH; i++) {
      code += ROOM_CODE_ALPHABET[crypto.randomInt(ROOM_CODE_ALPHABET.length)];
    }
    if (!existingCodes.has(code)) {
      return code;
    }
  }
  throw new Error('Failed to generate unique room code');
}

function sanitizeSettings(
  base: TableSettings,
  patch?: Partial<TableSettings>
): TableSettings {
  if (!patch) return { ...base };

  const startingChips =
    typeof patch.startingChips === 'number' &&
    Number.isFinite(patch.startingChips) &&
    patch.startingChips >= 10
      ? Math.floor(patch.startingChips)
      : base.startingChips;

  const smallBlind =
    typeof patch.smallBlind === 'number' &&
    Number.isFinite(patch.smallBlind) &&
    patch.smallBlind >= 1
      ? Math.floor(patch.smallBlind)
      : base.smallBlind;

  const rawBigBlind =
    typeof patch.bigBlind === 'number' &&
    Number.isFinite(patch.bigBlind) &&
    patch.bigBlind >= 1
      ? Math.floor(patch.bigBlind)
      : base.bigBlind;
  const bigBlind = Math.max(smallBlind, rawBigBlind);

  let blindEscalationMinutes = base.blindEscalationMinutes;
  if (patch.blindEscalationMinutes === null) {
    blindEscalationMinutes = null;
  } else if (
    typeof patch.blindEscalationMinutes === 'number' &&
    Number.isFinite(patch.blindEscalationMinutes) &&
    patch.blindEscalationMinutes > 0
  ) {
    blindEscalationMinutes = patch.blindEscalationMinutes;
  }

  const turnTimerSeconds =
    typeof patch.turnTimerSeconds === 'number' &&
    Number.isFinite(patch.turnTimerSeconds) &&
    patch.turnTimerSeconds >= 0.1
      ? patch.turnTimerSeconds
      : base.turnTimerSeconds;

  const allowRebuy =
    typeof patch.allowRebuy === 'boolean' ? patch.allowRebuy : base.allowRebuy;

  const beginnerAssistEnabled =
    typeof patch.beginnerAssistEnabled === 'boolean'
      ? patch.beginnerAssistEnabled
      : base.beginnerAssistEnabled;

  return {
    startingChips,
    smallBlind,
    bigBlind,
    blindEscalationMinutes,
    turnTimerSeconds,
    allowRebuy,
    beginnerAssistEnabled,
  };
}

function pickBotName(seats: Array<LobbySeat | null>, requestedName?: string): string {
  const trimmed = requestedName?.trim();
  if (trimmed) return trimmed.slice(0, 24);

  const usedNames = new Set(
    seats.filter((s): s is LobbySeat => s !== null).map((s) => s.name.toLowerCase())
  );

  for (const candidate of BOT_DEFAULT_NAMES) {
    if (!usedNames.has(candidate.toLowerCase())) {
      return candidate;
    }
  }

  let suffix = 2;
  while (true) {
    for (const candidate of BOT_DEFAULT_NAMES) {
      const nextName = `${candidate}${suffix}`;
      if (!usedNames.has(nextName.toLowerCase())) {
        return nextName;
      }
    }
    suffix++;
  }
}

function pickAvatar(seats: Array<LobbySeat | null>, requestedAvatar?: string): string {
  const trimmed = requestedAvatar?.trim();
  if (trimmed) return trimmed;

  const used = new Set(
    seats.filter((s): s is LobbySeat => s !== null).map((s) => s.avatar)
  );
  for (const avatar of PLAYER_AVATARS) {
    if (!used.has(avatar)) return avatar;
  }
  return PLAYER_AVATARS[0] ?? '🤖';
}

function getFundedSeats(room: InternalRoom): LobbySeat[] {
  return room.seats.filter(
    (s): s is LobbySeat => s !== null && s.chips > 0 && !s.isSpectator
  );
}

function getNextClockwiseSeatIndex(
  fundedSeats: LobbySeat[],
  currentDealerSeatIndex: number
): number {
  const sorted = [...fundedSeats].sort((a, b) => a.seatIndex - b.seatIndex);
  const next = sorted.find((s) => s.seatIndex > currentDealerSeatIndex);
  return (next ?? sorted[0]).seatIndex;
}

function toEnginePlayerInputs(seats: LobbySeat[]): EnginePlayerInput[] {
  return seats.map((s) => ({
    seatIndex: s.seatIndex,
    playerId: s.playerId,
    name: s.name,
    avatar: s.avatar,
    chips: s.chips,
    isBot: s.isBot,
    botDifficulty: s.botDifficulty,
    isConnected: s.isConnected,
  }));
}

export class RoomManager {
  private readonly io: TypedIO;
  private readonly rooms = new Map<string, InternalRoom>();
  private readonly socketMeta = new Map<string, SocketMeta>();
  private readonly zeroBotDelay: boolean;
  private readonly betweenHandsDelayMs: number;
  private readonly roomIdleCleanupMs: number;

  constructor(io: TypedIO, options: CreatePokerServerOptions = {}) {
    this.io = io;
    this.zeroBotDelay = options.zeroBotDelay ?? false;
    this.betweenHandsDelayMs = options.betweenHandsDelayMs ?? 4000;
    this.roomIdleCleanupMs = options.roomIdleCleanupMs ?? 600_000;
  }

  public attachSocket(socket: TypedSocket): void {
    socket.on('room:create', (payload, ack) => this.handleCreateRoom(socket, payload, ack));
    socket.on('room:join', (payload, ack) => this.handleJoinRoom(socket, payload, ack));
    socket.on('room:reconnect', (payload, ack) => this.handleReconnect(socket, payload, ack));
    socket.on('room:leave', () => this.handleLeaveRoom(socket));

    socket.on('lobby:add_bot', (payload) => this.handleAddBot(socket, payload));
    socket.on('lobby:remove_bot', (payload) => this.handleRemoveBot(socket, payload));
    socket.on('lobby:update_bot', (payload) => this.handleUpdateBot(socket, payload));
    socket.on('lobby:kick_seat', (payload) => this.handleKickSeat(socket, payload));
    socket.on('lobby:update_settings', (payload) => this.handleUpdateSettings(socket, payload));
    socket.on('lobby:toggle_ready', () => this.handleToggleReady(socket));
    socket.on('lobby:start_game', () => this.handleStartGame(socket));

    socket.on('game:action', (payload) => this.handleGameAction(socket, payload));
    socket.on('game:rebuy', () => this.handleRebuy(socket));
    socket.on('game:return_to_lobby', () => this.handleReturnToLobby(socket));

    socket.on('disconnect', () => this.handleDisconnect(socket));
  }

  public getRoomSnapshotForTesting(roomCode: string): InternalRoom | undefined {
    return this.rooms.get(roomCode.toUpperCase());
  }

  public destroyAllRooms(): void {
    for (const roomCode of [...this.rooms.keys()]) {
      const room = this.rooms.get(roomCode);
      if (room) {
        this.destroyRoom(room);
      }
    }
    this.socketMeta.clear();
  }

  private emitError(socket: TypedSocket, code: string, message: string): void {
    socket.emit('room:error', { code, message });
  }

  private clearActionTimers(room: InternalRoom): void {
    if (room.turnTimer) {
      clearTimeout(room.turnTimer);
      room.turnTimer = null;
    }
    if (room.botTimer) {
      clearTimeout(room.botTimer);
      room.botTimer = null;
    }
  }

  private clearCountdownTimers(room: InternalRoom): void {
    if (room.countdownTimer) {
      clearTimeout(room.countdownTimer);
      room.countdownTimer = null;
    }
    if (room.countdownInterval) {
      clearInterval(room.countdownInterval);
      room.countdownInterval = null;
    }
  }

  private clearBlindTimer(room: InternalRoom): void {
    if (room.blindTimer) {
      clearTimeout(room.blindTimer);
      room.blindTimer = null;
    }
  }

  private clearIdleCleanupTimer(room: InternalRoom): void {
    if (room.idleCleanupTimer) {
      clearTimeout(room.idleCleanupTimer);
      room.idleCleanupTimer = null;
    }
  }

  private clearAllTimers(room: InternalRoom): void {
    room.turnToken++;
    this.clearActionTimers(room);
    this.clearCountdownTimers(room);
    this.clearBlindTimer(room);
    this.clearIdleCleanupTimer(room);
  }

  private destroyRoom(room: InternalRoom): void {
    if (room.destroyed) return;
    room.destroyed = true;
    this.clearAllTimers(room);
    this.rooms.delete(room.roomCode);

    for (const [socketId, meta] of [...this.socketMeta.entries()]) {
      if (meta.roomCode === room.roomCode) {
        this.socketMeta.delete(socketId);
        const sock = this.io.sockets.sockets.get(socketId);
        if (sock) {
          void sock.leave(room.roomCode);
        }
      }
    }
  }

  private serializeRoomForRecipient(
    room: InternalRoom,
    recipientPlayerId: string | null
  ): RoomState {
    const isSeated =
      recipientPlayerId !== null &&
      room.seats.some((s) => s !== null && s.playerId === recipientPlayerId);
    const viewerId = isSeated ? recipientPlayerId : null;

    return {
      roomCode: room.roomCode,
      status: room.status,
      hostPlayerId: room.hostPlayerId,
      settings: { ...room.settings },
      seats: room.seats.map((s) => (s ? { ...s } : null)),
      spectators: room.spectators.map((s) => ({ ...s })),
      blindLevel: room.blindLevel,
      nextBlindIncreaseAt: room.nextBlindIncreaseAt,
      gameState: room.gameState ? toPublicGameState(room.gameState, viewerId) : null,
    };
  }

  private broadcastRoomState(room: InternalRoom): void {
    if (room.destroyed) return;
    for (const [socketId, meta] of this.socketMeta.entries()) {
      if (meta.roomCode !== room.roomCode) continue;
      const socket = this.io.sockets.sockets.get(socketId);
      if (!socket) continue;
      socket.emit('room:state', this.serializeRoomForRecipient(room, meta.playerId));
    }
  }

  private broadcastCountdown(
    room: InternalRoom,
    secondsRemaining: number,
    nextHandNumber: number
  ): void {
    if (room.destroyed) return;
    for (const [socketId, meta] of this.socketMeta.entries()) {
      if (meta.roomCode !== room.roomCode) continue;
      const socket = this.io.sockets.sockets.get(socketId);
      if (!socket) continue;
      socket.emit('game:countdown', { secondsRemaining, nextHandNumber });
    }
  }

  private getAuthorizedContext(
    socket: TypedSocket,
    requireHost = false
  ): { room: InternalRoom; playerId: string; seat: LobbySeat | null } | null {
    const meta = this.socketMeta.get(socket.id);
    if (!meta) {
      this.emitError(socket, 'NOT_IN_ROOM', 'You are not in a room.');
      return null;
    }

    const room = this.rooms.get(meta.roomCode);
    if (!room || room.destroyed) {
      this.socketMeta.delete(socket.id);
      this.emitError(socket, 'ROOM_NOT_FOUND', 'Room no longer exists.');
      return null;
    }

    const seat = room.seats.find((s) => s !== null && s.playerId === meta.playerId) ?? null;
    if (requireHost && room.hostPlayerId !== meta.playerId) {
      this.emitError(socket, 'NOT_HOST', 'Only the host can perform this action.');
      return null;
    }

    return { room, playerId: meta.playerId, seat };
  }

  private detachExistingSocketSession(socket: TypedSocket): void {
    if (this.socketMeta.has(socket.id)) {
      this.handleLeaveRoom(socket);
    }
  }

  private scheduleIdleCleanupIfNoConnectedHumans(room: InternalRoom): void {
    const hasConnectedHuman =
      room.seats.some((s) => s !== null && !s.isBot && s.isConnected) ||
      room.spectators.some((sp) =>
        [...this.socketMeta.values()].some(
          (m) => m.roomCode === room.roomCode && m.playerId === sp.playerId
        )
      );

    if (hasConnectedHuman) {
      this.clearIdleCleanupTimer(room);
      return;
    }

    if (room.idleCleanupTimer) return;
    room.idleCleanupTimer = setTimeout(() => {
      if (!room.destroyed) {
        this.destroyRoom(room);
      }
    }, this.roomIdleCleanupMs);
    room.idleCleanupTimer.unref();
  }

  private transferHostIfNeeded(room: InternalRoom, leavingPlayerId: string): boolean {
    if (room.hostPlayerId !== leavingPlayerId) return true;

    const nextHuman =
      room.seats.find(
        (s): s is LobbySeat =>
          s !== null && !s.isBot && s.playerId !== leavingPlayerId && s.isConnected
      ) ??
      room.seats.find(
        (s): s is LobbySeat => s !== null && !s.isBot && s.playerId !== leavingPlayerId
      );

    if (!nextHuman) {
      return false;
    }

    for (const s of room.seats) {
      if (s) s.isHost = s.playerId === nextHuman.playerId;
    }
    room.hostPlayerId = nextHuman.playerId;
    return true;
  }

  private handleCreateRoom(
    socket: TypedSocket,
    payload: { playerName: string; avatar: string; settings?: Partial<TableSettings> },
    ack?: (response: RoomJoinAck) => void
  ): void {
    const playerName = payload?.playerName?.trim();
    if (!playerName) {
      const err = 'Player name is required.';
      ack?.({ ok: false, error: err });
      this.emitError(socket, 'INVALID_NAME', err);
      return;
    }

    this.detachExistingSocketSession(socket);

    const existingCodes = new Set(this.rooms.keys());
    const roomCode = generateRoomCode(existingCodes);
    const playerId = crypto.randomUUID();
    const settings = sanitizeSettings(DEFAULT_TABLE_SETTINGS, payload.settings);
    const avatar = payload.avatar?.trim() || PLAYER_AVATARS[0] || '🦊';

    const seats: Array<LobbySeat | null> = Array.from({ length: MAX_SEATS }, () => null);
    seats[0] = {
      seatIndex: 0,
      playerId,
      name: playerName.slice(0, 24),
      avatar,
      isBot: false,
      isHost: true,
      isReady: false,
      isConnected: true,
      chips: settings.startingChips,
    };

    const room: InternalRoom = {
      roomCode,
      status: 'LOBBY',
      hostPlayerId: playerId,
      settings,
      seats,
      spectators: [],
      blindLevel: 1,
      currentSmallBlind: settings.smallBlind,
      currentBigBlind: settings.bigBlind,
      nextBlindIncreaseAt: null,
      pendingBlindIncrements: 0,
      handNumber: 0,
      dealerSeatIndex: 0,
      gameState: null,
      opponentStats: {
        [playerId]: createInitialOpponentStats(playerId),
      },
      pendingLeavePlayerIds: new Set(),
      turnToken: 0,
      turnTimer: null,
      botTimer: null,
      countdownTimer: null,
      countdownInterval: null,
      blindTimer: null,
      idleCleanupTimer: null,
      destroyed: false,
    };

    this.rooms.set(roomCode, room);
    this.socketMeta.set(socket.id, { roomCode, playerId });
    void socket.join(roomCode);

    ack?.({ ok: true, roomCode, playerId });
    socket.emit('room:state', this.serializeRoomForRecipient(room, playerId));
  }

  private handleJoinRoom(
    socket: TypedSocket,
    payload: {
      roomCode: string;
      playerName: string;
      avatar: string;
      asSpectator?: boolean;
    },
    ack?: (response: RoomJoinAck) => void
  ): void {
    const roomCode = payload?.roomCode?.trim().toUpperCase();
    const playerName = payload?.playerName?.trim();

    if (!roomCode) {
      const err = 'Room code is required.';
      ack?.({ ok: false, error: err });
      this.emitError(socket, 'INVALID_ROOM_CODE', err);
      return;
    }

    if (!playerName) {
      const err = 'Player name is required.';
      ack?.({ ok: false, error: err });
      this.emitError(socket, 'INVALID_NAME', err);
      return;
    }

    const room = this.rooms.get(roomCode);
    if (!room || room.destroyed) {
      const err = `Room ${roomCode} not found.`;
      ack?.({ ok: false, error: err });
      this.emitError(socket, 'ROOM_NOT_FOUND', err);
      return;
    }

    this.detachExistingSocketSession(socket);
    this.clearIdleCleanupTimer(room);

    const playerId = crypto.randomUUID();
    const avatar = payload.avatar?.trim() || pickAvatar(room.seats);

    if (payload.asSpectator) {
      room.spectators.push({
        playerId,
        name: playerName.slice(0, 24),
        avatar,
      });
    } else {
      const openSeatIndex = room.seats.findIndex((s) => s === null);
      if (openSeatIndex === -1) {
        const err = 'Room is full.';
        ack?.({ ok: false, error: err });
        this.emitError(socket, 'ROOM_FULL', err);
        return;
      }

      room.seats[openSeatIndex] = {
        seatIndex: openSeatIndex,
        playerId,
        name: playerName.slice(0, 24),
        avatar,
        isBot: false,
        isHost: false,
        isReady: room.status !== 'LOBBY',
        isConnected: true,
        chips: room.settings.startingChips,
      };
      room.opponentStats[playerId] = createInitialOpponentStats(playerId);
    }

    this.socketMeta.set(socket.id, { roomCode, playerId });
    void socket.join(roomCode);

    ack?.({ ok: true, roomCode, playerId });
    this.broadcastRoomState(room);
  }

  private handleReconnect(
    socket: TypedSocket,
    payload: { roomCode: string; playerId: string },
    ack?: (response: RoomJoinAck) => void
  ): void {
    const roomCode = payload?.roomCode?.trim().toUpperCase();
    const playerId = payload?.playerId?.trim();

    if (!roomCode || !playerId) {
      const err = 'Room code and playerId are required.';
      ack?.({ ok: false, error: err });
      this.emitError(socket, 'INVALID_RECONNECT', err);
      return;
    }

    const room = this.rooms.get(roomCode);
    if (!room || room.destroyed) {
      const err = `Room ${roomCode} not found.`;
      ack?.({ ok: false, error: err });
      this.emitError(socket, 'ROOM_NOT_FOUND', err);
      return;
    }

    const seat = room.seats.find((s) => s !== null && s.playerId === playerId && !s.isBot);
    const spectator = room.spectators.find((s) => s.playerId === playerId);

    if (!seat && !spectator) {
      const err = 'Player session not found in room.';
      ack?.({ ok: false, error: err });
      this.emitError(socket, 'SESSION_NOT_FOUND', err);
      return;
    }

    // Detach any stale socket bound to the same playerId in this room
    for (const [oldSocketId, meta] of [...this.socketMeta.entries()]) {
      if (oldSocketId !== socket.id && meta.roomCode === roomCode && meta.playerId === playerId) {
        this.socketMeta.delete(oldSocketId);
        const oldSock = this.io.sockets.sockets.get(oldSocketId);
        if (oldSock) {
          void oldSock.leave(roomCode);
        }
      }
    }

    if (this.socketMeta.has(socket.id)) {
      const prev = this.socketMeta.get(socket.id)!;
      if (prev.roomCode !== roomCode || prev.playerId !== playerId) {
        this.handleLeaveRoom(socket);
      }
    }

    this.clearIdleCleanupTimer(room);
    room.pendingLeavePlayerIds.delete(playerId);

    if (seat) {
      seat.isConnected = true;
    }
    if (room.gameState) {
      const gameSeat = room.gameState.seats.find((s) => s.playerId === playerId);
      if (gameSeat) {
        gameSeat.isConnected = true;
      }
    }

    this.socketMeta.set(socket.id, { roomCode, playerId });
    void socket.join(roomCode);

    ack?.({ ok: true, roomCode, playerId });
    this.broadcastRoomState(room);
  }

  private handleLeaveRoom(socket: TypedSocket): void {
    const meta = this.socketMeta.get(socket.id);
    if (!meta) return;

    this.socketMeta.delete(socket.id);
    void socket.leave(meta.roomCode);

    const room = this.rooms.get(meta.roomCode);
    if (!room || room.destroyed) return;

    const specIndex = room.spectators.findIndex((s) => s.playerId === meta.playerId);
    if (specIndex !== -1) {
      room.spectators.splice(specIndex, 1);
      this.broadcastRoomState(room);
      return;
    }

    const seatIndex = room.seats.findIndex((s) => s !== null && s.playerId === meta.playerId);
    if (seatIndex === -1) return;

    const seat = room.seats[seatIndex]!;

    if (room.status === 'LOBBY') {
      room.seats[seatIndex] = null;
      const hasRemainingHuman = this.transferHostIfNeeded(room, meta.playerId);
      if (!hasRemainingHuman) {
        this.destroyRoom(room);
        return;
      }
      this.broadcastRoomState(room);
      return;
    }

    seat.isConnected = false;
    const hasRemainingHuman = this.transferHostIfNeeded(room, meta.playerId);
    if (!hasRemainingHuman) {
      this.destroyRoom(room);
      return;
    }

    if (room.status === 'BETWEEN_HANDS') {
      room.seats[seatIndex] = null;
      this.broadcastRoomState(room);
      return;
    }

    // PLAYING: mark pending leave and auto-check/fold if currently their turn
    room.pendingLeavePlayerIds.add(meta.playerId);
    if (room.gameState) {
      const gameSeat = room.gameState.seats.find((s) => s.playerId === meta.playerId);
      if (gameSeat) {
        gameSeat.isConnected = false;
      }

      if (
        room.gameState.handInProgress &&
        room.gameState.activeSeatIndex === seat.seatIndex
      ) {
        this.autoActForSeat(room, seat.seatIndex);
        return;
      }
    }

    this.broadcastRoomState(room);
  }

  private handleDisconnect(socket: TypedSocket): void {
    const meta = this.socketMeta.get(socket.id);
    if (!meta) return;

    this.socketMeta.delete(socket.id);

    const room = this.rooms.get(meta.roomCode);
    if (!room || room.destroyed) return;

    // If another socket already reconnected as this playerId, ignore stale disconnect
    const hasNewerSocket = [...this.socketMeta.values()].some(
      (m) => m.roomCode === meta.roomCode && m.playerId === meta.playerId
    );
    if (hasNewerSocket) return;

    const seat = room.seats.find((s) => s !== null && s.playerId === meta.playerId);
    if (seat) {
      seat.isConnected = false;
    }
    if (room.gameState) {
      const gameSeat = room.gameState.seats.find((s) => s.playerId === meta.playerId);
      if (gameSeat) {
        gameSeat.isConnected = false;
      }
    }

    this.broadcastRoomState(room);
    this.scheduleIdleCleanupIfNoConnectedHumans(room);
  }

  private handleAddBot(
    socket: TypedSocket,
    payload: { seatIndex?: number; difficulty: BotDifficulty; name?: string; avatar?: string }
  ): void {
    const ctx = this.getAuthorizedContext(socket, true);
    if (!ctx) return;
    const { room } = ctx;

    if (room.status !== 'LOBBY') {
      this.emitError(socket, 'GAME_IN_PROGRESS', 'Bots can only be added in the lobby.');
      return;
    }

    if (!payload || !VALID_BOT_DIFFICULTIES.has(payload.difficulty)) {
      this.emitError(socket, 'INVALID_BOT_DIFFICULTY', 'Invalid bot difficulty.');
      return;
    }

    let targetSeatIndex = payload.seatIndex;
    if (targetSeatIndex !== undefined) {
      if (
        !Number.isInteger(targetSeatIndex) ||
        targetSeatIndex < 0 ||
        targetSeatIndex >= MAX_SEATS ||
        room.seats[targetSeatIndex] !== null
      ) {
        this.emitError(socket, 'SEAT_UNAVAILABLE', 'Selected seat is unavailable.');
        return;
      }
    } else {
      targetSeatIndex = room.seats.findIndex((s) => s === null);
      if (targetSeatIndex === -1) {
        this.emitError(socket, 'ROOM_FULL', 'No open seats remaining.');
        return;
      }
    }

    const botId = `bot-${crypto.randomUUID()}`;
    const name = pickBotName(room.seats, payload.name);
    const avatar = pickAvatar(room.seats, payload.avatar);

    room.seats[targetSeatIndex] = {
      seatIndex: targetSeatIndex,
      playerId: botId,
      name,
      avatar,
      isBot: true,
      botDifficulty: payload.difficulty,
      isHost: false,
      isReady: true,
      isConnected: true,
      chips: room.settings.startingChips,
    };
    room.opponentStats[botId] = createInitialOpponentStats(botId);

    this.broadcastRoomState(room);
  }

  private handleRemoveBot(socket: TypedSocket, payload: { seatIndex: number }): void {
    const ctx = this.getAuthorizedContext(socket, true);
    if (!ctx) return;
    const { room } = ctx;

    if (room.status !== 'LOBBY') {
      this.emitError(socket, 'GAME_IN_PROGRESS', 'Bots can only be removed in the lobby.');
      return;
    }

    const idx = payload?.seatIndex;
    if (!Number.isInteger(idx) || idx < 0 || idx >= MAX_SEATS) {
      this.emitError(socket, 'INVALID_SEAT', 'Invalid seat index.');
      return;
    }

    const target = room.seats[idx];
    if (!target || !target.isBot) {
      this.emitError(socket, 'NOT_A_BOT', 'No bot occupies that seat.');
      return;
    }

    room.seats[idx] = null;
    this.broadcastRoomState(room);
  }

  private handleUpdateBot(
    socket: TypedSocket,
    payload: { seatIndex: number; difficulty?: BotDifficulty; name?: string }
  ): void {
    const ctx = this.getAuthorizedContext(socket, true);
    if (!ctx) return;
    const { room } = ctx;

    if (room.status !== 'LOBBY') {
      this.emitError(socket, 'GAME_IN_PROGRESS', 'Bots can only be updated in the lobby.');
      return;
    }

    const idx = payload?.seatIndex;
    if (!Number.isInteger(idx) || idx < 0 || idx >= MAX_SEATS) {
      this.emitError(socket, 'INVALID_SEAT', 'Invalid seat index.');
      return;
    }

    const target = room.seats[idx];
    if (!target || !target.isBot) {
      this.emitError(socket, 'NOT_A_BOT', 'No bot occupies that seat.');
      return;
    }

    if (payload.difficulty !== undefined) {
      if (!VALID_BOT_DIFFICULTIES.has(payload.difficulty)) {
        this.emitError(socket, 'INVALID_BOT_DIFFICULTY', 'Invalid bot difficulty.');
        return;
      }
      target.botDifficulty = payload.difficulty;
    }

    if (payload.name !== undefined) {
      const trimmed = payload.name.trim();
      if (!trimmed) {
        this.emitError(socket, 'INVALID_NAME', 'Bot name cannot be empty.');
        return;
      }
      target.name = trimmed.slice(0, 24);
    }

    this.broadcastRoomState(room);
  }

  private handleKickSeat(socket: TypedSocket, payload: { seatIndex: number }): void {
    const ctx = this.getAuthorizedContext(socket, true);
    if (!ctx) return;
    const { room } = ctx;

    if (room.status !== 'LOBBY') {
      this.emitError(socket, 'GAME_IN_PROGRESS', 'Seats can only be kicked in the lobby.');
      return;
    }

    const idx = payload?.seatIndex;
    if (!Number.isInteger(idx) || idx < 0 || idx >= MAX_SEATS) {
      this.emitError(socket, 'INVALID_SEAT', 'Invalid seat index.');
      return;
    }

    const target = room.seats[idx];
    if (!target) {
      this.emitError(socket, 'EMPTY_SEAT', 'Seat is already empty.');
      return;
    }

    if (target.playerId === room.hostPlayerId) {
      this.emitError(socket, 'CANNOT_KICK_HOST', 'Host cannot kick themselves.');
      return;
    }

    room.seats[idx] = null;

    if (!target.isBot) {
      for (const [sockId, meta] of [...this.socketMeta.entries()]) {
        if (meta.roomCode === room.roomCode && meta.playerId === target.playerId) {
          this.socketMeta.delete(sockId);
          const kickedSock = this.io.sockets.sockets.get(sockId);
          if (kickedSock) {
            kickedSock.emit('room:error', {
              code: 'KICKED',
              message: 'You were kicked from the room by the host.',
            });
            void kickedSock.leave(room.roomCode);
          }
        }
      }
    }

    this.broadcastRoomState(room);
  }

  private handleUpdateSettings(socket: TypedSocket, payload: Partial<TableSettings>): void {
    const ctx = this.getAuthorizedContext(socket, true);
    if (!ctx) return;
    const { room } = ctx;

    if (room.status !== 'LOBBY') {
      this.emitError(socket, 'GAME_IN_PROGRESS', 'Settings can only be updated in the lobby.');
      return;
    }

    room.settings = sanitizeSettings(room.settings, payload);
    room.currentSmallBlind = room.settings.smallBlind;
    room.currentBigBlind = room.settings.bigBlind;

    for (const seat of room.seats) {
      if (seat) {
        seat.chips = room.settings.startingChips;
      }
    }

    this.broadcastRoomState(room);
  }

  private handleToggleReady(socket: TypedSocket): void {
    const ctx = this.getAuthorizedContext(socket, false);
    if (!ctx) return;
    const { room, seat } = ctx;

    if (room.status !== 'LOBBY') {
      this.emitError(socket, 'GAME_IN_PROGRESS', 'Ready state can only be toggled in the lobby.');
      return;
    }

    if (!seat || seat.isBot) {
      this.emitError(socket, 'NOT_SEATED', 'Only seated human players can toggle ready.');
      return;
    }

    seat.isReady = !seat.isReady;
    this.broadcastRoomState(room);
  }

  private handleStartGame(socket: TypedSocket): void {
    const ctx = this.getAuthorizedContext(socket, true);
    if (!ctx) return;
    const { room } = ctx;

    if (room.status !== 'LOBBY') {
      this.emitError(socket, 'GAME_IN_PROGRESS', 'Game is already running.');
      return;
    }

    const seatedPlayers = room.seats.filter((s): s is LobbySeat => s !== null);
    if (seatedPlayers.length < 2) {
      this.emitError(
        socket,
        'NOT_ENOUGH_PLAYERS',
        'At least 2 seated players are required to start.'
      );
      return;
    }

    const unreadyNonHostHuman = seatedPlayers.find(
      (s) => !s.isBot && !s.isHost && !s.isReady
    );
    if (unreadyNonHostHuman) {
      this.emitError(
        socket,
        'PLAYERS_NOT_READY',
        'All non-host human players must be ready before starting.'
      );
      return;
    }

    this.clearAllTimers(room);

    room.blindLevel = 1;
    room.currentSmallBlind = room.settings.smallBlind;
    room.currentBigBlind = room.settings.bigBlind;
    room.pendingBlindIncrements = 0;
    room.handNumber = 1;
    room.pendingLeavePlayerIds.clear();

    for (const s of seatedPlayers) {
      s.chips = room.settings.startingChips;
      s.isSpectator = false;
      if (s.isHost) s.isReady = true;
      if (!room.opponentStats[s.playerId]) {
        room.opponentStats[s.playerId] = createInitialOpponentStats(s.playerId);
      }
    }

    room.status = 'PLAYING';
    room.dealerSeatIndex = seatedPlayers[0].seatIndex;
    this.scheduleBlindEscalation(room);
    this.dealHand(room, seatedPlayers);
  }

  private scheduleBlindEscalation(room: InternalRoom): void {
    this.clearBlindTimer(room);
    const minutes = room.settings.blindEscalationMinutes;
    if (minutes === null || minutes <= 0) {
      room.nextBlindIncreaseAt = null;
      return;
    }

    const intervalMs = Math.max(100, Math.round(minutes * 60_000));
    const scheduleNext = () => {
      if (room.destroyed || room.status === 'LOBBY') return;
      room.nextBlindIncreaseAt = Date.now() + intervalMs;
      room.blindTimer = setTimeout(() => {
        if (room.destroyed || room.status === 'LOBBY') return;
        room.pendingBlindIncrements += 1;
        scheduleNext();
      }, intervalMs);
      room.blindTimer.unref();
    };

    scheduleNext();
  }

  private dealHand(room: InternalRoom, fundedSeats: LobbySeat[]): void {
    if (room.destroyed) return;

    this.clearActionTimers(room);
    this.clearCountdownTimers(room);
    room.turnToken++;

    room.status = 'PLAYING';
    room.gameState = startHand({
      handNumber: room.handNumber,
      players: toEnginePlayerInputs(fundedSeats),
      dealerSeatIndex: room.dealerSeatIndex,
      smallBlind: room.currentSmallBlind,
      bigBlind: room.currentBigBlind,
    });

    this.advanceGameState(room);
  }

  private syncChipsFromGameState(room: InternalRoom): void {
    if (!room.gameState) return;
    for (const gameSeat of room.gameState.seats) {
      const lobbySeat = room.seats[gameSeat.seatIndex];
      if (lobbySeat && lobbySeat.playerId === gameSeat.playerId) {
        lobbySeat.chips = gameSeat.chips;
      }
    }
  }

  private advanceGameState(room: InternalRoom): void {
    if (room.destroyed || !room.gameState) return;

    this.clearActionTimers(room);
    this.syncChipsFromGameState(room);

    const state = room.gameState;
    if (!state.handInProgress || state.street === 'SHOWDOWN' || state.activeSeatIndex === null) {
      this.handleHandEnded(room);
      return;
    }

    const activeSeat = state.seats.find((s) => s.seatIndex === state.activeSeatIndex);
    if (!activeSeat) {
      this.handleHandEnded(room);
      return;
    }

    const token = ++room.turnToken;

    if (activeSeat.isBot) {
      state.turnDeadlineAt = null;
      this.broadcastRoomState(room);

      const observation = toBotObservation(state, activeSeat.seatIndex, room.opponentStats);
      const decision = decideBotAction(observation, { zeroDelay: this.zeroBotDelay });
      const delayMs = this.zeroBotDelay ? 0 : Math.max(0, decision.thinkingDelayMs);

      room.botTimer = setTimeout(() => {
        if (
          room.destroyed ||
          room.status !== 'PLAYING' ||
          !room.gameState ||
          room.turnToken !== token ||
          room.gameState.activeSeatIndex !== activeSeat.seatIndex
        ) {
          return;
        }

        try {
          room.gameState = applyAction(room.gameState, activeSeat.seatIndex, decision.action);
        } catch {
          const valid = getValidActions(room.gameState, activeSeat.seatIndex);
          const fallback: PlayerActionRequest = { type: valid.canCheck ? 'CHECK' : 'FOLD' };
          room.gameState = applyAction(room.gameState, activeSeat.seatIndex, fallback);
        }

        this.advanceGameState(room);
      }, delayMs);
      return;
    }

    // Human turn
    const turnMs = Math.max(100, Math.round(room.settings.turnTimerSeconds * 1000));
    state.turnDeadlineAt = Date.now() + turnMs;
    this.broadcastRoomState(room);

    room.turnTimer = setTimeout(() => {
      if (
        room.destroyed ||
        room.status !== 'PLAYING' ||
        !room.gameState ||
        room.turnToken !== token ||
        room.gameState.activeSeatIndex !== activeSeat.seatIndex
      ) {
        return;
      }
      this.autoActForSeat(room, activeSeat.seatIndex);
    }, turnMs);
  }

  private autoActForSeat(room: InternalRoom, seatIndex: number): void {
    if (room.destroyed || !room.gameState || !room.gameState.handInProgress) return;
    if (room.gameState.activeSeatIndex !== seatIndex) return;

    const valid = getValidActions(room.gameState, seatIndex);
    const autoAction: PlayerActionRequest = { type: valid.canCheck ? 'CHECK' : 'FOLD' };
    room.gameState = applyAction(room.gameState, seatIndex, autoAction);
    this.advanceGameState(room);
  }

  private handleGameAction(socket: TypedSocket, payload: PlayerActionRequest): void {
    const ctx = this.getAuthorizedContext(socket, false);
    if (!ctx) return;
    const { room, seat } = ctx;

    if (room.status !== 'PLAYING' || !room.gameState || !room.gameState.handInProgress) {
      this.emitError(socket, 'NO_ACTIVE_HAND', 'No hand is currently in progress.');
      return;
    }

    if (!seat || seat.isBot) {
      this.emitError(socket, 'NOT_A_PLAYER', 'Only seated human players can act.');
      return;
    }

    if (room.gameState.activeSeatIndex !== seat.seatIndex) {
      this.emitError(socket, 'NOT_YOUR_TURN', 'It is not your turn.');
      return;
    }

    try {
      const nextState = applyAction(room.gameState, seat.seatIndex, payload);
      room.gameState = nextState;
      this.advanceGameState(room);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Invalid poker action.';
      this.emitError(socket, 'INVALID_ACTION', message);
    }
  }

  private handleHandEnded(room: InternalRoom): void {
    if (room.destroyed || !room.gameState) return;

    this.clearActionTimers(room);
    this.clearCountdownTimers(room);
    room.turnToken++;
    room.gameState.turnDeadlineAt = null;
    room.status = 'BETWEEN_HANDS';

    this.syncChipsFromGameState(room);

    for (const gameSeat of room.gameState.seats) {
      if (gameSeat.chips <= 0) {
        gameSeat.status = 'BUSTED';
      }
    }

    const dealtPlayerIds = room.gameState.seats.map((s) => s.playerId);
    room.opponentStats = updateOpponentStatsFromActionLog(
      room.opponentStats,
      room.gameState.actionLog,
      dealtPlayerIds
    );

    if (!room.settings.allowRebuy) {
      for (const s of room.seats) {
        if (s && s.chips <= 0) {
          s.isSpectator = true;
        }
      }
    }

    // Remove any players who explicitly left mid-hand
    for (let i = 0; i < room.seats.length; i++) {
      const s = room.seats[i];
      if (s && room.pendingLeavePlayerIds.has(s.playerId)) {
        room.pendingLeavePlayerIds.delete(s.playerId);
        room.seats[i] = null;
      }
    }

    this.broadcastRoomState(room);

    const fundedSeats = getFundedSeats(room);
    if (fundedSeats.length < 2) {
      // Wait in BETWEEN_HANDS so busted players can rebuy or host can return to lobby
      return;
    }

    this.startBetweenHandsCountdown(room);
  }

  private startBetweenHandsCountdown(room: InternalRoom): void {
    this.clearCountdownTimers(room);
    const nextHandNumber = room.handNumber + 1;
    const delayMs = Math.max(0, this.betweenHandsDelayMs);

    if (delayMs === 0) {
      room.countdownTimer = setTimeout(() => {
        this.startNextHandOrFinish(room);
      }, 0);
      return;
    }

    let secondsRemaining = Math.max(1, Math.ceil(delayMs / 1000));
    this.broadcastCountdown(room, secondsRemaining, nextHandNumber);

    if (delayMs >= 1000) {
      room.countdownInterval = setInterval(() => {
        if (room.destroyed || room.status !== 'BETWEEN_HANDS') {
          this.clearCountdownTimers(room);
          return;
        }
        secondsRemaining -= 1;
        if (secondsRemaining > 0) {
          this.broadcastCountdown(room, secondsRemaining, nextHandNumber);
        }
      }, 1000);
    }

    room.countdownTimer = setTimeout(() => {
      this.clearCountdownTimers(room);
      this.startNextHandOrFinish(room);
    }, delayMs);
  }

  private startNextHandOrFinish(room: InternalRoom): void {
    if (room.destroyed || room.status !== 'BETWEEN_HANDS') return;

    const fundedSeats = getFundedSeats(room);
    if (fundedSeats.length < 2) {
      this.broadcastRoomState(room);
      return;
    }

    while (room.pendingBlindIncrements > 0) {
      room.currentSmallBlind *= 2;
      room.currentBigBlind *= 2;
      room.blindLevel += 1;
      room.pendingBlindIncrements -= 1;
    }

    room.dealerSeatIndex = getNextClockwiseSeatIndex(fundedSeats, room.dealerSeatIndex);
    room.handNumber += 1;
    this.dealHand(room, fundedSeats);
  }

  private handleRebuy(socket: TypedSocket): void {
    const ctx = this.getAuthorizedContext(socket, false);
    if (!ctx) return;
    const { room, seat } = ctx;

    if (room.status === 'LOBBY') {
      this.emitError(socket, 'NOT_IN_GAME', 'Rebuy is only available after the game starts.');
      return;
    }

    if (!seat || seat.isBot) {
      this.emitError(socket, 'NOT_SEATED', 'Only seated human players can rebuy.');
      return;
    }

    if (!room.settings.allowRebuy) {
      this.emitError(socket, 'REBUY_DISABLED', 'Rebuy is disabled for this table.');
      return;
    }

    if (seat.chips > 0) {
      this.emitError(socket, 'STILL_FUNDED', 'You still have chips remaining.');
      return;
    }

    seat.chips = room.settings.startingChips;
    seat.isSpectator = false;
    if (room.status === 'BETWEEN_HANDS' && room.gameState) {
      const gameSeat = room.gameState.seats.find((s) => s.playerId === seat.playerId);
      if (gameSeat) {
        gameSeat.chips = seat.chips;
        gameSeat.status = 'ACTIVE';
      }
    }
    this.broadcastRoomState(room);

    if (
      room.status === 'BETWEEN_HANDS' &&
      !room.countdownTimer &&
      getFundedSeats(room).length >= 2
    ) {
      this.startBetweenHandsCountdown(room);
    }
  }

  private handleReturnToLobby(socket: TypedSocket): void {
    const ctx = this.getAuthorizedContext(socket, true);
    if (!ctx) return;
    const { room } = ctx;

    this.clearAllTimers(room);
    room.status = 'LOBBY';
    room.gameState = null;
    room.nextBlindIncreaseAt = null;
    room.pendingBlindIncrements = 0;
    room.blindLevel = 1;
    room.currentSmallBlind = room.settings.smallBlind;
    room.currentBigBlind = room.settings.bigBlind;
    room.pendingLeavePlayerIds.clear();

    for (const s of room.seats) {
      if (s) {
        s.chips = room.settings.startingChips;
        s.isSpectator = false;
        s.isReady = s.isBot;
      }
    }

    this.broadcastRoomState(room);
  }
}
