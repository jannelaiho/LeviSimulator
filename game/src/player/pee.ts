/**
 * Render / input side of sim/pee.ts: the E "Pee" action (lowest priority: doors, NPCs, vehicles win),
 * witnesses for the command (people within ~10 m, an officer within ~16 m, other players), a little steam
 * and a yellow patch in the snow (a small capped pool that fades after a while), and the wire emote
 * (PEE_EMOTE in flags bits 20..23) so other players see the pose and leave their own patch.
 *
 * (pee) More fun:
 *  - snow writing: a thin stream arc to the aim point (PeeAct.ax / az, steered with WASD in the sim) and a
 *    trail of small yellow marks that fades after PATCH_LIFE. Other players' strokes arrive over the quest
 *    relay (protocol.ts PEE_QID: "mark" batches of points, "done" with the reach) and are drawn the same way.
 *  - distance contest: two players finishing close together within CONTEST_S get a result each (sim cmd vs).
 *  - lamp posts: hitting one with the stream -> sim cmd lamp; below -20 °C a little amber icicle.
 *  - NPC reactions (Finnish one-liners) to a pee in sight, and to you bursting (bladder >= PEE_BURST).
 *  - the pee dance (avatar emote chain) while bursting and standing still, or queueing for a WC.
 *  - fresh yellow snow keeps steaming for a little while.
 *
 * main.ts: construct after Wheels (it chains net.emoteBits / avatar.emote) and after the quests (it chains
 * net.onQuest), call update() each frame.
 */
import * as THREE from "three";
import { bladderOf, canPee, PEE_BURST, PEE_DUR, PEE_URGENT, tempC, type SimState } from "../sim";
import type { World } from "../types";
import type { NpcSystem } from "../npc";
import type { Body } from "../npc/common";
import type { Net } from "../net";
import type { PeeAct, PeeCommand } from "../sim/pee";
import type { Command } from "../sim/types";
import { PEE_PTS_PER_STR, PEE_QID, peeDecode, peeEncode } from "../net/protocol";
import { propsRegistry } from "../world/props";
import { focusEId, registerAction } from "./actions";
import type { Avatar } from "./avatar";
import type { InteriorSystem } from "../interiors";
import { emoteFromBits, emoteToBits, PEE_EMOTE, peeDancePose } from "./emotes";
import { PeeOffer, peeOfferLabel, peeUrgentLabel } from "./peeOffer";

export interface PeeOptions {
  scene: THREE.Scene;
  world: World;
  npcs: NpcSystem;
  net: Net;
  getState: () => SimState;
  /** (pee) for the pee dance (optional) */
  avatar?: Avatar;
  /** (pee) indoors: the pee dance while queueing for the WC (life.pFight chain) */
  interiors?: InteriorSystem;
  /** (pee) queue a sim command outside the E action (contest results, lamp post) */
  push?: (c: Command) => void;
  /** (pee wheel) the emote wheel (hold Y): adds "Pee" / "Zip up" (src/player/wheels.ts emoteExtras) */
  wheels?: { emoteExtras: { slot: (s: SimState) => import("../ui/radialWheel").WheelSlot; run: () => void }[] };
  /** (pee wheel) one-line feedback when the wheel can't start it here */
  toast?: (text: string) => void;
}

const SEEN_R = 10;
const POLICE_R = 16;
const MAX_PATCHES = 24;
/** seconds a patch stays before fading out (real time) */
const PATCH_LIFE = 600;
const STEAM = 32;
/** (pee) snow-writing marks */
const MAX_DOTS = 3000;
const DOT_STEP = 0.025;
const DOT_SIZE = 0.11;
/** (pee) send stroke batches this often (s) */
const SEND_EVERY = 0.6;
/** (pee) distance contest: finish within this many seconds and metres of each other */
const CONTEST_S = 12;
const CONTEST_R = 9;
/** (pee) fresh yellow snow steams this long (s) */
const WARM_S = 40;

