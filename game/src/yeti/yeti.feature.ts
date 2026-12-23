import * as THREE from "three";
import { defineFeature } from "../features/context";
import { audio } from "../audio";
import { notify } from "../ui/notif";
import { registerAction } from "../player/actions";
import { BEAR_VILLAGE } from "../npc/bear";
import { forestRegistry } from "../world/trees";
import { fellY } from "../world/fell";
import { YetiFigure } from "./model";
import { foundIt, type Held, heldFor, isGoing, NOTICE_M, stepYeti, wayRound, yetiDrop, type YetiBrain, type YetiEvent, type YetiState } from "./rules";
import type { Lair, Pose, ShareHost } from "./share";
import { deed } from "../sim/deeds";
import { progOf } from "../sim/progress";
import { toast as simToast } from "../sim/state";

declare module "../sim/deeds" {
  interface Deeds {
    yeti: true;
  }
}

declare module "../features/context" {
  interface Handles {
    yeti: YetiGlue;
  }
}

/** Seconds of play between sightings: the first one comes a little sooner so it is a real find, not a myth. */
const FIRST_GAP: [number, number] = [12 * 60, 22 * 60];
const GAP: [number, number] = [25 * 60, 45 * 60];
const PHOTO_RANGE = 55;
const PHOTO_VIEW = 0.9;
const RUMOUR_R = 100;
/** hot/cold: the circle shrinks towards this as the player closes in, so it narrows the search instead of just marking a district */
const RUMOUR_MIN_R = 45;
const RUMOUR_SHRINK = 0.32;
/** how far off the circle's centre the creature sits, fixed so the centre does not slide onto it as the circle shrinks */
const RUMOUR_OFFSET_M = 20;
const LAIR_DIST: [number, number] = [200, 380];
const RUMOUR_S = 20 * 60;
const RUMOUR_FADE_S = 90;
const WAKE_DIST = 140;
const WAKE_NEAR = 20;
const MAX_LIFE = 6 * 60;
const FELL = fellY(400);

const LINES: Partial<Record<YetiEvent, (named: boolean) => string>> = {
  notice: () => "Something big and white is looking at you from between the trees.",
  wave: (n) => `${n ? "The Yeti" : "The creature"} waves. It seems to want a photo as much as you do.`,
  bolt: (n) => `${n ? "The Yeti" : "The creature"} startles and bolts into the forest. Sorry, mate.`,
};
const CRY: Partial<Record<YetiEvent, { gain: number; pitch: number; ref: number }>> = {
  notice: { gain: 0.6, pitch: 0.42, ref: 10 },
  wave: { gain: 0.6, pitch: 0.62, ref: 10 },
  bolt: { gain: 1, pitch: 0.36, ref: 14 },
};
const STRIDE_M = 1.35;
const SEEN_KEY = "levi.yeti.seen";
const SEEN_EDGE = 0.9;
const SEEN_DIST = 70;
export const SLIPPED_LINE = "The Yeti slipped away. Maybe next time.";
export const PHOTO_LINE = "Photographic evidence: one very blurry Yeti. Nobody at the bar will believe you.";

const CAPTIONS = [
  "Something big and white out in the trees. Look at the blur.",
  "Told you. Nobody believed me at the bar.",
  "Mysterious creature, shy, very photogenic. Zoom did not help.",
  "Levi fell keeps secrets. Here is one of them.",
];

const MIRROR_EXTRAP_S = 1.5;
const MIRROR_SNAP_M = 25;
const BEAT_OF: Partial<Record<YetiState, YetiEvent>> = { curious: "notice", wave: "wave", bolt: "bolt" };

const rand = (r: [number, number]): number => r[0] + Math.random() * (r[1] - r[0]);
const V = new THREE.Vector3();
const D = new THREE.Vector3();

