/**
 * A rare Yeti wandering the forests and the high fell, off the pistes and roads. It is shy and curious: it comes
 * closer when you stand still, waves, then ambles away; walk at it or run and it bolts. Press E to take a photo while
 * it is in view, on foot, skis or at the wheel; the shot opens the Frostagram post sheet with a suggested caption. With YETI_SHARE_ENABLED everyone in the
 * room meets the same one (share.ts, yetishare.feature.ts); each player still takes their own photo. The behaviour is in
 * rules.ts, the look in model.ts.
 */
import * as THREE from "three";
import { defineFeature } from "../features/context";
import { notify } from "../ui/notif";
import { registerAction } from "../player/actions";
import { BEAR_VILLAGE } from "../npc/bear";
import { forestRegistry } from "../world/trees";
import { fellY } from "../world/fell";
import { makeYeti, poseYeti } from "./model";
import { foundIt, NOTICE_M, stepYeti, yetiDrop, type YetiBrain, type YetiEvent, type YetiState } from "./rules";
import type { Lair, Pose, ShareHost } from "./share";
import { progOf } from "../sim/progress";
import { toast as simToast } from "../sim/state";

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
/** The map circle for a rumour: only ever a rough area with the creature somewhere inside it, and it fades out. */
const RUMOUR_R = 100;
/** hot/cold: the circle shrinks towards this as the player closes in, so it narrows the search instead of just marking a district */
const RUMOUR_MIN_R = 45;
const RUMOUR_SHRINK = 0.32;
/** how far off the circle's centre the creature sits, fixed so the centre does not slide onto it as the circle shrinks */
const RUMOUR_OFFSET_M = 20;
const LAIR_DIST: [number, number] = [200, 380];
const RUMOUR_S = 20 * 60;
const RUMOUR_FADE_S = 90;
/** a lurking creature wakes (becomes a normal sighting) once the player gets this close */
const WAKE_DIST = 140;
const WAKE_NEAR = 20;
const MAX_LIFE = 6 * 60;
const FELL = fellY(400);

/** What it is called stays a mystery until the player has had it properly in view once. */
const LINES: Partial<Record<YetiEvent, (named: boolean) => string>> = {
  notice: () => "Something big and white is looking at you from between the trees.",
  wave: (n) => `${n ? "The Yeti" : "The creature"} waves. It seems to want a photo as much as you do.`,
  bolt: (n) => `${n ? "The Yeti" : "The creature"} startles and bolts into the forest. Sorry, mate.`,
};
const SEEN_KEY = "levi.yeti.seen";
const SEEN_EDGE = 0.9;
const SEEN_DIST = 70;
export const SLIPPED_LINE = "The Yeti slipped away. Maybe next time.";
export const PHOTO_LINE = "Photographic evidence: one very blurry Yeti. Nobody at the bar will believe you.";

/** Frostagram caption suggestions; the post sheet shows the frame the player just saw and they may edit it. */
const CAPTIONS = [
  "Something big and white out in the trees. Look at the blur.",
  "Told you. Nobody believed me at the bar.",
  "Mysterious creature, shy, very photogenic. Zoom did not help.",
  "Levi fell keeps secrets. Here is one of them.",
];

/** a copy keeps walking the owner's last pose this long before it stands and waits for the next one */
const MIRROR_EXTRAP_S = 1.5;
/** a copy further than this from where the owner says it is jumps there instead of catching up */
const MIRROR_SNAP_M = 25;
/** the story beat a copy shows when the owner's creature changes to this state */
const BEAT_OF: Partial<Record<YetiState, YetiEvent>> = { curious: "notice", wave: "wave", bolt: "bolt" };

const rand = (r: [number, number]): number => r[0] + Math.random() * (r[1] - r[0]);
const V = new THREE.Vector3();
const D = new THREE.Vector3();

