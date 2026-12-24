/**
 * Office furniture — desks, chairs, tables, partitions, cabinets, lockers.
 */
import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { makeCubicleFabricTexture, makeWoodTexture } from "../textures.js";
import { useWorldQuality } from "../effects/useAdaptiveQuality.js";
import { ARM_SCREEN_INTENSITY, screenIntensity, useAmbientMotion } from "./ambient.js";
import { useAmbient } from "./ambientClock.js";
import { InstancedBoxes, type InstancedBox } from "./building.js";
import { MeshLabel } from "./signage.js";
import {
  CASTER_SPHERE,
  MAT,
  SPOKE_CYLINDER,
  trackShared,
  UNIT_BOX,
  UNIT_CYLINDER,
  UNIT_CYLINDER_10,
  UNIT_CYLINDER_8,
} from "./sharedMaterials.js";

const chairSeatMat = trackShared(new THREE.MeshStandardMaterial({
  color: "#7f9179",
  roughness: 0.85,
  metalness: 0,
}));
const chairBackMat = trackShared(new THREE.MeshStandardMaterial({
  color: "#8a9c84",
  roughness: 0.85,
  metalness: 0,
}));
const screenCapMat = trackShared(new THREE.MeshStandardMaterial({
  color: "#dcdcd6",
  roughness: 0.4,
  metalness: 0.3,
}));

let partitionFabric: THREE.MeshStandardMaterial | undefined;

/** Built on first use because its weave needs a canvas. */
function partitionFabricMaterial(): THREE.MeshStandardMaterial {
  partitionFabric ??= trackShared(
    new THREE.MeshStandardMaterial({
      map: makeCubicleFabricTexture(),
      color: "#93a493",
      roughness: 0.95,
    }),
  );
  return partitionFabric;
}

/** Slab center and thicknesses — `DESK_SURFACE_Y` is the finished top. */
export const DESK_SLAB_Y = 0.78;
export const DESK_SLAB_THICKNESS = 0.06;
export const DESK_VENEER_Y = 0.815;
export const DESK_VENEER_THICKNESS = 0.015;
export const DESK_SURFACE_Y = DESK_VENEER_Y + DESK_VENEER_THICKNESS / 2;

export function DeskFrame({
  position,
  width = 2.05,
  depth = 1.05,
  color = "#d2b48c",
}: {
  position: [number, number, number];
  width?: number;
  depth?: number;
  color?: string;
}) {
  const wood = useMemo(() => makeWoodTexture(color), [color]);
  const leg = 0.08;
  const hx = width / 2 - 0.12;
  const hz = depth / 2 - 0.12;
  return (
    <group position={position}>
      <mesh
        position={[0, DESK_SLAB_Y, 0]}
        castShadow
        receiveShadow
        geometry={UNIT_BOX}
        scale={[width, DESK_SLAB_THICKNESS, depth]}
      >
        <meshStandardMaterial color={color} roughness={0.65} />
      </mesh>
      <mesh
        position={[0, DESK_VENEER_Y, 0]}
        receiveShadow
        geometry={UNIT_BOX}
        scale={[width + 0.02, DESK_VENEER_THICKNESS, depth + 0.02]}
      >
        <meshStandardMaterial map={wood} roughness={0.42} metalness={0} />
      </mesh>
      {(
        [
          [-hx, hz],
          [hx, hz],
          [-hx, -hz],
          [hx, -hz],
        ] as const
      ).map(([x, z], i) => (
        <mesh
          key={i}
          position={[x, 0.39, z]}
          geometry={UNIT_BOX}
          scale={[leg, 0.78, leg]}
          material={MAT.whiteMetal}
        />
      ))}
      {/* Modesty panel */}
      <mesh
        position={[0, 0.4, -depth / 2 + 0.05]}
        geometry={UNIT_BOX}
        scale={[width - 0.2, 0.55, 0.03]}
        material={MAT.whiteMetal}
      />
    </group>
  );
}

