import * as THREE from "three";

const shared = new Set<{ dispose: () => void }>();

/** Register a module-level GPU resource so leaving the room can release it. */
export function trackShared<T extends { dispose: () => void }>(resource: T): T {
  shared.add(resource);
  return resource;
}

function standard(
  color: string,
  roughness: number,
  metalness = 0,
): THREE.MeshStandardMaterial {
  return trackShared(new THREE.MeshStandardMaterial({ color, roughness, metalness }));
}

export const UNIT_BOX = trackShared(new THREE.BoxGeometry(1, 1, 1));
export const UNIT_CYLINDER = trackShared(new THREE.CylinderGeometry(1, 1, 1, 12));
export const CASTER_SPHERE = trackShared(new THREE.SphereGeometry(0.055, 8, 6));
/** Lower segment counts than UNIT_CYLINDER; silhouettes must not change. */
export const UNIT_CYLINDER_10 = trackShared(new THREE.CylinderGeometry(1, 1, 1, 10));
export const UNIT_CYLINDER_8 = trackShared(new THREE.CylinderGeometry(1, 1, 1, 8));
export const SPOKE_CYLINDER = trackShared(new THREE.CylinderGeometry(0.025, 0.025, 0.28, 6));

export const MAT = {
  whiteMetal: standard("#e8e7e2", 0.42, 0.2),
  blackPlastic: standard("#16110e", 0.8, 0),
  steel: standard("#333333", 0.45, 0.6),
  casterTread: standard("#191d20", 0.88, 0),
  postMetal: standard("#2a2a2a", 0.3, 0.7),
  screenBezel: standard("#0a0a0a", 1),
  armMetal: standard("#4a4a4a", 1, 0.55),
  tableLeg: standard("#1e1e1e", 0.5, 0.3),
  coatHook: standard("#5c4634", 1),
  drawerTray: standard("#4e463d", 0.65),
  adapterPlug: standard("#8a8680", 1, 0.55),
  adapterDongle: standard("#c8c4bc", 0.35, 0.5),
  credenzaPull: standard("#121212", 0.35, 0.5),
  alertLeg: standard("#16110e", 1),
  alertStem: standard("#2a2a2a", 1, 0.45),
  alertBezel: standard("#0a0a0a", 1, 0.25),
  exitFrame: standard("#2a2b2c", 0.55),
} as const;

/**
 * Every renderer adds its own dispose listener to these long-lived objects, so
 * without this each room exit or retry would keep a dead renderer reachable.
 * The objects stay usable: three uploads them again on next render.
 */
export function disposeRegistry(): void {
  for (const resource of shared) resource.dispose();
}
