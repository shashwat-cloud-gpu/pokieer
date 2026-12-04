import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import express, { type Express } from 'express';
import cors from 'cors';
import { Server as SocketIOServer } from 'socket.io';
import type { ClientToServerEvents, ServerToClientEvents } from '@pokieer/shared';
import { RoomManager, type CreatePokerServerOptions } from './rooms/index.js';

export interface PokerServerOptions extends CreatePokerServerOptions {
  /** Serve built React assets from `client/dist` when present. */
  serveClient?: boolean;
}

export interface PokerServerInstance {
  app: Express;
  httpServer: http.Server;
  io: SocketIOServer<ClientToServerEvents, ServerToClientEvents>;
  roomManager: RoomManager;
  listen: (port?: number) => Promise<number>;
  close: () => Promise<void>;
}

function resolveCorsOrigin(optionOrigin: CreatePokerServerOptions['corsOrigin']): string | boolean | string[] {
  if (optionOrigin !== undefined) return optionOrigin;
  const envOrigin = process.env.CORS_ORIGIN?.trim();
  if (!envOrigin) return true;
  if (envOrigin.includes(',')) {
    return envOrigin.split(',').map((s) => s.trim()).filter(Boolean);
  }
  return envOrigin;
}

export function createPokerServer(
  options: PokerServerOptions = {}
): PokerServerInstance {
  const app = express();
  const corsOrigin = resolveCorsOrigin(options.corsOrigin);

  app.use(
    cors({
      origin: corsOrigin,
      credentials: true,
    })
  );
  app.use(express.json());

  app.get('/health', (_req, res) => {
    res.json({
      ok: true,
      status: 'healthy',
      timestamp: Date.now(),
    });
  });

  const httpServer = http.createServer(app);
  const io = new SocketIOServer<ClientToServerEvents, ServerToClientEvents>(httpServer, {
    cors: {
      origin: corsOrigin,
      credentials: true,
    },
  });

  const roomManager = new RoomManager(io, options);
  io.on('connection', (socket) => {
    roomManager.attachSocket(socket);
  });

  if (options.serveClient) {
    const currentDir = path.dirname(fileURLToPath(import.meta.url));
    const clientDistDir = path.resolve(currentDir, '../../client/dist');
    const indexHtmlPath = path.join(clientDistDir, 'index.html');
    if (fs.existsSync(indexHtmlPath)) {
      app.use(express.static(clientDistDir));
      app.get('*', (req, res, next) => {
        if (req.path.startsWith('/socket.io') || req.path === '/health') {
          next();
          return;
        }
        res.sendFile(indexHtmlPath);
      });
    }
  }

  const listen = (port = options.port ?? Number(process.env.PORT ?? 3001)): Promise<number> =>
    new Promise((resolve, reject) => {
      const onError = (err: Error) => {
        httpServer.off('error', onError);
        reject(err);
      };
      httpServer.once('error', onError);
      httpServer.listen(port, () => {
        httpServer.off('error', onError);
        const address = httpServer.address();
        if (address && typeof address !== 'string') {
          resolve(address.port);
        } else {
          resolve(port);
        }
      });
    });

  const close = async (): Promise<void> => {
    roomManager.destroyAllRooms();
    await new Promise<void>((resolve) => {
      io.close(() => resolve());
    });
    if (httpServer.listening) {
      await new Promise<void>((resolve, reject) => {
        httpServer.close((err) => {
          if (err) reject(err);
          else resolve();
        });
      });
    }
  };

  return {
    app,
    httpServer,
    io,
    roomManager,
    listen,
    close,
  };
}

const isEntrypoint =
  typeof process.argv[1] === 'string' &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isEntrypoint) {
  const port = Number(process.env.PORT ?? 3001);
  const serveClient = process.env.SERVE_CLIENT !== 'false';
  const server = createPokerServer({ port, serveClient });
  server
    .listen(port)
    .then((boundPort) => {
      console.log(`PokieeR server listening on http://localhost:${boundPort}`);
    })
    .catch((err) => {
      console.error('Failed to start PokieeR server:', err);
      process.exit(1);
    });
}