export function OfficeChair({
  position,
  rotationY = 0,
  highlighted = false,
  occupied = false,
}: {
  position: [number, number, number];
  rotationY?: number;
  /** Presentation focus only; never implies a canonical action is legal. */
  highlighted?: boolean;
  occupied?: boolean;
}) {
  return (
    <group position={position} rotation={[0, rotationY, 0]}>
      <mesh
        position={[0, 0.5, 0]}
        castShadow
        geometry={UNIT_CYLINDER}
        scale={[0.31, 0.07, 0.31]}
        material={chairSeatMat}
      />
      <mesh
        position={[0, 0.78, -0.14]}
        castShadow
        geometry={UNIT_BOX}
        scale={[0.46, 0.58, 0.09]}
        material={chairBackMat}
      />
      {/* Lumbar accent */}
      <mesh position={[0, 0.62, -0.1]} geometry={UNIT_BOX} scale={[0.38, 0.12, 0.04]}>
        <meshStandardMaterial
          color={occupied ? "#a8c4be" : highlighted ? "#6ea8fe" : "#6c7f66"}
          emissive={highlighted && !occupied ? "#6ea8fe" : "#000000"}
          emissiveIntensity={0.3}
          roughness={0.85}
        />
      </mesh>
      <mesh
        position={[0, 0.28, 0]}
        geometry={UNIT_CYLINDER}
        scale={[0.0375, 0.42, 0.0375]}
        material={MAT.postMetal}
      />
      {[0, 1, 2, 3, 4].map((i) => {
        const a = (i / 5) * Math.PI * 2;
        return (
          <group key={i} rotation={[0, a, 0]}>
            <mesh
              position={[0.3, 0.08, 0]}
              rotation={[0, 0, Math.PI / 2]}
              geometry={SPOKE_CYLINDER}
              material={MAT.steel}
            />
            <mesh
              position={[0.42, 0.06, 0]}
              geometry={CASTER_SPHERE}
              material={MAT.casterTread}
            />
          </group>
        );
      })}
      {/* Armrests — shadow from a chair this size is not worth the caster cost */}
      <mesh
        position={[-0.28, 0.62, 0.02]}
        geometry={UNIT_BOX}
        scale={[0.05, 0.08, 0.28]}
        material={MAT.blackPlastic}
      />
      <mesh
        position={[0.28, 0.62, 0.02]}
        geometry={UNIT_BOX}
        scale={[0.05, 0.08, 0.28]}
        material={MAT.blackPlastic}
      />
    </group>
  );
}

export function CubicleWalls({
  position,
  rotationY = 0,
  width = 2.6,
  depth = 2.2,
  height = 1.35,
}: {
  position: [number, number, number];
  rotationY?: number;
  width?: number;
  depth?: number;
  height?: number;
}) {
  const fabric = partitionFabricMaterial();
  const t = 0.08;
  return (
    <group position={position} rotation={[0, rotationY, 0]}>
      <mesh position={[0, height / 2, -depth / 2]} castShadow material={fabric}>
        <boxGeometry args={[width, height, t]} />
      </mesh>
      <mesh position={[-width / 2, height / 2, 0]} castShadow material={fabric}>
        <boxGeometry args={[t, height, depth]} />
      </mesh>
      <mesh position={[width / 2, height / 2, 0]} castShadow material={fabric}>
        <boxGeometry args={[t, height, depth]} />
      </mesh>
      {/* Aluminium top cap */}
      <mesh position={[0, height + 0.015, -depth / 2]} material={screenCapMat}>
        <boxGeometry args={[width + 0.02, 0.03, t + 0.02]} />
      </mesh>
      <mesh position={[-width / 2, height + 0.015, 0]} material={screenCapMat}>
        <boxGeometry args={[t + 0.02, 0.03, depth]} />
      </mesh>
      <mesh position={[width / 2, height + 0.015, 0]} material={screenCapMat}>
        <boxGeometry args={[t + 0.02, 0.03, depth]} />
      </mesh>
    </group>
  );
}

