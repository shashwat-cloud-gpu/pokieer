import { Component, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Canvas } from '@react-three/fiber';
import * as THREE from 'three';
import type { Card, PublicGameState } from '@pokieer/shared';
import { CameraRig3D, type ProjectedSeatScreenPos } from './CameraRig3D';
import { CardSystem3D } from './CardSystem3D';
import { ChipSystem3D } from './ChipSystem3D';
import { PokerTableMesh } from './PokerTableMesh';
import {
  getSlotForVisualSeat,
  getTablePreset,
  orderSeatsForViewer,
  type CameraMode,
  type FeltTheme,
} from './tableLayout';
import type { TableVisualDirector } from './TableVisualDirector';

interface WebGLErrorBoundaryProps {
  children: ReactNode;
  onFallbackTo2D: () => void;
}

interface WebGLErrorBoundaryState {
  hasError: boolean;
}

class WebGLErrorBoundary extends Component<
  WebGLErrorBoundaryProps,
  WebGLErrorBoundaryState
> {
  public state: WebGLErrorBoundaryState = { hasError: false };

  public static getDerivedStateFromError(): WebGLErrorBoundaryState {
    return { hasError: true };
  }

  public render() {
    if (this.state.hasError) {
      return (
        <div className="flex h-full w-full flex-col items-center justify-center gap-3 bg-[#09070b] text-stone-300 p-6 text-center">
          <p className="text-sm font-medium">
            3D WebGL view is unavailable on this browser.
          </p>
          <button
            type="button"
            onClick={this.props.onFallbackTo2D}
            className="rounded-lg border border-[#d4a853]/50 bg-[#d4a853]/15 px-4 py-2 text-xs font-semibold text-[#e5be6d] hover:bg-[#d4a853]/25 cursor-pointer"
          >
            Switch to 2D Table View
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

function canUseWebGL(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const canvas = document.createElement('canvas');
    return Boolean(
      window.WebGLRenderingContext &&
        (canvas.getContext('webgl2') || canvas.getContext('webgl'))
    );
  } catch {
    return false;
  }
}

interface PokerScene3DProps {
  game: PublicGameState;
  viewerPlayerId: string | null;
  cameraMode: CameraMode;
  feltTheme: FeltTheme;
  fourColorDeck: boolean;
  highlightedCards: Card[];
  isHeroTurn: boolean;
  director: TableVisualDirector;
  onProjectedSeats: (positions: ProjectedSeatScreenPos[]) => void;
  onFallbackTo2D: () => void;
}

export function PokerScene3D({
  game,
  viewerPlayerId,
  cameraMode,
  feltTheme,
  fourColorDeck,
  highlightedCards,
  isHeroTurn,
  director,
  onProjectedSeats,
  onFallbackTo2D,
}: PokerScene3DProps) {
  const [contextLost, setContextLost] = useState(false);
  const webglSupported = useMemo(() => canUseWebGL(), []);

  const orderedSeats = useMemo(
    () => orderSeatsForViewer(game.seats, viewerPlayerId),
    [game.seats, viewerPlayerId]
  );

  const tablePreset = useMemo(
    () => getTablePreset(orderedSeats.length),
    [orderedSeats.length]
  );

  const seatKeys = useMemo(
    () =>
      orderedSeats.map((seat, visualIdx) => ({
        seatIndex: seat.seatIndex,
        visualIdx,
        isViewer: seat.playerId === viewerPlayerId,
      })),
    [orderedSeats, viewerPlayerId]
  );

  const dealerTargetPos = useMemo<[number, number, number]>(() => {
    const dealerVisualIdx = orderedSeats.findIndex(
      (s) => s.seatIndex === game.dealerSeatIndex
    );
    const slot = getSlotForVisualSeat(
      Math.max(0, dealerVisualIdx),
      orderedSeats.length
    );
    return slot.dealerPos;
  }, [orderedSeats, game.dealerSeatIndex]);

  useEffect(() => {
    if (!webglSupported) {
      onFallbackTo2D();
    }
  }, [webglSupported, onFallbackTo2D]);

  if (!webglSupported || contextLost) {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center gap-3 bg-[#09070b] text-stone-300 p-6 text-center">
        <p className="text-sm font-medium">
          {contextLost
            ? '3D graphics context was interrupted.'
            : 'WebGL is not supported on this device.'}
        </p>
        <button
          type="button"
          onClick={onFallbackTo2D}
          className="rounded-lg border border-[#d4a853]/50 bg-[#d4a853]/15 px-4 py-2 text-xs font-semibold text-[#e5be6d] hover:bg-[#d4a853]/25 cursor-pointer"
        >
          Switch to 2D Table View
        </button>
      </div>
    );
  }

  return (
    <WebGLErrorBoundary onFallbackTo2D={onFallbackTo2D}>
      <div className="relative h-full w-full select-none">
        <Canvas
          shadows
          dpr={[1, 1.5]}
          camera={{
            position: tablePreset.cameras[cameraMode].position,
            fov: tablePreset.cameras[cameraMode].fov,
            near: 0.1,
            far: 60,
          }}
          gl={{
            antialias: true,
            powerPreference: 'high-performance',
            toneMapping: THREE.ACESFilmicToneMapping,
            toneMappingExposure: 1.04,
          }}
          onCreated={({ gl }) => {
            const dom = gl.domElement;
            const handleLost = (e: Event) => {
              e.preventDefault();
              setContextLost(true);
            };
            dom.addEventListener('webglcontextlost', handleLost, false);
          }}
        >
          <color attach="background" args={['#0d0a0f']} />
          <fog attach="fog" args={['#0d0a0f', 11.5, 25]} />

          {/* Moody Dimly-Lit Luxury Casino Lounge Lighting */}
          <ambientLight intensity={0.42} color="#e0d6cc" />
          <hemisphereLight args={['#f0dec6', '#100c12', 0.56]} />

          {/* Warm Overhead Casino Pendant Spotlight on Table Felt */}
          <spotLight
            position={[0, 6.2, -0.1]}
            angle={0.86}
            penumbra={0.7}
            intensity={52}
            distance={19}
            decay={1.4}
            color="#ffedd2"
            castShadow
            shadow-mapSize-width={1024}
            shadow-mapSize-height={1024}
            shadow-bias={-0.0004}
            shadow-normalBias={0.015}
          />

          {/* Soft Key Fill for Card Crispness */}
          <directionalLight
            position={[2.2, 4.8, 3.8]}
            intensity={0.55}
            color="#f5e6cf"
          />

          {/* Warm Back Rim Light Separating Leather Rail & Mahogany from Lounge */}
          <pointLight
            position={[0, 3.4, -4.2]}
            intensity={16}
            distance={14}
            decay={1.4}
            color="#ffe0ad"
          />

          {/* Subtle Foreground Fill for Hero's Felt Chips & Cards */}
          <pointLight
            position={[-0.3, 1.8, 2.5]}
            intensity={3.4}
            distance={6}
            decay={1.4}
            color="#fff3de"
          />

          <CameraRig3D
            cameraMode={cameraMode}
            seatKeys={seatKeys}
            director={director}
            onProjectedSeats={onProjectedSeats}
          />

          <PokerTableMesh
            dealerTargetPos={dealerTargetPos}
            feltTheme={feltTheme}
            presetKey={tablePreset.key}
          />

          <ChipSystem3D
            game={game}
            viewerPlayerId={viewerPlayerId}
            director={director}
          />

          <CardSystem3D
            game={game}
            viewerPlayerId={viewerPlayerId}
            fourColorDeck={fourColorDeck}
            feltTheme={feltTheme}
            cameraMode={cameraMode}
            highlightedCards={highlightedCards}
            isHeroTurn={isHeroTurn}
            director={director}
          />
        </Canvas>

        {/* Soft Perimeter Warm Lounge Vignette */}
        <div
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              'radial-gradient(ellipse 76% 70% at 50% 48%, transparent 46%, rgba(8, 6, 10, 0.62) 100%)',
          }}
        />
      </div>
    </WebGLErrorBoundary>
  );
}