export class YetiGlue implements ShareHost {
  readonly brain: YetiBrain = { state: "wander", st: 0, x: 0, z: 0, yaw: 0, tx: 0, tz: 0, v: 0, calm: 0 };
  readonly rig: YetiFigure;
  active = false;
  photographed = false;
  photos = 0;
  sightings = 0;
  wait = rand(FIRST_GAP);
  // Reused so no array is allocated per frame.
  readonly zones: { x: number; z: number; r: number; a: number }[] = [];
  private rumourLeft = 0;
  private offDir = 0;
  lurking = false;
  /** seconds before a creature sent back to its lair may wake again, so it never jumps back in front of the player */
  private rest = 0;
  private returned = false;
  private lairX = 0;
  private lairZ = 0;
  private roomLeft = 0;
  mirror = false;
  private rx = 0;
  private rz = 0;
  private poseAge = 0;
  // lair() and pose() fill these in place; the share reads them every frame.
  private readonly lairOut: Lair = { x: 0, z: 0, off: 0, left: 0, lurking: false };
  private readonly poseOut: Pose = { x: 0, z: 0, yaw: 0, state: "wander", v: 0 };
  /** counts the creatures started here, so the room hears of a new one even when it replaces the last at once */
  private started = 0;
  /** this player's circle for the room's event has ended (they found it), so the owner's heartbeats do not bring it back */
  private circleDone = false;
  seen = ((): boolean => {
    try {
      return localStorage.getItem(SEEN_KEY) === "1";
    } catch {
      return false;
    }
  })();
  private wave = 0;
  private stride = 0;
  private life = 0;
  private lastPx = NaN;
  private lastPz = NaN;
  private pspeed = 0;
  private vehicle = false;
  private trunkHit = false;
  private readonly onTrunk = (): void => {
    this.trunkHit = true;
  };
  private readonly pick = (): number => Math.random();

  constructor(
    private o: {
      world: import("../features/context").AppContext["world"];
      camera: THREE.PerspectiveCamera;
      toast: (t: string, k?: "good" | "info" | "bad") => void;
      onRumour?: (x: number, z: number) => void;
    },
  ) {
    this.rig = new YetiFigure(o.world);
    this.rig.root.visible = false;
  }

  private okSpot(x: number, z: number): boolean {
    const w = this.o.world;
    if (Math.hypot(x - BEAR_VILLAGE.x, z - BEAR_VILLAGE.z) < BEAR_VILLAGE.r) return false;
    if (w.isOnRoad(x, z) || w.pisteAt(x, z)) return false;
    V.set(x, 0, z);
    if (w.collide(V, 1.5)) return false;
    const y = w.heightAt(x, z);
    if (!Number.isFinite(y)) return false;
    if ((forestRegistry.current?.densityAt(x, z) ?? 0) < 0.3 && y <= FELL) return false;
    return !this.nearTrunk(x, z, 2.5);
  }

  private nearTrunk(x: number, z: number, r: number): boolean {
    this.trunkHit = false;
    forestRegistry.current?.eachTrunk(x, z, r, this.onTrunk);
    return this.trunkHit;
  }

  private inView(x: number, y: number, z: number): number {
    this.o.camera.getWorldDirection(D);
    const dx = x - this.o.camera.position.x,
      dy = y - this.o.camera.position.y,
      dz = z - this.o.camera.position.z;
    const l = Math.hypot(dx, dy, dz) || 1;
    return (D.x * dx + D.y * dy + D.z * dz) / l;
  }

  private onScreen(x: number, y: number, z: number): boolean {
    V.set(x, y, z).project(this.o.camera);
    return V.z < 1 && Math.abs(V.x) < SEEN_EDGE && Math.abs(V.y) < SEEN_EDGE;
  }

  private markSeen(): void {
    this.seen = true;
    try {
      localStorage.setItem(SEEN_KEY, "1");
    } catch {}
  }