export function BreakTable({
  position,
  width = 1.85,
  depth = 0.95,
}: {
  position: [number, number, number];
  width?: number;
  depth?: number;
}) {
  const hx = width / 2 - 0.2;
  const hz = depth / 2 - 0.15;
  return (
    <group position={position}>
      <mesh position={[0, 0.78, 0]} castShadow receiveShadow>
        <boxGeometry args={[width, 0.08, depth]} />
        <meshStandardMaterial color="#c9a87e" roughness={0.5} />
      </mesh>
      {(
        [
          [-hx, hz],
          [hx, hz],
          [-hx, -hz],
          [hx, -hz],
        ] as const
      ).map(([x, z], i) => (
        <mesh
          key={i}
          position={[x, 0.39, z]}
          geometry={UNIT_CYLINDER_10}
          scale={[0.05, 0.78, 0.05]}
          material={MAT.tableLeg}
        />
      ))}
    </group>
  );
}

export function MonitorArmDesk({
  position,
  rotationY = 0,
  animated = true,
}: {
  position: [number, number, number];
  rotationY?: number;
  animated?: boolean;
}) {
  const live = useAmbientMotion(animated);
  const { ambientHz } = useWorldQuality();
  const screens = useRef<(THREE.MeshStandardMaterial | null)[]>([null, null]);
  const nextBurst = useRef(11.2);

  useEffect(() => {
    if (live) return;
    for (const mat of screens.current) {
      if (mat) mat.emissiveIntensity = ARM_SCREEN_INTENSITY;
    }
  }, [live]);

  useAmbient(
    (t) => {
      if (live && t > nextBurst.current + 0.26) {
        nextBurst.current = t + 14 + (t % 5);
      }
      const burst = nextBurst.current;
      const freqs = [0.41, 0.33] as const;
      for (let i = 0; i < screens.current.length; i += 1) {
        const mat = screens.current[i];
        const freq = freqs[i];
        if (!mat || freq === undefined) continue;
        mat.emissiveIntensity = live
          ? screenIntensity(t, ARM_SCREEN_INTENSITY, freq, burst + i * 2.8)
          : ARM_SCREEN_INTENSITY;
      }
    },
    ambientHz,
    live,
    [live],
  );

  return (
    <group position={position} rotation={[0, rotationY, 0]}>
      {/* Desk against wall */}
      <mesh position={[0, 0.78, 0]} castShadow receiveShadow>
        <boxGeometry args={[1.9, 0.06, 0.85]} />
        <meshStandardMaterial color="#d2b48c" roughness={0.5} />
      </mesh>
      {(
        [
          [-0.8, 0.32],
          [0.8, 0.32],
          [-0.8, -0.28],
          [0.8, -0.28],
        ] as const
      ).map(([x, z], i) => (
        <mesh
          key={i}
          position={[x, 0.39, z]}
          geometry={UNIT_BOX}
          scale={[0.07, 0.78, 0.07]}
          material={MAT.whiteMetal}
        />
      ))}
      {/* Clamp + articulated arm into desk */}
      <mesh position={[0, 0.86, -0.28]}>
        <boxGeometry args={[0.14, 0.08, 0.18]} />
        <meshStandardMaterial color="#3a3a3a" metalness={0.5} />
      </mesh>
      <mesh
        position={[0, 1.15, -0.28]}
        rotation={[0.4, 0, 0]}
        geometry={UNIT_CYLINDER_10}
        scale={[0.03, 0.55, 0.03]}
        material={MAT.armMetal}
      />
      <mesh
        position={[0, 1.4, -0.05]}
        rotation={[1.1, 0, 0]}
        geometry={UNIT_CYLINDER_10}
        scale={[0.025, 0.4, 0.025]}
        material={MAT.armMetal}
      />
      {/* Dual screens on arm head */}
      {([-0.38, 0.38] as const).map((x, i) => (
        <group key={x} position={[x, 1.45, 0.12]}>
          <mesh castShadow geometry={UNIT_BOX} scale={[0.7, 0.45, 0.05]} material={MAT.screenBezel} />
          <mesh position={[0, 0, 0.03]} geometry={UNIT_BOX} scale={[0.62, 0.38, 0.02]}>
            <meshStandardMaterial
              ref={(node) => {
                screens.current[i] = node;
              }}
              color="#050a0c"
              emissive={i === 0 ? "#ff6b4a" : "#4fd0c8"}
              emissiveIntensity={0.55}
            />
          </mesh>
        </group>
      ))}
      <mesh position={[0, 0.84, 0.15]}>
        <boxGeometry args={[0.45, 0.02, 0.16]} />
        <meshStandardMaterial color="#141414" />
      </mesh>
    </group>
  );
}

