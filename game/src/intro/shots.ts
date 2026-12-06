// (intro2) The shot list. Each shot is a pure function of its own time t: it places the cast on the real map
// (bus route, front slope, a real kicker, the lit XC track, a fishing camp on a frozen lake, the après-ski club,
// the hotel door) and the camera, and says what the sky is doing. Locations are looked up from the world data at
// start-up, so the intro follows the map as the game changes.
// (intro3) These shots are built at their full length and then cut (compose / PLAN at the end): each takes a
// few beats of the score from an offset, with the new shots of src/intro/mayhem.ts in between.
import * as THREE from "three";
import type { Pt, World } from "../types";
import { busDrive } from "../events/busRoute";
import { Path } from "../events/places";
import { iceField } from "../sim/iceField";
import { bareLook } from "../npc/look";
import { crashPose, drunkOverlay, idlePose, mixPose, skiPose, stridePhase, walkPose } from "../npc/anim";
import { newPose } from "../npc/rig";
import { newXcAnim, xcPose } from "../npc/xcAnim";
import { applyEmote, congaPose } from "../player/emotes";
import { sledRidePose, SLED_ANCHOR } from "../player/ridePose";
import { skyNight } from "../drive/vehicleLook";
import { BlueWash, Car, Cast, Deer, Gear, rand, yawOf } from "./cast";
import { Particles, type EmitterSample } from "./particles";
import { easeInOut, easeOut, lerp, smooth } from "./camera";
import type { CardDef, CardMomentDef } from "./overlay";
import { DogTeam, Pack, Reki, Sleigh } from "./tourcast";
import { TOURS_ENABLED } from "../flags";
import { CARDS_ENABLED } from "../flags";
import { tourSites } from "../tours/sites";
import { curvatureAt, pathAt, type PathPt, type TPath } from "../tours/path";
import { benchPose, mushPose, reinsPose } from "../tours/pose";
import * as TM from "../tours/models";
import { makeLook } from "../npc/look";
import { Rng } from "../npc/rng";
import { lakeAt } from "../sim/iceField";
import type { Cue, MusicSeg } from "./audio";
import type { ScreenFx } from "./overlay";
import { buildMayhem } from "./mayhem";
import { BEAT, buildScore, type Form, type Note, type Sweep } from "./score";

export interface Wx {
  snow: number;
  cloud: number;
  activity: number;
  windX: number;
  windZ: number;
  visibility: number;
}

export interface Shot {
  name: string;
  dur: number;
  tod: number;
  wx: Wx;
  /** place everything for shot time t; returns the focus point (shadow box) */
  run(t: number): THREE.Vector3;
  start?: number;
  /** (intro3) screen effects at shot time t (drunk blur / double vision, black-out, a flash) */
  fx?: (t: number) => ShotFx;
}

/** (intro3) drunk 0..1 drives the game's drunk screen (src/player/effects.ts look) */
export type ShotFx = ScreenFx & { drunk?: number };

const WX = (o: Partial<Wx>): Wx => ({ snow: 0.15, cloud: 0.2, activity: 0.1, windX: 0.6, windZ: 0.3, visibility: 1, ...o });
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

/** Ballistic piece of gear: released at r0 with velocity v0, lands and slides to rest on the terrain. */
interface Piece {
  t0: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  spin: number;
  yaw: number;
}

export class Stage {
  readonly root = new THREE.Group();
  readonly cast: Cast;
  readonly cam: THREE.PerspectiveCamera;
  readonly shots: Shot[] = [];
  readonly cards: CardDef[] = [];
  readonly cues: Cue[] = [];
  readonly music: MusicSeg[] = [];
  titleAt = 0;
  total = 0;
  /** (intro2) the card beat's overlay window (cards switched on) */
  cardBeat: CardMomentDef | null = null;
  /** (intro3) the score (src/intro/score.ts) and its form (section starts in beats) */
  score: { notes: Note[]; sweeps: Sweep[] } | null = null;
  form: Form | null = null;
  /** (intro3) the props of the new shots (src/intro/props.ts), hidden between frames */
  readonly extras: { hide(): void }[] = [];
  /** (intro3) debug notes from the build (locations picked) */
  readonly info: string[] = [];
  // (intro2) the tours' moving parts (tours switched on) and the card pack (cards switched on)
  private team: DogTeam | null = null;
  private sleigh: Sleigh | null = null;
  private reki: Reki | null = null;
  private pack: Pack | null = null;
  private convoy: Car[] = [];
  private pp: PathPt = { x: 0, z: 0, tx: 1, tz: 0 };
  private bus: Car;
  police: Car;
  wash: BlueWash; // (intro2) the light bar's blue on the snow
  sled: Car;
  private taxi: Car;
  deer: Deer[];
  private gear: Gear;
  private holes: THREE.Group;
  parts: Particles[] = [];
  spray: Particles;
  puff: Particles;
  steam: Particles;
  splash: Particles;
  exhaust: Particles;
  emit: Record<string, ((time: number, out: EmitterSample) => void) | null> = {};
  focus = V();
  v = V();
  w = V();
  private o4 = [0, 0, 0, 0];
  private xc = newXcAnim();
  private hf: { heightAt(x: number, z: number): number } | null;

  constructor(
    readonly world: World,
    readonly low: boolean,
    aspect: number,
  ) {
    this.root.name = "intro";
    this.cam = new THREE.PerspectiveCamera(45, aspect, 0.3, 9000);
    this.cast = new Cast(low ? 16 : 26);
    this.root.add(this.cast.batch.group);
    this.bus = new Car("bus", "#1d4fa8", this.root);
    this.police = new Car("police", "#f4f6f8", this.root);
    this.wash = new BlueWash(this.root);
    this.sled = new Car("snowmobile", "#c8202a", this.root);
    this.taxi = new Car("taxi", "", this.root);
    this.deer = [new Deer(this.root, 1), new Deer(this.root, 0.92)];
    this.gear = new Gear(this.root, this.cast.hero.gear);
    this.holes = this.makeHoles();
    if (TOURS_ENABLED) {
      this.team = new DogTeam(this.root);
      this.sleigh = new Sleigh(this.root);
      this.reki = new Reki(this.root);
      // the safari's sleds (src/tours/view.ts colours): guide, two tourists, and the aurora guide's
      this.convoy = ["#b3262b", "#1f5fae", "#3f8f5a", "#2b2f38"].map((c) => new Car("snowmobile", c, this.root));
    }
    if (CARDS_ENABLED) this.pack = new Pack(this.root);
    const k = low ? 0.5 : 1;
    this.spray = this.addParts({
      count: Math.round(160 * k),
      life: 0.38,
      size: 0.13,
      color: "#f4f8ff",
      opacity: 0.45,
      spread: 1.4,
      gravity: -6,
      drag: 1.6,
      grow: 1.8,
    });
    this.puff = this.addParts({
      count: Math.round(140 * k),
      life: 1.0,
      size: 0.28,
      color: "#eef3fb",
      opacity: 0.35,
      spread: 2.2,
      gravity: -3,
      drag: 1.8,
      grow: 2.2,
    });
    this.steam = this.addParts({
      count: Math.round(90 * k),
      life: 2.6,
      size: 0.3,
      color: "#d4dce8",
      opacity: 0.11,
      spread: 0.2,
      gravity: 0.3,
      drag: 0.6,
      grow: 2.8,
    });
    this.splash = this.addParts({
      count: Math.round(110 * k),
      life: 1.0,
      size: 0.2,
      color: "#dcebf6",
      opacity: 0.85,
      spread: 2.2,
      gravity: -9.8,
      drag: 0.4,
      grow: 1.4,
    });
    this.exhaust = this.addParts({
      count: Math.round(70 * k),
      life: 1.1,
      size: 0.3,
      color: "#dfe6f0",
      opacity: 0.14,
      spread: 0.4,
      gravity: 0.6,
      drag: 1.2,
      grow: 3,
    });
    const raw = world as unknown as { ground?: { hf?: { heightAt(x: number, z: number): number } } };
    this.hf = raw.ground?.hf ?? null;
    this.build();
  }

  addParts(o: ConstructorParameters<typeof Particles>[0]): Particles {
    const p = new Particles(o);
    this.root.add(p.points);
    this.parts.push(p);
    return p;
  }