  private startRumour(px: number, pz: number): boolean {
    for (let k = 0; k < 24; k++) {
      const a = Math.random() * Math.PI * 2;
      const d = rand(LAIR_DIST);
      const x = px + Math.cos(a) * d,
        z = pz + Math.sin(a) * d;
      if (!this.okSpot(x, z)) continue;
      const off = Math.random() * Math.PI * 2;
      this.zones.length = 0;
      this.zones.push({ x, z, r: RUMOUR_R, a: 1 });
      this.offDir = off;
      this.lairX = x;
      this.lairZ = z;
      this.fitZone(px, pz);
      this.rumourLeft = this.roomLeft = RUMOUR_S;
      this.started++;
      this.circleDone = false;
      const b = this.brain;
      b.state = "wander";
      b.st = b.v = b.calm = 0;
      this.rest = 0;
      this.returned = false;
      b.yaw = Math.random() * Math.PI * 2;
      this.active = true;
      this.wave = 0;
      this.hide();
      this.o.onRumour?.(this.zones[0].x, this.zones[0].z);
      return true;
    }
    return false;
  }

  private hide(): void {
    const b = this.brain;
    b.state = "wander";
    b.st = b.v = b.calm = 0;
    b.x = b.tx = this.rx = this.lairX;
    b.z = b.tz = this.rz = this.lairZ;
    this.lurking = true;
    this.rig.root.visible = false;
    this.photographed = false;
    this.life = 0;
  }

  private retire(): void {
    if (!this.zones.length) return this.remove();
    this.hide();
    this.rest = 25;
    this.returned = true;
  }

  private endRumour(): void {
    if (this.zones.length && this.active) this.circleDone = true;
    this.zones.length = 0;
    this.rumourLeft = 0;
  }

  private fitZone(px: number, pz: number): void {
    const zn = this.zones[0];
    if (!zn) return;
    const d = Math.hypot(px - this.lairX, pz - this.lairZ);
    const r = Math.max(RUMOUR_MIN_R, Math.min(RUMOUR_R, d * RUMOUR_SHRINK));
    zn.r = r;
    zn.x = this.lairX + Math.cos(this.offDir) * RUMOUR_OFFSET_M;
    zn.z = this.lairZ + Math.sin(this.offDir) * RUMOUR_OFFSET_M;
  }

  private slipped(): void {
    if (this.active && this.zones.length && !this.circleDone && (this.lurking || !this.rig.root.visible)) this.o.toast(SLIPPED_LINE, "info");
  }

  private tickRumour(dt: number): void {
    if (!this.zones.length) return;
    if (this.active && this.lurking) this.fitZone(this.lastPx, this.lastPz);
    this.rumourLeft -= dt;
    this.zones[0].a = Math.max(0, Math.min(1, this.rumourLeft / RUMOUR_FADE_S));
    if (this.rumourLeft <= 0) {
      this.slipped();
      if (this.active && this.lurking && !this.mirror) this.remove();
      else this.endRumour();
    }
  }

  private remove(): void {
    this.active = false;
    this.lurking = false;
    this.mirror = false;
    this.roomLeft = 0;
    this.rig.root.visible = false;
    this.endRumour();
    this.wait = rand(GAP);
  }

  private cry(ev: YetiEvent): void {
    const b = this.brain;
    const y = this.o.world.heightAt(b.x, b.z) + 2;
    const c = CRY[ev];
    if (c) audio.playOutdoors("groan", b.x, y, b.z, c);
    if (ev === "bolt") audio.playOutdoors("treeCrack", b.x, y, b.z, { gain: 0.7, delay: 0.3, ref: 10 });
  }

  private tread(dt: number, y: number): void {
    this.stride += this.brain.v * dt;
    if (this.stride < STRIDE_M) return;
    this.stride = 0;
    audio.playOutdoors("step", this.rx, y, this.rz, { variant: 1, pitch: 0.6, speed: this.brain.v });
  }