export function CoatRack({ position }: { position: [number, number, number] }) {
  return (
    <group position={position}>
      <mesh position={[0, 0.9, 0]}>
        <cylinderGeometry args={[0.035, 0.045, 1.8, 10]} />
        <meshStandardMaterial color="#4a3a2c" metalness={0.3} />
      </mesh>
      <mesh position={[0, 0.05, 0]}>
        <cylinderGeometry args={[0.32, 0.32, 0.05, 16]} />
        <meshStandardMaterial color="#2a2118" />
      </mesh>
      {([-0.25, -0.08, 0.08, 0.25] as const).map((x, i) => (
        <mesh
          key={i}
          position={[x, 1.65, 0]}
          rotation={[0, 0, x * 0.9]}
          geometry={UNIT_CYLINDER_8}
          scale={[0.015, 0.32, 0.015]}
          material={MAT.coatHook}
        />
      ))}
      {/* Jacket */}
      <mesh position={[-0.18, 1.25, 0.06]} rotation={[0.15, 0.25, 0.08]} castShadow>
        <boxGeometry args={[0.32, 0.55, 0.1]} />
        <meshStandardMaterial color="#2a3a48" roughness={0.85} />
      </mesh>
      {/* Second jacket */}
      <mesh position={[0.2, 1.2, 0.04]} rotation={[0.1, -0.2, -0.05]} castShadow>
        <boxGeometry args={[0.28, 0.5, 0.09]} />
        <meshStandardMaterial color="#5c3a2c" roughness={0.8} />
      </mesh>
      {/* Backpack on base */}
      <mesh position={[0.28, 0.35, 0.1]} castShadow>
        <boxGeometry args={[0.28, 0.4, 0.18]} />
        <meshStandardMaterial color="#3a5040" />
      </mesh>
      <mesh position={[0.28, 0.5, 0.2]}>
        <boxGeometry args={[0.22, 0.12, 0.04]} />
        <meshStandardMaterial color="#2a3a30" />
      </mesh>
      {/* Umbrella leaning */}
      <mesh position={[-0.3, 0.7, 0.15]} rotation={[0.35, 0, 0.2]}>
        <cylinderGeometry args={[0.02, 0.02, 1.1, 8]} />
        <meshStandardMaterial color="#1a1a1a" />
      </mesh>
      <mesh position={[-0.38, 1.25, 0.32]} rotation={[0.35, 0, 0.2]}>
        <sphereGeometry args={[0.1, 10, 8, 0, Math.PI * 2, 0, Math.PI / 2]} />
        <meshStandardMaterial color="#c45c48" side={THREE.DoubleSide} />
      </mesh>
    </group>
  );
}

/**
 * Banked lockers: one carcass, 3 columns x 3 tiers of inset doors so the
 * seams, vents and handles read as separate compartments up close.
 */