  private makeHoles(): THREE.Group {
    // open water in an ice hole: dark disc, a rim of broken ice (src/player/ice.ts draws its holes the same way)
    const g = new THREE.Group();
    const water = new THREE.MeshLambertMaterial({ color: 0x0b1620, emissive: 0x02060a });
    const rim = new THREE.MeshLambertMaterial({ color: 0xdfeaf4 });
    for (let i = 0; i < 2; i++) {
      const h = new THREE.Group();
      const disc = new THREE.Mesh(new THREE.CircleGeometry(0.62, 20).rotateX(-Math.PI / 2), water);
      disc.position.y = 0.03;
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.6, 0.85, 20, 1).rotateX(-Math.PI / 2), rim);
      ring.position.y = 0.04;
      disc.renderOrder = ring.renderOrder = -2;
      h.add(disc, ring);
      g.add(h);
    }
    g.visible = false;
    this.root.add(g);
    return g;
  }

  // ------------------------------------------------------------------ helpers

  gy(x: number, z: number): number {
    return this.world.heightAt(x, z);
  }
  /** ground incl. ploughed snowbanks (camera clearance) */
  gb(x: number, z: number): number {
    return this.world.heightAt(x, z) + (this.world.snowBankAt?.(x, z) ?? 0);
  }
  private bump(x: number, z: number): number {
    return this.hf ? this.world.heightAt(x, z) - this.hf.heightAt(x, z) : 0;
  }
  /** Camera at pos looking at target; kept out of the ground, snowbanks and buildings. */
  aim(pos: THREE.Vector3, target: THREE.Vector3, fov: number, clear = 0.5): void {
    const c = this.cam;
    this.w.set(pos.x, 0, pos.z);
    this.world.collide(this.w, 0.9);
    c.position.set(this.w.x, Math.max(pos.y, this.gb(this.w.x, this.w.z) + clear), this.w.z);
    c.up.set(0, 1, 0);
    c.lookAt(target);
    // tall / narrow screens: keep the horizontal coverage of a 1.25:1 frame
    const vf = c.aspect < 1.25 ? THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(fov) / 2) * (1.25 / c.aspect))) : fov;
    const f = Math.min(85, vf);
    if (c.fov !== f) {
      c.fov = f;
      c.updateProjectionMatrix();
    }
  }
  /** a tour path's point at distance s, as [x, z] */
  private xz(path: TPath, s: number): [number, number] {
    pathAt(path, s, this.pp);
    return [this.pp.x, this.pp.z];
  }
  at(path: Path, s: number): number[] {
    return path.at(s, this.o4);
  }
  particles(p: Particles, _key: string, t: number, fn: ((time: number, out: EmitterSample) => void) | null): void {
    p.points.visible = !!fn;
    if (fn) p.update(t, fn);
  }

  hideAll(): void {
    for (const c of [this.bus, this.police, this.sled, this.taxi, ...this.convoy]) c.hide();
    this.wash.hide();
    this.team?.hide();
    this.sleigh?.hide();
    this.reki?.hide();
    this.pack?.hide();
    Deer.glow.value = 0;
    for (const d of this.deer) d.hide();
    this.gear.group.visible = false;
    this.holes.visible = false;
    for (const p of this.parts) p.points.visible = false;
    for (const e of this.extras) e.hide();
  }

  setPointScale(px: number): void {
    const s = px / (2 * Math.tan(THREE.MathUtils.degToRad(this.cam.fov) / 2));
    for (const p of this.parts) p.setScale(s);
  }

  dispose(): void {
    for (const c of [this.bus, this.police, this.sled, this.taxi, ...this.convoy]) c.dispose();
    this.wash.dispose();
    this.pack?.dispose();
    this.root.removeFromParent();
    this.root.traverse((o) => {
      const m = o as THREE.Mesh;
      if ((o as THREE.Sprite).isSprite) {
        ((o as THREE.Sprite).material as THREE.Material).dispose();
        return;
      }
      if (!m.isMesh && !(o as THREE.Points).isPoints) return;
      if (o.name.endsWith("-shadows")) {
        (m.material as THREE.Material).dispose(); // the blob geometry is shared with the NPCs
        return;
      }
      if (o.parent?.parent === this.root && this.deer.some((d) => d.root === o.parent)) return; // shared reindeer meshes
      m.geometry?.dispose();
      const mats = Array.isArray(m.material) ? m.material : [m.material];
      for (const mat of mats) mat?.dispose();
      if ((o as THREE.InstancedMesh).isInstancedMesh) (o as THREE.InstancedMesh).dispose();
    });
  }

  // ------------------------------------------------------------------ the film

  private build(): void {
    const world = this.world,
      f = world.features;
    const village = f.spawns.find((s) => s.id === "village") ?? { x: -1433, z: -1826 };
    const cast = this.cast,
      hero = cast.hero;
    const p = cast.pose;
    let T = 0;
    const add = (s: Shot) => {
      s.start = T;
      this.shots.push(s);
      T += s.dur;
    };
    const cue = (t: number, sfx: Cue["sfx"], dur?: number, vol?: number) => this.cues.push({ t, sfx, dur, vol });

    // ---- the bus route (src/events/busRoute.ts): in along the Kittilä road to the stop in the village
    const drive = busDrive(f.roads, village);
    const bus = new Path(
      drive.pts.length > 1
        ? drive.pts
        : [
            [village.x - 900, village.z + 600],
            [village.x, village.z],
          ],
    );
    let stopS = bus.total * 0.6;
    {
      let bd = Infinity;
      for (let s = 0; s < bus.total; s += 2) {
        const o = bus.at(s);
        const d = Math.hypot(o[0] - drive.stop[0], o[1] - drive.stop[1]);
        if (d < bd) {
          bd = d;
          stopS = s;
        }
      }
    }
    const widAt = (s: number) => {
      let i = 1;
      while (i < bus.cum.length - 1 && bus.cum[i] < s) i++;
      return drive.wid[i] ?? 7;
    };
    /** the straightest stretch of road in [a, b] (len m), for the roadside camera */
    const straight = (a: number, b: number, len: number): number => {
      let best = (a + b) / 2,
        bs = Infinity;
      for (let s = Math.max(len, a); s < Math.min(b, bus.total - len); s += 10) {
        const o0 = bus.at(s - len),
          o1 = bus.at(s),
          o2 = bus.at(s + len * 0.3);
        const h0 = Math.atan2(o1[0] - o0[0], o1[1] - o0[1]),
          h1 = Math.atan2(o2[0] - o1[0], o2[1] - o1[1]);
        let d = Math.abs(h1 - h0);
        if (d > Math.PI) d = 2 * Math.PI - d;
        if (d < bs) {
          bs = d;
          best = s;
        }
      }
      return best;
    };
    const rightOf = (dx: number, dz: number) => [-dz, dx];

    // ============================================================ 1. the Kittilä road (polar noon)
    {
      const sC = straight(Math.max(120, stopS - 1300), Math.max(200, stopS - 450), 90);
      const vBus = 17;
      const dur = 3.6;
      const o = bus.at(sC);
      const [rx, rz] = rightOf(o[2], o[3]);
      const wid = widAt(sC);
      const camP = V(o[0] + rx * (wid / 2 + 1.6), 0, o[1] + rz * (wid / 2 + 1.6));
      add({
        name: "road",
        dur,
        tod: 11.7,
        wx: WX({ snow: 0.3, cloud: 0.45, windX: 1.2 }),
        run: (t) => {
          const s = sC - vBus * dur + vBus * t + 2;
          const q = this.at(bus, s);
          const [lx, lz] = rightOf(q[2], q[3]);
          const lane = widAt(s) * 0.25;
          const x = q[0] + lx * lane,
            z = q[1] + lz * lane;
          this.bus.place(world, x, z, yawOf(q[2], q[3]), s);
          this.bus.lights(true, skyNight(11.7));
          camP.y = this.gb(camP.x, camP.z) + 1.0;
          const tgt = this.v.set(x - q[2] * 4, this.gy(x, z) + 2.2, z - q[3] * 4);
          // the lens leads the bus a little, then lets it go past
          this.aim(camP, tgt, 30);
          this.emit.exhaust = (time, out) => {
            const ss = sC - vBus * dur + vBus * time + 2;
            const qq = bus.at(ss);
            const [ax, az] = rightOf(qq[2], qq[3]);
            out.pos.set(qq[0] + ax * (widAt(ss) * 0.25 - 0.8) + qq[2] * -6, this.gy(qq[0], qq[1]) + 0.4, qq[1] + az * (widAt(ss) * 0.25 - 0.8) + qq[3] * -6);
            out.vel.set(-qq[2] * 1.5, 0.4, -qq[3] * 1.5);
            out.rate = 0.8;
          };
          this.particles(this.exhaust, "exhaust", t, this.emit.exhaust);
          return this.focus.set(x, this.gy(x, z), z);
        },
      });
      cue(0.2, "wind", 3.7, 0.8);
      cue(0.8, "bus", 3.0);
      // (intro3) the road's card is the airport's now (src/intro/mayhem.ts touchdown)
    }

    // ============================================================ 2. into the village: crane up to the fell
    {
      const dur = 3.4;
      const stop = bus.at(stopS).slice();
      const fell = V(-1190, 0, -1300);
      fell.y = this.gy(fell.x, fell.z) - 25;
      const sx = stop[0],
        sz = stop[1];
      let ax = sx - fell.x,
        az = sz - fell.z;
      const al = Math.hypot(ax, az) || 1;
      ax /= al;
      az /= al;
      // pedestrians on the pavement near the stop
      const walkers = [0, 1, 2].map((i) => ({
        look: cast.look("ped" + i, i === 1 ? "local" : "street", 101 + i),
        side: i % 2 ? 1 : -1,
        s0: stopS - 30 + i * 21,
        v: 1.1 + i * 0.15,
        dir: i === 1 ? -1 : 1,
      }));
      add({
        name: "village",
        dur,
        tod: 13.6,
        wx: WX({ snow: 0.2, cloud: 0.3 }),
        run: (t) => {
          const u = t / dur;
          const s = stopS - 120 + 120 * easeOut(Math.min(1, t / (dur - 0.3)));
          const q = this.at(bus, s);
          const [lx, lz] = rightOf(q[2], q[3]);
          const lane = widAt(s) * 0.25;
          const x = q[0] + lx * lane,
            z = q[1] + lz * lane;
          this.bus.place(world, x, z, yawOf(q[2], q[3]), s);
          this.bus.lights(true, skyNight(13.6));
          for (const wk of walkers) {
            const ws = wk.s0 + wk.dir * wk.v * t;
            const wq = this.at(bus, ws);
            const [wx, wz] = rightOf(wq[2], wq[3]);
            const off = (widAt(ws) / 2 + 1.2) * wk.side;
            const px = wq[0] + wx * off,
              pz = wq[1] + wz * off;
            walkPose(p, stridePhase(ws, wk.v), wk.v);
            cast.add(px, this.gy(px, pz), pz, yawOf(wq[2] * wk.dir, wq[3] * wk.dir), p, wk.look);
          }
          const k = easeInOut(u);
          const dist = lerp(16, 70, k),
            h = lerp(3.2, 52, k);
          const cp = this.v.set(sx + ax * dist + lx * 5, 0, sz + az * dist + lz * 5);
          cp.y = this.gb(cp.x, cp.z) + h;
          const tgt = this.w.set(lerp(x, fell.x, smooth(u * 1.1)), lerp(this.gy(x, z) + 2, fell.y, smooth(u * 1.1)), lerp(z, fell.z, smooth(u * 1.1)));
          this.aim(cp.clone(), tgt.clone(), lerp(48, 40, k));
          return this.focus.set(x, this.gy(x, z), z);
        },
      });
      cue(T - dur + 0.1, "bus", 3.0, 0.5);
    }

    // ---- the front slope: a clean carve, a real kicker, the yard sale
    const front =
      f.pistes.find((q) => q.id === "piste33513164" && !q.area) ??
      f.pistes
        .filter((q) => q.type === "downhill" && !q.area)
        .sort((a, b) => Math.hypot(a.points[0][0] + 1300, a.points[0][1] + 1400) - Math.hypot(b.points[0][0] + 1300, b.points[0][1] + 1400))[0];
    const down = (pts: Pt[]): Pt[] =>
      this.gy(pts[0][0], pts[0][1]) >= this.gy(pts[pts.length - 1][0], pts[pts.length - 1][1]) ? pts.slice() : pts.slice().reverse();
    const slope = new Path(down(front.points));
    // permanent kickers (world/slopeJumps.ts) are part of the ground: find them by the bump they add to the terrain
    let jump: { s: number; path: Path; h: number } | null = null;
    {
      const near = f.pistes.filter(
        (q) => q.type === "downhill" && !q.area && q.points.length > 1 && Math.hypot(q.points[0][0] + 1250, q.points[0][1] + 1350) < 900,
      );
      for (const pq of [front, ...near]) {
        const path = new Path(down(pq.points));
        let run = 0;
        for (let s = 40; s < path.total - 60; s += 0.5) {
          const o = path.at(s);
          const b = this.bump(o[0], o[1]);
          if (b > 0.25) run = Math.max(run, 1);
          if (b > 0.6 && (!jump || b > jump.h + 0.2 || (Math.abs(b - jump.h) < 0.2 && path === jump.path))) {
            // the lip = highest point of the ramp along the run
            const ahead = path.at(s + 0.5);
            if (this.bump(ahead[0], ahead[1]) < b) jump = { s, path, h: b };
          }
        }
      }
    }
    // ============================================================ 3. a clean carve
    {
      const dur = 2.6,
        v = 13,
        amp = 6,
        lam = 30;
      let s0 = slope.total * 0.28;
      for (let s = slope.total * 0.22; s < slope.total * 0.6; s += 5) {
        let ok = true;
        for (let d = -10; d < 60 && ok; d += 2) {
          const o = slope.at(s + d);
          if (this.bump(o[0] + 8, o[1]) > 0.05 || this.bump(o[0] - 8, o[1]) > 0.05 || this.bump(o[0], o[1]) > 0.05) ok = false;
        }
        if (ok) {
          s0 = s;
          break;
        }
      }
      const pos = (s: number, out: THREE.Vector3) => {
        const o = slope.at(s);
        const [rx, rz] = rightOf(o[2], o[3]);
        const lat = amp * Math.sin(((s - s0) / lam) * Math.PI * 2 + 0.6);
        return out.set(o[0] + rx * lat, 0, o[1] + rz * lat);
      };
      const a = V(),
        b = V(),
        c = V();
      add({
        name: "carve",
        dur,
        tod: 11.9,
        wx: WX({ snow: 0.05, cloud: 0.15 }),
        run: (t) => {
          const s = s0 + v * t;
          pos(s, a);
          pos(s + 0.6, b);
          pos(s - 0.6, c);
          const yaw = yawOf(b.x - a.x, b.z - a.z);
          // lateral acceleration from the curvature -> lean into the turn
          const ax = (b.x - 2 * a.x + c.x) / 0.36,
            az = (b.z - 2 * a.z + c.z) / 0.36;
          const rx = Math.cos(yaw),
            rz = -Math.sin(yaw);
          const aLat = ((ax * rx + az * rz) * v * v) / 1; // + = towards the right
          const lean = Math.max(-0.75, Math.min(0.75, Math.atan(-aLat / 9.8) * 1.1));
          const y = this.gy(a.x, a.z);
          const fx = -Math.sin(yaw),
            fz = -Math.cos(yaw);
          const pitch = Math.atan2(this.gy(a.x + fx, a.z + fz) - this.gy(a.x - fx, a.z - fz), 2);
          skiPose(p, lean, 0.15, 0, pitch, t, 0.3);
          cast.add(a.x, y, a.z, yaw, p, hero);
          // camera: tracks down the fall line on the skier's left, a little behind, at eye height
          const o = this.at(slope, s - 2.5);
          const [px, pz] = rightOf(o[2], o[3]);
          const cp = V(o[0] - px * 12, 0, o[1] - pz * 12);
          cp.y = this.gy(cp.x, cp.z) + 1.5;
          this.aim(cp, V(a.x, y + 0.9, a.z), 38);
          this.emit.spray = (time, out) => {
            const ss = s0 + v * time;
            pos(ss, out.pos);
            const o2 = slope.at(ss);
            const [qx, qz] = rightOf(o2[2], o2[3]);
            const ph = Math.cos(((ss - s0) / lam) * Math.PI * 2 + 0.6); // lateral velocity sign = which edge sprays
            out.pos.y = this.gy(out.pos.x, out.pos.z) + 0.1;
            out.vel.set(qx * ph * 4 + o2[2] * 3, 1.2, qz * ph * 4 + o2[3] * 3);
            out.rate = Math.pow(Math.abs(Math.sin(((ss - s0) / lam) * Math.PI * 2 + 0.6)), 3); // bursts as he sets the edge
          };
          this.particles(this.spray, "spray", t, this.emit.spray);
          return this.focus.set(a.x, y, a.z);
        },
      });
      cue(T - dur + 0.05, "whoosh", 0.9, 0.6);
      cue(T - dur + 1.2, "brake", 0.6, 0.5);
      cue(T - dur + 2.4, "brake", 0.6, 0.5);
    }

    // ============================================================ 4 + 5. the kicker, the 360 and the yard sale
    {
      const jp = jump?.path ?? slope;
      const js = jump?.s ?? slope.total * 0.45;
      const lip = jp.at(js).slice();
      const dx = lip[2],
        dz = lip[3];
      const [sxx, szz] = rightOf(dx, dz);
      const v0 = 14.5;
      const lipY = this.gy(lip[0], lip[1]);
      const vh = v0 * Math.cos(0.34),
        vy0 = v0 * Math.sin(0.34) + 1.2;
      const lipT = 0.95; // sim time at the lip
      // flight until the ground catches up
      let flight = 1.2;
      for (let tt = 0.2; tt < 3; tt += 0.005) {
        const x = lip[0] + dx * vh * tt,
          z = lip[1] + dz * vh * tt,
          y = lipY + vy0 * tt - 4.9 * tt * tt;
        if (y <= this.gy(x, z) + 0.02) {
          flight = tt;
          break;
        }
      }
      const landT = lipT + flight;
      const spinTo = Math.PI * 2; // a clean 360 (intro2): it is the landing that goes wrong
      const yaw0 = yawOf(dx, dz);
      /** hero on the run / in the air at sim time τ: writes pos, returns yaw */
      const hip = V();
      const flyAt = (tau: number, out: THREE.Vector3): number => {
        if (tau < lipT) {
          const d = (tau - lipT) * v0;
          const o = jp.at(js + d);
          out.set(o[0], this.gy(o[0], o[1]), o[1]);
          return yaw0;
        }
        const tt = Math.min(tau, landT) - lipT;
        out.set(lip[0] + dx * vh * tt, lipY + vy0 * tt - 4.9 * tt * tt, lip[1] + dz * vh * tt);
        return yaw0 + spinTo * smooth(tt / (flight * 0.92));
      };
      const flyPose = (tau: number) => {
        const tt = tau - lipT;
        if (tt < 0) {
          skiPose(p, 0, tt > -0.35 ? 0.6 : 0.3, 0, -0.1, tau, 0.3); // crouch into the lip
          return;
        }
        const k = Math.sin(Math.min(1, tt / flight) * Math.PI);
        skiPose(p, 0, 0.2, 0, 0, tau, 0.3);
        p.hipL += 0.55 * k;
        p.hipR += 0.55 * k;
        p.kneeL += 0.9 * k;
        p.kneeR += 0.9 * k;
        p.crouch += 0.15 * k;
        p.shL = p.shR = 0.7 + 0.6 * k;
        p.armOutL = p.armOutR = 0.5 + 0.6 * k;
        p.torsoYaw = -0.4 * k; // winding the spin
        p.headYaw = 0.3 * k;
      };
      // slow motion over the top of the jump
      const tauAt = (t: number) => (t < 1.15 ? t : t < 2.25 ? 1.15 + (t - 1.15) * 0.42 : 1.15 + 1.1 * 0.42 + (t - 2.25));
      const dur4 = 2.75;
      const camK = V(lip[0] + dx * 7 + sxx * 4.2, 0, lip[1] + dz * 7 + szz * 4.2);
      const apexT = lipT + vy0 / 9.8;
      const apex = V();
      flyAt(apexT, apex);
      add({
        name: "kicker",
        dur: dur4,
        tod: 11.9,
        wx: WX({ snow: 0.05, cloud: 0.1 }),
        run: (t) => {
          const tau = tauAt(t);
          const yaw = flyAt(tau, hip);
          flyPose(tau);
          cast.add(hip.x, hip.y, hip.z, yaw, p, hero);
          camK.y = this.gy(camK.x, camK.z) + 0.6;
          const tg = V(lerp(lip[0], hip.x, 0.6), lerp(lipY + 1.5, hip.y + 1, 0.7), lerp(lip[1], hip.z, 0.6));
          this.aim(camK, tg, 62);
          this.emit.spray =
            tau < lipT
              ? (time, out) => {
                  const tq = tauAt(time);
                  flyAt(tq, out.pos);
                  out.pos.y += 0.1;
                  out.vel.set(dx * 2, 1, dz * 2);
                  out.rate = tq < lipT ? 0.35 : 0;
                }
              : null;
          this.particles(this.spray, "spray", t, this.emit.spray);
          return this.focus.set(lip[0], lipY, lip[1]);
        },
      });
      cue(T - dur4 + 0.85, "whoosh", 1.2, 0.8);

      // ---- 5. the landing (a little before where the last shot cut) and the yard sale
      const dur5 = 3.4;
      const tau0 = landT - 0.32;
      const land = V();
      flyAt(landT, land);
      const landYaw = yaw0 + spinTo;
      // tumble: the hips run on down the fall line, bouncing, rolling forward 1.75 turns
      const tumble0 = landT + 0.22,
        tumbleT = 1.25,
        slideT = 0.55;
      const vT = vh * 0.85;
      const travel = (u: number) => (vT * (1 - Math.exp(-1.6 * u))) / 1.6; // metres down the hill after u s
      const fall = { x: 0, z: 0 };
      const pieces: Piece[] = [];
      for (let i = 0; i < 4; i++) {
        const sd = (rand(i, 3) - 0.5) * 2;
        pieces.push({
          t0: tumble0 + 0.05 + i * 0.07,
          x: 0,
          y: 0,
          z: 0,
          vx: dx * vT * (0.5 + 0.4 * rand(i, 1)) + sxx * sd * 3.5,
          vy: 3 + 3 * rand(i, 2),
          vz: dz * vT * (0.5 + 0.4 * rand(i, 1)) + szz * sd * 3.5,
          spin: (rand(i, 4) - 0.5) * 18,
          yaw: rand(i, 5) * 6.28,
        });
      }
      const pieceAt = (pc: Piece, tau: number, o: THREE.Object3D) => {
        let u = tau - pc.t0;
        if (u < 0) {
          o.visible = false;
          return;
        }
        o.visible = true;
        // released from the feet / hands at the moment of the first impact
        const r0 = landingHip(pc.t0);
        let x = r0.x,
          z = r0.z,
          y = r0.y + 0.3;
        let vx = pc.vx,
          vy = pc.vy,
          vz = pc.vz;
        let rot = pc.yaw;
        let spin = pc.spin; // (intro2) local: the piece is re-simulated from its release every frame
        const dt = 1 / 60;
        let rest = false;
        for (let k = 0; k < 400 && u > 0; k++, u -= dt) {
          const h = Math.min(dt, u);
          if (!rest) {
            vy -= 9.8 * h;
            x += vx * h;
            y += vy * h;
            z += vz * h;
            rot += spin * h;
            const g = this.gy(x, z);
            if (y <= g + 0.02) {
              y = g + 0.02;
              vy = Math.abs(vy) > 2.5 ? -vy * 0.25 : 0;
              vx *= 0.55;
              vz *= 0.55;
              spin *= 0.5;
              if (Math.hypot(vx, vz) < 0.6 && vy === 0) rest = true;
            }
          } else y = this.gy(x, z) + 0.02;
        }
        o.position.set(x, y, z);
        const g = this.gy(x, z);
        o.rotation.set(y > g + 0.05 ? rot * 0.7 : 0, rot, y > g + 0.05 ? rot * 0.4 : 0.08, "YXZ");
      };
      const hipTmp = V();
      const landingHip = (tau: number): THREE.Vector3 => {
        const u = Math.max(0, tau - tumble0);
        const d = travel(Math.min(u, tumbleT + slideT));
        fall.x = land.x + dx * (d + (tau - landT) * 0);
        fall.z = land.z + dz * d;
        const g = this.gy(fall.x, fall.z);
        const bounce = u < tumbleT ? Math.abs(Math.sin((u / tumbleT) * Math.PI * 2.5)) * 0.7 * (1 - u / tumbleT) : 0;
        return hipTmp.set(fall.x, g + 0.1 + (u < tumbleT ? 0.45 * (1 - u / tumbleT) : 0) + bounce, fall.z);
      };
      const P1 = newPose(),
        P2 = newPose();
      const camY = V(land.x + dx * 7 - sxx * 9.5, 0, land.z + dz * 7 - szz * 9.5);
      add({
        name: "yardsale",
        dur: dur5,
        tod: 11.9,
        wx: WX({ snow: 0.05, cloud: 0.1 }),
        run: (t) => {
          const tau = tau0 + t;
          let x: number, y: number, z: number, yaw: number;
          if (tau < landT) {
            yaw = flyAt(tau, hip);
            flyPose(tau);
            x = hip.x;
            y = hip.y;
            z = hip.z;
          } else if (tau < tumble0) {
            // touchdown sideways, sitting back, arms windmilling: it is not going to work
            const k = (tau - landT) / (tumble0 - landT);
            x = land.x + dx * vh * (tau - landT);
            z = land.z + dz * vh * (tau - landT);
            y = this.gy(x, z);
            yaw = landYaw + 0.25 * k;
            skiPose(p, 0.3 * k, 0.4, 0, 0, tau, 0.3);
            p.rootPitch = 0.45 * k; // back seat
            p.shL = p.shR = 1.8 + Math.sin(tau * 30) * 0.6;
            p.armOutL = p.armOutR = 1.0;
            p.expr = 1;
          } else {
            const u = tau - tumble0;
            const hp = landingHip(tau);
            yaw = landYaw + 0.25 + Math.min(u, tumbleT) * 0.8;
            const bx = Math.sin(yaw),
              bz = Math.cos(yaw); // "back" of the body frame
            let theta: number;
            if (u < tumbleT) {
              // forward somersaults: the rig pivots at the feet, so the feet go where the hips need them
              theta = -Math.PI * 3.5 * easeOut(u / tumbleT) * 1;
              crashPose(p, 1, tau, 1);
              p.hipL = p.hipR = 1.2 + Math.sin(u * 14) * 0.6;
              p.kneeL = p.kneeR = 1.4;
              p.shL = 2.2 + Math.sin(u * 17) * 0.8;
              p.shR = 2.2 - Math.sin(u * 15) * 0.8;
            } else {
              theta = Math.PI / 2;
              const r = u - tumbleT;
              const lie = crashPose(P1, 0, tau, r < slideT + 0.7 ? 0.6 : 0.15);
              if (r > slideT + 1.0) {
                // sits up, looks around for his skis
                const k = smooth((r - slideT - 1.0) / 0.5);
                crashPose(P2, 2, tau, 0);
                P2.headYaw = Math.sin(tau * 1.6) * 0.7 * k;
                mixPose(lie, P2, k);
                theta = lerp(Math.PI / 2, 0, k);
              }
              Object.assign(p, lie);
            }
            p.skis = 0;
            p.poles = false;
            p.rootPitch = 0;
            p.rootY = 0;
            // hip offset from the feet for pitch theta: up*cos + back*sin (h = hip height)
            const h = 0.9 - (u >= tumbleT ? 0.35 : 0);
            p.rootPitch = theta;
            x = hp.x - bx * h * Math.sin(theta);
            z = hp.z - bz * h * Math.sin(theta);
            y = hp.y - h * Math.cos(theta) - (u >= tumbleT ? 0.18 : 0);
            if (u >= tumbleT) {
              // lying: the feet sit on the snow
              x = hp.x - bx * 0.75;
              z = hp.z - bz * 0.75;
              y = this.gy(x, z);
              const r = u - tumbleT;
              if (r > slideT + 1.0) p.rootPitch = theta;
            }
          }
          cast.add(x, y, z, yaw, p, hero);
          // the gear: two skis, two poles
          this.gear.group.visible = true;
          for (let i = 0; i < 2; i++) {
            pieceAt(pieces[i], tau, this.gear.skis[i]);
            pieceAt(pieces[2 + i], tau, this.gear.poles[i]);
          }
          // camera: wide, across the slope, panning with the tumble
          camY.y = this.gy(camY.x, camY.z) + 1.7;
          const fh = landingHip(Math.max(tau, landT));
          this.aim(camY, V(lerp(land.x, fh.x, 0.75), fh.y + 0.1, lerp(land.z, fh.z, 0.75)), 36);
          this.emit.puff = (time, out) => {
            const tq = tau0 + time;
            const u = tq - tumble0;
            const hp = landingHip(tq);
            out.pos.set(hp.x, this.gy(hp.x, hp.z) + 0.2, hp.z);
            out.vel.set(dx * 2, 1.5, dz * 2);
            out.rate = u > -0.05 && u < tumbleT + slideT ? Math.max(0, 1 - Math.max(0, u) / (tumbleT + slideT)) : 0;
          };
          this.particles(this.puff, "puff", t, this.emit.puff);
          return this.focus.set(fh.x, fh.y, fh.z);
        },
      });
      const s5 = T - dur5;
      cue(s5 + (landT - tau0), "thud", 0, 0.7);
      cue(s5 + (tumble0 - tau0) + 0.1, "thud", 0, 1);
      cue(s5 + (tumble0 - tau0) + 0.12, "crunch", 0, 0.8);
      cue(s5 + (tumble0 - tau0) + 0.5, "thud", 0, 0.6);
      cue(s5 + (tumble0 - tau0) + 0.9, "thud", 0, 0.45);

      // ============================================================ 5b. (cards) ...and something shiny in the snow
      if (CARDS_ENABLED && this.pack) {
        const durP = 2.7;
        const yard = this.shots[this.shots.length - 1];
        const yawS = landYaw + 0.25 + tumbleT * 0.8; // how he ended up sitting
        const hp = landingHip(tumble0 + tumbleT + slideT + 2).clone();
        const bx = Math.sin(yawS),
          bz = Math.cos(yawS);
        const hx = hp.x - bx * 0.75,
          hz = hp.z - bz * 0.75; // where he sits
        const fx = -bx,
          fz = -bz; // the way he faces
        const pk = V(hx + fx * 1.7, 0, hz + fz * 1.7);
        const [qx, qz] = rightOf(fx, fz);
        const pack = this.pack;
        add({
          name: "pack",
          dur: durP,
          tod: 11.9,
          wx: WX({ snow: 0.05, cloud: 0.1 }),
          run: (t) => {
            yard.run(dur5 + 0.6 + t); // still sitting there, looking about; the gear where it landed
            const g = this.gb(pk.x, pk.z) + 1.0 + Math.sin(t * 2) * 0.12;
            pack.mesh.visible = true;
            pack.mesh.position.set(pk.x, g, pk.z);
            pack.mesh.rotation.set(0, t * 2.4 + 0.6, 0);
            // over the pack's shoulder, low, at him; a slow push in
            const k = easeInOut(t / durP);
            const cp = V(pk.x + fx * lerp(2.6, 2.0, k) + qx * 1.1, 0, pk.z + fz * lerp(2.6, 2.0, k) + qz * 1.1);
            cp.y = this.gb(cp.x, cp.z) + 1.05;
            this.aim(cp, V(lerp(pk.x, hx, 0.55), g - 0.35, lerp(pk.z, hz, 0.55)), 40);
            return this.focus.set(hx, this.gy(hx, hz), hz);
          },
        });
        const sp = T - durP;
        // (intro3) about a second: the album's animation at 1.75x from the cut
        const sp3 = 1.75;
        this.cardBeat = { t0: sp + 0.06, t1: sp + 0.06 + 1.95 / sp3 - 0.05, speed: sp3 };
        cue(sp + 0.06 + 0.55 / sp3, "rip", 0, 1);
        cue(sp + 0.06 + 0.95 / sp3, "chime", 0, 1);
      }
    }

    // ============================================================ 6. the lit track at dusk (cross-country): only
    // when the tours are switched off (with them on, the quiet side of the holiday is the tours)
    if (!TOURS_ENABLED) {
      const dur = 3.0,
        v = 5.6;
      const kunto =
        f.pistes.find((q) => q.type === "nordic" && /kuntorata/i.test(q.name ?? "")) ??
        f.pistes.filter((q) => q.type === "nordic" && !q.area).sort((a, b) => b.points.length - a.points.length)[0];
      const trail = new Path(kunto.points);
      // a straight-ish stretch two thirds of the way along
      let s0 = trail.total * 0.62;
      {
        let bd = Infinity;
        for (let s = trail.total * 0.3; s < trail.total * 0.85; s += 10) {
          const a = trail.at(s),
            b = trail.at(s + 25);
          const d = Math.abs(Math.atan2(a[2], a[3]) - Math.atan2(b[2], b[3]));
          const slope = Math.abs(this.gy(a[0], a[1]) - this.gy(b[0], b[1]));
          if (d + slope * 0.1 < bd) {
            bd = d + slope * 0.1;
            s0 = s;
          }
        }
      }
      const look = hero;
      add({
        name: "xc",
        dur,
        tod: 15.3,
        wx: WX({ snow: 0.35, cloud: 0.5, windX: 0.4 }),
        run: (t) => {
          const s = s0 + v * t;
          const o = this.at(trail, s);
          const x = o[0],
            z = o[1],
            yaw = yawOf(o[2], o[3]);
          const y = this.gy(x, z);
          const phase = (t / 0.72) % 1;
          xcPose(p, this.xc, { tech: 3, phase, lean: 0, slopePitch: 0, speed: v, time: t, seed: 0.6, sink: 0, tired: 0.1 }, 10);
          cast.add(x, y, z, yaw, p, look);
          // the camera skates backwards ahead of him, low on the edge of the corridor; he slowly catches up
          const c = this.at(trail, s + 6.5 - 1.2 * t);
          const [rx, rz] = rightOf(c[2], c[3]);
          const cp = V(c[0] + rx * 2.6, 0, c[1] + rz * 2.6);
          cp.y = this.gy(cp.x, cp.z) + 1.25;
          this.aim(cp, V(x, y + 1.0, z), 44);
          return this.focus.set(x, y, z);
        },
      });
      cue(T - dur, "wind", dur, 0.6);
    }

    // ============================================================ 6. (tours) the quiet side: huskies, the convoy, the sleigh
    const sites = TOURS_ENABLED ? tourSites(f) : null;
    if (sites && this.team) {
      const team = this.team;
      const loop = sites.husky.loop;
      const P = this.pp;
      const dur = 3.3,
        v = 6.6,
        tTip = 1.75;
      // the sharpest bend on the loop that comes after a straight run-in
      let sB = loop.len * 0.5,
        best = -1;
      for (let s = 30; s < loop.len - 30; s += 2) {
        const sc =
          Math.abs(curvatureAt(loop, s, 5)) -
          0.8 * Math.abs(curvatureAt(loop, s - 15, 5)) -
          (0.5 * Math.abs(this.gy(...this.xz(loop, s + 8)) - this.gy(...this.xz(loop, s - 8)))) / 16;
        if (sc > best) {
          best = sc;
          sB = s;
        }
      }
      const sgn = Math.sign(curvatureAt(loop, sB, 5)) || 1; // + = the trail bends right
      const sTip = sB - 2.5; // the sled goes over just before the apex
      const s0 = sTip - v * tTip;
      pathAt(loop, sB, P);
      const apex = V(P.x, 0, P.z);
      const ax = P.tx,
        az = P.tz;
      const ox = P.tz * sgn,
        oz = -P.tx * sgn; // outside of the bend (left of the trail when it bends right)
      const sledAt = (t: number, o: THREE.Vector3): { yaw: number; roll: number; s: number; lean: number } => {
        const u = t - tTip;
        const st = u < 0 ? s0 + v * t : sTip + v * 0.8 * u;
        pathAt(loop, st, P);
        const curv = curvatureAt(loop, st, 4);
        const lean = Math.max(-1, Math.min(1, (curv * v * v) / 9.8));
        const slide = u > 0 ? 0.9 * smooth(u / 0.5) : 0;
        o.set(P.x + ox * slide, 0, P.z + oz * slide);
        const roll = u > 0 ? -sgn * 1.45 * smooth(u / 0.3) : lean * 0.12;
        return { yaw: Math.atan2(-P.tx, -P.tz), roll, s: st, lean };
      };
      // the musher's flight: off the runners to the outside of the bend, into the snow
      const r0 = V();
      const tip = sledAt(tTip, r0);
      const tfx = -Math.sin(tip.yaw),
        tfz = -Math.cos(tip.yaw);
      r0.x -= tfx * TM.SLED.footZ;
      r0.z -= tfz * TM.SLED.footZ;
      const y0 = this.gy(r0.x, r0.z) + 0.35;
      const hv = V(tfx * v * 0.55 + ox * 3.2, 0, tfz * v * 0.55 + oz * 3.2);
      let uL = 0.5;
      for (let u = 0.05; u < 1.2; u += 0.01) {
        if (y0 + 2.4 * u - 4.9 * u * u <= this.gy(r0.x + hv.x * u, r0.z + hv.z * u)) {
          uL = u;
          break;
        }
      }
      const flyYaw = Math.atan2(-hv.x, -hv.z);
      const flyAt = (u: number, o: THREE.Vector3) => {
        if (u < uL) return o.set(r0.x + hv.x * u, y0 + 2.4 * u - 4.9 * u * u, r0.z + hv.z * u);
        const d = uL + ((1 - Math.exp(-3.2 * (u - uL))) / 3.2) * 0.6; // ploughs on a little
        const x = r0.x + hv.x * d,
          z = r0.z + hv.z * d;
        return o.set(x, this.gy(x, z), z);
      };
      // camera: low on the outside of the bend, just inside the cleared corridor; the team comes at it and turns
      // (on the cleared trail itself, past the apex and a little to the outside: no tree trunks in the lens)
      pathAt(loop, sB + 9, P);
      const camH = V(P.x + ox * 1.6, 0, P.z + oz * 1.6);
      const sp = V(),
        hpos = V();
      add({
        name: "husky",
        dur,
        tod: 12.4,
        wx: WX({ snow: 0.1, cloud: 0.25, windX: 0.3 }),
        run: (t) => {
          const st = sledAt(t, sp);
          team.place((x, z) => this.gy(x, z), loop, st.s, sp.x, sp.z, st.yaw, st.roll, t < tTip ? v : v * 0.8, st.s);
          const u = t - tTip;
          const fx = -Math.sin(st.yaw),
            fz = -Math.cos(st.yaw);
          if (u < 0) {
            mushPose(p, { lean: st.lean * (u > -0.4 ? 1.4 : 1), brake: 0, kick: -1, running: false, speed: v, dist: st.s, time: t });
            if (u > -0.35) {
              // too fast, too far over: one arm out for balance
              p.shL = 1.6;
              p.armOutL = 0.9;
              p.expr = 1;
            }
            const x = sp.x - fx * TM.SLED.footZ,
              z = sp.z - fz * TM.SLED.footZ;
            cast.add(x, this.gy(x, z) + TM.SLED.footY + 0.03, z, st.yaw, p, hero);
          } else {
            flyAt(u, hpos);
            if (u < uL) {
              crashPose(p, 1, t, 1);
              p.rootRoll = -sgn * Math.min(1.2, u * 3);
              p.rootPitch = Math.min(1.3, u * 2.4);
            } else crashPose(p, 0, t, u - uL < 0.6 ? 0.6 : 0.15);
            p.skis = 0;
            p.poles = false;
            cast.add(hpos.x, hpos.y, hpos.z, flyYaw, p, hero);
          }
          camH.y = this.gy(camH.x, camH.z) + 0.85;
          const k = smooth((t - 0.6) / 2.2);
          const tg = V(lerp(sp.x, u > 0 ? hpos.x : sp.x, 0.5), this.gy(sp.x, sp.z) + 0.75, lerp(sp.z, u > 0 ? hpos.z : sp.z, 0.5));
          this.aim(camH, V(lerp(tg.x, apex.x, 0.35 * (1 - k)), tg.y, lerp(tg.z, apex.z, 0.35 * (1 - k))), 40);
          this.emit.spray = (time, out) => {
            const q = sledAt(time, out.pos);
            out.pos.y = this.gy(out.pos.x, out.pos.z) + 0.08;
            out.vel.set(Math.sin(q.yaw) * 2, 0.9, Math.cos(q.yaw) * 2);
            out.rate = time < tTip ? 0.5 : 0.9;
          };
          this.particles(this.spray, "spray", t, this.emit.spray);
          this.emit.puff = (time, out) => {
            const uu = time - tTip - uL;
            flyAt(Math.max(0, time - tTip), out.pos);
            out.pos.y = this.gy(out.pos.x, out.pos.z) + 0.15;
            out.vel.set(hv.x * 0.3, 1.6, hv.z * 0.3);
            out.rate = uu > -0.03 && uu < 0.5 ? 1 - uu * 1.6 : 0;
          };
          this.particles(this.puff, "puff", t, this.emit.puff);
          return this.focus.set(sp.x, this.gy(sp.x, sp.z), sp.z);
        },
      });
      const sh = T - dur;
      cue(sh, "wind", dur, 0.5);
      cue(sh + 0.15, "bark", 0, 0.8);
      cue(sh + 0.8, "bark", 0, 0.6);
      cue(sh + 0.2, "whoosh", 2.2, 0.45);
      cue(sh + tTip + 0.05, "crunch", 0, 0.7);
      cue(sh + tTip + uL, "thud", 0, 0.9);
      cue(sh + tTip + 0.6, "bark", 0, 1);
    }
    if (sites && this.convoy.length) {
      // ---- 6b. the snowmobile safari: in line behind the guide. Mostly.
      const loop = sites.safari.loop;
      const dur = 3.0,
        v = 8.5,
        gap = 7.5;
      // a long gentle stretch away from the base and the lean-to
      let sM = loop.len * 0.35,
        best = Infinity;
      for (let s = 60; s < loop.len - 60; s += 4) {
        const [x, z] = this.xz(loop, s);
        const sc =
          Math.abs(curvatureAt(loop, s, 20)) * 40 +
          (Math.hypot(x - sites.base[0], z - sites.base[1]) < 70 ? 5 : 0) +
          (Math.abs(s - sites.safari.stopS) < 60 ? 5 : 0);
        if (sc < best) {
          best = sc;
          sM = s;
        }
      }
      const P = this.pp;
      const looks = [cast.tourLook("guide"), cast.tourLook("t1"), cast.tourLook("t2")];
      const sleds = [this.convoy[0], this.convoy[1], this.convoy[2], this.sled];
      // camera: low beside the trail in the middle of the stretch, on a long lens, panning as the line goes by
      // (from ahead and to the side, so the line stacks up across the frame on a long lens)
      pathAt(loop, sM + 30, P);
      const [crx, crz] = rightOf(P.tx, P.tz);
      const camC = V(P.x + crx * 6.5, 0, P.z + crz * 6.5);
      const sHead0 = sM + 8 - v * 1.2;
      add({
        name: "convoy",
        dur,
        tod: 13.4,
        wx: WX({ snow: 0.15, cloud: 0.3, windX: 0.8 }),
        run: (t) => {
          let mid = V();
          for (let i = 0; i < 4; i++) {
            const s = sHead0 + v * t - i * gap;
            pathAt(loop, s, P);
            const hero4 = i === 3;
            const weave = hero4 ? 1.6 * Math.sin(t * 2.6 + 0.4) : 0;
            const steer = hero4 ? Math.cos(t * 2.6 + 0.4) * 0.6 : 0;
            const x = P.x - P.tz * weave,
              z = P.z + P.tx * weave;
            const yaw = Math.atan2(-P.tx, -P.tz) - steer * 0.3;
            const c = sleds[i];
            c.place(world, x, z, yaw, s, -steer * 0.4);
            c.lights(true, skyNight(13.4));
            c.m.root.updateMatrixWorld(true);
            sledRidePose(p, {
              role: 0,
              scale: hero4 ? hero.scale : looks[i].scale,
              bulk: hero4 ? hero.bulk : looks[i].bulk,
              speed: v,
              steer,
              time: t + i,
              seed: 1 + i,
            });
            if (i === 0 && t > 1.4) p.headYaw = -1.1 * smooth((t - 1.4) / 0.4); // the guide looks back. Again.
            if (hero4 && t > 0.8) {
              // one hand off the bar: waving at the camera
              const k = smooth((t - 0.8) / 0.3);
              p.shR = lerp(p.shR, 2.5, k);
              p.elbowR = lerp(p.elbowR, 0.4 + 0.3 * Math.sin(t * 12), k);
              p.armOutR = lerp(p.armOutR, 0.5, k);
              p.expr = 2;
            }
            this.v.set(0, SLED_ANCHOR[0][0], SLED_ANCHOR[0][1]).applyMatrix4(c.m.body.matrixWorld);
            cast.add(this.v.x, this.v.y, this.v.z, yaw, p, hero4 ? hero : looks[i]);
            if (i === 1) mid = V(x, this.gy(x, z) + 0.9, z);
            if (i === 2) mid.lerp(V(x, this.gy(x, z) + 0.9, z), 0.5);
          }
          camC.y = this.gb(camC.x, camC.z) + 0.9;
          this.aim(camC, mid, 26);
          this.emit.spray = (time, out) => {
            const ss = sHead0 + v * time - 3 * gap;
            pathAt(loop, ss - 1.4, P);
            out.pos.set(P.x - P.tz * 1.6 * Math.sin(time * 2.6 + 0.4), this.gy(P.x, P.z) + 0.2, P.z + P.tx * 1.6 * Math.sin(time * 2.6 + 0.4));
            out.vel.set(-P.tx * 3, 1.3, -P.tz * 3);
            out.rate = 0.8;
          };
          this.particles(this.spray, "spray", t, this.emit.spray);
          return this.focus.set(mid.x, mid.y, mid.z);
        },
      });
      cue(T - dur, "engine", dur + 0.2, 0.8);
      cue(T - dur + 0.3, "engine", dur - 0.3, 0.5);
      cue(T - dur + 1.0, "whoop", 0, 0.8);
    }
    if (sites && this.sleigh) {
      // ---- 6c. the reindeer sleigh in the blue hour
      const sleigh = this.sleigh;
      const loop = sites.reindeer.loop;
      const dur = 3.2,
        v = 2.4;
      // the stretch of the loop furthest from the paddock fence (the farm in the background)
      let sS = loop.len * 0.5,
        best = -1;
      for (let s = 0; s < loop.len; s += 2) {
        const [x, z] = this.xz(loop, s);
        const d = Math.hypot(x - sites.reindeer.paddock.x, z - sites.reindeer.paddock.z) - Math.abs(curvatureAt(loop, s, 6)) * 200;
        if (d > best) {
          best = d;
          sS = s;
        }
      }
      const P = this.pp;
      pathAt(loop, sS, P);
      // camera on the far side of the trail from the paddock, low, the sleigh crossing towards the lantern-lit farm
      let [crx, crz] = rightOf(P.tx, P.tz);
      if ((sites.reindeer.paddock.x - P.x) * crx + (sites.reindeer.paddock.z - P.z) * crz > 0) {
        crx = -crx;
        crz = -crz;
      }
      const camS = V(P.x + crx * 5.5, 0, P.z + crz * 5.5);
      const herder = cast.tourLook("herder");
      const s0 = sS - v * dur * 0.5;
      add({
        name: "sleigh",
        dur,
        tod: 15.15,
        wx: WX({ snow: 0.25, cloud: 0.35, windX: 0.3 }),
        run: (t) => {
          Deer.glow.value = 0.12;
          const s = s0 + v * t;
          pathAt(loop, s, P);
          const x = P.x,
            z = P.z,
            yaw = Math.atan2(-P.tx, -P.tz);
          const fx = -Math.sin(yaw),
            fz = -Math.cos(yaw);
          sleigh.place((a, b) => this.gy(a, b), x, z, yaw);
          const d = -TM.SLEIGH.deerZ;
          pathAt(loop, s + d, P);
          this.deer[1].place(world, P.x, P.z, Math.atan2(-P.tx, -P.tz), t * 9.5, 1, 0, Math.sin(t * 0.8) * 0.1, t);
          reinsPose(p, t, 2.2, TM.SLEIGH.driverY);
          cast.add(x + fx * -TM.SLEIGH.driverZ, this.gy(x, z), z + fz * -TM.SLEIGH.driverZ, yaw, p, herder);
          benchPose(p, t, 1.7, TM.SLEIGH.guestY, 0.15);
          // filming the reindeer's backside, for the folks at home
          p.phone = true;
          p.shR = 1.5;
          p.elbowR = 1.3;
          p.armOutR = 0.3;
          p.headYaw = 0.1;
          p.headPitch = 0.1;
          cast.add(x - fx * TM.SLEIGH.guestZ, this.gy(x, z), z - fz * TM.SLEIGH.guestZ, yaw, p, hero);
          camS.y = this.gb(camS.x, camS.z) + 0.85;
          this.aim(camS, V(x + fx * 1.3, this.gy(x, z) + 1.0, z + fz * 1.3), 40);
          return this.focus.set(x, this.gy(x, z), z);
        },
      });
      cue(T - dur, "wind", dur, 0.6);
      cue(T - dur + 0.2, "bells", dur - 0.2, 1);
    }

    // ============================================================ 7. the frozen lake: avanto under the aurora
    {
      const dur = 4.4;
      const ice = iceField(f);
      let best = ice.lakes.find((l) => l.camp && l.lake.kind === "lake" && Math.hypot(l.camp.x - village.x, l.camp.z - village.z) < 1800) ?? null;
      for (const l of ice.lakes)
        if (l.camp && best && Math.hypot(l.camp.x - village.x, l.camp.z - village.z) < Math.hypot(best.camp!.x - village.x, best.camp!.z - village.z)) best = l;
      const camp = best?.camp ?? {
        x: -1248,
        z: -1657,
        yaw: 0,
        holes: [
          [-1248, -1657],
          [-1251, -1659],
        ] as [number, number][],
      };
      // (intro2) with the tours on, this is the aurora hunt: the guide's shore meadow on Immeljärvi (src/tours/sites.ts),
      // the group staring at the sky, and one of them going for a swim. Without them, the ice-fishing camp.
      let aur: [number, number] | null = null;
      if (sites) {
        const sp0 = sites.aurora.spot;
        for (const [dx, dz] of [
          [0, -1],
          [0.5, -0.87],
          [-0.5, -0.87],
          [0.87, -0.5],
        ])
          for (let d = 2; d < 140 && !aur; d += 1) {
            const x = sp0.x + dx * d,
              z = sp0.z + dz * d;
            if (lakeAt(f, x, z)) aur = [x + dx * 9, z + dz * 9];
          }
      }
      const h1 = aur ?? camp.holes[0] ?? ([camp.x, camp.z] as [number, number]);
      // the second hole: the fisherman's, 3 m east of ours
      const h2: [number, number] = [h1[0] + 3.2, h1[1] - 0.6];
      const holeY = this.gy(h1[0], h1[1]);
      // the hero walks in from the south-west, towel and felt hat (src/npc/look.ts bareLook)
      // (intro2) sauna-flushed skin: the plain bare look under the night glow read as white plaster
      const bare0 = bareLook(hero);
      const flush = new THREE.Color("#d99a7c");
      const bare: typeof bare0 = { ...bare0, skin: flush, jacket: flush, scarf: flush, glove: flush, boot: flush, accent: flush };
      const fisher = cast.look("fisher", "local", 7);
      const startP: Pt = [h1[0] - 2.6, h1[1] + 1.6];
      const walkLen = Math.hypot(h1[0] - startP[0], h1[1] - startP[1]) - 0.7;
      const ux = (h1[0] - startP[0]) / (walkLen + 0.7),
        uz = (h1[1] - startP[1]) / (walkLen + 0.7);
      const wv = 1.05,
        tStop = walkLen / wv,
        tJump = tStop + 0.75,
        tSplash = tJump + 0.3;
      const P1 = newPose();
      const watchers = aur
        ? [
            { look: cast.tourLook("aila"), dx: -3.4, dz: -1.6, seed: 1 },
            { look: cast.tourLook("t1"), dx: -4.5, dz: -0.9, seed: 2 },
            { look: cast.tourLook("t2"), dx: -2.6, dz: -2.8, seed: 3 },
          ]
        : [];
      add({
        name: aur ? "aurora" : "avanto",
        dur,
        tod: 17.6,
        wx: WX({ snow: 0, cloud: 0, activity: 1, windX: 0.2, windZ: 0.1 }),
        run: (t) => {
          this.holes.visible = true;
          const hs = this.holes.children;
          hs[0].position.set(h1[0], holeY, h1[1]);
          hs[1].position.set(h2[0], this.gy(h2[0], h2[1]), h2[1]);
          hs[1].visible = !aur;
          cast.batch.glow.value = 0.13; // (intro2) the game's own night glow level, not the brighter intro one: skin read as plaster
          // fisherman: sitting on the ice over his hole, back to the camera, the hero off his left shoulder;
          // entirely unmoved, apart from a small look round after the splash
          if (!aur) {
            crashPose(P1, 2, t, 0);
            P1.kneeL = P1.kneeR = 1.1;
            P1.shL = P1.shR = 0.6;
            P1.elbowL = P1.elbowR = 1.4;
            P1.headPitch = 0.35;
            P1.headYaw = t > tSplash + 0.45 && t < tSplash + 1.9 ? 0.45 * smooth((t - tSplash - 0.45) * 3) * (1 - smooth((t - tSplash - 1.4) * 2.5)) : 0;
            cast.add(h2[0] + 0.1, this.gy(h2[0], h2[1]), h2[1] + 0.85, yawOf(0, -1) - 0.2, P1, fisher);
          } else {
            // the aurora hunters, heads back, watching the sky; the splash gets half a glance
            for (const w of watchers) {
              const x = h1[0] + w.dx,
                z = h1[1] + w.dz;
              idlePose(P1, t, w.seed, 1.3 + w.seed);
              P1.headPitch = -0.5 + (t > tSplash + 0.3 ? 0.35 * smooth((t - tSplash - 0.3) * 3) * (1 - smooth((t - tSplash - 1.3) * 2)) : 0);
              P1.headYaw = t > tSplash + 0.3 ? -0.5 * smooth((t - tSplash - 0.3) * 3) * (1 - smooth((t - tSplash - 1.3) * 2)) : 0;
              if (w.seed === 1) {
                // the guide points out the corona
                P1.shR = 2.4;
                P1.elbowR = 0.2;
                P1.armOutR = 0.3;
              }
              cast.add(x, this.gy(x, z), z, yawOf(0.15 * w.seed - 0.3, -1), P1, w.look);
            }
            // the guide's snowmobile and cargo sled, parked on the shore behind them
            const c = this.convoy[3];
            if (c && this.reki) {
              const yx = h1[0] - 8.5,
                yz = h1[1] + 2.5;
              this.reki.place((a, b) => this.gy(a, b), yx, yz, 0.4);
              const d = TM.REKI.hitch + 1.25;
              c.place(world, yx - Math.sin(0.4) * d, yz - Math.cos(0.4) * d, 0.4, 0);
              c.lights(false, 1);
            }
          }
          // hero
          let x: number, y: number, z: number;
          const yaw = yawOf(ux, uz);
          if (t < tStop) {
            const d = wv * t;
            x = startP[0] + ux * d;
            z = startP[1] + uz * d;
            y = this.gy(x, z);
            walkPose(p, stridePhase(d, wv * 0.9), wv * 0.9);
            // bare feet on ice: shoulders up, arms hugged in
            p.shL = p.shR = 0.35;
            p.elbowL = p.elbowR = 2.1;
            p.armOutL = p.armOutR = -0.15;
            p.headPitch = 0.15;
            p.crouch += 0.04;
          } else if (t < tJump) {
            const d = walkLen;
            x = startP[0] + ux * d;
            z = startP[1] + uz * d;
            y = this.gy(x, z);
            idlePose(p, t, 0, 0.4);
            const k = (t - tStop) / (tJump - tStop);
            p.shL = p.shR = 0.35 + k * 1.9; // ...arms up
            p.elbowL = p.elbowR = 2.1 - k * 1.7;
            p.armOutL = p.armOutR = 0.3;
            p.crouch = 0.12 * Math.sin(k * Math.PI);
            p.hipL = p.hipR = 0.3 * Math.sin(k * Math.PI);
            p.kneeL = p.kneeR = 0.6 * Math.sin(k * Math.PI);
            p.rootRoll = Math.sin(t * 40) * 0.015; // shivering
          } else {
            // in: a hop forward, then down to the neck
            const u = t - tJump;
            const d = walkLen + Math.min(1, u / 0.3) * 0.7;
            x = startP[0] + ux * d;
            z = startP[1] + uz * d;
            const drop =
              u < 0.3
                ? 0.25 * Math.sin((u / 0.3) * Math.PI)
                : -Math.min(1.42, (u - 0.3) * 6) + (u > 0.55 ? Math.sin((u - 0.55) * 5) * 0.06 * Math.exp(-(u - 0.55)) : 0);
            y = holeY + drop;
            idlePose(p, t, 0, 0.4);
            p.shL = p.shR = u < 0.4 ? 2.6 : 1.2;
            p.armOutL = p.armOutR = u < 0.4 ? 0.2 : 1.0;
            p.elbowL = p.elbowR = 0.3;
            p.hipL = p.hipR = u < 0.3 ? 0.5 : 0.1;
            p.kneeL = p.kneeR = u < 0.3 ? 1.1 : 0.2;
            p.expr = 1;
            p.headPitch = -0.15;
          }
          cast.add(x, y, z, yaw, p, bare);
          // camera: close and low on the ice, south of the holes, tilted up into the aurora; a slow push in
          const cp = V(h1[0] + 1.3, 0, h1[1] + lerp(5.6, 4.7, easeInOut(t / dur)));
          cp.y = holeY + lerp(0.5, 0.6, t / dur);
          this.aim(cp, V(h1[0] + 1.5, holeY + 1.75, h1[1] - 6), 58);
          this.emit.steam = (time, out) => {
            const i = aur ? 0 : Math.floor(time * 7) % 2;
            const hx = i ? h2[0] : h1[0],
              hz = i ? h2[1] : h1[1];
            out.pos.set(hx + (rand(Math.floor(time * 13)) - 0.5) * 0.6, holeY + 0.1, hz + (rand(Math.floor(time * 13), 2) - 0.5) * 0.6);
            out.vel.set(0.15, 0.35, -0.05);
            // (intro2) the hole breathes harder once a body has gone in
            out.rate = i === 0 && time > tSplash ? 1 : 0.7;
          };
          this.particles(this.steam, "steam", t, this.emit.steam);
          this.emit.splash = (time, out) => {
            out.pos.set(h1[0], holeY + 0.1, h1[1]);
            out.vel.set(0, 3.6, 0);
            out.rate = time > tSplash && time < tSplash + 0.25 ? 1 : 0;
          };
          this.particles(this.splash, "splash", t, this.emit.splash);
          return this.focus.set(h1[0], holeY, h1[1]);
        },
      });
      cue(T - dur, "wind", dur, 0.5);
      cue(T - dur + tSplash, "splash", 0, 1);
    }

    // ---- the après-ski club and its street
    const club = f.venues.find((v) => /Hissi/i.test(v.name) && v.kind === "club") ?? f.venues.find((v) => v.kind === "club") ?? f.venues[0];
    let ox = club.door[0] - club.x,
      oz = club.door[1] - club.z;
    {
      const l = Math.hypot(ox, oz) || 1;
      ox /= l;
      oz /= l;
    }
    const door: Pt = [club.door[0] + ox * 0.6, club.door[1] + oz * 0.6];
    const [cx, cz] = rightOf(ox, oz); // along the facade
    const crowdN = this.low ? 6 : 10;
    // ============================================================ 8. après-ski spilling out of the door
    {
      const dur = 3.6;
      const spots = Array.from({ length: crowdN }, (_, i) => {
        const a = (i / (crowdN - 1) - 0.5) * 2.4;
        const r = 3.2 + (i % 3) * 1.3 + rand(i, 9) * 0.6;
        return {
          x: door[0] + ox * Math.cos(a) * r + cx * Math.sin(a) * r * 1.3,
          z: door[1] + oz * Math.cos(a) * r + cz * Math.sin(a) * r * 1.3,
          emote: [3, 7, 4, 3, 7, 3, 4, 7, 3, 7][i],
          cup: i % 3 !== 1,
          off: rand(i, 7) * 3,
          look: cast.look("party" + i, i % 4 === 0 ? "street" : "ski", 300 + i),
        };
      });
      const heroSpot = { x: door[0] + ox * 4.4, z: door[1] + oz * 4.4 };
      add({
        name: "apres",
        dur,
        tod: 18.8,
        wx: WX({ snow: 0.25, cloud: 0.4 }),
        run: (t) => {
          for (const s of spots) {
            if (Math.hypot(s.x - heroSpot.x, s.z - heroSpot.z) < 1.4) continue;
            const yaw = yawOf(heroSpot.x - s.x, heroSpot.z - s.z) + Math.sin(t + s.off) * 0.4;
            idlePose(p, t + s.off, 1, s.off);
            applyEmote(p, s.emote, (t + s.off) % (s.emote === 3 ? 40 : 2.8), s.cup);
            drunkOverlay(p, 0.4, t, s.off);
            cast.add(s.x, this.gy(s.x, s.z), s.z, yaw, p, s.look);
          }
          // hero: the worm, on the snow, in front of everyone
          idlePose(p, t, 1, 0.2);
          applyEmote(p, 8, (t + 0.3) % 4.2, false);
          cast.add(heroSpot.x, this.gy(heroSpot.x, heroSpot.z), heroSpot.z, yawOf(cx, cz), p, hero);
          const k = easeInOut(t / dur);
          const cp = V(door[0] + ox * lerp(15, 10.5, k) + cx * 3.5, 0, door[1] + oz * lerp(15, 10.5, k) + cz * 3.5);
          cp.y = this.gy(cp.x, cp.z) + lerp(2.6, 2.0, k);
          this.aim(cp, V(door[0] + ox * 3.5, this.gy(door[0], door[1]) + 1.4, door[1] + oz * 3.5), 46);
          return this.focus.set(heroSpot.x, this.gy(heroSpot.x, heroSpot.z), heroSpot.z);
        },
      });
      cue(T - dur + 0.1, "cheer", 2.2, 0.8);
    }
    const apresStart = T - 3.6;

    // ============================================================ 9. the conga line takes the street
    const congaStart = T;
    {
      const dur = 3.8,
        n = this.low ? 6 : 9,
        vH = 1.25,
        gap = 0.82;
      // out of the door, a turn along the facade, down the street
      const pts: Pt[] = [
        [door[0] - ox * 1.5, door[1] - oz * 1.5],
        [door[0] + ox * 1.5, door[1] + oz * 1.5],
        [door[0] + ox * 3.2 + cx * 1.8, door[1] + oz * 3.2 + cz * 1.8],
        [door[0] + ox * 3.8 + cx * 5, door[1] + oz * 3.8 + cz * 5],
        [door[0] + ox * 4 + cx * 26, door[1] + oz * 4 + cz * 26],
      ];
      const line = new Path(smoothPts(pts));
      const looks = Array.from({ length: n }, (_, i) => (i === 0 ? hero : cast.look("conga" + i, i % 3 === 2 ? "street" : "ski", 500 + i)));
      add({
        name: "conga",
        dur,
        tod: 19.4,
        wx: WX({ snow: 0.3, cloud: 0.45 }),
        run: (t) => {
          const beat = t / BEAT; // (intro3) on the score's beat (the cut starts on a beat)
          const sh = 10.5 + vH * t;
          for (let i = 0; i < n; i++) {
            const s = sh - i * gap;
            if (s < 1.3) continue; // still inside
            const o = this.at(line, s);
            walkPose(p, stridePhase(s, vH), vH);
            congaPose(p, i === 0, beat);
            if (i > 0) drunkOverlay(p, 0.25, t, i);
            const x = o[0],
              z = o[1];
            cast.add(x, this.gy(x, z), z, yawOf(o[2], o[3]), p, looks[i]);
          }
          // (intro2) a three-quarter from across the street, tracking the middle of the line as it crosses the frame
          const mid = this.at(line, sh - 3.2);
          const cp = V(mid[0] + ox * 8 + cx * 2.6, 0, mid[1] + oz * 8 + cz * 2.6);
          cp.y = this.gy(cp.x, cp.z) + 1.6;
          this.aim(cp, V(mid[0] + cx * 0.8, this.gy(mid[0], mid[1]) + 1.0, mid[1] + cz * 0.8), 46);
          return this.focus.set(mid[0], this.gy(mid[0], mid[1]), mid[1]);
        },
      });
    }

    // ============================================================ 10. snowmobile, poliisi (late night)
    const chaseS = Math.min(bus.total - 260, stopS + 70);
    {
      const dur = 3.3,
        vS = 12.5;
      add({
        name: "chase",
        dur,
        tod: 23.2,
        wx: WX({ snow: 0.4, cloud: 0.55, windX: 1.5 }),
        run: (t) => {
          const s = chaseS + vS * t;
          const o = this.at(bus, s);
          const [rx, rz] = rightOf(o[2], o[3]);
          const weave = 1.4 * Math.sin(t * 2.3);
          const x = o[0] + rx * weave,
            z = o[1] + rz * weave;
          const steer = Math.cos(t * 2.3) * 0.5;
          const yaw = yawOf(o[2], o[3]) - steer * 0.35;
          this.sled.place(world, x, z, yaw, s, -steer * 0.4);
          this.sled.lights(true, 1);
          this.sled.m.root.updateMatrixWorld(true);
          sledRidePose(p, { role: 0, scale: hero.scale, bulk: hero.bulk, speed: vS, steer, time: t, seed: 1 });
          this.v.set(0, SLED_ANCHOR[0][0], SLED_ANCHOR[0][1]).applyMatrix4(this.sled.m.body.matrixWorld);
          cast.add(this.v.x, this.v.y, this.v.z, yaw, p, hero);
          // the poliisi, right on his tail and a little to the left, blue lights on
          const ps = s - 6.5;
          const q = this.at(bus, ps);
          const [qx, qz] = rightOf(q[2], q[3]);
          const pX = q[0] - qx * 0.9,
            pZ = q[1] - qz * 0.9;
          this.police.place(world, pX, pZ, yawOf(q[2], q[3]), ps);
          this.police.lights(true, 1);
          this.police.blue(t);
          this.wash.place((a, b) => this.gb(a, b), pX, pZ, yawOf(q[2], q[3]), t, 1.1);
          // camera: low, off his right front, on a long lens; they close in on it until the sled is alongside
          const c = this.at(bus, s + 6.5 - 1.3 * t);
          const [cxx, czz] = rightOf(c[2], c[3]);
          const cp = V(c[0] + cxx * 2.9, 0, c[1] + czz * 2.9);
          cp.y = this.gb(cp.x, cp.z) + 0.75;
          this.aim(cp, V(lerp(x, pX, 0.55), this.gy(x, z) + 1.0, lerp(z, pZ, 0.55)), 33);
          this.emit.spray = (time, out) => {
            const ss = chaseS + vS * time;
            const oo = bus.at(ss);
            const [ax, az] = rightOf(oo[2], oo[3]);
            const wv = 1.4 * Math.sin(time * 2.3);
            out.pos.set(oo[0] + ax * wv - oo[2] * 1.5, this.gy(oo[0], oo[1]) + 0.2, oo[1] + az * wv - oo[3] * 1.5);
            out.vel.set(-oo[2] * 3, 1.4, -oo[3] * 3);
            out.rate = 0.9;
          };
          this.particles(this.spray, "spray", t, this.emit.spray);
          return this.focus.set(x, this.gy(x, z), z);
        },
      });
      cue(T - dur, "engine", dur + 0.3, 1);
      cue(T - dur, "siren", dur + 0.2, 1);
    }

    // ============================================================ 11. the reindeer will not move
    {
      const dur = 4.1;
      const sR = Math.min(bus.total - 40, chaseS + 150);
      const r = bus.at(sR).slice();
      const [rx, rz] = rightOf(r[2], r[3]);
      const roadYaw = yawOf(r[2], r[3]);
      const sledStop = sR - 4.6,
        polStop = sR - 13;
      const sledAt = (t: number) => sledStop - 26 * Math.pow(1 - Math.min(1, t / 1.5), 2);
      const polAt = (t: number) => polStop - 34 * Math.pow(1 - Math.min(1, t / 1.9), 2);
      add({
        name: "reindeer",
        dur,
        tod: 23.4,
        wx: WX({ snow: 0.45, cloud: 0.6, windX: 1.6 }),
        run: (t) => {
          Deer.glow.value = 0.3; // (intro2) readable fur under the street lights, like the crowd's night glow
          // the reindeer: stands across the lane and chews
          const dyaw = roadYaw + Math.PI / 2;
          // (intro2) head round to the headlights once they stop, then back to chewing for the photo
          const lookAt = t < 1.0 ? 0.1 : 0.6 * smooth((t - 1.0) / 0.6) * (1 - 0.4 * smooth((t - 3.3) / 0.5));
          this.deer[0].place(
            world,
            r[0] + rx * 0.8,
            r[1] + rz * 0.8,
            dyaw,
            0,
            0,
            t > 3.4 ? 0.25 * smooth((t - 3.4) / 0.5) : 0.05,
            lookAt + Math.sin(t * 0.7) * 0.04,
            t,
          );
          this.deer[1].place(
            world,
            r[0] + rx * (widAt(sR) / 2 + 2.5) - r[2] * 9,
            r[1] + rz * (widAt(sR) / 2 + 2.5) - r[3] * 9,
            roadYaw + 2.2,
            0,
            0,
            0.85,
            0,
            t + 1.3,
          );
          const s = sledAt(t);
          const o = this.at(bus, s);
          const [ax, az] = rightOf(o[2], o[3]);
          const sx = o[0] + ax * 0.4,
            sz = o[1] + az * 0.4;
          this.sled.place(world, sx, sz, roadYaw, s);
          this.sled.lights(true, 1);
          this.sled.m.root.updateMatrixWorld(true);
          sledRidePose(p, { role: 0, scale: hero.scale, bulk: hero.bulk, speed: t < 1.5 ? 6 * (1 - t / 1.5) : 0, steer: 0, time: t, seed: 1 });
          if (t > 2.2) {
            // a selfie with the reindeer: phone up at arm's length, turned so both of them are in it
            const k = smooth((t - 2.2) / 0.4);
            p.phone = true;
            p.shR = lerp(p.shR, 2.3, k);
            p.elbowR = lerp(p.elbowR, 0.15, k);
            p.armOutR = lerp(p.armOutR, 0.75, k);
            p.torsoYaw = -0.5 * k;
            p.headYaw = -0.35 * k;
            p.headPitch = -0.15 * k;
            p.shL = lerp(p.shL, 1.1, k); // and a thumbs-up-ish free hand
            p.expr = 2;
          }
          this.v.set(0, SLED_ANCHOR[0][0], SLED_ANCHOR[0][1]).applyMatrix4(this.sled.m.body.matrixWorld);
          cast.add(this.v.x, this.v.y, this.v.z, roadYaw, p, hero);
          const ps = polAt(t);
          const q = this.at(bus, ps);
          const [qx, qz] = rightOf(q[2], q[3]);
          this.police.place(world, q[0] + qx * 0.6, q[1] + qz * 0.6, roadYaw, ps);
          this.police.lights(true, 1);
          this.police.blue(t);
          this.wash.place((a, b) => this.gb(a, b), q[0] + qx * 0.6, q[1] + qz * 0.6, roadYaw, t, 1.1);
          // (intro2) camera: low, just past the reindeer's shoulder, looking back down the road at what it stopped;
          // the reindeer large on the right, the sled in the middle, the poliisi behind
          const cpos = this.at(bus, sR + 3.0);
          const cp = V(cpos[0] - rx * 2.4, 0, cpos[1] - rz * 2.4);
          cp.y = this.gy(cp.x, cp.z) + 0.8 + t * 0.02;
          const tg = this.at(bus, sR - 3);
          this.aim(cp, V(tg[0] + rx * 0.6, this.gy(tg[0], tg[1]) + 1.15, tg[1] + rz * 0.6), 46);
          return this.focus.set(tg[0], this.gy(tg[0], tg[1]), tg[1]);
        },
      });
      const s0 = T - dur;
      cue(s0, "engine", 1.4, 0.7);
      cue(s0 + 0.4, "brake", 0, 0.6);
      cue(s0 + 1.7, "whoop", 0, 1);
      cue(s0, "wind", dur, 0.8);
      cue(s0 + 3.1, "shutter", 0, 1);
    }

    // ============================================================ 12. the morning after
    {
      const dur = 3.4;
      const hotel = f.venues.find((v) => /your hotel/i.test(v.name)) ?? f.venues.find((v) => v.kind === "hotel") ?? club;
      let hx = hotel.door[0] - hotel.x,
        hz = hotel.door[1] - hotel.z;
      const hl = Math.hypot(hx, hz) || 1;
      hx /= hl;
      hz /= hl;
      const [sx2, sz2] = rightOf(hx, hz);
      const bx = hotel.door[0] + hx * 3.2 + sx2 * 1.6,
        bz = hotel.door[1] + hz * 3.2 + sz2 * 1.6;
      const lieYaw = yawOf(sx2, sz2);
      add({
        name: "morning",
        dur,
        tod: 10.1,
        wx: WX({ snow: 0.05, cloud: 0.25, windX: 0.3 }),
        run: (t) => {
          crashPose(p, 0, t, 0);
          p.expr = 0;
          p.headYaw = 0.25;
          p.armOutL = 1.5;
          p.shR = 2.6; // one arm thrown over the head
          p.elbowR = 0.6;
          p.skis = 0;
          const by = this.gy(bx, bz) - 0.12; // half sunk in the bank
          cast.add(bx, by, bz, lieYaw, p, hero);
          // a reindeer has come to investigate: it walks in past his head, side on to us, and sniffs the beanie
          const dk = smooth(t / 1.4);
          const hdx = bx - sx2 * 1.2,
            hdz = bz - sz2 * 1.2; // his head (lying on his back, head towards -side)
          const reach = 1.25; // root to muzzle with the head down
          const back = lerp(3.2, 0, dk);
          const dx2 = hdx - sx2 * (reach + back) + hx * 0.15,
            dz2 = hdz - sz2 * (reach + back) + hz * 0.15;
          const sniff = t > 1.4 ? Math.sin(t * 9) * 0.05 : 0;
          this.deer[0].place(
            world,
            dx2,
            dz2,
            yawOf(sx2, sz2),
            t * 6,
            t < 1.4 ? 0.6 * (1 - dk) : 0,
            t < 1.2 ? 0.25 : 0.25 + 0.65 * smooth((t - 1.2) / 0.5),
            sniff,
            t,
          );
          const k = easeInOut(t / dur);
          const cp = V(bx + hx * lerp(6.4, 5.4, k) - sx2 * 0.6, 0, bz + hz * lerp(6.4, 5.4, k) - sz2 * 0.6);
          cp.y = this.gy(cp.x, cp.z) + lerp(1.6, 1.35, k);
          this.aim(cp, V(bx - sx2 * 1.5 - hx * 0.3, by + 0.55, bz - sz2 * 1.5 - hz * 0.3), 42);
          return this.focus.set(bx, by, bz);
        },
      });
      cue(T - dur + 0.5, "snore", 0, 1);
      cue(T - dur + 1.9, "snore", 0, 1);
      this.cards.push({ t0: T - dur + 0.35, t1: T - dur + 2.0, big: "Day 2", small: "10:04 · the sun is still not up" });
    }

    // ============================================================ 13. title: crane up over the village into the aurora
    {
      const dur = 5.6;
      const top = V(-1265, 0, -1420);
      const vil = V(village.x, 0, village.z);
      add({
        name: "title",
        dur,
        tod: 21.6,
        wx: WX({ snow: 0.08, cloud: 0, activity: 1, windX: 0.3 }),
        run: (t) => {
          const k = easeInOut(t / dur);
          const cp = V(lerp(top.x, top.x + (vil.x - top.x) * 0.18, k), 0, lerp(top.z, top.z + (vil.z - top.z) * 0.18, k));
          cp.y = this.gy(cp.x, cp.z) + lerp(6, 70, k);
          const tg = V(vil.x, this.gy(vil.x, vil.z) + lerp(10, 190, smooth((t / dur) * 1.15)), vil.z - 300 * k);
          this.aim(cp, tg, 52);
          return this.focus.set(vil.x, this.gy(vil.x, vil.z), vil.z);
        },
      });
      this.titleAt = T - dur + 1.6;
      cue(this.titleAt - 0.05, "boom", 0, 1);
      cue(T - dur, "wind", dur, 0.6);
    }
    // ============================================================ (intro3) the new shots, then the cut
    buildMayhem(this, {
      add,
      cue,
      game: (t, name, vol, o) => this.cues.push({ t, sfx: "game", name, vol, variant: o?.variant, pitch: o?.pitch, duck: o?.duck }),
      card: (c) => this.cards.push(c),
      now: () => T,
      WX,
      village,
      club: { door, ox, oz, cx, cz },
    });
    this.compose(TOURS_ENABLED ? PLAN : PLAN.filter((s) => s[0] !== "husky"));
  }

  /**
   * (intro3) Cut the film from the shots built above: each plan entry takes `beats` of the score's beat grid,
   * starting `off` seconds into the built shot; the cues and cards that belong to it move with it. Shots that
   * were not built (a feature switched off) collapse, and the score's form follows the cut.
   */
  private compose(plan: [string, number, number][]): void {
    const raw = this.shots.splice(0),
      cues = this.cues.splice(0),
      cards = this.cards.splice(0);
    const by = new Map(raw.map((s) => [s.name, s]));
    const owner = (t: number) => raw.find((s) => t >= s.start! - 1e-6 && t < s.start! + s.dur - 1e-6) ?? null;
    const rawTitle = this.titleAt;
    const cb = this.cardBeat;
    this.cardBeat = null;
    const at: Record<string, number> = {};
    let T = 0;
    for (const [name, beats, off] of plan) {
      const r = by.get(name);
      if (!r) continue;
      const dur = beats * BEAT,
        start = T,
        fx = r.fx;
      at[name] = start;
      this.shots.push({ name, dur, tod: r.tod, wx: r.wx, start, run: (t) => r.run(t + off), fx: fx ? (t) => fx(t + off) : undefined });
      const map = (t: number) => start + (t - r.start! - off);
      for (const c of cues) {
        if (owner(c.t) !== r) continue;
        let rel = c.t - r.start! - off,
          d = c.dur;
        if (rel < -0.02) {
          if (!d || rel + d < 0.25) continue; // a sustained sound already going: join it at the cut
          d += rel;
          rel = 0;
        }
        if (rel >= dur) continue;
        this.cues.push({ ...c, t: start + rel, dur: d });
      }
      for (const c of cards) if (owner(c.t0) === r) this.cards.push({ ...c, t0: Math.max(start, map(c.t0)), t1: map(c.t1) });
      if (cb && owner(cb.t0) === r) this.cardBeat = { ...cb, t0: map(cb.t0), t1: map(cb.t1) };
      if (name === "title") this.titleAt = map(rawTitle);
      T += dur;
    }
    this.total = T;
    for (const c of this.cards) c.t1 = Math.min(c.t1, T);
    const bt = (n: string, d: number) => Math.round((at[n] ?? d * BEAT) / BEAT);
    const end = Math.round(T / BEAT);
    const form = {
      build: bt("kicker", 10),
      drop: bt("yardsale", 15) + 1,
      stop: bt("blackout", 66),
      rebuild: bt("pistol", 68),
      drop2: bt("chase", 75),
      breath: bt("morning", end - 16),
      title: bt("title", end - 12),
      hit: bt("title", end - 12) + 2,
      end,
    };
    this.form = form;
    this.score = buildScore(form);
    this.music.length = 0;
  }
}

