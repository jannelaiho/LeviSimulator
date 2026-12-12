/**
 * A rare Yeti wandering the forests and the high fell, off the pistes and roads. It is shy and curious: it comes
 * closer when you stand still, waves, then ambles away; walk at it or run and it bolts. Press E to take a photo while
 * it is in view, on foot, skis or at the wheel; the shot is posted to Frostagram. Local only: nobody else sees it. The behaviour is in rules.ts, the look in model.ts.
 */
import * as THREE from "three";
import { defineFeature } from "../features/context";
import { notify } from "../ui/notif";
import { registerAction } from "../player/actions";
import { BEAR_VILLAGE } from "../npc/bear";
import { forestRegistry } from "../world/trees";
import { fellY } from "../world/fell";
import { makeYeti, poseYeti } from "./model";
import { stepYeti, type YetiBrain, type YetiEvent } from "./rules";

declare module "../features/context" {
  interface Handles {
    yeti: YetiGlue;
  }
}

/** Seconds of outdoor play between sightings: the first one comes a little sooner so it is a real find, not a myth. */
const FIRST_GAP: [number, number] = [12 * 60, 22 * 60];
const GAP: [number, number] = [25 * 60, 45 * 60];
const SPAWN_DIST: [number, number] = [70, 115];
const PHOTO_RANGE = 55;
const PHOTO_VIEW = 0.9;
/** The map circle for a rumour: it is only ever a rough area, and it fades out. */
const RUMOUR_LEAD = 150;
const RUMOUR_R = 150;
const RUMOUR_S = 600;
const RUMOUR_FADE_S = 90;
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
export const PHOTO_LINE = "Photographic evidence: one very blurry Yeti. Nobody at the bar will believe you.";

/** Frostagram captions for the photo; the phone posts the frame the player just saw. */
const CAPTIONS = [
  "Something big and white out in the trees. Look at the blur.",
  "Told you. Nobody believed me at the bar.",
  "Mysterious creature, shy, very photogenic. Zoom did not help.",
  "Levi fell keeps secrets. Here is one of them.",
];

const rand = (r: [number, number]): number => r[0] + Math.random() * (r[1] - r[0]);
const V = new THREE.Vector3();
const D = new THREE.Vector3();

export class YetiGlue {
  readonly brain: YetiBrain = { state: "wander", st: 0, x: 0, z: 0, yaw: 0, tx: 0, tz: 0, v: 0, calm: 0 };
  readonly rig = makeYeti();
  active = false;
  photographed = false;
  photos = 0;
  sightings = 0;
  /** seconds of outdoor play until the next try to spawn one */
  wait = rand(FIRST_GAP);
  /** at most one faded map circle; the array is reused so nothing is allocated per frame */
  readonly zones: { x: number; z: number; r: number; a: number }[] = [];
  private rumourLeft = 0;
  /** one rumour per wait, so a faded one lets the sighting go ahead */
  private rumoured = false;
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

  /** A vague hint: a circle somewhere near where the next one may be seen, not the spot itself. */
  private startRumour(px: number, pz: number): void {
    this.rumoured = true;
    for (let k = 0; k < 12; k++) {
      const a = Math.random() * Math.PI * 2;
      const d = rand([180, 320]);
      const x = px + Math.cos(a) * d,
        z = pz + Math.sin(a) * d;
      if (!this.okSpot(x, z)) continue;
      this.zones.length = 0;
      this.zones.push({ x, z, r: RUMOUR_R, a: 1 });
      this.rumourLeft = RUMOUR_S;
      this.o.onRumour?.(x, z);
      return;
    }
  }

  private endRumour(): void {
    this.zones.length = 0;
    this.rumourLeft = 0;
  }

  private tickRumour(px: number, pz: number, dt: number): void {
    if (!this.zones.length) {
      if (!this.rumoured && this.wait < RUMOUR_LEAD && this.wait > 0) this.startRumour(px, pz);
      return;
    }
    this.rumourLeft -= dt;
    const z = this.zones[0];
    z.a = Math.max(0, Math.min(1, this.rumourLeft / RUMOUR_FADE_S));
    if (this.rumourLeft <= 0) this.endRumour();
  }