export function PersonalLockers({
  position,
  rotationY = 0,
  columns = 3,
  tiers = 3,
}: {
  position: [number, number, number];
  rotationY?: number;
  columns?: number;
  tiers?: number;
}) {
  const bankW = 0.62 * columns;
  const bankH = 1.9;
  const bankD = 0.5;
  const doorW = 0.62 - 0.06;
  const doorH = bankH / tiers - 0.06;
  const faceZ = bankD / 2;
  const tagCol = Math.floor(3 / tiers);
  const tagTier = tiers - 1 - (3 % tiers);
  // One instanced draw per finish instead of seven meshes per compartment.
  const { doors, bevels, vents, handles, plates } = useMemo(() => {
    const parts = {
      doors: [] as InstancedBox[],
      bevels: [] as InstancedBox[],
      vents: [] as InstancedBox[],
      handles: [] as InstancedBox[],
      plates: [] as InstancedBox[],
    };
    for (let col = 0; col < columns; col += 1) {
      for (let tier = 0; tier < tiers; tier += 1) {
        const x = (col - (columns - 1) / 2) * 0.62;
        const y = (tier - (tiers - 1) / 2) * (bankH / tiers);
        parts.doors.push({
          position: [x, y, faceZ],
          size: [doorW, doorH, 0.035],
          color: tier === 1 ? "#495563" : "#414c58",
        });
        parts.bevels.push({
          position: [x, y, faceZ + 0.02],
          size: [doorW - 0.07, doorH - 0.07, 0.008],
        });
        for (const dy of [0.06, 0.02, -0.02]) {
          parts.vents.push({
            position: [x, y + doorH / 2 - 0.09 - dy, faceZ + 0.026],
            size: [doorW * 0.5, 0.012, 0.01],
          });
        }
        parts.handles.push({
          position: [x + doorW / 2 - 0.07, y - 0.02, faceZ + 0.03],
          size: [0.035, 0.11, 0.03],
        });
        parts.plates.push({
          position: [x - doorW / 2 + 0.1, y - doorH / 2 + 0.09, faceZ + 0.026],
          size: [0.11, 0.055, 0.01],
        });
      }
    }
    return parts;
  }, [columns, doorH, doorW, faceZ, tiers]);

  return (
    <group position={position} rotation={[0, rotationY, 0]}>
      {/* Carcass and recessed dark face; doors sit proud of it */}
      <mesh castShadow receiveShadow>
        <boxGeometry args={[bankW, bankH, bankD]} />
        <meshStandardMaterial color="#39424b" metalness={0.25} roughness={0.55} />
      </mesh>
      {/* Proud of the carcass face, otherwise the two surfaces z-fight */}
      <mesh position={[0, 0, faceZ + 0.008]}>
        <boxGeometry args={[bankW - 0.04, bankH - 0.04, 0.02]} />
        <meshStandardMaterial color="#12181d" roughness={0.85} />
      </mesh>
      {/* Sloped top cap and kick plate */}
      <mesh position={[0, bankH / 2 + 0.03, 0]} castShadow>
        <boxGeometry args={[bankW + 0.04, 0.06, bankD + 0.03]} />
        <meshStandardMaterial color="#2e363e" metalness={0.3} roughness={0.5} />
      </mesh>
      <mesh position={[0, -bankH / 2 + 0.06, faceZ - 0.02]}>
        <boxGeometry args={[bankW, 0.12, 0.06]} />
        <meshStandardMaterial color="#252c33" metalness={0.2} roughness={0.6} />
      </mesh>

      <InstancedBoxes boxes={doors} metalness={0.3} roughness={0.5} castShadow receiveShadow={false} />
      <InstancedBoxes boxes={bevels} color="#4e5a68" metalness={0.28} roughness={0.48} receiveShadow={false} />
      <InstancedBoxes boxes={vents} color="#0e1317" roughness={1} receiveShadow={false} />
      <InstancedBoxes boxes={handles} color="#c4a060" metalness={0.6} roughness={0.3} receiveShadow={false} />
      <InstancedBoxes
        boxes={plates}
        color="#9fe8e0"
        emissive="#4fd0c8"
        emissiveIntensity={0.18}
        roughness={1}
        receiveShadow={false}
      />
      {/* Tag on the fourth compartment, counting down each column */}
      {tagCol < columns ? (
        <mesh
          position={[
            (tagCol - (columns - 1) / 2) * 0.62,
            (tagTier - (tiers - 1) / 2) * (bankH / tiers) - doorH / 2 + 0.02,
            faceZ + 0.03,
          ]}
          rotation={[0, 0, 0.2]}
        >
          <boxGeometry args={[0.08, 0.05, 0.02]} />
          <meshStandardMaterial color="#e8b84a" />
        </mesh>
      ) : null}
    </group>
  );
}

