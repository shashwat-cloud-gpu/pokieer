import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import {
  getBokehGlowTexture,
  getDealerButtonTexture,
  getFeltTextures,
  getLeatherTextures,
  getWoodTexture,
} from './proceduralTextures';
import {
  FELT_HEIGHT,
  FELT_MESH_Y,
  FELT_TOP_Y,
  TABLE_DIMS,
  TABLE_PRESETS,
  type FeltTheme,
  type TablePresetKey,
} from './tableLayout';

function createStadiumShape(
  halfStraight: number,
  endRx: number,
  rz: number
): THREE.Shape {
  const shape = new THREE.Shape();
  // CCW perimeter in XY (laid into XZ by rotateX(-PI/2))
  shape.moveTo(-halfStraight, -rz);
  shape.lineTo(halfStraight, -rz);
  shape.absellipse(halfStraight, 0, endRx, rz, -Math.PI / 2, Math.PI / 2, false, 0);
  shape.lineTo(-halfStraight, rz);
  shape.absellipse(-halfStraight, 0, endRx, rz, Math.PI / 2, (Math.PI * 3) / 2, false, 0);
  shape.closePath();
  return shape;
}

function createStadiumPath(
  halfStraight: number,
  endRx: number,
  rz: number
): THREE.Path {
  const path = new THREE.Path();
  // CW inner hole
  path.moveTo(-halfStraight, rz);
  path.lineTo(halfStraight, rz);
  path.absellipse(halfStraight, 0, endRx, rz, Math.PI / 2, -Math.PI / 2, true, 0);
  path.lineTo(-halfStraight, -rz);
  path.absellipse(-halfStraight, 0, endRx, rz, -Math.PI / 2, Math.PI / 2, true, 0);
  path.closePath();
  return path;
}

function createFeltSlabGeometry(
  halfStraight: number,
  endRx: number,
  rz: number
): THREE.ExtrudeGeometry {
  const shape = createStadiumShape(halfStraight, endRx, rz);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: FELT_HEIGHT,
    bevelEnabled: false,
    curveSegments: 64,
  });
  // Center extrusion around Z=0 before rotateX(-PI/2) so top surface is strictly at local Y = +FELT_HEIGHT / 2
  geo.translate(0, 0, -FELT_HEIGHT / 2);
  geo.rotateX(-Math.PI / 2);

  // Remap planar UVs into [0..1] across the full felt top
  const totalHalfW = halfStraight + endRx;
  const posAttr = geo.attributes.position;
  const uvAttr = geo.attributes.uv;
  for (let i = 0; i < posAttr.count; i++) {
    const px = posAttr.getX(i);
    const pz = posAttr.getZ(i);
    const u = (px + totalHalfW) / (2 * totalHalfW);
    const v = (-pz + rz) / (2 * rz);
    uvAttr.setXY(i, u, v);
  }
  uvAttr.needsUpdate = true;
  return geo;
}

function createStadiumRingGeometry(
  halfStraight: number,
  outerEndRx: number,
  outerRz: number,
  innerEndRx: number,
  innerRz: number,
  depth: number,
  bevelThickness = 0.03,
  bevelSize = 0.03,
  bevelSegments = 4
): THREE.ExtrudeGeometry {
  const shape = createStadiumShape(halfStraight, outerEndRx, outerRz);
  shape.holes.push(createStadiumPath(halfStraight, innerEndRx, innerRz));

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness,
    bevelSize,
    bevelSegments,
    curveSegments: 64,
  });

  geo.rotateX(-Math.PI / 2);
  return geo;
}

const LOUNGE_BOKEH_LIGHTS: Array<{
  pos: [number, number, number];
  scale: number;
  opacity: number;
  color: string;
}> = [
  { pos: [-5.8, 2.3, -7.4], scale: 2.8, opacity: 0.42, color: '#f5be6b' },
  { pos: [-2.4, 2.9, -8.4], scale: 2.1, opacity: 0.3, color: '#e28b4c' },
  { pos: [0.3, 2.5, -9.0], scale: 3.2, opacity: 0.34, color: '#ffd999' },
  { pos: [3.2, 2.8, -8.2], scale: 2.2, opacity: 0.32, color: '#f5be6b' },
  { pos: [5.8, 2.2, -7.4], scale: 2.8, opacity: 0.4, color: '#d87a4a' },
  { pos: [-7.2, 1.4, -4.8], scale: 2.2, opacity: 0.28, color: '#ffd399' },
  { pos: [7.2, 1.5, -4.8], scale: 2.2, opacity: 0.28, color: '#ffd399' },
];

