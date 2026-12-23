import * as THREE from "three";
import { defineFeature } from "../features/context";
import { FilmFrame } from "../cutscene/film";
import { bindHoldSkip } from "../cutscene/holdSkip";
import { busDrive } from "../events/busRoute";
import type { SimState } from "../sim";
import type { PropVehicle } from "../npc/vehicles";
import { advance, approach, FILM, type Going, type Kind, Lanes, rounded, type Spot, Track, watch } from "./route";
import { freezeInput } from "../player/freezeInput";

/** seconds at the start in which keys do not skip, so the key that picked the ride cannot end it */
const GRACE_S = 0.6;
const ROUND_M = 6;
const SWING = 3;
const LINE_S = 8;

/** the last picture waits this far before the stop, so the ride comes up to it and does not drive away from it */
const PASS_M = 4;
/** no car may stand where the ride appears */
const CLEAR_M = 30;
/** and none may lead it down the road, or a slow one would hold the film up */
const LEAD_M = 20;
/** what comes towards the ride from nearer than this would meet it beside a parked car */
const ONCOMING_M = 150;
const TOP_V = 25;
const SIGHT_M = 40;
/** behind a car that does not move, the film ends after this many times its length */
const PATIENCE = 1.5;
const AXLE_M = 2;
const LOOKS: Record<Kind, { type: number; color: string }> = { bus: { type: 2, color: "#2f6f4f" }, taxi: { type: 1, color: "#e8c53a" } };

const keepLane = (p: { x: number; z: number; yaw: number }, lanes: Lanes, m: number): void => {
  const lane = lanes.at(m);
  p.x += Math.cos(p.yaw) * lane;
  p.z -= Math.sin(p.yaw) * lane;
  p.yaw -= Math.atan(lanes.at(m + 0.5) - lanes.at(m - 0.5));
};

const LINES: Record<Kind, string> = {
  bus: "Airport bus · one reindeer on the road, a driver who has seen everything",
  taxi: "Taxi · the driver says one word in 15 km. The word is “cold”",
};

interface Run {
  kind: Kind;
  s: SimState;
  track: Track;
  lanes: Lanes;
  t: number;
  dur: number;
  going: Going;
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
    // drawn as one of the village's own vehicles, which the traffic keeps clear of
    const car: PropVehicle = {
      active: false,
      type: 0,
      x: 0,
      y: 0,
      z: 0,
      yaw: 0,
      pitch: 0,
      v: 0,
      r: 2.5,
      color: new THREE.Color(),
      honkT: 0,
      fixed: true,
      box: [1, 2, 2],
    };
    ctx.npcs.traffic.props.push(car);
    ctx.onDispose(() => ctx.npcs.traffic.props.splice(ctx.npcs.traffic.props.indexOf(car), 1));

    const at = { x: 0, z: 0, yaw: 0 };
    const view = { x: 0, z: 0, yaw: 0 };
    const eye: Spot = { x: 0, y: 0, z: 0 };
    const look: Spot = { x: 0, y: 0, z: 0 };
    const look3 = new THREE.Vector3();
    let run: Run | null = null;
    const film = new FilmFrame(ctx.app);
    ctx.onDispose(() => film.dispose());

    function end(r: Run): void {
      if (run !== r) return;
      run = null;
      film.close();
      car.active = false;
      ctx.rig.snap();
      r.done();
    }

    function play(kind: Kind, s: SimState): Promise<void> {
      if (run || tracks[kind].total < 20) return Promise.resolve();
      const look = LOOKS[kind];
      car.type = look.type;
      car.color.set(look.color);
      car.box = ctx.npcs.traffic.kindFootprint(kind, look.color);
      car.active = true;
      tracks[kind].at(0, at);
      const { traffic } = ctx.npcs;
      traffic.clearAround(at.x, at.z, CLEAR_M);
      const parked = traffic.solids.map((c) => ({ x: c.x, z: c.z, yaw: c.yaw, foot: traffic.kindFootprint(c.kind, c.color) }));
      const lanes = new Lanes(tracks[kind], car.box, parked);
      for (let m = 0; m < tracks[kind].total; m += LEAD_M) {
        tracks[kind].at(m, at);
        traffic.clearAround(at.x, at.z, LEAD_M, lanes.straight ? at.yaw : undefined);
      }
      if (!lanes.straight) {
        tracks[kind].at(tracks[kind].total, at);
        traffic.clearAround(at.x, at.z, ONCOMING_M);
      }
      film.open();
      film.say(LINES[kind], undefined, LINE_S);
      const track = tracks[kind];
      const cut = { x: 0, z: 0 };
      track.at(track.total - PASS_M, at);
      cut.x = at.x + Math.cos(at.yaw) * 9;
      cut.z = at.z - Math.sin(at.yaw) * 9;
      track.at(0, at);
      const yaw = at.yaw;
      return new Promise<void>((resolve) => {
        run = { kind, s, track, lanes, t: 0, dur: FILM[kind].seconds, going: { m: 0, v: TOP_V }, yaw, cut, done: resolve };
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
      freezeInput(i);
    });

    ctx.onFrame("camera", (fr) => {
      const r = run;
      if (!r) return;
      if (fr.state !== r.s || !ctx.playing()) return end(r);
      const dt = fr.paused ? 0 : fr.dt;
      r.t += dt;
      bound.hold.frame(dt);
      if (run !== r) return;
      film.frame(dt, bound.hold.holding);
      const u = advance(r.going, r.track.total, r.dur, r.t > dt ? ctx.npcs.traffic.roomAhead(car, SIGHT_M) : SIGHT_M, dt);
      r.track.at(r.going.m, at);
      keepLane(at, r.lanes, r.going.m);
      const y = world.heightAt(at.x, at.z);
      car.v = r.going.v;
      car.x = at.x;
      car.y = y;
      car.z = at.z;
      car.yaw = at.yaw;
      car.pitch = Math.atan2(
        world.heightAt(at.x - Math.sin(at.yaw) * AXLE_M, at.z - Math.cos(at.yaw) * AXLE_M) -
          world.heightAt(at.x + Math.sin(at.yaw) * AXLE_M, at.z + Math.cos(at.yaw) * AXLE_M),
        2 * AXLE_M,
      );
      const turn = at.yaw - r.yaw;
      r.yaw += Math.atan2(Math.sin(turn), Math.cos(turn)) * (1 - Math.exp(-SWING * dt));
      view.x = at.x;
      view.z = at.z;
      view.yaw = r.yaw;
      watch(r.kind, u, view, r.cut, eye, look);
      eye.y += world.heightAt(eye.x, eye.z);
      look.y += y;
      ctx.camera.position.set(eye.x, eye.y, eye.z);
      ctx.camera.up.set(0, 1, 0);
      ctx.camera.lookAt(look3.set(look.x, look.y, look.z));
      if (u >= 1 || r.t >= r.dur * PATIENCE) end(r);
    });

    ctx.onPromptOverride(() => (run ? "" : null));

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
