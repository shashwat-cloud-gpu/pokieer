import { afterEach, describe, expect, it } from 'vitest';
import { io as createClient, type Socket } from 'socket.io-client';
import type {
  ClientToServerEvents,
  RoomJoinAck,
  RoomState,
  ServerToClientEvents,
} from '@pokieer/shared';
import { createPokerServer, type PokerServerInstance } from '../../src/index.js';

type ClientSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

function waitForConnect(socket: ClientSocket): Promise<void> {
  if (socket.connected) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const onConnect = () => {
      cleanup();
      resolve();
    };
    const onError = (err: Error) => {
      cleanup();
      reject(err);
    };
    const cleanup = () => {
      socket.off('connect', onConnect);
      socket.off('connect_error', onError);
    };
    socket.on('connect', onConnect);
    socket.on('connect_error', onError);
  });
}

function waitForState(
  socket: ClientSocket,
  predicate: (state: RoomState) => boolean,
  timeoutMs = 5000
): Promise<RoomState> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off('room:state', onState);
      reject(new Error(`Timed out after ${timeoutMs}ms waiting for room:state`));
    }, timeoutMs);

    const onState = (state: RoomState) => {
      if (predicate(state)) {
        clearTimeout(timer);
        socket.off('room:state', onState);
        resolve(state);
      }
    };
    socket.on('room:state', onState);
  });
}

function waitForEvent<K extends keyof ServerToClientEvents>(
  socket: ClientSocket,
  event: K,
  predicate?: (payload: Parameters<ServerToClientEvents[K]>[0]) => boolean,
  timeoutMs = 5000
): Promise<Parameters<ServerToClientEvents[K]>[0]> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(event, onEvent as never);
      reject(new Error(`Timed out after ${timeoutMs}ms waiting for event "${String(event)}"`));
    }, timeoutMs);

    const onEvent = (payload: Parameters<ServerToClientEvents[K]>[0]) => {
      if (!predicate || predicate(payload)) {
        clearTimeout(timer);
        socket.off(event, onEvent as never);
        resolve(payload);
      }
    };
    socket.on(event, onEvent as never);
  });
}

function emitWithAck<T extends unknown[]>(
  fn: (cb: (ack: RoomJoinAck) => void) => void
): Promise<RoomJoinAck> {
  return new Promise((resolve) => {
    fn((ack) => resolve(ack));
  });
}

