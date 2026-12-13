/**
 * The film of the airport bus and taxi rides: after the black screen the player is at the hotel door, and a short film
 * follows the bus or taxi in along the Kittilä road to the village. Holding any key or a finger skips it
 * (src/cutscene/holdSkip.ts). The helicopter ride has its own film (src/heli).
 *
 * Debug: window.__levi.roadride.play("bus" | "taxi").
 */
import * as THREE from "three";
import { defineFeature } from "../features/context";
import { TOUCH } from "../ui/device";
import { bindHoldSkip } from "../cutscene/holdSkip";
import { busDrive } from "../events/busRoute";
import type { SimState } from "../sim";
import { buildRoadCar } from "./model";
import { along, approach, FILM, type Kind, rounded, type Spot, Track, watch } from "./route";

/** seconds at the start in which keys do not skip, so the key that picked the ride cannot end it */
const GRACE_S = 0.6;
/** metres over which the road's corners are rounded for the film */
const ROUND_M = 6;
/** how quickly (per second) the chase camera swings round to the vehicle's heading: it lags through a bend */
const SWING = 3;
/** seconds the film's closing lines wait before the first hint is replaced */
const HINT_S = 3;

const LINES: Record<Kind, string> = {
  bus: "Airport bus · one reindeer on the road, a driver who has seen everything",
  taxi: "Taxi · the driver says one word in 15 km. The word is “cold”",
};

interface Run {
  kind: Kind;
  s: SimState;
  track: Track;
  car: THREE.Group;
  t: number;
  dur: number;
  /** the heading the chase camera looks along */
  yaw: number;
  cut: { x: number; z: number };
  done: () => void;
}

export default defineFeature("roadride", {
  after: ["airport", "profiles"],
  mount(ctx) {
    const airport = ctx.maybe("airport");
    const world = ctx.simWorld;
    const spawn = ctx.world.features.spawns.find((s) => s.id === "village") ?? ctx.world.features.spawns[0];
    if (!airport || !spawn) return {};
    const drive = busDrive(ctx.world.features.roads, spawn);
    const tracks: Record<Kind, Track> = {
      bus: new Track(rounded(approach(drive.pts, drive.stop, FILM.bus.meters), ROUND_M)),
      taxi: new Track(rounded(approach(drive.pts, drive.stop, FILM.taxi.meters), ROUND_M)),
    };
    const cars = new Map<Kind, THREE.Group>();
    const root = new THREE.Group();
    root.name = "roadride";
    ctx.world.root.add(root);
    ctx.onDispose(() => {
      root.removeFromParent();
      root.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
    });

    const at = { x: 0, z: 0, yaw: 0 };
    const view = { x: 0, z: 0, yaw: 0 };
    const eye: Spot = { x: 0, y: 0, z: 0 };
    const look: Spot = { x: 0, y: 0, z: 0 };
    const look3 = new THREE.Vector3();
    let run: Run | null = null;

    function end(r: Run): void {
      if (run !== r) return;
      run = null;
      r.car.visible = false;
      ctx.rig.snap();
      r.done();
    }

    function play(kind: Kind, s: SimState): Promise<void> {
      if (run || tracks[kind].total < 20) return Promise.resolve();
      let car = cars.get(kind);
      if (!car) {
        car = buildRoadCar(kind);
        cars.set(kind, car);
        root.add(car);
      }
      car.visible = true;
      const track = tracks[kind];
      const cut = { x: 0, z: 0 };
      // the roadside camera stands a few metres off the road where the chase camera hands over
      track.at(along(0.55, track.total * 0.97), at);
      cut.x = at.x + Math.cos(at.yaw) * 9;
      cut.z = at.z - Math.sin(at.yaw) * 9;
      track.at(0, at);
      const yaw = at.yaw;
      return new Promise<void>((resolve) => {
        run = { kind, s, track, car: car!, t: 0, dur: FILM[kind].seconds, yaw, cut, done: resolve };
      });
    }

    const bound = bindHoldSkip(
      ctx.app,
      () => !!run,
      () => !!run && run.t >= GRACE_S,
      () => run && end(run),
    );
    ctx.onDispose(() => bound.dispose());

    ctx.onTick("beforeStep", (t) => {
      if (!run) return;
      const i = t.input;
      i.forward = 0;
      i.right = 0;
      i.run = false;
      i.jump = false;
      i.jumpHeld = false;
      i.jumpCharge = false;
      i.jumpRelease = false;
      i.aim = false;
    });

    // the camera moves before the world reads it (sky dome, culling and chunk builds follow the camera)
    ctx.onFrame("camera", (fr) => {
      const r = run;
      if (!r) return;
      if (fr.state !== r.s || !ctx.playing()) return end(r);
      const dt = fr.paused ? 0 : fr.dt;
      r.t += dt;
      bound.hold.frame(dt);
      if (run !== r) return;
      const u = Math.min(1, r.t / r.dur);
      r.track.at(along(u, r.track.total), at);
      const y = world.heightAt(at.x, at.z);
      r.car.position.set(at.x, y, at.z);
      r.car.rotation.y = at.yaw;
      const turn = at.yaw - r.yaw;
      r.yaw += Math.atan2(Math.sin(turn), Math.cos(turn)) * (1 - Math.exp(-SWING * dt));
      view.x = at.x;
      view.z = at.z;
      view.yaw = r.yaw;
      watch(r.kind, u, view, r.cut, eye, look);
      // the camera's heights are above the ground under it, the look-at's above the vehicle's
      eye.y += world.heightAt(eye.x, eye.z);
      look.y += y;
      ctx.camera.position.set(eye.x, eye.y, eye.z);
      ctx.camera.up.set(0, 1, 0);
      ctx.camera.lookAt(look3.set(look.x, look.y, look.z));
      if (u >= 1) end(r);
    });

    ctx.onPromptOverride(() => (run ? (run.t < HINT_S ? (TOUCH ? "Hold to skip" : "Hold any key to skip") : LINES[run.kind]) : null));

    // the airport waits for the film before the hotel welcome
    for (const ride of airport.rides) {
      if (ride.id === "bus" || ride.id === "taxi") ride.land = (s) => play(ride.id as Kind, s);
    }

    ctx.debug("roadride", {
      get active() {
        return !!run;
      },
      play: (kind: Kind = "bus") => play(kind, ctx.state()),
      tracks,
    });
    return {};
  },
});
