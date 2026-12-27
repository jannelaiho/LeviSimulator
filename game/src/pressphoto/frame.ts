import * as THREE from "three";
import type { AppContext } from "../features/context";
import type { SharedSkier } from "../npc/skiers";
import type { Body } from "../npc/common";
import type { BurstKind, BurstLog } from "../season/fireworks";
import { weather } from "../render/weather";
import { newYearShowing } from "../season/newYearNow";
import type { SimState } from "../sim/types";
import { AURORA_MIN, WX_MIN } from "../photogoals/rules";
import { eventKey, type Found, quality } from "./rules";

const FAR_M = 160;
/** what is seen from further away shines through the haze */
const FOG_FREE_M = 1000;
const SKIING_MS = 3;
const STEP_M = 0.6;
const SKY_UP = 0.12;
const BURST_R = 30;
const ROCKET_R = 12;
const BURST_FAR = 2500;
const AT = new THREE.Vector3();
const LOOK = new THREE.Vector3();
const EYE = new THREE.Vector3();
const SPOT = new THREE.Vector3();
const BODIES: Body[] = [];

const BORN = new Float64Array(64);
let born = 0;
let newest: BurstLog | null = null;
let showClock = 0;

/** Sparks age by frame time, so a burst's age is counted the same way: a long frame, as the shot itself can be, leaves them in the sky. */
export function ageBursts(bursts: readonly BurstLog[], dt: number): void {
  showClock += dt;
  const n = bursts.length;
  let i = n;
  while (i > 0 && bursts[i - 1] !== newest) i--;
  for (; i < n; i++) BORN[born++ % BORN.length] = showClock;
  if (n) newest = bursts[n - 1];
}

/** How long the sparks of a burst stay bright enough to be a picture: most of their life in the show. */
const seenFor = (kind: BurstKind): number => (kind === "willow" ? 3.6 : kind === "palm" ? 2.2 : kind === "small" ? 1.1 : 1.7);

const isSkier = (b: Body): b is SharedSkier => "fallT" in b && "plough" in b;

function bodyKey(b: Body): string | null {
  if (b.kind === "deer") return "reindeer";
  if (b.kind === "bear" || b.kind === "moose") return b.kind;
  if (b.kind === "wild" || b.role === "dog" || b.role === "game") return null;
  if (b.fight && b.fight.mode !== "stagger") return "fight";
  if (!isSkier(b)) return null;
  return b.fallT > 0 ? "crash" : b.v >= SKIING_MS ? "skier" : null;
}

/** Whether a wall or the hill stands between the camera and a spot, leaving out the last `near` metres before it. */
function hidden(world: AppContext["world"], to: THREE.Vector3, near: number): boolean {
  LOOK.copy(to).sub(EYE);
  const d = LOOK.length();
  LOOK.multiplyScalar(1 / d);
  for (let t = STEP_M; t < d - near; t += STEP_M) {
    const x = EYE.x + LOOK.x * t,
      y = EYE.y + LOOK.y * t,
      z = EYE.z + LOOK.z * t;
    const h = y - world.heightAt(x, z);
    if (h < 0) return true;
    // shotBlocked takes a bench for a wall; a thrown thing's collision knows how high each solid really is
    if (world.shotBlocked?.(x, z, h) && world.collide(SPOT.set(x, y, z), 0.05, y, undefined, true)) return true;
  }
  return false;
}

/** Everything the paper would print that the camera sees now. */
export function inPicture(ctx: AppContext, s: SimState): Found[] {
  if (s.interior) return [];
  const { camera: cam, world, npcs } = ctx;
  const out = new Map<string, Found>();
  cam.updateMatrixWorld();
  EYE.setFromMatrixPosition(cam.matrixWorld);
  const half = 1 / cam.projectionMatrix.elements[5];
  const fog = ctx.scene.fog instanceof THREE.Fog ? ctx.scene.fog.far * 0.8 : FAR_M;

  const see = (key: string, title: string, x: number, y: number, z: number, r: number, far = FAR_M): void => {
    AT.set(x, y, z);
    const d = AT.distanceTo(EYE);
    if (d > (far > FOG_FREE_M ? far : Math.min(far, fog)) || d < 0.3) return;
    AT.applyMatrix4(cam.matrixWorldInverse);
    if (AT.z >= 0) return;
    AT.applyMatrix4(cam.projectionMatrix);
    const good = quality(r / d / half, AT.x, AT.y);
    if (!(good > (out.get(key)?.good ?? 0)) || hidden(world, AT.set(x, y, z), r)) return;
    out.set(key, { key, title, good });
  };

  for (const b of npcs.shootable(BODIES)) {
    const key = bodyKey(b);
    if (key) see(key, "", b.x, b.y + (key === "crash" ? 0.4 : b.h * 0.55), b.z, b.h / 2);
  }
  npcs.forest.eachAnimal((kind, x, y, z) => see(kind, "", x, y, z, kind === "reindeer" ? 0.7 : 0.35));
  for (const r of ctx.get("net").remotes.map.values()) if (r.visible) see("friend", "", r.head.x, r.head.y - 0.7, r.head.z, 0.9);
  const yeti = ctx.maybe("yeti");
  if (yeti?.active && yeti.rig.root.visible) {
    const p = yeti.rig.root.position;
    see("yeti", "", p.x, p.y + 1.2, p.z, 1.2);
  }
  const events = ctx.get("events");
  events.eachOnStage(s.time, (h, x, y, z, r, far) => see(eventKey(h.kind), h.title, x, y, z, r, far));

  const storm = weather.wxKind === "blizzard" && (weather.wxK ?? 0) >= WX_MIN;
  if (newYearShowing() && !storm && !events.rules.active(s.time, "fireworks")) {
    const { bursts } = ctx.get("season");
    const n = Math.min(bursts.length, born, BORN.length);
    for (let i = bursts.length - n; i < bursts.length; i++) {
      const b = bursts[i];
      if (showClock - BORN[(born - (bursts.length - i)) % BORN.length] < seenFor(b.kind))
        see("fireworks", "", b.x, b.y, b.z, b.kind === "small" ? ROCKET_R : BURST_R, BURST_FAR);
    }
  }

  cam.getWorldDirection(LOOK);
  if (LOOK.y > SKY_UP && weather.aurora >= AURORA_MIN) out.set("aurora", { key: "aurora", title: "", good: 1 });
  return [...out.values()];
}
