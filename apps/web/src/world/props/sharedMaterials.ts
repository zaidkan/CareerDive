import * as THREE from "three";

function standard(
  color: string,
  roughness: number,
  metalness = 0,
): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness });
}

export const UNIT_BOX = new THREE.BoxGeometry(1, 1, 1);
export const UNIT_CYLINDER = new THREE.CylinderGeometry(1, 1, 1, 12);
export const CASTER_SPHERE = new THREE.SphereGeometry(0.055, 8, 6);
/** Lower segment counts than UNIT_CYLINDER; silhouettes must not change. */
export const UNIT_CYLINDER_10 = new THREE.CylinderGeometry(1, 1, 1, 10);
export const UNIT_CYLINDER_8 = new THREE.CylinderGeometry(1, 1, 1, 8);
export const SPOKE_CYLINDER = new THREE.CylinderGeometry(0.025, 0.025, 0.28, 6);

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

export function disposeRegistry(): void {
  UNIT_BOX.dispose();
  UNIT_CYLINDER.dispose();
  CASTER_SPHERE.dispose();
  UNIT_CYLINDER_10.dispose();
  UNIT_CYLINDER_8.dispose();
  SPOKE_CYLINDER.dispose();
  for (const mat of Object.values(MAT)) mat.dispose();
}
