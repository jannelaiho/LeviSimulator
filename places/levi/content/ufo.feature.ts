import * as THREE from "three";
import { audio } from "../../../game/src/audio";
import { Repeat } from "../../../game/src/audio/repeat";
import { defineFeature } from "../../../game/src/features/context";
import { notify } from "../../../game/src/ui/notif";
import { registerAction } from "../../../game/src/player/actions";
import { VILLAGE_SQUARE } from "../../../game/src/sim/hopSpots";
import { makeUfo } from "../../../game/src/ufo/model";
import { canFrame, ufoAt, ufoDrift, type Sighting } from "../../../game/src/ufo/rules";

declare module "../../../game/src/features/context" {
  interface Handles {
    ufo: UfoGlue;
  }
}

const ALTITUDE = 130;
/** the map circle: wide when far, narrowing as the player closes in, always offset so it never marks the spot */
const ZONE_R: [number, number] = [320, 130];
const ZONE_NEAR = 250;
const ZONE_FAR = 1100;
const ZONE_OFFSET = 60;
const REWARD = 60;
/** minutes before its end the craft starts to climb away */
const LEAVE_MIN = 3;
const SEEN_KEY = "levi.ufo.photo";
export const PHOTO_LINE = "👽 UFO on camera: €60 from a tabloid that did not ask any questions.";

const CAPTIONS = [
  "Not a drone. Not a plane. Not a reindeer either.",
  "Over the fell at midnight. I had two beers, not six.",
  "Lights, hum, no landing fee. Typical.",
  "Lapland has aliens and they too are queueing for the lift.",
];

const D = new THREE.Vector3();
const DRIFT: [number, number] = [0, 0];

export class UfoGlue {
  readonly rig = makeUfo();
  private readonly zone = { x: 0, z: 0, r: 0, a: 1 };
  readonly zones: { x: number; z: number; r: number; a: number }[] = [];
  private shown = false;
  private readonly hum = new Repeat(3.1);
  private sighting: Sighting | null = null;
  private notified = 0;
  private forced: { x: number; z: number } | null = null;
  private x = 0;
  private y = 0;
  private z = 0;
  /** day of the last photo, so one sighting pays once */
  photoDay = ((): number => {
    try {
      return Number(localStorage.getItem(SEEN_KEY)) || 0;
    } catch {
      return 0;
    }
  })();

  constructor(
    private o: {
      world: import("../../../game/src/features/context").AppContext["world"];
      camera: THREE.PerspectiveCamera;
      fog: () => THREE.Fog | THREE.FogExp2 | null;
    },
  ) {
    this.rig.root.visible = false;
  }

  get active(): boolean {
    return this.shown;
  }

  update(time: number, clock: number, px: number, pz: number, playing: boolean, dt = 0): void {
    const s = this.forced ? this.sighting : ufoAt(time);
    this.sighting = s;
    if (!s) {
      this.hide();
      return;
    }
    if (!this.forced && playing && this.notified !== s.start) {
      this.notified = s.start;
      notify({
        app: "maps",
        key: "ufo.sighting",
        text: "Strange lights over the fell tonight. Check the map.",
        // the offset circle centre, as the map shows it, so the alert does not give the spot away
        alert: {
          title: "Strange lights in the sky",
          x: VILLAGE_SQUARE[0] + s.dx + Math.cos(s.day * 2.4) * ZONE_OFFSET,
          z: VILLAGE_SQUARE[1] + s.dz + Math.sin(s.day * 2.4) * ZONE_OFFSET,
          still: () => this.sighting?.start === s.start,
        },
      });
    }
    const hx = this.forced ? this.forced.x : VILLAGE_SQUARE[0] + s.dx;
    const hz = this.forced ? this.forced.z : VILLAGE_SQUARE[1] + s.dz;
    ufoDrift(clock, DRIFT);
    this.x = hx + DRIFT[0];
    this.z = hz + DRIFT[1];
    const g = this.o.world.heightAt(hx, hz);
    const leave = this.forced ? 0 : Math.max(0, time - (s.end - LEAVE_MIN)) / LEAVE_MIN;
    this.y = (Number.isFinite(g) ? g : 250) + ALTITUDE + Math.sin(clock * 0.7) * 3 + leave * leave * 1500;
    this.shown = true;
    if (playing && this.hum.tick(dt)) audio.playOutdoors("ufoHum", this.x, this.y, this.z, { gain: 0.8, ref: 60 });
    const root = this.rig.root;
    root.visible = true;
    root.position.set(this.x, this.y, this.z);
    root.rotation.y = clock * 0.5;
    this.rig.lights.rotation.z = clock * 2;
    (this.rig.lights.material as THREE.MeshBasicMaterial).color.setHSL(0.12 + 0.03 * Math.sin(clock * 5), 0.9, 0.7);
    this.rig.beam.visible = leave === 0;

    // the circle: centred a fixed distance off the craft's hover point so it never gives the spot away
    const dist = Math.hypot(px - hx, pz - hz);
    const k = Math.min(1, Math.max(0, (dist - ZONE_NEAR) / (ZONE_FAR - ZONE_NEAR)));
    const a = s.day * 2.4;
    if (leave === 0 && time - s.start > 0) {
      const zn = this.zone;
      zn.x = hx + Math.cos(a) * ZONE_OFFSET;
      zn.z = hz + Math.sin(a) * ZONE_OFFSET;
      zn.r = ZONE_R[1] + (ZONE_R[0] - ZONE_R[1]) * k;
      if (this.zones.length === 0) this.zones.push(zn);
    } else this.zones.length = 0;
  }