export class YetiGlue implements ShareHost {
  readonly brain: YetiBrain = { state: "wander", st: 0, x: 0, z: 0, yaw: 0, tx: 0, tz: 0, v: 0, calm: 0 };
  readonly rig = makeYeti();
  active = false;
  photographed = false;
  photos = 0;
  sightings = 0;
  /** seconds of play until the next try to spawn one */
  wait = rand(FIRST_GAP);
  /** at most one faded map circle; the array is reused so nothing is allocated per frame */
  readonly zones: { x: number; z: number; r: number; a: number }[] = [];
  private rumourLeft = 0;
  private offDir = 0;
  /** the creature is out there inside the circle, waiting for someone to come looking; it is hidden and still */
  lurking = false;
  /** seconds before a creature sent back to its lair may wake again, so it never jumps back in front of the player */
  private rest = 0;
  /** it was sent back to its lair after a sighting nobody finished; the first time it simply stands where it always was */
  private returned = false;
  private lairX = 0;
  private lairZ = 0;
  /** seconds the room's rumour still runs; unlike the circle it does not end when this player finds the creature */
  private roomLeft = 0;
  /** someone else in the room runs the creature and this one only draws their copy */
  mirror = false;
  /** where the creature is drawn: the owner draws its brain, a copy eases towards the owner's last word */
  private rx = 0;
  private rz = 0;
  private poseAge = 0;
  /** lair() and pose() fill these in place: the share reads them every frame */
  private readonly lairOut: Lair = { x: 0, z: 0, off: 0, left: 0, lurking: false };
  private readonly poseOut: Pose = { x: 0, z: 0, yaw: 0, state: "wander", v: 0 };
  /** counts the creatures started here, so the room hears of a new one even when it replaces the last at once */
  private started = 0;
  /** this player's circle for the room's event has ended (they found it), so the owner's heartbeats do not bring it back */
  private circleDone = false;
  /** true once it has been properly in view, ever: from then on it may be called by name */
  seen = ((): boolean => {
    try {
      return localStorage.getItem(SEEN_KEY) === "1";
    } catch {
      return false;
    }
  })();
  private phase = 0;
  private wave = 0;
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

  /** In front of the camera, and how directly: 1 = dead centre. */
  private inView(x: number, y: number, z: number): number {
    this.o.camera.getWorldDirection(D);
    const dx = x - this.o.camera.position.x,
      dy = y - this.o.camera.position.y,
      dz = z - this.o.camera.position.z;
    const l = Math.hypot(dx, dy, dz) || 1;
    return (D.x * dx + D.y * dy + D.z * dz) / l;
  }

  /** Inside the picture, not merely in front of the camera: a creature at the edge of the screen has not been seen. */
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

  /** The rumour reaches the player anywhere. The creature is put out in the forest or on the fell, off the pistes and roads
   * and out of the village, and the map circle is drawn around it but off-centre, so the player has to go and look. */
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

  /** Back to waiting hidden at its spot in the circle. */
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

  /** It is done for now: gone for good, or, while nobody has found it yet, back to waiting in its circle. */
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

  /** Size the circle by how far the player is from the creature, keeping the creature inside but off-centre. */
  private fitZone(px: number, pz: number): void {
    const zn = this.zones[0];
    if (!zn) return;
    const d = Math.hypot(px - this.lairX, pz - this.lairZ);
    const r = Math.max(RUMOUR_MIN_R, Math.min(RUMOUR_R, d * RUMOUR_SHRINK));
    zn.r = r;
    zn.x = this.lairX + Math.cos(this.offDir) * RUMOUR_OFFSET_M;
    zn.z = this.lairZ + Math.sin(this.offDir) * RUMOUR_OFFSET_M;
  }

  /** The event ended with this player's circle still up: say so, unless the creature is out in front of them right now. */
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
      // nobody came: the owner ends it for the room; a copy waits for the owner to say so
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