const WITNESS_LINES = [
  "Hyi!",
  "Ei täällä! (Not here!)",
  "Siis oikeesti? (Seriously?)",
  "No voi pyhä sylvi.",
  "Älä syö keltaista lunta. (Don't eat yellow snow.)",
  "Kuvaanks mä tän? (Should I film this?)",
  "Tsemppiä. (Hang in there.)",
  "Turisti…",
];
const POLICE_LINES = ["Hei! Järjestyslaki!", "Poliisi. Lopeta tuo. (Stop that.)", "No niin. Henkkarit. (ID, please.)"];
const BURST_LINES = [
  "Vessa on tuolla. (The loo's over there.)",
  "Pissahätä? (Need to pee?)",
  "Pidätä, pidätä! (Hold it, hold it!)",
  "Ei se siitä naurata. (Not funny, is it.)",
  "Kohta tulee… (Any second now…)",
];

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

/** (pee) one stream being drawn (local = id 0, or a remote player) */
interface Stream {
  line: THREE.Line;
  pos: Float32Array;
  /** last mark dropped (world) */
  lx: number;
  lz: number;
  lt: number;
  /** remote: queued world points (x, z pairs) to play back, playback rate (pts/s), last message time */
  q: number[];
  rate: number;
  acc: number;
  rx: number;
  rz: number;
  seen: number;
}

interface Done {
  id: number;
  nick: string;
  x: number;
  z: number;
  reach: number;
  t: number;
}