  private readonly held: Held = { x: 0, z: 0, s: 0 };
  private move(px: number, pz: number, dt: number): void {
    const b = this.brain;
    const ox = b.x,
      oz = b.z;
    const ev = stepYeti(b, dt, px, pz, this.pspeed, this.pick, this.vehicle);
    if (!isGoing(b)) this.held.s = 0;
    const line = ev && LINES[ev];
    if (ev) this.cry(ev);
    if (line) this.o.toast(line(this.seen), ev === "bolt" ? "bad" : "info");
    V.set(b.x, this.o.world.heightAt(b.x, b.z), b.z);
    const w = this.o.world;
    if (w.isOnRoad(b.x, b.z) || w.pisteAt(b.x, b.z) || w.collide(V, 1) || this.nearTrunk(b.x, b.z, 1.1)) {
      b.x = ox;
      b.z = oz;
      b.yaw += (Math.random() < 0.5 ? -1 : 1) * 0.9;
      // pick a fresh way round, so it never keeps pushing at the same obstacle
      wayRound(b, px, pz, this.pick, heldFor(this.held, b, dt));
    }
  }

  update(playing: boolean, outdoors: boolean, inside: boolean, px: number, pz: number, dt: number, clock: number, vehicle = false): void {
    this.vehicle = vehicle;
    if (Number.isFinite(this.lastPx) && dt > 0) this.pspeed = Math.min(30, Math.hypot(px - this.lastPx, pz - this.lastPz) / dt);
    this.lastPx = px;
    this.lastPz = pz;
    if (!playing) return;
    this.tickRumour(dt);
    if (this.active) this.roomLeft = Math.max(0, this.roomLeft - dt);
    if (this.mirror) return this.mirrorFrame(px, pz, dt, clock);
    if (!this.active) {
      this.wait -= dt;
      if (this.wait <= 0 && !this.startRumour(px, pz)) this.wait = 5;
      return;
    }
    if (this.lurking) {
      if (this.roomLeft <= 0 && !this.zones.length) return this.remove();
      this.rest -= dt;
      const d = Math.hypot(px - this.brain.x, pz - this.brain.z);
      if (!outdoors || d > WAKE_DIST || this.rest > 0) return;
      if (this.returned && d > WAKE_NEAR && this.onScreen(this.brain.x, this.o.world.heightAt(this.brain.x, this.brain.z) + 1.2, this.brain.z)) return;
      this.lurking = false;
      this.sightings++;
      this.rig.root.visible = true;
      this.life = 0;
      this.rx = this.brain.x;
      this.rz = this.brain.z;
      return;
    }
    if (inside) return this.retire();
    if (!outdoors) return;
    this.life += dt;
    this.move(px, pz, dt);
    const b = this.brain;
    this.rx = b.x;
    this.rz = b.z;
    const y = this.draw(px, pz, dt, clock);
    const d = Math.hypot(px - b.x, pz - b.z);
    const gone = (b.state === "bolt" || b.state === "leave") && d > 90 && this.inView(b.x, y + 1.2, b.z) < 0;
    if (gone || d > 300 || (this.life > MAX_LIFE && d > 60 && this.inView(b.x, y + 1.2, b.z) < 0)) this.retire();
  }

  private draw(px: number, pz: number, dt: number, clock: number): number {
    const b = this.brain;
    const y = this.o.world.heightAt(this.rx, this.rz);
    const near = Math.hypot(px - this.rx, pz - this.rz);
    this.tread(dt, y);
    if (near < SEEN_DIST && this.onScreen(this.rx, y + 1.2, this.rz)) {
      if (!this.seen) this.markSeen();
      if (foundIt(near, true)) this.endRumour();
    }
    const wantWave = b.state === "wave" ? 1 : 0;
    this.wave += (wantWave - this.wave) * Math.min(1, dt * 5);
    const at = this.rig.at;
    at.x = this.rx;
    at.y = y;
    at.z = this.rz;
    at.yaw = b.yaw;
    at.v = b.v;
    at.wave = this.wave;
    at.clock = clock;
    at.distance = near;
    at.fell = this.o.world.heightAt(this.lairX, this.lairZ) > FELL;
    this.rig.draw(dt);
    return y;
  }

