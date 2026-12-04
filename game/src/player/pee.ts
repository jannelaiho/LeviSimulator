/**
 * Render / input side of sim/pee.ts: the E "Pee" action (lowest priority: doors, NPCs, vehicles win),
 * witnesses for the command (people within ~10 m, an officer within ~16 m, other players), a little steam
 * and a yellow patch in the snow (a small capped pool that fades after a while), and the wire emote
 * (PEE_EMOTE in flags bits 20..23) so other players see the pose and leave their own patch.
 *
 * main.ts: construct after Wheels (it chains net.emoteBits), call update() each frame.
 */
import * as THREE from "three";
import { bladderOf, canPee, PEE_DUR, PEE_SHOW, type SimState } from "../sim";
import type { World } from "../types";
import type { NpcSystem } from "../npc";
import type { Net } from "../net";
import type { PeeAct } from "../sim/pee";
import { registerAction } from "./actions";
import { emoteFromBits, emoteToBits, PEE_EMOTE } from "./emotes";

export interface PeeOptions {
  scene: THREE.Scene;
  world: World;
  npcs: NpcSystem;
  net: Net;
  getState: () => SimState;
}

/** above this the action outranks the snowball scoop (src/player/crime.ts, 120) */
const PEE_URGENT = 70;
const SEEN_R = 10;
const POLICE_R = 16;
const MAX_PATCHES = 24;
/** seconds a patch stays before fading out (real time) */
const PATCH_LIFE = 600;
const STEAM = 24;