const ARC_N = 16;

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

  // ---- (pee) snow writing
  private dots: THREE.InstancedMesh;
  private dotAlpha: THREE.InstancedBufferAttribute;
  private dotAge = new Float32Array(MAX_DOTS);
  private nextDot = 0;
  private dotCount = 0;
  private fadeT = 0;
  private streams = new Map<number, Stream>();
  private arcMat = new THREE.LineBasicMaterial({ color: 0xf1e3a0, transparent: true, opacity: 0.55, depthWrite: false });
  /** local act being drawn / sent, stroke points waiting to go out (world x, z) */
  private drawAct: PeeAct | null = null;
  private outPts: number[] = [];
  private sendT = 0;
  private lampAct: PeeAct | null = null;
  private dones: Done[] = [];
  private myDone: Done | null = null;
  private contested = new Set<string>();
  /** warm spots that keep steaming: x, y, z, age */
  private warm: number[][] = [];
  private icicles: { m: THREE.Mesh; age: number }[] = [];
  private nextIcicle = 0;
  private burstT = 8;
  private witnessAct: PeeAct | null = null;
  /** the early "Pee" on the prompt line: now and then, quiet in between */
  private offer = new PeeOffer();
  private clock = 0;
  private v3 = new THREE.Vector3();

  constructor(private o: PeeOptions) {
    this.group.name = "pee";
    o.scene.add(this.group);
    this.patchMat = new THREE.MeshLambertMaterial({
      map: blobTexture(),
      color: 0xf2d455,
      emissive: 0x3a3006,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    });
    const smap = steamTexture();
    for (let i = 0; i < STEAM; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: smap, color: 0xeef2f6, transparent: true, depthWrite: false, opacity: 0 }));
      s.visible = false;
      this.group.add(s);
      this.puffs.push({ s, t: 0, life: 1, vx: 0, vz: 0 });
    }

    // (pee) snow-writing marks: one instanced mesh, per-mark alpha attribute for the fade
    const dotMat = new THREE.MeshLambertMaterial({
      map: this.patchMat.map,
      color: 0xf2cc2c,
      emissive: 0x5c4700,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -5,
      polygonOffsetUnits: -5,
    });
    dotMat.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader
        .replace("#include <common>", "#include <common>\nattribute float aA;\nvarying float vA;")
        .replace("#include <begin_vertex>", "#include <begin_vertex>\nvA = aA;");
      sh.fragmentShader = sh.fragmentShader
        .replace("#include <common>", "#include <common>\nvarying float vA;")
        .replace("#include <dithering_fragment>", "#include <dithering_fragment>\ngl_FragColor.a *= vA;");
    };
    const dg = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    this.dotAlpha = new THREE.InstancedBufferAttribute(new Float32Array(MAX_DOTS), 1);
    this.dotAlpha.setUsage(THREE.DynamicDrawUsage);
    dg.setAttribute("aA", this.dotAlpha);
    this.dots = new THREE.InstancedMesh(dg, dotMat, MAX_DOTS);
    this.dots.count = 0;
    this.dots.frustumCulled = false;
    this.dots.renderOrder = 3;
    this.dots.name = "pee-writing";
    this.group.add(this.dots);

    // E: "Pee" (on foot outdoors, once it's getting urgent-ish). Two entries: below the snowball scoop (120)
    // while it can wait, above it once it can't; everything else (doors, NPCs, vehicles, lifts) wins. The first one is
    // offered now and then and off E in between (src/player/peeOffer.ts): it would be on offer everywhere outdoors.
    registerAction({
      id: "pee",
      priority: 110,
      label: (s) => peeOfferLabel(s, this.offer.shown),
      run: (s, c) => void c.push({ type: "pee", ...this.witnesses(s) }),
    });
    registerAction({
      id: "pee:urgent",
      priority: 130,
      label: peeUrgentLabel,
      run: (s, c) => void c.push({ type: "pee", ...this.witnesses(s) }),
    });

    // while going: (pee) E stops (WASD writes); nothing else on E mid-stream (no snowball scooping)
    registerAction({
      id: "pee:busy",
      priority: 135,
      label: (s) => (s.player.pee && !s.interior ? (s.player.pee.auto ? "" : "Zip up · WASD: write") : null),
      run: (s, c) => void (s.player.pee && !s.player.pee.auto && c.push({ type: "pee", stop: true })),
    });

    // (pee wheel) the emote wheel (hold Y): "Pee" any time it's possible (not only once the E prompt shows), "Zip up" mid-stream
    const why = (s: SimState): string | null => {
      const p = s.player;
      if (s.interior) return "find the WC";
      if (p.mode !== "walk") return "on your own two feet first";
      if (!canPee(s)) return "not right now";
      if (bladderOf(s) < 8) return "nothing to give";
      return null;
    };
    o.wheels?.emoteExtras.push({
      slot: (s) =>
        s.player.pee && !s.interior
          ? { icon: "💦", label: "Zip up" }
          : { icon: "💦", label: "Pee", sub: why(s) ?? (bladderOf(s) >= PEE_URGENT ? "urgently" : "write your name") },
      run: () => {
        const s = o.getState();
        if (s.player.pee && !s.interior) {
          if (!s.player.pee.auto) o.push?.({ type: "pee", stop: true });
          return;
        }
        const w = why(s);
        if (w) return void o.toast?.(`💦 ${w[0].toUpperCase()}${w.slice(1)}.`);
        o.push?.({ type: "pee", ...this.witnesses(s) });
      },
    });

    // wire: other players see the pose (wheels.ts owns emoteBits; chain it)
    const prev = o.net.emoteBits;
    o.net.emoteBits = () => (o.getState().player.pee && !o.getState().interior ? emoteToBits(PEE_EMOTE) : (prev?.() ?? 0));

    // (pee) strokes + contest results from other players (quest relay, qid "pee"); the rest goes on
    const prevQ = o.net.onQuest;
    o.net.onQuest = (id, nick, op, qid, data) => {
      if (qid === PEE_QID) this.receive(id, nick, op, data);
      else prevQ?.(id, nick, op, qid, data);
    };

    // (pee) the pee dance: bursting and standing still outdoors, or waiting in a WC queue
    if (o.avatar) {
      const prevEm = o.avatar.emote;
      o.avatar.emote = (t, mode, time) => {
        const em = prevEm?.(t, mode, time) ?? null;
        if (em != null) return em;
        const s = o.getState();
        const p = s.player;
        const queued = s.pee?.queue != null && mode === "inside" && !!s.interior && (s.interior.seat ?? -1) < 0;
        const burst = mode === "walk" && !s.interior && !p.pee && bladderOf(s) >= PEE_BURST && p.grounded && Math.hypot(p.vx, p.vz) < 0.4;
        return queued || burst ? peeDancePose(t, time) : null;
      };
    }
    // indoors: the room draws its own figure (src/interiors/life.ts); dance in the WC queue while standing still
    if (o.interiors) {
      const life = o.interiors.lifeView;
      const prevP = life.pFight;
      let lx = NaN,
        lz = NaN;
      life.pFight = (pose, d, t, look) => {
        const snap = prevP ? prevP(pose, d, t, look) : false;
        const s = o.getState();
        const i = s.interior;
        const still = !!i && Math.abs(i.x - lx) < 0.002 && Math.abs(i.z - lz) < 0.002;
        if (i) (lx = i.x), (lz = i.z);
        if (!snap && i && i.seat < 0 && s.pee?.queue != null && still) peeDancePose(pose, performance.now() / 1000);
        return snap;
      };
    }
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
    this.clock += dt;
    this.offer.update(s, this.clock, focusEId() === "pee");
    // local
    const p = s.player;
    const act = !s.interior && p.mode === "walk" ? (p.pee ?? null) : null;
    if (act) {
      const [ax, az] = this.aimWorld(p.x, p.z, p.yaw, act);
      this.going(p.x, p.z, p.yaw, act.t, dt, act !== this.lastAct, () => (this.lastAct = act), 0, ax, az);
      if (act !== this.witnessAct) {
        this.witnessAct = act;
        this.react(p.x, p.z);
      }
      this.writeLocal(s, act, p.x, p.y, p.z, p.yaw, ax, az, dt);
    } else if (this.drawAct) this.endLocal(s);
    this.burstBanter(s, dt);

    // remote players
    for (const [id, r] of this.o.net.remotes.map) {
      const c = r.cur;
      const on = !!c && c.mode === "walk" && !c.interior && emoteFromBits(c.flags) === PEE_EMOTE;
      const t = this.remote.get(id) ?? -1;
      const st = this.streams.get(id);
      if (!on) {
        if (t >= 0) this.remote.set(id, -1);
        if (st) {
          st.line.visible = false;
          // late strokes (the last batch after the pose ended): draw them straight away
          while (st.q.length >= 2) this.trail(st, st.q.shift()!, st.q.shift()!, 0.02, false);
          st.lx = st.lz = NaN;
        }
        continue;
      }
      const nt = t < 0 ? 0 : t + dt;
      this.remote.set(id, nt);
      const writing = !!st && performance.now() - st.seen < 1500;
      this.going(c!.x, c!.z, c!.yaw, nt, dt, t >= 0 && t < 0.8 && nt >= 0.8, null, id, writing ? st!.rx : NaN, writing ? st!.rz : NaN);
      if (st) this.playRemote(st, c!.x, c!.y, c!.z, c!.yaw, writing, dt);
    }
    for (const id of this.remote.keys()) if (!this.o.net.remotes.map.has(id)) this.remote.delete(id);
    for (const id of this.streams.keys())
      if (id !== 0 && !this.o.net.remotes.map.has(id)) {
        this.group.remove(this.streams.get(id)!.line);
        this.streams.delete(id);
      }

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
    this.fadeDots(dt);
    this.steamWarm(dt);
    for (const ic of this.icicles) {
      if (!ic.m.visible) continue;
      ic.age += dt;
      if (ic.age > PATCH_LIFE) ic.m.visible = false;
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

  /** (pee) aim point in the world for the local act (sim frame: ax right, az forward) */
  private aimWorld(x: number, z: number, yaw: number, a: PeeAct): [number, number] {
    const az = a.az ?? 0.55,
      ax = a.ax ?? 0;
    const fx = -Math.sin(yaw),
      fz = -Math.cos(yaw);
    const rx = Math.cos(yaw),
      rz = -Math.sin(yaw);
    return [x + fx * az + rx * ax, z + fz * az + rz * ax];
  }

  /** someone is peeing at (x, z) facing yaw, t s in: steam; a patch once (newPatch). (pee) gx/gz: where the stream lands */
  private going(x: number, z: number, yaw: number, t: number, dt: number, newPatch: boolean, mark: (() => void) | null, rid = 0, ax = NaN, az = NaN): void {
    const gx = Number.isFinite(ax) ? ax : x - Math.sin(yaw) * 0.55;
    const gz = Number.isFinite(az) ? az : z - Math.cos(yaw) * 0.55;
    const gy = this.o.world.heightAt(gx, gz);
    if (!Number.isFinite(gy)) return;
    if (mark ? newPatch && t >= 0.8 : newPatch) {
      mark?.();
      this.patch(gx, gz, gy, rid ? 0.75 + (rid % 3) * 0.05 : 0.8);
      this.warmSpot(gx, gy, gz);
    }
    if (t < 0.7) return;
    if (Math.random() > dt / (rid ? 0.4 : 0.22)) return;
    this.puff(gx, gy, gz);
  }

  private puff(x: number, y: number, z: number): void {
    const f = this.puffs[this.nextPuff++ % STEAM];
    f.s.position.set(x + (Math.random() - 0.5) * 0.2, y + 0.05, z + (Math.random() - 0.5) * 0.2);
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

  // ------------------------------------------------------------------ (pee) snow writing

  private stream(id: number): Stream {
    let st = this.streams.get(id);
    if (!st) {
      const pos = new Float32Array(ARC_N * 3);
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
      const line = new THREE.Line(g, this.arcMat.clone());
      line.frustumCulled = false;
      line.visible = false;
      line.renderOrder = 4;
      this.group.add(line);
      st = { line, pos, lx: NaN, lz: NaN, lt: 0, q: [], rate: 30, acc: 0, rx: NaN, rz: NaN, seen: 0 };
      this.streams.set(id, st);
    }
    return st;
  }

  /** the thin arc from the hips to (gx, gz) */
  private arc(st: Stream, x: number, y: number, z: number, yaw: number, gx: number, gz: number): void {
    const gy = this.o.world.heightAt(gx, gz);
    const ground = this.o.world.heightAt(x, z);
    const base = Number.isFinite(ground) ? Math.max(y, ground) : y;
    if (!Number.isFinite(gy)) {
      st.line.visible = false;
      return;
    }
    const sx = x - Math.sin(yaw) * 0.16,
      sz = z - Math.cos(yaw) * 0.16,
      sy = base + 0.86;
    const d = Math.hypot(gx - sx, gz - sz);
    const lift = 0.05 + 0.12 * d;
    const wob = Math.sin(performance.now() / 90) * 0.006;
    for (let i = 0; i < ARC_N; i++) {
      const u = i / (ARC_N - 1);
      st.pos[i * 3] = sx + (gx - sx) * u + wob * u;
      st.pos[i * 3 + 1] = sy + (gy + 0.01 - sy) * u * u + lift * 4 * u * (1 - u) * (1 - u);
      st.pos[i * 3 + 2] = sz + (gz - sz) * u;
    }
    (st.line.geometry.getAttribute("position") as THREE.BufferAttribute).needsUpdate = true;
    st.line.visible = true;
  }

  private writeLocal(s: SimState, act: PeeAct, x: number, y: number, z: number, yaw: number, ax: number, az: number, dt: number): void {
    const st = this.stream(0);
    if (this.drawAct !== act) {
      if (this.drawAct) this.endLocal(s);
      this.drawAct = act;
      this.outPts.length = 0;
      this.sendT = 0;
      st.lx = st.lz = NaN;
      this.myDone = null;
    }
    if (act.t < 0.35) {
      st.line.visible = false;
      return;
    }
    // the stream thins out at the very end
    (st.line.material as THREE.LineBasicMaterial).opacity = act.t > act.dur - 0.5 ? 0.55 * Math.max(0, (act.dur - act.t) / 0.5) : 0.55;
    this.arc(st, x, y, z, yaw, ax, az);
    if (act.t >= 0.6) this.trail(st, ax, az, dt, true);
    this.lampCheck(act, ax, az);
    this.sendT += dt;
    if (this.sendT >= SEND_EVERY || this.outPts.length >= PEE_PTS_PER_STR * 12) this.flush(x, z);
  }

  /** drop marks along the stream's landing point (s: stream, mine: queue them for the wire) */
  private trail(st: Stream, gx: number, gz: number, dt: number, mine: boolean): void {
    st.lt += dt;
    if (Number.isFinite(st.lx)) {
      const d = Math.hypot(gx - st.lx, gz - st.lz);
      if (d < DOT_STEP && st.lt < 0.25) return;
      // fill gaps (fast strokes / remote batches) so the line stays continuous
      const n = Math.min(8, Math.floor(d / DOT_STEP));
      for (let i = 1; i < n; i++) this.dot(st.lx + ((gx - st.lx) * i) / n, st.lz + ((gz - st.lz) * i) / n, 1);
    }
    this.dot(gx, gz, st.lt >= 0.25 ? 1.35 : 1);
    if (mine) this.outPts.push(gx, gz);
    st.lx = gx;
    st.lz = gz;
    st.lt = 0;
    if (Math.random() < 0.06) this.warmSpot(gx, this.o.world.heightAt(gx, gz), gz);
  }

  private dot(x: number, z: number, scale: number): void {
    const y = this.o.world.heightAt(x, z);
    if (!Number.isFinite(y)) return;
    const i = this.nextDot++ % MAX_DOTS;
    this.dotCount = Math.min(MAX_DOTS, this.dotCount + 1);
    const h = this.o.world.heightAt.bind(this.o.world);
    const nx = h(x - 0.2, z) - h(x + 0.2, z);
    const nz = h(x, z - 0.2) - h(x, z + 0.2);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion().setFromUnitVectors(this.v3.set(0, 1, 0), new THREE.Vector3(nx, 0.4, nz).normalize());
    q.multiply(new THREE.Quaternion().setFromAxisAngle(this.v3.set(0, 1, 0), Math.random() * Math.PI));
    const sz = DOT_SIZE * scale * (0.85 + Math.random() * 0.3);
    m.compose(new THREE.Vector3(x, y + 0.035, z), q, new THREE.Vector3(sz, 1, sz));
    this.dots.setMatrixAt(i, m);
    this.dots.instanceMatrix.needsUpdate = true;
    this.dotAge[i] = 0;
    this.dotAlpha.setX(i, 0.8);
    this.dotAlpha.needsUpdate = true;
    this.dots.count = this.dotCount;
  }

  private fadeDots(dt: number): void {
    this.fadeT += dt;
    if (this.fadeT < 0.5) return;
    const step = this.fadeT;
    this.fadeT = 0;
    let changed = false;
    for (let i = 0; i < this.dotCount; i++) {
      const age = (this.dotAge[i] += step);
      if (age > PATCH_LIFE - 60) {
        this.dotAlpha.setX(i, 0.8 * Math.max(0, (PATCH_LIFE - age) / 60));
        changed = true;
      }
    }
    if (changed) this.dotAlpha.needsUpdate = true;
  }

  /** send the queued stroke points (one "mark" message, up to 6 strings of 10 points) */
  private flush(x: number, z: number): void {
    this.sendT = 0;
    const pts = this.outPts;
    if (!pts.length) return;
    const net = this.o.net;
    if (!net.selfId) {
      pts.length = 0;
      return;
    }
    const ox = Math.round(x * 100),
      oz = Math.round(z * 100);
    const strs: string[] = [];
    let cur = "";
    // too many points: thin them out evenly (keeps the shape)
    const n = pts.length / 2;
    const every = Math.max(1, Math.ceil(n / (PEE_PTS_PER_STR * 6)));
    for (let i = 0; i < n; i += every) {
      const e = peeEncode(pts[i * 2] - ox / 100, pts[i * 2 + 1] - oz / 100);
      if (!e) continue;
      cur += e;
      if (cur.length >= PEE_PTS_PER_STR * 3) {
        strs.push(cur);
        cur = "";
      }
    }
    if (cur) strs.push(cur);
    pts.length = 0;
    if (strs.length) net.sendQuest("mark", PEE_QID, [ox, oz, ...strs.slice(0, 6)]);
  }

  /** the local act ended (finished, stopped, interrupted): last strokes, result for the contest */
  private endLocal(s: SimState): void {
    const a = this.drawAct!;
    this.drawAct = null;
    const st = this.streams.get(0);
    if (st) st.line.visible = false;
    const p = s.player;
    this.flush(p.x, p.z);
    const reach = Math.round((a.reach ?? 0) * 100);
    if (reach <= 0) return;
    this.myDone = { id: 0, nick: "", x: p.x, z: p.z, reach: reach / 100, t: performance.now() };
    if (this.o.net.selfId)
      this.o.net.sendQuest("done", PEE_QID, [
        Math.round(p.x * 100),
        Math.round(p.z * 100),
        Math.min(300, reach),
        Math.min(100_000, Math.round((a.drawn ?? 0) * 100)),
      ]);
    for (const d of this.dones) this.contest(d);
  }

  private receive(id: number, nick: string, op: string, data: unknown[]): void {
    if (id === this.o.net.selfId) return;
    const x = Number(data[0]) / 100,
      z = Number(data[1]) / 100;
    if (!Number.isFinite(x) || !Number.isFinite(z)) return;
    if (op === "mark") {
      const st = this.stream(id);
      const rel: number[] = [];
      for (let i = 2; i < data.length; i++) if (typeof data[i] === "string") peeDecode(data[i] as string, rel);
      if (st.q.length > 400) st.q.splice(0, st.q.length - 400);
      for (let i = 0; i < rel.length; i += 2) st.q.push(x + rel[i], z + rel[i + 1]);
      st.rate = Math.max(10, st.q.length / 2 / SEND_EVERY);
      st.seen = performance.now();
    } else if (op === "done") {
      const reach = Number(data[2]) / 100;
      if (!(reach > 0 && reach <= 3)) return;
      const d: Done = { id, nick, x, z, reach, t: performance.now() };
      this.dones = this.dones.filter((e) => e.id !== id && performance.now() - e.t < CONTEST_S * 1000);
      this.dones.push(d);
      this.contest(d);
    }
  }

  /** play a remote player's queued points back smoothly, with their arc */
  private playRemote(st: Stream, x: number, y: number, z: number, yaw: number, writing: boolean, dt: number): void {
    if (!writing && !st.q.length) {
      st.line.visible = false;
      st.lx = st.lz = NaN;
      return;
    }
    st.acc += dt * st.rate;
    while (st.acc >= 1 && st.q.length >= 2) {
      st.acc -= 1;
      const gx = st.q.shift()!,
        gz = st.q.shift()!;
      st.rx = gx;
      st.rz = gz;
      this.trail(st, gx, gz, 0.02, false);
    }
    if (!st.q.length) st.acc = 0;
    if (Number.isFinite(st.rx)) this.arc(st, x, y, z, yaw, st.rx, st.rz);
  }

  /** distance contest: a remote result vs mine, both fresh and close together (once per pair) */
  private contest(d: Done): void {
    const me = this.myDone;
    if (!me || Math.abs(me.t - d.t) > CONTEST_S * 1000 || Math.hypot(me.x - d.x, me.z - d.z) > CONTEST_R) return;
    const key = `${d.id}:${Math.round(d.t)}`;
    if (this.contested.has(key)) return;
    this.contested.add(key);
    const cmd: PeeCommand = { type: "pee", vs: { nick: d.nick || "someone", me: me.reach, them: d.reach } };
    this.o.push?.(cmd);
  }

  /** nearest standing lamp post within r of (x, z) (also handy from the debug console) */
  lampNear(x: number, z: number, r = 50): { x: number; y: number; z: number; r: number } | null {
    const props = propsRegistry.current;
    if (!props) return null;
    let best: { x: number; y: number; z: number; r: number } | null = null;
    let bd = r;
    for (const k of props.knockables()) {
      if (k.kind !== "lamp" || props.knockedDown(k.id)) continue;
      const d = Math.hypot(k.x - x, k.z - z);
      if (d < bd) (bd = d), (best = k);
    }
    return best;
  }

  /** the stream hits a standing lamp post: sim gag (once per act), an icicle when it's cold enough */
  private lampCheck(act: PeeAct, gx: number, gz: number): void {
    if (this.lampAct === act) return;
    const props = propsRegistry.current;
    if (!props) return;
    for (const k of props.knockables()) {
      if (k.kind !== "lamp" || Math.abs(k.x - gx) > 0.6 || Math.abs(k.z - gz) > 0.6) continue;
      if (Math.hypot(k.x - gx, k.z - gz) > k.r + 0.18 || props.knockedDown(k.id)) continue;
      this.lampAct = act;
      this.o.push?.({ type: "pee", lamp: true });
      if (tempC(this.o.getState()) <= -20) this.icicle(k.x, k.y, k.z, gx, gz, k.r);
      return;
    }
  }

  private icicle(x: number, y: number, z: number, fromX: number, fromZ: number, r: number): void {
    let ic = this.icicles[this.nextIcicle % 8];
    if (!ic) {
      const g = new THREE.ConeGeometry(0.035, 0.22, 7).rotateX(Math.PI);
      const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ color: 0xe8b84a, emissive: 0x3a2804, transparent: true, opacity: 0.8 }));
      this.group.add(m);
      ic = { m, age: 0 };
      this.icicles.push(ic);
    }
    this.nextIcicle++;
    // on the post's surface, facing whoever made it, at knee height
    const dx = fromX - x,
      dz = fromZ - z,
      d = Math.hypot(dx, dz) || 1;
    ic.m.position.set(x + (dx / d) * (r + 0.02), y + 0.42, z + (dz / d) * (r + 0.02));
    ic.m.visible = true;
    ic.age = 0;
  }

  private warmSpot(x: number, y: number, z: number): void {
    if (!Number.isFinite(y)) return;
    if (this.warm.length >= 12) this.warm.shift();
    this.warm.push([x, y, z, 0]);
  }

  /** fresh yellow snow keeps steaming a little, fading over WARM_S */
  private steamWarm(dt: number): void {
    for (let i = this.warm.length - 1; i >= 0; i--) {
      const w = this.warm[i];
      w[3] += dt;
      if (w[3] > WARM_S) {
        this.warm.splice(i, 1);
        continue;
      }
      const k = 1 - w[3] / WARM_S;
      if (Math.random() < dt * 1.6 * k * k) this.puff(w[0], w[1] - 0.03, w[2]);
    }
  }

  /** NPCs who see the start of a pee say something (Finnish, mostly) */
  private react(x: number, z: number): void {
    let best: { b: Body; d: number; cop: boolean } | null = null;
    for (const b of this.o.npcs.bodies) {
      if (b.kind === "deer" || b.role === "driver") continue;
      const cop = this.o.npcs.police.isOfficer(b);
      const d = Math.hypot(b.x - x, b.z - z);
      if (d > (cop ? POLICE_R : SEEN_R)) continue;
      if (!best || (cop && !best.cop) || (cop === best.cop && d < best.d)) best = { b, d, cop };
    }
    if (!best) return;
    const lines = best.cop ? POLICE_LINES : WITNESS_LINES;
    const b = best.b;
    window.setTimeout(
      () =>
        this.o.npcs.bubbles.say(lines[Math.floor(Math.random() * lines.length)], new THREE.Vector3(b.x, b.y + b.h + 0.3, b.z), { small: true, seconds: 2.8 }),
      700,
    );
  }

  /** bursting: now and then someone nearby comments */
  private burstBanter(s: SimState, dt: number): void {
    const p = s.player;
    if (bladderOf(s) < PEE_BURST || p.pee || s.interior || p.mode !== "walk") return;
    this.burstT -= dt;
    if (this.burstT > 0) return;
    this.burstT = 18 + Math.random() * 20;
    let best: Body | null = null;
    let bd = 7;
    for (const b of this.o.npcs.bodies) {
      if (b.kind === "deer" || b.role === "driver" || this.o.npcs.police.isOfficer(b)) continue;
      const d = Math.hypot(b.x - p.x, b.z - p.z);
      if (d < bd) (bd = d), (best = b);
    }
    if (best)
      this.o.npcs.bubbles.say(BURST_LINES[Math.floor(Math.random() * BURST_LINES.length)], new THREE.Vector3(best.x, best.y + best.h + 0.3, best.z), {
        small: true,
        seconds: 2.6,
      });
  }
}