interface PokerTableMeshProps {
  dealerTargetPos: [number, number, number];
  feltTheme: FeltTheme;
  presetKey: TablePresetKey;
}

export function PokerTableMesh({
  dealerTargetPos,
  feltTheme,
  presetKey,
}: PokerTableMeshProps) {
  const dealerRef = useRef<THREE.Group>(null);
  const currentDealerPos = useRef(new THREE.Vector3(...dealerTargetPos));
  const targetVec = useMemo(() => new THREE.Vector3(), []);

  const preset = TABLE_PRESETS[presetKey];
  const totalFeltHalfW = preset.halfStraight + preset.feltEndRx;
  const totalWoodHalfW = preset.halfStraight + preset.feltEndRx + preset.woodExtra;
  const totalRailHalfW = totalWoodHalfW + preset.railExtra;
  const woodEndRx = preset.feltEndRx + preset.woodExtra;
  const woodRz = preset.feltRz + preset.woodExtra;
  const railEndRx = woodEndRx + preset.railExtra;
  const railRz = woodRz + preset.railExtra;

  const feltTex = useMemo(
    () => getFeltTextures(feltTheme, presetKey),
    [feltTheme, presetKey]
  );
  const woodTex = useMemo(() => getWoodTexture(feltTheme), [feltTheme]);
  const leatherTex = useMemo(() => getLeatherTextures(feltTheme), [feltTheme]);
  const dealerTex = useMemo(() => getDealerButtonTexture(), []);
  const bokehTex = useMemo(() => getBokehGlowTexture(), []);

  const feltGeo = useMemo(
    () => createFeltSlabGeometry(preset.halfStraight, preset.feltEndRx, preset.feltRz),
    [preset]
  );

  const woodGeo = useMemo(
    () =>
      createStadiumRingGeometry(
        preset.halfStraight,
        woodEndRx,
        woodRz,
        preset.feltEndRx - 0.03,
        preset.feltRz - 0.03,
        0.052,
        0.014,
        0.014,
        3
      ),
    [preset, woodEndRx, woodRz]
  );

  const railGeo = useMemo(
    () =>
      createStadiumRingGeometry(
        preset.halfStraight,
        railEndRx,
        railRz,
        woodEndRx - 0.04,
        woodRz - 0.04,
        0.105,
        0.052,
        0.048,
        6
      ),
    [preset, railEndRx, railRz, woodEndRx, woodRz]
  );

  const brassTrimGeo = useMemo(
    () =>
      createStadiumRingGeometry(
        preset.halfStraight,
        preset.feltEndRx + 0.024,
        preset.feltRz + 0.024,
        preset.feltEndRx - 0.01,
        preset.feltRz - 0.01,
        0.022,
        0.004,
        0.004,
        2
      ),
    [preset]
  );

  const dealerSideMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: '#d4a853',
        roughness: 0.3,
        metalness: 0.65,
      }),
    []
  );

  const dealerTopMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        map: dealerTex,
        roughness: 0.42,
        metalness: 0.08,
      }),
    [dealerTex]
  );

  useFrame((_, delta) => {
    if (!dealerRef.current) return;
    targetVec.set(dealerTargetPos[0], dealerTargetPos[1], dealerTargetPos[2]);
    const alpha = 1 - Math.exp(-8 * Math.min(delta, 0.05));
    currentDealerPos.current.lerp(targetVec, alpha);
    dealerRef.current.position.copy(currentDealerPos.current);
  });

  return (
    <group>
      {/* Dimly-lit luxury casino lounge room floor */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -1.16, 0]} receiveShadow>
        <planeGeometry args={[52, 52]} />
        <meshStandardMaterial color="#0b090d" roughness={0.92} metalness={0.04} />
      </mesh>

      {/* Warm architectural lounge backdrop wall */}
      <mesh position={[0, 2.2, -10.8]}>
        <planeGeometry args={[40, 14]} />
        <meshStandardMaterial color="#100c11" roughness={0.96} metalness={0.02} />
      </mesh>

      {/* Soft out-of-focus ambient casino lounge bokeh lights */}
      {LOUNGE_BOKEH_LIGHTS.map((b, idx) => (
        <sprite key={idx} position={b.pos} scale={[b.scale, b.scale, 1]}>
          <spriteMaterial
            map={bokehTex}
            color={b.color}
            transparent
            opacity={b.opacity}
            fog={false}
            depthWrite={false}
          />
        </sprite>
      ))}

      {/* Under-table pedestal & dark mahogany apron */}
      <mesh
        position={[0, -0.6, 0]}
        scale={[totalWoodHalfW * 0.72, 1, woodRz * 0.65]}
      >
        <cylinderGeometry args={[1, 1.08, 1.1, 48]} />
        <meshStandardMaterial color="#120e10" roughness={0.84} metalness={0.1} />
      </mesh>

      {/* Sub-felt sturdy base plate flush underneath felt slab */}
      <mesh
        position={[0, FELT_TOP_Y - 0.045, 0]}
        scale={[totalRailHalfW * 0.98, 1, railRz * 0.98]}
      >
        <cylinderGeometry args={[1, 0.96, 0.06, 64]} />
        <meshStandardMaterial color="#141215" roughness={0.8} metalness={0.14} />
      </mesh>

      {/* Woven Casino Speed-Cloth Felt Slab (top surface at strict FELT_TOP_Y) */}
      <mesh
        geometry={feltGeo}
        position={[0, FELT_MESH_Y, 0]}
        receiveShadow
      >
        <meshStandardMaterial
          map={feltTex.map}
          bumpMap={feltTex.bumpMap}
          bumpScale={0.008}
          roughness={0.92}
          metalness={0.02}
        />
      </mesh>

      {/* Subtle grounding contact tray under the 5 tilted community cards */}
      <mesh
        rotation={[-Math.PI / 2, 0, 0]}
        position={[0, FELT_TOP_Y + 0.0008, preset.boardZ]}
        receiveShadow
      >
        <planeGeometry args={[2.86, 0.72]} />
        <meshStandardMaterial
          color="#09080a"
          transparent
          opacity={0.2}
          roughness={0.95}
          depthWrite={false}
        />
      </mesh>

      {/* Fine recessed brass inlay ring separating felt and wood racetrack */}
      <mesh geometry={brassTrimGeo} position={[0, FELT_TOP_Y - 0.002, 0]}>
        <meshStandardMaterial color="#c99b44" roughness={0.32} metalness={0.78} />
      </mesh>

      {/* Dark Mahogany / Walnut Racetrack Trim */}
      <mesh geometry={woodGeo} position={[0, FELT_TOP_Y - 0.004, 0]} receiveShadow castShadow>
        <meshStandardMaterial map={woodTex} roughness={0.34} metalness={0.08} />
      </mesh>

      {/* Plush Stitched Matte Dark Leather Armrest Rail */}
      <mesh geometry={railGeo} position={[0, FELT_TOP_Y + 0.038, 0]} receiveShadow castShadow>
        <meshStandardMaterial
          map={leatherTex.map}
          bumpMap={leatherTex.bumpMap}
          bumpScale={0.014}
          roughness={0.76}
          metalness={0.04}
        />
      </mesh>

      {/* Physical 3D Dealer Button ('D') Puck */}
      <group ref={dealerRef} position={dealerTargetPos}>
        <mesh
          castShadow
          receiveShadow
          material={[dealerSideMat, dealerTopMat, dealerSideMat]}
        >
          <cylinderGeometry
            args={[
              TABLE_DIMS.dealerPuckRadius,
              TABLE_DIMS.dealerPuckRadius + 0.005,
              TABLE_DIMS.dealerPuckHeight,
              32,
            ]}
          />
        </mesh>
      </group>
    </group>
  );
}
