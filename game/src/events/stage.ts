import * as THREE from "three";
import type { NpcSystem } from "../npc";
import type { Outfit } from "../npc/look";
import type { Look } from "../npc/rig";
import type { Rng } from "../npc/rng";
import type { Role } from "../npc/talk";
import type { World } from "../types";
import { smooth01 } from "../math.ts";
import { MARKET_SOLIDS } from "../season/marketSolids";
import { keyText } from "../ui/keyLayout";
import { onTouch } from "../ui/touchTexts";
import { touchesSolid } from "../world/standingRoom";
import { solidsOf } from "../world/thinSolids";
import { Actors, type Act, type Actor, type Clearing } from "./actors";
import { Sprites } from "./fx";
import type { Places } from "./places";
import { EventProps } from "./props";
import { settleWatchers } from "./watchers";

export const NEAR = 600;
export const C = (h: string) => new THREE.Color(h);
export const yawOf = (dx: number, dz: number) => Math.atan2(-dx, -dz);
const watchers: Actor[] = [];

/** What every happening is drawn with: its people, props, flames and shouts, and this frame's time and camera. */
export class Stage {
  readonly actors = new Actors();
  readonly props = new EventProps();
  readonly flames = new Sprites(160, true, "ev-flames");
  readonly puffs = new Sprites(220, false, "ev-puffs");
  readonly camPos = new THREE.Vector3();
  readonly frustum = new THREE.Frustum();
  time = 0;
  dt = 0;
  frame = 0;
  quiet = false;
  private readonly pv = new THREE.Matrix4();
  private readonly hooted = new Set<string>();

  constructor(
    readonly world: World,
    readonly npcs: NpcSystem,
    readonly places: Places,
  ) {}

  begin(dt: number, camera: THREE.Camera, paused: boolean): void {
    if (!paused) this.time += dt;
    camera.getWorldPosition(this.camPos);
    this.frame++;
    this.dt = paused ? 0 : Math.min(dt, 0.1);
    camera.updateMatrixWorld();
    this.frustum.setFromProjectionMatrix(this.pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    this.actors.begin();
    this.clearing.dt = this.dt;
    this.clearing.market = solidsOf(MARKET_SOLIDS);
    this.props.setViewer(this.camPos);
    this.props.begin(this.dt);
    this.flames.begin();
    this.puffs.begin();
  }

  end(viewHeight: number): void {
    this.actors.end();
    this.props.end();
    this.flames.end(viewHeight);
    this.puffs.end(viewHeight);
  }

  readonly y = (x: number, z: number): number => this.world.heightAt(x, z);

  say(text: string, x: number, y: number, z: number, small = true): void {
    if (this.quiet) return;
    if (Math.hypot(x - this.camPos.x, z - this.camPos.z) > 60) return;
    this.npcs.bubbles.say(text, new THREE.Vector3(x, y, z), { small, seconds: 2.6 });
  }

  chant(key: string, lines: readonly string[], x: number, y: number, z: number, every = 4): void {
    const k = Math.floor(this.time / every);
    const tag = `${key}:${k}`;
    if (this.hooted.has(tag)) return;
    this.hooted.add(tag);
    if (this.hooted.size > 300) this.hooted.clear();
    let h = 0;
    for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) | 0;
    this.say(keyText(onTouch(lines[Math.abs(h + k) % lines.length])), x, y, z);
  }

  readonly solid = (x: number, z: number, r: number): boolean => touchesSolid(this.world, x, z, r);

  readonly clearing: Clearing = { solid: this.solid, heightAt: this.y, market: undefined, dt: 0 };

  setClear(a: Actor, x: number, z: number, yaw: number, act: Act, speed = 0, sunk = 0): void {
    this.actors.setClear(a, x, z, yaw, act, speed, this.clearing, sunk);
  }

  spectators(
    key: string,
    n: number,
    cx: number,
    cz: number,
    rIn: number,
    rOut: number,
    age: number,
    act: Act,
    face: [number, number] | null,
    outfit: Outfit = "street",
    role: Role = "tourist",
    tweak?: (l: Look, r: Rng) => void,
    solid = this.solid,
  ): void {
    if (this.actors.ghost) return;
    const w = this.world;
    const k = Math.round(n * (0.6 + 0.4 * Math.min(1, (this.npcs as { stats(): { budget: number } }).stats?.().budget ?? 1)));
    for (let i = 0; i < k; i++) watchers[i] = this.actors.get(`${key}:c${i}`, i % 5 === 4 ? "ski" : outfit, role, tweak);
    settleWatchers(watchers, k, n, cx, cz, rIn, rOut, solidsOf(MARKET_SOLIDS), solid);
    for (let i = 0; i < k; i++) {
      const a = watchers[i];
      const { x: tx, z: tz, fromX: sx, fromZ: sz } = a.watching!.place;
      const wayRound = Math.max(1, Math.hypot(tx - sx, tz - sz) / rOut);
      const arrive = (2 + (i % 7) * 0.8) * wayRound;
      const f = smooth01(age / arrive);
      const x = sx + (tx - sx) * f,
        z = sz + (tz - sz) * f;
      const fx = face ? face[0] : cx,
        fz = face ? face[1] : cz;
      if (f < 1) this.actors.set(a, x, w.heightAt(x, z), z, yawOf(tx - sx, tz - sz), "walk", 1.4);
      else this.actors.set(a, x, w.heightAt(x, z), z, yawOf(fx - x, fz - z), i % 3 === 0 ? "cheer" : act);
    }
  }
}
