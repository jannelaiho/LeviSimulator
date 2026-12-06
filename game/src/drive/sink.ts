/**
 * Vehicles sinking into deep snow (render side): the model drops by sim vehicleSink(v), snow berms build up
 * around the wheels and in front of the bumper, and spinning wheels throw snow while stuck.
 * Remote players' cars get the same look from the terrain under them (src/drive/crash.ts styleRemote).
 */
import * as THREE from "three";
import type { VehicleState } from "../sim/driveTypes";
import { vehicleSink, VEHICLE_SPECS, wheelPositions } from "../sim/vehicle";
import type { VehicleModel } from "./models";

const BERM_GEO = new THREE.SphereGeometry(1, 10, 5, 0, Math.PI * 2, 0, Math.PI / 2);
const BERM_MAT = new THREE.MeshLambertMaterial({ color: 0xeef3fa });
const V = new THREE.Vector3();
const WP: number[] = [];

interface SinkLook {
  berms: THREE.Mesh[];
  stuckT: number;
}

/** 4 wheel berms + 1 bow wave in front, children of the model root (made once per model). */
function sinkLook(m: VehicleModel, v: VehicleState): SinkLook {
  const ud = m.root.userData as { sink?: SinkLook };
  if (ud.sink) return ud.sink;
  const sp = VEHICLE_SPECS[v.kind];
  const berms: THREE.Mesh[] = [];
  const hw = sp.wid / 2 - 0.08;
  const hl = sp.wheelbase / 2;
  for (const [x, z] of [
    [-hw, -hl],
    [hw, -hl],
    [-hw, hl],
    [hw, hl],
    [0, -sp.len / 2 - 0.15],
  ] as const) {
    const b = new THREE.Mesh(BERM_GEO, BERM_MAT);
    b.position.set(x, 0, z);
    b.visible = false;
    m.root.add(b);
    berms.push(b);
  }
  return (ud.sink = { berms, stuckT: v.stuckT });
}

/**
 * After place(): lower the model, size the berms, and spray snow from spinning wheels.
 * puff(at, vx, vy, vz, life) = the drive system's snow puff pool.
 */
export function applySink(
  m: VehicleModel,
  v: VehicleState,
  dt: number,
  puff: (at: THREE.Vector3, vx: number, vy: number, vz: number, life: number) => void,
): void {
  const s = vehicleSink(v);
  if (s <= 0 && !(m.root.userData as { sink?: SinkLook }).sink) return;
  const lk = sinkLook(m, v);
  m.root.position.y -= s;
  const sp = VEHICLE_SPECS[v.kind];
  const k = Math.min(1, s / 0.3);
  const car = v.kind !== "snowmobile" && v.kind !== "kicksled" && v.kind !== "snowcat";
  for (let i = 0; i < lk.berms.length; i++) {
    const b = lk.berms[i];
    b.visible = s > 0.03 && (car || i === 4);
    if (!b.visible) continue;
    const bow = i === 4;
    // the berm sits on the original snow surface (the root is lowered by s)
    b.position.y = s - 0.02;
    b.scale.set(bow ? sp.wid * 0.55 : 0.42 + 0.1 * k, (bow ? 0.22 : 0.16) * k + 0.03, bow ? 0.45 : 0.55 + 0.15 * k);
  }
  // wheels spinning while stuck (stuckT climbs only while throttling in deep snow)
  const spinning = v.stuckT > lk.stuckT + 1e-4 && Math.abs(v.speed) < 1.5;
  lk.stuckT = v.stuckT;
  if (spinning && dt > 0 && Math.random() < dt * 30) {
    wheelPositions(v, WP);
    const back = v.kind === "snowmobile" ? 1 : 2 + (Math.random() < 0.5 ? 1 : 0); // rear wheels / track throw it
    const i = v.kind === "snowmobile" ? 2 : back;
    const fx = -Math.sin(v.yaw),
      fz = -Math.cos(v.yaw);
    const dir = v.speed < -0.1 ? 1 : -1; // thrown backwards from the drive direction
    V.set(WP[i * 2], m.root.position.y + s + 0.1, WP[i * 2 + 1]);
    puff(
      V,
      fx * dir * (2 + Math.random() * 2) + (Math.random() - 0.5),
      1.5 + Math.random() * 1.5,
      fz * dir * (2 + Math.random() * 2) + (Math.random() - 0.5),
      0.7,
    );
  }
}