  private mirrorFrame(px: number, pz: number, dt: number, clock: number): void {
    if (!this.active || this.lurking) return;
    const b = this.brain;
    this.poseAge += dt;
    if (this.poseAge < MIRROR_EXTRAP_S) {
      b.x += -Math.sin(b.yaw) * b.v * dt;
      b.z += -Math.cos(b.yaw) * b.v * dt;
    } else b.v = 0;
    const k = Math.min(1, dt * 4);
    this.rx += (b.x - this.rx) * k;
    this.rz += (b.z - this.rz) * k;
    this.draw(px, pz, dt, clock);
  }

  lair(): Lair | null {
    if (!this.active) return null;
    const l = this.lairOut;
    l.x = this.lairX;
    l.z = this.lairZ;
    l.off = this.offDir;
    l.left = this.roomLeft;
    l.lurking = this.lurking;
    return l;
  }

  pose(): Pose | null {
    if (!this.active || this.lurking) return null;
    const b = this.brain;
    const p = this.poseOut;
    p.x = b.x;
    p.z = b.z;
    p.yaw = b.yaw;
    p.state = b.state;
    p.v = b.v;
    return p;
  }

  epoch(): number {
    return this.started;
  }

  adopt(l: Lair, fresh: boolean): void {
    if (fresh) {
      this.photographed = false;
      this.circleDone = false;
      this.wave = 0;
      this.zones.length = 0;
      if (l.left > 0) this.o.onRumour?.(l.x + Math.cos(l.off) * RUMOUR_OFFSET_M, l.z + Math.sin(l.off) * RUMOUR_OFFSET_M);
    }
    this.active = true;
    this.lairX = l.x;
    this.lairZ = l.z;
    this.offDir = l.off;
    this.roomLeft = l.left;
    if (l.left > 0 && !this.circleDone) {
      if (!this.zones.length) this.zones.push({ x: l.x, z: l.z, r: RUMOUR_R, a: 1 });
      this.rumourLeft = l.left;
      this.fitZone(this.lastPx, this.lastPz);
    }
    if (l.lurking && !this.lurking) this.hide();
  }

  show(p: Pose): void {
    const b = this.brain;
    const was = this.lurking ? null : b.state;
    if (this.lurking || !this.rig.root.visible) {
      this.lurking = false;
      this.rig.root.visible = true;
      this.rx = p.x;
      this.rz = p.z;
      this.sightings++;
    }
    b.x = p.x;
    b.z = p.z;
    b.yaw = p.yaw;
    b.state = p.state;
    b.v = p.v;
    this.poseAge = 0;
    if (Math.hypot(this.rx - p.x, this.rz - p.z) > MIRROR_SNAP_M) {
      this.rx = p.x;
      this.rz = p.z;
    }
    const beat = was !== p.state ? BEAT_OF[p.state] : undefined;
    const line = beat && LINES[beat];
    if (beat) this.cry(beat);
    if (line && Math.hypot(this.lastPx - p.x, this.lastPz - p.z) < NOTICE_M * 1.5) this.o.toast(line(this.seen), beat === "bolt" ? "bad" : "info");
  }

  mirroring(): boolean {
    return this.mirror;
  }

  drop(over: boolean): void {
    if (over) this.slipped();
    if (this.active) this.remove();
  }

  setMirror(on: boolean): void {
    if (this.mirror === on) return;
    this.mirror = on;
    // the owner's brain carries on from where the copy stood, so it does not jump
    if (!on) {
      const b = this.brain;
      b.x = this.rx;
      b.z = this.rz;
      b.st = b.calm = 0;
      b.tx = b.x;
      b.tz = b.z;
      this.life = 0;
      this.rest = 0;
      this.returned = false;
    }
  }

  canPhoto(): boolean {
    if (!this.active || this.lurking || this.photographed) return false;
    const y = this.o.world.heightAt(this.rx, this.rz);
    const d = Math.hypot(this.o.camera.position.x - this.rx, this.o.camera.position.z - this.rz);
    return d < PHOTO_RANGE && this.inView(this.rx, y + 1.5, this.rz) > PHOTO_VIEW;
  }