/** (intro3) the cut: shot, beats (at 145 bpm), seconds into the built shot */
const PLAN: [string, number, number][] = [
  ["approach", 4, 0],
  ["touchdown", 3, 0],
  ["road", 3, 1.3],
  ["kicker", 5, 0.68],
  ["yardsale", 5, 0.23],
  ["pack", 3, 0],
  ["shots", 3, 0],
  ["shotski", 3, 0],
  ["kippis", 4, 0],
  ["husky", 4, 0.75],
  ["rifle", 4, 0],
  ["moose", 4, 0],
  ["flare", 3, 0],
  ["brawl", 5, 0],
  ["bouncer", 4, 0],
  ["shove", 3, 0],
  ["conga", 4, 3 * BEAT],
  ["stumble", 4, 0],
  ["blackout", 2, 0],
  ["pistol", 3, 0],
  ["arrest", 4, 0],
  ["chase", 6, 0.4],
  ["reindeer", 4, 1.6],
  ["morning", 4, 0.3],
  ["title", 12, 0.77],
];

/** Chaikin-smoothed polyline (no kinks for walkers). */
function smoothPts(pts: Pt[], iters = 2): Pt[] {
  let p = pts;
  for (let k = 0; k < iters; k++) {
    const out: Pt[] = [p[0]];
    for (let i = 0; i < p.length - 1; i++) {
      const [x0, z0] = p[i],
        [x1, z1] = p[i + 1];
      out.push([x0 * 0.75 + x1 * 0.25, z0 * 0.75 + z1 * 0.25], [x0 * 0.25 + x1 * 0.75, z0 * 0.25 + z1 * 0.75]);
    }
    out.push(p[p.length - 1]);
    p = out;
  }
  return p;
}