/** Coiled patch leads, sitting on the drawer floor. */
function CableTrayContents() {
  const coils = [
    { x: -0.3, z: -0.06, color: "#3a6a8a" },
    { x: -0.02, z: 0.04, color: "#7dba6a" },
    { x: 0.27, z: -0.05, color: "#c45c48" },
  ] as const;
  return (
    <>
      {coils.map(({ x, z, color }) => (
        <group key={color} position={[x, 0.055, z]}>
          <mesh rotation={[Math.PI / 2, 0, 0]}>
            <torusGeometry args={[0.1, 0.022, 8, 18]} />
            <meshStandardMaterial color={color} roughness={0.6} />
          </mesh>
          <mesh position={[0, 0.03, 0]} rotation={[Math.PI / 2, 0, 0.5]}>
            <torusGeometry args={[0.075, 0.02, 8, 16]} />
            <meshStandardMaterial color={color} roughness={0.6} />
          </mesh>
        </group>
      ))}
      {/* Velcro-tied bundle at the back */}
      <mesh position={[0.06, 0.06, -0.19]} rotation={[0, 0.3, 0]}>
        <cylinderGeometry args={[0.045, 0.045, 0.3, 10]} />
        <meshStandardMaterial color="#2a2a2a" roughness={0.7} />
      </mesh>
    </>
  );
}

/** Dongles, bricks and a coiled power lead. */
function AdapterTrayContents() {
  const bricks = [
    { x: -0.3, color: "#e8e4dc" },
    { x: -0.13, color: "#2f2f33" },
    { x: 0.04, color: "#e8e4dc" },
  ] as const;
  return (
    <>
      {bricks.map(({ x, color }) => (
        <group key={x} position={[x, 0.05, -0.02]}>
          <mesh geometry={UNIT_BOX} scale={[0.13, 0.07, 0.16]}>
            <meshStandardMaterial color={color} roughness={0.45} />
          </mesh>
          <mesh
            position={[0, 0.045, 0.03]}
            geometry={UNIT_BOX}
            scale={[0.05, 0.02, 0.03]}
            material={MAT.adapterPlug}
          />
        </group>
      ))}
      {/* USB-C / HDMI dongles in a parts bin */}
      <mesh position={[0.27, 0.045, -0.02]}>
        <boxGeometry args={[0.22, 0.06, 0.2]} />
        <meshStandardMaterial color="#3a4a44" roughness={0.6} />
      </mesh>
      {([-0.06, 0, 0.06] as const).map((dx) => (
        <mesh
          key={dx}
          position={[0.27 + dx, 0.085, -0.02]}
          geometry={UNIT_BOX}
          scale={[0.035, 0.02, 0.09]}
          material={MAT.adapterDongle}
        />
      ))}
      <mesh position={[-0.12, 0.055, 0.16]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[0.08, 0.018, 8, 16]} />
        <meshStandardMaterial color="#1f1f22" roughness={0.65} />
      </mesh>
    </>
  );
}

const CABINET = { w: 1.1, h: 1.55, d: 0.55 } as const;

/**
 * Two-drawer parts cabinet. Interacting slides the upper drawer out on its
 * runners, carrying a tray whose contents match the drawer label.
 */