  /** Clear the ground in front of it: step round a trunk, a road or a piste instead of through it. */
  private move(px: number, pz: number, dt: number): void {
    const b = this.brain;
    const ox = b.x,
      oz = b.z;
    const ev = stepYeti(b, dt, px, pz, this.pspeed, this.pick, this.vehicle);
    const line = ev && LINES[ev];
    if (line) this.o.toast(line(this.seen), ev === "bolt" ? "bad" : "info");
    V.set(b.x, this.o.world.heightAt(b.x, b.z), b.z);
    const w = this.o.world;
    if (w.isOnRoad(b.x, b.z) || w.pisteAt(b.x, b.z) || w.collide(V, 1) || this.nearTrunk(b.x, b.z, 1.1)) {
      b.x = ox;
      b.z = oz;
      b.yaw += (Math.random() < 0.5 ? -1 : 1) * 0.9;
      // pick a fresh way round, so it never keeps pushing at the same obstacle
      const a = Math.random() * Math.PI * 2;
      b.tx = b.x + Math.cos(a) * 60;
      b.tz = b.z + Math.sin(a) * 60;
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
      // an owner who took it over after their own circle ended still ends it for the room when the rumour runs out
      if (this.roomLeft <= 0 && !this.zones.length) return this.remove();
      this.rest -= dt;
      const d = Math.hypot(px - this.brain.x, pz - this.brain.z);
      if (!outdoors || d > WAKE_DIST || this.rest > 0) return;
      // a creature that went back to its lair waits until the spot is off screen, unless the player is right on top of it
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

  /** Pose the rig where it is drawn, and end this player's search once they have had it properly in view. */
  private draw(px: number, pz: number, dt: number, clock: number): number {
    const b = this.brain;
    const y = this.o.world.heightAt(this.rx, this.rz);
    const near = Math.hypot(px - this.rx, pz - this.rz);
    if (near < SEEN_DIST && this.onScreen(this.rx, y + 1.2, this.rz)) {
      if (!this.seen) this.markSeen();
      if (foundIt(near, true)) this.endRumour();
    }
    this.phase += b.v * dt * 3.2;
    const wantWave = b.state === "wave" ? 1 : 0;
    this.wave += (wantWave - this.wave) * Math.min(1, dt * 5);
    this.rig.root.position.set(this.rx, y, this.rz);
    this.rig.root.rotation.y = b.yaw;
    poseYeti(this.rig, this.phase, b.v, this.wave, clock);
    return y;
  }

  /** A copy of the owner's creature: it walks on along the owner's last pose for a moment and eases onto each new one. */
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

  // The room's side (ShareHost): what the owner tells the others, and drawing what they are told.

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
    // a beat is told to the players near enough to see it, as the owner is told it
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

  /** The photo is possible while it is near and roughly in front of the camera. */
  canPhoto(): boolean {
    if (!this.active || this.lurking || this.photographed) return false;
    const y = this.o.world.heightAt(this.rx, this.rz);
    const d = Math.hypot(this.o.camera.position.x - this.rx, this.o.camera.position.z - this.rz);
    return d < PHOTO_RANGE && this.inView(this.rx, y + 1.5, this.rz) > PHOTO_VIEW;
  }

  /** Debug: put it `dist` m in front of the player, ignoring where it may normally appear. */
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

  /** Debug, `__levi.yeti.rumour()`: the rumour now, wherever you are: phone notice, map circle, and the creature waiting in it. */
  rumour(): boolean {
    this.remove();
    const ok = this.startRumour(this.lastPx, this.lastPz);
    if (!ok) console.warn("yeti.rumour: no suitable spot for it near you; try elsewhere");
    return ok;
  }

  /** Debug, `__levi.yeti.spawnHere()`: put it 30 m in front of the camera wherever you are, village included. */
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
          alert: { title: "Something is moving on the fell", x, z },
        });
      },
    });
    ctx.scene.add(yeti.rig.root);
    ctx.onFrame("afterNpcs", (f) => {
      const p = f.state.player;
      const inside = !!f.state.interior || p.mode === "inside";
      // paused on a lift; a walker, skier or driver (car, snowmobile) is out among the trees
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
    ctx.onDispose(() => ctx.scene.remove(yeti.rig.root));
    return yeti;
  },
});