  spawnAhead(px: number, pz: number, yaw: number, dist = 25): void {
    const b = this.brain;
    b.state = "wander";
    b.st = b.v = b.calm = 0;
    b.x = px - Math.sin(yaw) * dist;
    b.z = pz - Math.cos(yaw) * dist;
    b.tx = b.x;
    b.tz = b.z;
    b.yaw = yaw + Math.PI;
    this.rx = b.x;
    this.rz = b.z;
    this.started++;
    this.lairX = b.x;
    this.lairZ = b.z;
    this.mirror = false;
    this.active = true;
    this.lurking = false;
    this.endRumour();
    this.photographed = false;
    this.life = 0;
    this.rig.root.visible = true;
  }

  get rumoured(): boolean {
    return this.zones.length > 0 && this.rumourLeft > RUMOUR_FADE_S;
  }

  rumour(): boolean {
    this.remove();
    const ok = this.startRumour(this.lastPx, this.lastPz);
    if (!ok) console.warn("yeti.rumour: no suitable spot for it near you; try elsewhere");
    return ok;
  }

  spawnHere(): void {
    this.o.camera.getWorldDirection(D);
    this.spawnAhead(this.lastPx, this.lastPz, Math.atan2(-D.x, -D.z), 30);
  }

  photo(): void {
    this.photographed = true;
    this.endRumour();
    this.photos++;
    this.markSeen();
    this.o.toast(PHOTO_LINE, "good");
  }
}

export default defineFeature("yeti", {
  after: ["phone"],
  mount(ctx) {
    const phone = ctx.get("phone");
    const yeti = new YetiGlue({
      world: ctx.world,
      camera: ctx.camera,
      toast: ctx.toast,
      onRumour: (x, z) => {
        const at = ctx.world.venueNear(x, z, 500)?.name;
        notify({
          app: "maps",
          key: "yeti.rumour",
          text: at ? `Something mystical is going on near ${at}` : "Something mystical is going on up on the fell",
          alert: { title: "Something is moving on the fell", x, z, still: () => yeti.rumoured },
        });
      },
    });
    ctx.scene.add(yeti.rig.root);
    ctx.onFrame("afterNpcs", (f) => {
      const p = f.state.player;
      const inside = !!f.state.interior || p.mode === "inside";
      const driving = p.mode === "drive";
      const outdoors = !inside && (p.mode === "walk" || p.mode === "ski" || driving);
      yeti.update(f.playing && !f.paused, outdoors, inside, p.x, p.z, f.paused ? 0 : f.dt, f.clock, driving);
    });
    // at the wheel the seat action ("Get out", 950) holds E, so the driver's photo ranks above it
    for (const [id, priority, driving] of [
      ["yeti.photo", 740, false],
      ["yeti.photo.drive", 960, true],
    ] as const)
      registerAction({
        id,
        key: "E",
        priority,
        label: (s) => ((s.player.mode === "drive") === driving && yeti.canPhoto() ? "Take a photo" : null),
        run: (s) => {
          if (!yeti.canPhoto()) return false;
          yeti.photo();
          deed(ctx.state(), "yeti");
          const p = progOf(s);
          const drop = yetiDrop(p.unlocked, Math.random());
          if (drop) {
            p.unlocked.push(drop.id);
            simToast(s, `The Yeti left something behind: ${drop.name}. Wear it from Profile on your phone (P).`, "good");
          }
          phone.sceneShot(CAPTIONS[Math.floor(Math.random() * CAPTIONS.length)]);
        },
        at: () => (yeti.active && !yeti.lurking ? { x: yeti.rig.root.position.x, z: yeti.rig.root.position.z, y: yeti.rig.root.position.y + 1.5 } : null),
      });
    ctx.debug("yeti", yeti);
    ctx.onDispose(() => yeti.rig.dispose());
    return yeti;
  },
});