export function StorageCabinet({
  position,
  rotationY = 0,
  label,
  open = false,
}: {
  position: [number, number, number];
  rotationY?: number;
  label: string;
  open?: boolean;
}) {
  const drawer = useRef<THREE.Group>(null);
  const travel = useRef(0);
  const faceZ = CABINET.d / 2;

  useFrame((_, delta) => {
    if (!drawer.current) return;
    travel.current = THREE.MathUtils.damp(travel.current, open ? 0.4 : 0, 7, delta);
    drawer.current.position.z = faceZ - 0.02 + travel.current;
  });

  return (
    <group position={position} rotation={[0, rotationY, 0]}>
      {/* Carcass with a recessed opening for the drawer to sit in */}
      <mesh castShadow receiveShadow>
        <boxGeometry args={[CABINET.w, CABINET.h, CABINET.d]} />
        <meshStandardMaterial color="#3a342c" roughness={0.7} />
      </mesh>
      {/* Dark mouth just proud of the face, so pulling the drawer reveals a hole */}
      <mesh position={[0, -0.06, faceZ + 0.006]}>
        <boxGeometry args={[CABINET.w - 0.08, 0.5, 0.02]} />
        <meshStandardMaterial color="#14110d" roughness={0.9} />
      </mesh>
      {/* Plinth + top cap read as separate pieces of sheet metal */}
      <mesh position={[0, -CABINET.h / 2 + 0.05, 0.01]}>
        <boxGeometry args={[CABINET.w - 0.06, 0.1, CABINET.d - 0.04]} />
        <meshStandardMaterial color="#2a241c" roughness={0.75} />
      </mesh>
      <mesh position={[0, CABINET.h / 2 + 0.015, 0]}>
        <boxGeometry args={[CABINET.w + 0.05, 0.03, CABINET.d + 0.04]} />
        <meshStandardMaterial color="#2f2a22" metalness={0.25} roughness={0.6} />
      </mesh>

      {/* Fixed lower drawer front */}
      <mesh position={[0, -0.52, faceZ + 0.01]} castShadow>
        <boxGeometry args={[CABINET.w - 0.05, 0.42, 0.04]} />
        <meshStandardMaterial color="#443c33" roughness={0.65} />
      </mesh>
      <mesh position={[0, -0.52, faceZ + 0.045]}>
        <boxGeometry args={[0.3, 0.045, 0.03]} />
        <meshStandardMaterial color="#8a8680" metalness={0.55} roughness={0.35} />
      </mesh>

      {/* Label plate stays on the carcass, above both drawers */}
      <mesh position={[0, 0.58, faceZ + 0.012]}>
        <boxGeometry args={[0.72, 0.2, 0.025]} />
        <meshStandardMaterial color="#14241e" />
      </mesh>
      <MeshLabel text={label} position={[0, 0.58, faceZ + 0.03]} width={0.65} height={0.14} />

      {/* Sliding upper drawer: front, tray box, runners, contents */}
      <group ref={drawer} position={[0, -0.06, faceZ - 0.02]}>
        <mesh position={[0, 0, 0.13]} castShadow>
          <boxGeometry args={[CABINET.w - 0.05, 0.44, 0.04]} />
          <meshStandardMaterial color="#4a423a" roughness={0.6} />
        </mesh>
        <mesh position={[0, 0, 0.165]}>
          <boxGeometry args={[0.3, 0.045, 0.03]} />
          <meshStandardMaterial color="#c4a060" metalness={0.6} roughness={0.3} />
        </mesh>
        {/* Tray: floor plus four low walls so items rest inside it */}
        <mesh position={[0, -0.19, -0.11]} receiveShadow>
          <boxGeometry args={[CABINET.w - 0.14, 0.03, 0.44]} />
          <meshStandardMaterial color="#5a5148" roughness={0.65} />
        </mesh>
        {([-1, 1] as const).map((side) => (
          <mesh
            key={side}
            position={[side * ((CABINET.w - 0.14) / 2), -0.11, -0.11]}
            geometry={UNIT_BOX}
            scale={[0.025, 0.16, 0.44]}
            material={MAT.drawerTray}
          />
        ))}
        <mesh
          position={[0, -0.11, -0.33]}
          geometry={UNIT_BOX}
          scale={[CABINET.w - 0.14, 0.16, 0.025]}
          material={MAT.drawerTray}
        />
        {/* Divider rail keeps the two halves of the drawer legible */}
        <mesh position={[0.16, -0.13, -0.11]}>
          <boxGeometry args={[0.02, 0.1, 0.42]} />
          <meshStandardMaterial color="#453e36" roughness={0.7} />
        </mesh>
        <group position={[0, -0.175, -0.11]}>
          {label === "ADAPTERS" ? <AdapterTrayContents /> : <CableTrayContents />}
        </group>
      </group>
    </group>
  );
}