  /** While a rumour is out the next sighting waits for the player to be in that area, or for the rumour to fade. */
  private inRumour(px: number, pz: number): boolean {
    const z = this.zones[0];
    return !z || Math.hypot(px - z.x, pz - z.z) < z.r + 60;
  }

  private trySpawn(px: number, pz: number): boolean {
    for (let k = 0; k < 16; k++) {
      const a = Math.random() * Math.PI * 2;
      const d = rand(SPAWN_DIST);
      const x = px + Math.cos(a) * d,
        z = pz + Math.sin(a) * d;
      if (!this.okSpot(x, z)) continue;
      const y = this.o.world.heightAt(x, z);
      if (this.inView(x, y + 1.2, z) > -0.1) continue;
      const b = this.brain;
      b.state = "wander";
      b.st = b.v = b.calm = 0;
      b.x = x;
      b.z = z;
      b.tx = px + (Math.random() - 0.5) * 50;
      b.tz = pz + (Math.random() - 0.5) * 50;
      b.yaw = Math.atan2(-(b.tx - x), -(b.tz - z));
      this.active = true;
      this.endRumour();
      this.photographed = false;
      this.life = 0;
      this.wave = 0;
      this.sightings++;
      this.rig.root.visible = true;
      return true;
    }
    return false;
  }

  private remove(): void {
    this.active = false;
    this.rig.root.visible = false;
    this.wait = rand(GAP);
    this.rumoured = false;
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
    if (this.active && inside) this.remove();
    if (!playing || !outdoors) return;
    if (!this.active) {
      this.wait -= dt;
      this.tickRumour(px, pz, dt);
      if (this.wait <= 0 && (!this.inRumour(px, pz) || !this.trySpawn(px, pz))) this.wait = 5;
      return;
    }
    this.life += dt;
    this.move(px, pz, dt);
    const b = this.brain;
    const y = this.o.world.heightAt(b.x, b.z);
    const d = Math.hypot(px - b.x, pz - b.z);
    if (!this.seen && d < SEEN_DIST && this.onScreen(b.x, y + 1.2, b.z)) this.markSeen();
    this.phase += b.v * dt * 3.2;
    const wantWave = b.state === "wave" ? 1 : 0;
    this.wave += (wantWave - this.wave) * Math.min(1, dt * 5);
    this.rig.root.position.set(b.x, y, b.z);
    this.rig.root.rotation.y = b.yaw;
    poseYeti(this.rig, this.phase, b.v, this.wave, clock);
    const gone = (b.state === "bolt" || b.state === "leave") && d > 90 && this.inView(b.x, y + 1.2, b.z) < 0;
    if (gone || d > 300 || (this.life > MAX_LIFE && d > 60 && this.inView(b.x, y + 1.2, b.z) < 0)) this.remove();
  }

  /** The photo is possible while it is near and roughly in front of the camera. */
  canPhoto(): boolean {
    if (!this.active || this.photographed) return false;
    const b = this.brain;
    const y = this.o.world.heightAt(b.x, b.z);
    const d = Math.hypot(this.o.camera.position.x - b.x, this.o.camera.position.z - b.z);
    return d < PHOTO_RANGE && this.inView(b.x, y + 1.5, b.z) > PHOTO_VIEW;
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
    this.active = true;
    this.photographed = false;
    this.life = 0;
    this.rig.root.visible = true;
  }

  photo(): void {
    this.photographed = true;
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
          app: "feed",
          key: "yeti.rumour",
          text: at
            ? `Locals say something mystical is going on near ${at}. Check the map.`
            : "Locals say something mystical is going on up on the fell. Check the map.",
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
        run: () => {
          if (!yeti.canPhoto()) return false;
          yeti.photo();
          phone.sceneShot(CAPTIONS[Math.floor(Math.random() * CAPTIONS.length)]);
        },
        at: () => (yeti.active ? { x: yeti.brain.x, z: yeti.brain.z, y: yeti.rig.root.position.y + 1.5 } : null),
      });
    ctx.debug("yeti", yeti);
    ctx.onDispose(() => ctx.scene.remove(yeti.rig.root));
    return yeti;
  },
});