function blobTexture(): THREE.Texture {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d")!;
  // a few overlapping soft blobs: irregular, not a perfect circle
  const blob = (x: number, y: number, r: number, a: number) => {
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, `rgba(255,255,255,${a})`);
    gr.addColorStop(0.6, `rgba(255,255,255,${a * 0.6})`);
    gr.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = gr;
    g.fillRect(0, 0, 64, 64);
  };
  blob(32, 32, 22, 0.8);
  blob(26, 36, 14, 0.5);
  blob(38, 27, 12, 0.45);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function steamTexture(): THREE.Texture {
  const c = document.createElement("canvas");
  c.width = c.height = 32;
  const g = c.getContext("2d")!;
  const gr = g.createRadialGradient(16, 16, 1, 16, 16, 15);
  gr.addColorStop(0, "rgba(255,255,255,0.8)");
  gr.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = gr;
  g.fillRect(0, 0, 32, 32);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

interface Patch {
  m: THREE.Mesh;
  age: number;
  grow: number;
  size: number;
}

interface Puff {
  s: THREE.Sprite;
  t: number;
  life: number;
  vx: number;
  vz: number;
}

export class PeeGlue {
  readonly group = new THREE.Group();
  private patches: Patch[] = [];
  private nextPatch = 0;
  private puffs: Puff[] = [];
  private nextPuff = 0;
  private geo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  private patchMat: THREE.MeshLambertMaterial;
  /** local pee act already given a patch */
  private lastAct: PeeAct | null = null;
  /** remote id -> seconds into its pee (-1 = not peeing) */
  private remote = new Map<number, number>();

  constructor(private o: PeeOptions) {
    this.group.name = "pee";
    o.scene.add(this.group);
    this.patchMat = new THREE.MeshLambertMaterial({
      map: blobTexture(), color: 0xf2d455, emissive: 0x3a3006, transparent: true, opacity: 0.85, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
    });
    const smap = steamTexture();
    for (let i = 0; i < STEAM; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: smap, color: 0xeef2f6, transparent: true, depthWrite: false, opacity: 0 }));
      s.visible = false;
      this.group.add(s);
      this.puffs.push({ s, t: 0, life: 1, vx: 0, vz: 0 });
    }

    // E: "Pee" (on foot outdoors, once it's getting urgent-ish). Two entries: below the snowball scoop (120)
    // while it can wait, above it once it can't; everything else (doors, NPCs, vehicles, lifts) wins.
    const urgent = (s: SimState) => bladderOf(s) >= PEE_URGENT;
    registerAction({
      id: "pee",
      priority: 110,
      label: (s) => (bladderOf(s) >= PEE_SHOW && !urgent(s) && canPee(s) ? "Pee" : null),
      run: (s, c) => void c.push({ type: "pee", ...this.witnesses(s) }),
    });
    registerAction({
      id: "pee:urgent",
      priority: 130,
      label: (s) => (urgent(s) && canPee(s) ? "Pee" : null),
      run: (s, c) => void c.push({ type: "pee", ...this.witnesses(s) }),
    });

    // while going: E does nothing (no snowball scooping mid-stream), no prompt
    registerAction({ id: "pee:busy", priority: 135, label: (s) => (s.player.pee && !s.interior ? "" : null), run: () => {} });

    // wire: other players see the pose (wheels.ts owns emoteBits; chain it)
    const prev = o.net.emoteBits;
    o.net.emoteBits = () => (o.getState().player.pee && !o.getState().interior ? emoteToBits(PEE_EMOTE) : prev?.() ?? 0);
  }

  /** Who can see you right now (render-side NPCs / officers / other players). */
  witnesses(s: SimState): { seen: number; police: boolean } {
    const p = s.player;
    let seen = 0;
    let police = false;
    for (const b of this.o.npcs.bodies) {
      if (b.kind === "deer") continue;
      const d = Math.hypot(b.x - p.x, b.z - p.z);
      if (this.o.npcs.police.isOfficer(b)) {
        if (d < POLICE_R) police = true;
      } else if (d < SEEN_R && b.role !== "driver") seen++;
    }
    for (const r of this.o.net.remotes.map.values()) {
      const c = r.cur;
      if (c && c.mode !== "inside" && !c.interior && Math.hypot(c.x - p.x, c.z - p.z) < SEEN_R) seen++;
    }
    return { seen, police };
  }

  update(dt: number, s: SimState): void {
    if (!(dt > 0)) return;
    // local
    const p = s.player;
    const act = !s.interior && p.mode === "walk" ? p.pee ?? null : null;
    if (act) this.going(p.x, p.z, p.yaw, act.t, dt, act !== this.lastAct, () => (this.lastAct = act));
    // remote players
    for (const [id, r] of this.o.net.remotes.map) {
      const c = r.cur;
      const on = !!c && c.mode === "walk" && !c.interior && emoteFromBits(c.flags) === PEE_EMOTE;
      const t = this.remote.get(id) ?? -1;
      if (!on) {
        if (t >= 0) this.remote.set(id, -1);
        continue;
      }
      const nt = t < 0 ? 0 : t + dt;
      this.remote.set(id, nt);
      this.going(c!.x, c!.z, c!.yaw, nt, dt, t >= 0 && t < 0.8 && nt >= 0.8, null, id);
    }
    for (const id of this.remote.keys()) if (!this.o.net.remotes.map.has(id)) this.remote.delete(id);

    // patches grow while fresh, fade at the end of their life
    for (const q of this.patches) {
      if (!q.m.visible) continue;
      q.age += dt;
      if (q.grow < 1) q.grow = Math.min(1, q.grow + dt / (PEE_DUR * 0.8));
      const sc = q.size * (0.35 + 0.65 * q.grow);
      q.m.scale.set(sc, 1, sc * 0.8);
      const fade = Math.min(1, (PATCH_LIFE - q.age) / 30);
      if (fade <= 0) q.m.visible = false;
      else (q.m.userData.mat as THREE.MeshLambertMaterial).opacity = 0.85 * fade;
    }
    // steam
    for (const f of this.puffs) {
      if (!f.s.visible) continue;
      f.t += dt;
      const u = f.t / f.life;
      if (u >= 1) {
        f.s.visible = false;
        continue;
      }
      f.s.position.x += f.vx * dt;
      f.s.position.z += f.vz * dt;
      f.s.position.y += 0.35 * dt;
      const sz = 0.18 + 0.45 * u;
      f.s.scale.set(sz, sz, 1);
      (f.s.material as THREE.SpriteMaterial).opacity = 0.32 * Math.min(1, u * 5) * (1 - u);
    }
  }

  /** someone is peeing at (x, z) facing yaw, t s in: steam; a patch once (newPatch) */
  private going(x: number, z: number, yaw: number, t: number, dt: number, newPatch: boolean, mark: (() => void) | null, rid = 0): void {
    const gx = x - Math.sin(yaw) * 0.55;
    const gz = z - Math.cos(yaw) * 0.55;
    const gy = this.o.world.heightAt(gx, gz);
    if (!Number.isFinite(gy)) return;
    if (mark ? newPatch && t >= 0.8 : newPatch) {
      mark?.();
      this.patch(gx, gz, gy, rid ? 0.75 + (rid % 3) * 0.05 : 0.8);
    }
    if (t < 0.7) return;
    if (Math.random() > dt / (rid ? 0.4 : 0.22)) return;
    const f = this.puffs[this.nextPuff++ % STEAM];
    f.s.position.set(gx + (Math.random() - 0.5) * 0.2, gy + 0.05, gz + (Math.random() - 0.5) * 0.2);
    f.vx = (Math.random() - 0.5) * 0.12;
    f.vz = (Math.random() - 0.5) * 0.12;
    f.t = 0;
    f.life = 1.3 + Math.random() * 0.7;
    f.s.visible = true;
  }

  private patch(x: number, z: number, y: number, size: number): void {
    let q = this.patches[this.nextPatch % MAX_PATCHES];
    if (!q) {
      const mat = this.patchMat.clone();
      const m = new THREE.Mesh(this.geo, mat);
      m.userData.mat = mat;
      m.renderOrder = 2;
      this.group.add(m);
      q = { m, age: 0, grow: 0, size };
      this.patches.push(q);
    }
    this.nextPatch++;
    q.age = 0;
    q.grow = 0;
    q.size = size;
    // sit on the slope: tilt to the terrain normal from neighbouring heights
    const h = this.o.world.heightAt.bind(this.o.world);
    const nx = h(x - 0.3, z) - h(x + 0.3, z);
    const nz = h(x, z - 0.3) - h(x, z + 0.3);
    q.m.position.set(x, y + 0.04, z);
    q.m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(nx, 0.6, nz).normalize());
    q.m.rotateY(Math.random() * Math.PI);
    q.m.visible = true;
  }
}