export function TrashBin({
  position,
  recycling = false,
}: {
  position: [number, number, number];
  recycling?: boolean;
}) {
  const color = recycling ? "#3a6a48" : "#3a3a3a";
  return (
    <group position={position}>
      <mesh castShadow receiveShadow position={[0, 0.35, 0]}>
        <cylinderGeometry args={[0.2, 0.18, 0.7, 14]} />
        <meshStandardMaterial color={color} roughness={0.65} />
      </mesh>
      <mesh position={[0, 0.72, 0]}>
        <torusGeometry args={[0.2, 0.025, 8, 20]} />
        <meshStandardMaterial color={recycling ? "#4a8a58" : "#2a2a2a"} />
      </mesh>
      {recycling ? (
        <mesh position={[0, 0.4, 0.19]}>
          <boxGeometry args={[0.12, 0.12, 0.02]} />
          <meshStandardMaterial color="#7dba6a" emissive="#7dba6a" emissiveIntensity={0.2} />
        </mesh>
      ) : null}
    </group>
  );
}

const CREDENZA_DOORS = [-1, 0, 1] as const;

/**
 * Low walnut credenza: three doors with slim black pulls under a cream stone
 * top, dressed with a reed vase and a small book stack. Fronts face +Z.
 */
export function Credenza({
  position,
  width,
  depth,
  height,
}: {
  position: [number, number, number];
  width: number;
  depth: number;
  height: number;
}) {
  const walnut = useMemo(() => makeWoodTexture("#94603a"), []);
  const plinth = 0.07;
  const top = 0.05;
  const bodyH = height - plinth - top;
  const doorW = (width - 0.06) / CREDENZA_DOORS.length;
  return (
    <group position={position}>
      <mesh position={[0, plinth / 2, -0.03]} receiveShadow>
        <boxGeometry args={[width - 0.1, plinth, depth - 0.1]} />
        <meshStandardMaterial color="#1f1712" roughness={0.85} />
      </mesh>
      <mesh position={[0, plinth + bodyH / 2, 0]} castShadow receiveShadow>
        <boxGeometry args={[width, bodyH, depth]} />
        <meshStandardMaterial map={walnut} roughness={0.55} />
      </mesh>
      {CREDENZA_DOORS.map((slot) => (
        <group key={slot} position={[slot * (doorW + 0.012), plinth + bodyH / 2, depth / 2]}>
          <mesh position={[0, 0, 0.006]} geometry={UNIT_BOX} scale={[doorW, bodyH - 0.035, 0.012]}>
            <meshStandardMaterial map={walnut} roughness={0.48} />
          </mesh>
          <mesh
            position={[0, bodyH / 2 - 0.1, 0.02]}
            geometry={UNIT_BOX}
            scale={[0.2, 0.012, 0.014]}
            material={MAT.credenzaPull}
          />
        </group>
      ))}
      <mesh position={[0, height - top / 2, 0.01]} castShadow receiveShadow>
        <boxGeometry args={[width + 0.04, top, depth + 0.03]} />
        <meshStandardMaterial color="#dad3c6" roughness={0.62} />
      </mesh>
      <group position={[-width / 2 + 0.32, height, -0.02]}>
        <mesh position={[0, 0.11, 0]} castShadow>
          <cylinderGeometry args={[0.045, 0.055, 0.22, 16]} />
          <meshStandardMaterial color="#f1eee8" roughness={0.4} />
        </mesh>
        <mesh position={[0.02, 0.36, 0]} rotation={[0, 0, -0.12]}>
          <cylinderGeometry args={[0.004, 0.004, 0.32, 4]} />
          <meshStandardMaterial color="#5a4632" />
        </mesh>
      </group>
      <group position={[width / 2 - 0.55, height, 0.02]}>
        <mesh position={[0, 0.012, 0]} castShadow>
          <boxGeometry args={[0.3, 0.024, 0.2]} />
          <meshStandardMaterial color="#f2f0ea" roughness={0.7} />
        </mesh>
        <mesh position={[0.01, 0.034, 0]}>
          <boxGeometry args={[0.28, 0.02, 0.18]} />
          <meshStandardMaterial color="#1c1c1e" roughness={0.6} />
        </mesh>
      </group>
    </group>
  );
}