describe('Rooms & Socket.IO Server Integration', () => {
  const servers: PokerServerInstance[] = [];
  const sockets: ClientSocket[] = [];

  async function bootServer(
    options: Parameters<typeof createPokerServer>[0] = {}
  ): Promise<{ server: PokerServerInstance; url: string }> {
    const server = createPokerServer({
      zeroBotDelay: true,
      betweenHandsDelayMs: 120,
      ...options,
    });
    servers.push(server);
    const port = await server.listen(0);
    return { server, url: `http://127.0.0.1:${port}` };
  }

  async function connectClient(url: string): Promise<ClientSocket> {
    const socket: ClientSocket = createClient(url, {
      transports: ['websocket'],
      forceNew: true,
    });
    sockets.push(socket);
    await waitForConnect(socket);
    return socket;
  }

  afterEach(async () => {
    for (const s of sockets.splice(0)) {
      if (s.connected) s.disconnect();
    }
    for (const srv of servers.splice(0)) {
      await srv.close();
    }
  });

  it('serves /health endpoint and supports room creation, joining, and lobby bot/settings management', async () => {
    const { url } = await bootServer();
    const res = await fetch(`${url}/health`);
    expect(res.status).toBe(200);
    const health = (await res.json()) as { ok: boolean; status: string };
    expect(health.ok).toBe(true);
    expect(health.status).toBe('healthy');

    const host = await connectClient(url);
    const p1StatePromise = waitForState(host, (s) => s.status === 'LOBBY');
    const createAck = await emitWithAck((cb) =>
      host.emit('room:create', { playerName: 'Alice', avatar: '🦊' }, cb)
    );
    expect(createAck.ok).toBe(true);
    expect(createAck.roomCode).toMatch(/^[A-Z0-9]{6}$/);
    const roomCode = createAck.roomCode!;
    const initialState = await p1StatePromise;
    expect(initialState.seats).toHaveLength(9);
    expect(initialState.seats[0]?.name).toBe('Alice');
    expect(initialState.seats[0]?.isHost).toBe(true);

    // Join second human + third human to test kick
    const guest = await connectClient(url);
    const joinAck = await emitWithAck((cb) =>
      guest.emit('room:join', { roomCode, playerName: 'Bob', avatar: '🦁' }, cb)
    );
    expect(joinAck.ok).toBe(true);

    const kickTarget = await connectClient(url);
    const kickJoinAck = await emitWithAck((cb) =>
      kickTarget.emit('room:join', { roomCode, playerName: 'Troll', avatar: '🎭' }, cb)
    );
    expect(kickJoinAck.ok).toBe(true);

    // Host adds a bot, updates it, updates settings, kicks seat 2, removes bot
    const botAddedPromise = waitForState(host, (s) => s.seats[3]?.isBot === true);
    host.emit('lobby:add_bot', { seatIndex: 3, difficulty: 'easy' });
    const botAddedState = await botAddedPromise;
    expect(botAddedState.seats[3]?.botDifficulty).toBe('easy');

    const botUpdatedPromise = waitForState(
      host,
      (s) => s.seats[3]?.botDifficulty === 'cracked' && s.seats[3]?.name === 'Terminator'
    );
    host.emit('lobby:update_bot', {
      seatIndex: 3,
      difficulty: 'cracked',
      name: 'Terminator',
    });
    await botUpdatedPromise;

    const settingsUpdatedPromise = waitForState(
      host,
      (s) => s.settings.startingChips === 2500 && s.settings.bigBlind === 50
    );
    host.emit('lobby:update_settings', {
      startingChips: 2500,
      smallBlind: 25,
      bigBlind: 50,
    });
    const settingsState = await settingsUpdatedPromise;
    expect(settingsState.seats[0]?.chips).toBe(2500);

    const kickedErrPromise = waitForEvent(
      kickTarget,
      'room:error',
      (e) => e.code === 'KICKED'
    );
    host.emit('lobby:kick_seat', { seatIndex: 2 });
    await kickedErrPromise;

    const botRemovedPromise = waitForState(host, (s) => s.seats[3] === null);
    host.emit('lobby:remove_bot', { seatIndex: 3 });
    await botRemovedPromise;

    // Non-host must be ready before host can start
    const notReadyErrPromise = waitForEvent(
      host,
      'room:error',
      (e) => e.code === 'PLAYERS_NOT_READY'
    );
    host.emit('lobby:start_game');
    await notReadyErrPromise;

    const guestReadyPromise = waitForState(host, (s) => s.seats[1]?.isReady === true);
    guest.emit('lobby:toggle_ready');
    await guestReadyPromise;

    const playingPromise = waitForState(host, (s) => s.status === 'PLAYING');
    host.emit('lobby:start_game');
    const playingState = await playingPromise;
    expect(playingState.gameState?.handInProgress).toBe(true);
  });

  it('enforces zero hidden hole-card leaks per socket until showdown', async () => {
    const { url } = await bootServer({ betweenHandsDelayMs: 5000 });
    const sockA = await connectClient(url);
    const sockB = await connectClient(url);
    const spectator = await connectClient(url);

    const createAck = await emitWithAck((cb) =>
      sockA.emit(
        'room:create',
        {
          playerName: 'Alice',
          avatar: '🦊',
          settings: { startingChips: 1000, smallBlind: 10, bigBlind: 20, turnTimerSeconds: 30 },
        },
        cb
      )
    );
    const roomCode = createAck.roomCode!;
    const playerAId = createAck.playerId!;

    const joinBAck = await emitWithAck((cb) =>
      sockB.emit('room:join', { roomCode, playerName: 'Bob', avatar: '🦁' }, cb)
    );
    const playerBId = joinBAck.playerId!;

    await emitWithAck((cb) =>
      spectator.emit(
        'room:join',
        { roomCode, playerName: 'Watcher', avatar: '🦉', asSpectator: true },
        cb
      )
    );

    const bReadyPromise = waitForState(sockA, (s) => s.seats[1]?.isReady === true);
    sockB.emit('lobby:toggle_ready');
    await bReadyPromise;

    const stateAPromise = waitForState(sockA, (s) => s.status === 'PLAYING');
    const stateBPromise = waitForState(sockB, (s) => s.status === 'PLAYING');
    const stateSpecPromise = waitForState(spectator, (s) => s.status === 'PLAYING');

    sockA.emit('lobby:start_game');
    const [stateA, stateB, stateSpec] = await Promise.all([
      stateAPromise,
      stateBPromise,
      stateSpecPromise,
    ]);

    const gsA = stateA.gameState!;
    const gsB = stateB.gameState!;
    const gsSpec = stateSpec.gameState!;

    // Strictly no server-only fields leaked
    expect('deck' in gsA).toBe(false);
    expect('deckCursor' in gsA).toBe(false);
    expect('actedSinceLastFullRaise' in gsA).toBe(false);

    // Socket A sees ONLY A's hole cards
    const aSeatOnA = gsA.seats.find((s) => s.playerId === playerAId)!;
    const bSeatOnA = gsA.seats.find((s) => s.playerId === playerBId)!;
    expect(aSeatOnA.holeCards).toHaveLength(2);
    expect(bSeatOnA.hasHoleCards).toBe(true);
    expect(bSeatOnA.holeCards).toBeNull();

    // Socket B sees ONLY B's hole cards
    const aSeatOnB = gsB.seats.find((s) => s.playerId === playerAId)!;
    const bSeatOnB = gsB.seats.find((s) => s.playerId === playerBId)!;
    expect(bSeatOnB.holeCards).toHaveLength(2);
    expect(aSeatOnB.hasHoleCards).toBe(true);
    expect(aSeatOnB.holeCards).toBeNull();

    // Spectator sees NO hole cards and NO validActionsForViewer
    expect(gsSpec.validActionsForViewer).toBeNull();
    for (const s of gsSpec.seats) {
      expect(s.holeCards).toBeNull();
      expect(s.hasHoleCards).toBe(true);
    }

    // Play out to showdown by calling/checking
    let currentA = stateA;
    let currentB = stateB;

    const actAsActive = async () => {
      if (currentA.gameState?.validActionsForViewer) {
        const va = currentA.gameState.validActionsForViewer;
        sockA.emit('game:action', { type: va.canCheck ? 'CHECK' : 'CALL' });
      } else if (currentB.gameState?.validActionsForViewer) {
        const va = currentB.gameState.validActionsForViewer;
        sockB.emit('game:action', { type: va.canCheck ? 'CHECK' : 'CALL' });
      }
    };

    const showdownPromiseA = waitForState(
      sockA,
      (s) => s.gameState?.street === 'SHOWDOWN'
    );
    const showdownPromiseB = waitForState(
      sockB,
      (s) => s.gameState?.street === 'SHOWDOWN'
    );

    const onUpdateA = (s: RoomState) => {
      currentA = s;
      if (s.status === 'PLAYING' && s.gameState?.validActionsForViewer) {
        const va = s.gameState.validActionsForViewer;
        sockA.emit('game:action', { type: va.canCheck ? 'CHECK' : 'CALL' });
      }
    };
    const onUpdateB = (s: RoomState) => {
      currentB = s;
      if (s.status === 'PLAYING' && s.gameState?.validActionsForViewer) {
        const va = s.gameState.validActionsForViewer;
        sockB.emit('game:action', { type: va.canCheck ? 'CHECK' : 'CALL' });
      }
    };

    sockA.on('room:state', onUpdateA);
    sockB.on('room:state', onUpdateB);
    await actAsActive();

    const [sdA, sdB] = await Promise.all([showdownPromiseA, showdownPromiseB]);
    sockA.off('room:state', onUpdateA);
    sockB.off('room:state', onUpdateB);

    expect(sdA.gameState?.showdownResult?.wonWithoutShowdown).toBe(false);
    expect(Object.keys(sdA.gameState?.showdownResult?.revealedHands ?? {})).toHaveLength(2);
    expect(sdB.gameState?.seats.every((s) => s.holeCards !== null)).toBe(true);
  });

  it('runs solo mode with real bots, executes bot turns, emits countdown, and rotates dealer', async () => {
    const { url } = await bootServer({ zeroBotDelay: true, betweenHandsDelayMs: 120 });
    const host = await connectClient(url);

    const createAck = await emitWithAck((cb) =>
      host.emit(
        'room:create',
        {
          playerName: 'SoloHero',
          avatar: '👑',
          settings: { startingChips: 1000, smallBlind: 10, bigBlind: 20 },
        },
        cb
      )
    );
    expect(createAck.ok).toBe(true);

    const botsAddedPromise = waitForState(
      host,
      (s) => s.seats.filter((x) => x?.isBot).length === 2
    );
    host.emit('lobby:add_bot', { difficulty: 'easy' });
    host.emit('lobby:add_bot', { difficulty: 'cracked' });
    await botsAddedPromise;

    const hand1Dealer = 0;
    const countdownPromise = waitForEvent(host, 'game:countdown');
    const hand2Promise = waitForState(
      host,
      (s) => s.status === 'PLAYING' && s.gameState?.handNumber === 2,
      8000
    );

    // Fold whenever it becomes SoloHero's turn in Hand 1 so bots finish Hand 1 cleanly
    const onState = (s: RoomState) => {
      if (
        s.status === 'PLAYING' &&
        s.gameState?.handNumber === 1 &&
        s.gameState.validActionsForViewer
      ) {
        const va = s.gameState.validActionsForViewer;
        host.emit('game:action', { type: va.canFold ? 'FOLD' : 'CHECK' });
      }
    };
    host.on('room:state', onState);

    host.emit('lobby:start_game');

    const countdown = await countdownPromise;
    expect(countdown.nextHandNumber).toBe(2);

    const hand2State = await hand2Promise;
    host.off('room:state', onState);

    expect(hand2State.gameState?.handNumber).toBe(2);
    expect(hand2State.gameState?.dealerSeatIndex).not.toBe(hand1Dealer);
  });

  it('restores seat, connection status, and hole cards on room:reconnect after disconnect', async () => {
    const { url } = await bootServer({ betweenHandsDelayMs: 5000 });
    const sockA = await connectClient(url);
    const sockB = await connectClient(url);

    const ackA = await emitWithAck((cb) =>
      sockA.emit('room:create', { playerName: 'Alice', avatar: '🦊' }, cb)
    );
    const roomCode = ackA.roomCode!;

    const ackB = await emitWithAck((cb) =>
      sockB.emit('room:join', { roomCode, playerName: 'Bob', avatar: '🦁' }, cb)
    );
    const playerBId = ackB.playerId!;

    const readyPromise = waitForState(sockA, (s) => s.seats[1]?.isReady === true);
    sockB.emit('lobby:toggle_ready');
    await readyPromise;

    const playingBPromise = waitForState(sockB, (s) => s.status === 'PLAYING');
    sockA.emit('lobby:start_game');
    const initialPlayingB = await playingBPromise;
    const originalHoleCardsB = initialPlayingB.gameState!.seats.find(
      (s) => s.playerId === playerBId
    )!.holeCards;
    expect(originalHoleCardsB).toHaveLength(2);

    // Disconnect B
    const disconnectedOnAPromise = waitForState(
      sockA,
      (s) => s.seats[1]?.isConnected === false
    );
    sockB.disconnect();
    await disconnectedOnAPromise;

    // Reconnect B on a fresh socket
    const sockB2 = await connectClient(url);
    const reconnectedStatePromise = waitForState(
      sockB2,
      (s) => s.status === 'PLAYING' && s.seats[1]?.isConnected === true
    );
    const reconnectAck = await emitWithAck((cb) =>
      sockB2.emit('room:reconnect', { roomCode, playerId: playerBId }, cb)
    );
    expect(reconnectAck.ok).toBe(true);

    const restoredB = await reconnectedStatePromise;
    const restoredSeatB = restoredB.gameState!.seats.find(
      (s) => s.playerId === playerBId
    )!;
    expect(restoredSeatB.isConnected).toBe(true);
    expect(restoredSeatB.holeCards).toEqual(originalHoleCardsB);
  });

  it('auto-checks or auto-folds on turn timer timeout', async () => {
    const { url } = await bootServer({ betweenHandsDelayMs: 5000 });
    const sockA = await connectClient(url);
    const sockB = await connectClient(url);

    const ackA = await emitWithAck((cb) =>
      sockA.emit(
        'room:create',
        {
          playerName: 'TimerA',
          avatar: '🦊',
          settings: { turnTimerSeconds: 0.25, smallBlind: 10, bigBlind: 20 },
        },
        cb
      )
    );
    const roomCode = ackA.roomCode!;
    await emitWithAck((cb) =>
      sockB.emit('room:join', { roomCode, playerName: 'TimerB', avatar: '🦁' }, cb)
    );

    const readyPromise = waitForState(sockA, (s) => s.seats[1]?.isReady === true);
    sockB.emit('lobby:toggle_ready');
    await readyPromise;

    const showdownByTimeoutPromise = waitForState(
      sockA,
      (s) => s.status === 'BETWEEN_HANDS' && s.gameState?.street === 'SHOWDOWN',
      4000
    );

    sockA.emit('lobby:start_game');
    const ended = await showdownByTimeoutPromise;
    expect(ended.gameState?.showdownResult?.wonWithoutShowdown).toBe(true);
    expect(ended.gameState?.actionLog.some((e) => e.action === 'FOLD')).toBe(true);
  });

  it('handles busted player rebuy (enabled & disabled) and game:return_to_lobby', async () => {
    const { url } = await bootServer({ betweenHandsDelayMs: 50 });
    const sockA = await connectClient(url);
    const sockB = await connectClient(url);

    const ackA = await emitWithAck((cb) =>
      sockA.emit(
        'room:create',
        {
          playerName: 'HighRoller',
          avatar: '💎',
          settings: {
            startingChips: 100,
            smallBlind: 50,
            bigBlind: 100,
            allowRebuy: true,
            turnTimerSeconds: 30,
          },
        },
        cb
      )
    );
    const roomCode = ackA.roomCode!;
    await emitWithAck((cb) =>
      sockB.emit('room:join', { roomCode, playerName: 'Challenger', avatar: '🔥' }, cb)
    );

    const readyPromise = waitForState(sockA, (s) => s.seats[1]?.isReady === true);
    sockB.emit('lobby:toggle_ready');
    await readyPromise;

    // With startingChips=100, SB=50, BB=100: when SB calls or goes ALL_IN,
    // either someone busts immediately (chips=0) or on rare tie the next hand runs in 50ms.
    const autoAct = (sock: ClientSocket) => (s: RoomState) => {
      if (s.status === 'PLAYING' && s.gameState?.validActionsForViewer) {
        const va = s.gameState.validActionsForViewer;
        if (va.canAllIn) {
          sock.emit('game:action', { type: 'ALL_IN' });
        } else if (va.canCall) {
          sock.emit('game:action', { type: 'CALL' });
        } else if (va.canCheck) {
          sock.emit('game:action', { type: 'CHECK' });
        }
      }
    };

    const handlerA = autoAct(sockA);
    const handlerB = autoAct(sockB);
    sockA.on('room:state', handlerA);
    sockB.on('room:state', handlerB);

    const bustedPromise = waitForState(
      sockA,
      (s) =>
        s.status === 'BETWEEN_HANDS' &&
        (s.seats[0]?.chips === 0 || s.seats[1]?.chips === 0),
      8000
    );

    sockA.emit('lobby:start_game');
    const bustedState = await bustedPromise;
    sockA.off('room:state', handlerA);
    sockB.off('room:state', handlerB);

    const bustedSeatIndex = bustedState.seats[0]?.chips === 0 ? 0 : 1;
    const bustedSock = bustedSeatIndex === 0 ? sockA : sockB;
    const bustedGameSeat = bustedState.gameState?.seats.find(
      (s) => s.seatIndex === bustedSeatIndex
    );
    expect(bustedGameSeat?.status).toBe('BUSTED');

    const rebuyRestoredPromise = waitForState(
      sockA,
      (s) =>
        s.status === 'BETWEEN_HANDS' &&
        s.seats[bustedSeatIndex]?.chips === 100 &&
        s.gameState?.seats.find((gs) => gs.seatIndex === bustedSeatIndex)?.status === 'ACTIVE',
      5000
    );
    const nextHandAfterRebuyPromise = waitForState(
      sockA,
      (s) =>
        s.status === 'PLAYING' &&
        (s.gameState?.handNumber ?? 0) > (bustedState.gameState?.handNumber ?? 0) &&
        Boolean(s.gameState?.seats.some((gs) => gs.seatIndex === bustedSeatIndex)),
      5000
    );
    bustedSock.emit('game:rebuy');
    await rebuyRestoredPromise;
    await nextHandAfterRebuyPromise;

    // Host returns to lobby
    const lobbyReturnPromise = waitForState(
      sockA,
      (s) => s.status === 'LOBBY' && s.gameState === null
    );
    sockA.emit('game:return_to_lobby');
    const returned = await lobbyReturnPromise;
    expect(returned.seats[0]?.chips).toBe(100);
    expect(returned.seats[1]?.chips).toBe(100);

    // Disable rebuy, play until bust, and confirm REBUY_DISABLED error + spectator flag
    const settingsUpdated = waitForState(
      sockA,
      (s) => s.settings.allowRebuy === false
    );
    sockA.emit('lobby:update_settings', { allowRebuy: false });
    await settingsUpdated;

    const readyAgain = waitForState(sockA, (s) => s.seats[1]?.isReady === true);
    sockB.emit('lobby:toggle_ready');
    await readyAgain;

    sockA.on('room:state', handlerA);
    sockB.on('room:state', handlerB);
    const bustedNoRebuyPromise = waitForState(
      sockA,
      (s) =>
        s.status === 'BETWEEN_HANDS' &&
        (s.seats[0]?.chips === 0 || s.seats[1]?.chips === 0),
      8000
    );
    sockA.emit('lobby:start_game');
    const bustedNoRebuy = await bustedNoRebuyPromise;
    sockA.off('room:state', handlerA);
    sockB.off('room:state', handlerB);

    const bustedIdx2 = bustedNoRebuy.seats[0]?.chips === 0 ? 0 : 1;
    const bustedSock2 = bustedIdx2 === 0 ? sockA : sockB;
    expect(bustedNoRebuy.seats[bustedIdx2]?.isSpectator).toBe(true);

    const rebuyErrPromise = waitForEvent(
      bustedSock2,
      'room:error',
      (e) => e.code === 'REBUY_DISABLED'
    );
    bustedSock2.emit('game:rebuy');
    await rebuyErrPromise;
  });

  it('doubles blinds on blindEscalationMinutes and transfers host on room:leave', async () => {
    const { url } = await bootServer({ betweenHandsDelayMs: 80 });
    const sockA = await connectClient(url);
    const sockB = await connectClient(url);

    const ackA = await emitWithAck((cb) =>
      sockA.emit(
        'room:create',
        {
          playerName: 'HostA',
          avatar: '🦊',
          settings: {
            startingChips: 1000,
            smallBlind: 10,
            bigBlind: 20,
            blindEscalationMinutes: 0.002, // ~120ms
            turnTimerSeconds: 30,
          },
        },
        cb
      )
    );
    const roomCode = ackA.roomCode!;
    const ackB = await emitWithAck((cb) =>
      sockB.emit('room:join', { roomCode, playerName: 'GuestB', avatar: '🦁' }, cb)
    );
    const playerBId = ackB.playerId!;

    // Test host transfer on room:leave in LOBBY
    const hostTransferred = waitForState(
      sockB,
      (s) => s.hostPlayerId === playerBId && s.seats[0] === null && s.seats[1]?.isHost === true
    );
    sockA.emit('room:leave');
    await hostTransferred;

    // GuestB (now host) adds a bot and starts with blind escalation enabled
    const botAdded = waitForState(sockB, (s) => s.seats.filter(Boolean).length === 2);
    sockB.emit('lobby:add_bot', { difficulty: 'easy' });
    await botAdded;

    const escalatedHandPromise = waitForState(
      sockB,
      (s) =>
        s.status === 'PLAYING' &&
        s.blindLevel >= 2 &&
        (s.gameState?.smallBlind ?? 0) >= 20 &&
        (s.gameState?.bigBlind ?? 0) >= 40,
      6000
    );

    const autoFold = (s: RoomState) => {
      if (s.status === 'PLAYING' && s.gameState?.validActionsForViewer) {
        const va = s.gameState.validActionsForViewer;
        sockB.emit('game:action', { type: va.canFold ? 'FOLD' : 'CHECK' });
      }
    };
    sockB.on('room:state', autoFold);
    sockB.emit('lobby:start_game');

    const escalated = await escalatedHandPromise;
    sockB.off('room:state', autoFold);
    expect(escalated.blindLevel).toBeGreaterThanOrEqual(2);
    expect(escalated.gameState?.smallBlind).toBeGreaterThanOrEqual(20);
    expect(escalated.gameState?.bigBlind).toBeGreaterThanOrEqual(40);
  });
});
