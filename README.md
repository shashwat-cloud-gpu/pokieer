# PokieeR ♠

[![CI](https://github.com/shashwat-cloud-gpu/pokieer/actions/workflows/ci.yml/badge.svg)](https://github.com/shashwat-cloud-gpu/pokieer/actions/workflows/ci.yml)
![Node.js](https://img.shields.io/badge/Node.js-22%2B-339933?logo=nodedotjs&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5.7-3178C6?logo=typescript&logoColor=white)
![Three.js](https://img.shields.io/badge/Three.js-React%20Three%20Fiber-000000?logo=threedotjs&logoColor=white)
![Socket.IO](https://img.shields.io/badge/Realtime-Socket.IO%204.8-010101?logo=socketdotio&logoColor=white)

**PokieeR** is a real-time multiplayer **No-Limit Texas Hold'em** web application featuring a seated **first-person 3D casino experience** built with Three.js and React Three Fiber, an authoritative Node.js/Socket.IO game server with strict hidden-card isolation, and multi-tier poker AI bots for solo practice or mixed human/bot rooms.

**Play Live:** https://pokieer-production.up.railway.app

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/shashwat-cloud-gpu/pokieer)

---

## Showcase

### 9-Handed Full-Ring Stadium Table & Hero Action Dock
![PokieeR Full-Ring 9-Player 3D Table](docs/screenshots/full-ring-action.png)

### 6-Max Compact Table & Sculpted Pre-Action Dock
![PokieeR 6-Max Compact 3D Table](docs/screenshots/six-max-table.png)

### Tactile Foreground Card Peek & Chip Grounding
![PokieeR First-Person Foreground Card Peek](docs/screenshots/hero-card-peek.png)

---

## Key Features

### Procedural First-Person 3D Casino Engine
- **Zero External Asset Dependencies:** Every felt diamond weave, mahogany racetrack grain, stitched dark leather armrest, high-DPI 2/4-color playing card face, clay chip denomination texture, contact shadow, and Web Audio sound effect (card flick, chip stack clack, check tap, fold, win chime) is generated procedurally in-browser via HTML5 `<canvas>` (`THREE.CanvasTexture`) and the Web Audio API (`client/src/utils/soundEngine.ts`).
- **Adaptive Table Geometry (2–6 vs. 7–9 Players):** Automatically switches between **Compact Stadium (`2–6` seats)** and **Full-Ring Stadium (`7–9` seats)** presets (`TABLE_PRESETS`), locking the local player to dead-center `6 o'clock` while placing opponents at equal perimeter arc-length intervals with anti-overlap 2D floating nameplates.
- **Physical Card & Chip Grounding:** Extruded thin rounded cards enforce deterministic overlap layering (`0.006` / `0.0188` rest height) with hover peek tilt (`~32°`) and strict floor clearance (`minY >= FELT_TOP_Y + 0.002`). Chip stacks and flying chip arcs ground cleanly above `FELT_TOP_Y` with procedural ambient-occlusion shadow discs.
- **Decoupled Visual Director:** `TableVisualDirector` diffs incoming `PublicGameState` snapshots to animate deals, street bets, pot sweeps, showdown reveals, and payouts smoothly on the client without ever mutating or pausing authoritative server state.
- **Customizable Table Controls:** Instant toggles for **First-Person POV / Elevated 3D / Classic 2D** view, felt theme (`Crimson Gold`, `Emerald Classic`, `Obsidian Felt`), **2-color / 4-color deck**, audio mute, **Beginner Assist** (live made hand, draw detection, and pot odds), **10-Tier Hand Rankings** drawer, and live **Action History**.

### Sculpted Floating Casino HUD
- **Hero Turn Dock (`ActionBar`):** Dark translucent glass dock with top-edge turn-timer bar, primary CTAs (`Fold`, `Check` / `Call`, `Bet` / `Raise to`), quick sizing presets (`Min`, `½ Pot`, `Pot`, `All-In`), custom bronze/gold slider, numeric input, and keyboard shortcuts (`F` Fold, `C` Check/Call, `R` Bet/Raise, `↑`/`↓` adjust sizing).
- **Waiting Dock (`waiting-dock`):** Compact pill displaying an animated turn indicator, Hero's card and made-hand readout, live stack balance, and auto-cancelling pre-action toggles (`Check/Fold`, `Check`, `Call Any`) that disarm automatically if the street bet increases.

### Authoritative Server, Security & Poker Bot AI
- **Complete No-Limit Hold'em Rules Engine (`server/src/engine/`):** Accurate heads-up and multi-way button/blind progression, main & side pot calculation on capped all-in contributions, dead-chip distribution, split pots, and automatic all-in street runouts.
- **Hidden-Card Isolation (`server/src/rooms/`):** Per-socket state sanitization ensures opponent hole cards (`holeCards: null`) and server deck state are never sent over WebSocket frames until a genuine showdown occurs.
- **Multi-Player & Reconnect Resilience:** Private 6-character room codes with one-click shareable invite links (`/?room=CODE`), turn-timer auto-check/auto-fold protection, configurable blind escalation timers, optional rebuys, and automatic session recovery on refresh/reconnect.
- **4-Tier AI Opponents (`server/src/ai/`):** `Easy`, `Mid`, `High`, and `Cracked` bots driven by positional preflop ranges (`preflopRanges.ts`), Monte Carlo equity calculation (`equity.ts`), wet/dry board & draw analysis (`board.ts`), and opponent tendency tracking (`stats.ts`).

---

## Architecture & Workspace Layout

```text
PokieeR/
├── shared/                      # Shared TypeScript types, poker constants & 7-card hand evaluator
│   └── src/
│       ├── constants/           # Standard hand rankings & bot difficulty profiles
│       ├── evaluator/           # 5/7-card hand evaluation & winner comparison
│       └── types/               # GameState, PublicGameState & Socket.IO event contracts
├── server/                      # Authoritative Node.js + Express + Socket.IO server
│   ├── src/
│   │   ├── engine/              # Deck, positions, side-pot calculator & state machine
│   │   ├── rooms/               # RoomManager, turn timers, reconnect & per-socket masking
│   │   └── ai/                  # Positional preflop ranges, equity estimator & 4 bot tiers
│   └── tests/                   # Vitest unit, integration & 300-hand AI simulation suites
├── client/                      # React 18 + Vite + Tailwind CSS + Three.js / R3F client
│   └── src/
│       ├── components/
│       │   ├── table3d/         # Procedural 3D table, cards, grounded chips, camera rig & HUD pills
│       │   ├── ActionBar.tsx    # Floating turn dock with timer, slider & keyboard shortcuts
│       │   └── PokerTableScreen.tsx
│       ├── hooks/               # Socket.IO session & reconnect hook
│       └── utils/               # Procedural Web Audio synthesizer & card formatting helpers
├── e2e/                         # Headless Playwright verification scripts (WebGL + multiplayer)
├── Dockerfile                   # Multi-stage production container (serves client + API + WebSockets)
└── render.yaml                  # Render Blueprint for one-click cloud hosting
```

---

## Local Development & Quick Start

### Prerequisites
- **Node.js `22+`** and **npm**

### Install & Run in Development Mode
```bash
git clone https://github.com/shashwat-cloud-gpu/pokieer.git
cd pokieer
npm ci

# Build shared types/evaluator workspace first
npm run build --workspace=shared

# Terminal 1: Start authoritative Express + Socket.IO server (http://localhost:3001)
npm run dev --workspace=server

# Terminal 2: Start Vite React 3D frontend (http://localhost:5173)
npm run dev --workspace=client
```

### Run Full Production Server Locally
In production mode (`npm start`), the Node server hosts **both** the compiled React 3D client (`client/dist`) and Socket.IO/Express API from a single origin on port `3001`:

```bash
npm run build
npm start
# Open http://localhost:3001 in your browser
```

---

## Deploying Live (Invite Players From Any Network)

Because `npm start` serves both the frontend SPA (`client/dist`) and WebSocket backend from a single HTTP port (with automatic same-origin Socket.IO detection and a `/health` probe), deploying PokieeR to any cloud host gives you a single public `https://` URL you can share with friends on any network.

### Option 1: One-Click Deploy on Render (Free Tier Included via `render.yaml`)
1. Push your latest code to GitHub (already wired to `render.yaml`).
2. Open **[Render Blueprints](https://dashboard.render.com/blueprints)** (or click the **Deploy to Render** button at the top of this README).
3. Select the **`pokieer`** repository and click **Apply**.
4. Render automatically runs `npm ci && npm run build`, starts `npm start`, exposes HTTPS + WebSockets (`wss://`), and monitors `/health`.
5. Once live, open your `https://<your-service>.onrender.com` URL, click **Create Private Room**, and share the **Copy Invite Link** (`https://<your-service>.onrender.com/?room=CODE`) with players anywhere.

### Option 2: Railway / Docker Deployment
Deploy directly from the GitHub repository on **[Railway](https://railway.app/)** or run the included multi-stage [`Dockerfile`](Dockerfile) on Fly.io, Cloud Run, or any VPS:

```bash
docker build -t pokieer .
docker run -d -p 3001:3001 --name pokieer pokieer
```

### Environment Variables

| Variable | Default | Description |
| :--- | :--- | :--- |
| `PORT` | `3001` | HTTP & Socket.IO listening port (set automatically by Render/Railway/Docker). |
| `SERVE_CLIENT` | `true` | Set to `false` only if hosting `client/dist` separately. |
| `CORS_ORIGIN` | `*` (mirrored) | Comma-separated allowed origins when frontend and server live on separate domains. |
| `VITE_SERVER_URL` | `window.location.origin` | Build-time override for `client` if connecting to an external API origin. |

---

## Testing & Verification

```bash
# Typecheck all three workspaces (shared, server, client)
npm run typecheck

# Run full Vitest suite (hand evaluator, engine side pots, rooms/Socket.IO leaks, 300-hand bot sim)
npm test

# Production build across all workspaces
npm run build

# End-to-end headless WebGL browser checks (requires built server + client)
node e2e/verify-two-player.mjs
node e2e/verify-table-overhaul.mjs
```