  private hide(): void {
    if (!this.shown && !this.rig.root.visible) return;
    this.shown = false;
    this.rig.root.visible = false;
    this.zones.length = 0;
  }

  private inView(): number {
    this.o.camera.getWorldDirection(D);
    const dx = this.x - this.o.camera.position.x,
      dy = this.y - this.o.camera.position.y,
      dz = this.z - this.o.camera.position.z;
    const l = Math.hypot(dx, dy, dz) || 1;
    return (D.x * dx + D.y * dy + D.z * dz) / l;
  }

  canPhoto(): boolean {
    const s = this.sighting;
    if (!s || !this.rig.root.visible || this.photoDay === s.day) return false;
    const ground = Math.hypot(this.o.camera.position.x - this.x, this.o.camera.position.z - this.z);
    return (
      this.rig.root.position.y < this.o.world.heightAt(this.x, this.z) + ALTITUDE * 3 &&
      canFrame(ground, this.inView(), (this.o.fog() as THREE.Fog | null)?.far ?? Infinity)
    );
  }

  markPhotographed(): void {
    if (!this.sighting) return;
    this.photoDay = this.sighting.day;
    try {
      localStorage.setItem(SEEN_KEY, String(this.photoDay));
    } catch {}
  }

  /** Debug, `__levi.ufo.spawnHere()`: hover one 250 m in front of the camera until `clear()`. */
  spawnHere(): void {
    this.o.camera.getWorldDirection(D);
    this.forced = { x: this.o.camera.position.x + D.x * 250, z: this.o.camera.position.z + D.z * 250 };
    this.sighting = { day: 999999, start: 0, end: 1e9, dx: 0, dz: 0 };
    this.photoDay = 0;
  }

  clear(): void {
    this.forced = null;
    this.sighting = null;
  }
}

export default defineFeature("ufo", {
  after: ["phone"],
  mount(ctx) {
    const phone = ctx.get("phone");
    const ufo = new UfoGlue({ world: ctx.world, camera: ctx.camera, fog: () => ctx.scene.fog });
    ctx.scene.add(ufo.rig.root);
    ctx.onFrame("afterNpcs", (f) => {
      const p = f.state.player;
      ufo.update(f.state.time, f.clock, p.x, p.z, f.playing && !f.paused, f.dt);
    });
    // at the wheel the seat action holds E, so the driver's photo ranks above it (as the Yeti's does)
    for (const [id, priority, driving] of [
      ["ufo.photo", 735, false],
      ["ufo.photo.drive", 955, true],
    ] as const)
      registerAction({
        id,
        key: "E",
        priority,
        label: (s) => ((s.player.mode === "drive") === driving && !s.interior && ufo.canPhoto() ? "Take a photo" : null),
        run: () => {
          if (!ufo.canPhoto()) return false;
          ufo.markPhotographed();
          ctx.push({ type: "crime", cmd: { a: "gain", amount: REWARD, text: PHOTO_LINE, kind: "good" } });
          phone.sceneShot(CAPTIONS[Math.floor(Math.random() * CAPTIONS.length)]);
        },
        at: () => (ufo.canPhoto() ? { x: ufo.rig.root.position.x, z: ufo.rig.root.position.z, y: ufo.rig.root.position.y } : null),
      });
    ctx.debug("ufo", ufo);
    ctx.onDispose(() => ctx.scene.remove(ufo.rig.root));
    return ufo;
  },
});
