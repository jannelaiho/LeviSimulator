/**
 * Flying the helicopter yourself. "Fly it yourself" at the village helipad counter rents it; the player sits in the
 * pilot's seat (hidden inside the cabin), stays in mode "walk" and is pinned to the helicopter every tick, the way the
 * reindeer ride pins its rider. Keys: W / S speed, A / D turn, Space climb, Shift sink, E get out once landed; touch:
 * the stick, and a pad with Up / Down / Get out. Others in the room see it through a WireState.vcol code (wire.ts).
 * A landed helicopter waits where it was left until the player is far away, then goes back to the pad unseen.
 *
 * Debug: window.__levi.heliFly. The flight itself is pilot.ts.
 */
import * as THREE from "three";
import { defineFeature } from "../features/context";
import { remoteMount } from "../net/remotes";
import { PRIORITY, registerAction } from "../player/actions";
import { settleOn } from "../sim/hopSpots";
import { crash } from "../sim/crashState";
import type { SimState } from "../sim";
import { TOUCH } from "../ui/device";
import { touchPad } from "../ui/touch";
import { buildHelicopter, SKID_Y } from "./model";
import { type Flight, LIFT_RPM, newFlight, type Probes, type Stick, SPOOL_DOWN_S, stepFlight } from "./pilot";
import { PAD_R } from "./site";
import { RemoteHelis } from "./remoteHelis";
import { FlatRotor } from "./rotorSound";
import { heliFromWire, heliToWire, type HeliWire } from "./wire";

export interface HeliFly {
  /** the flight while the player is at the controls, else null */
  readonly flight: Flight | null;
  /** rents it at the pad (charges); false when refused */
  start(s: SimState): boolean;
}

declare module "../features/context" {
  interface Handles {
    heliFly: HeliFly;
  }
}

/** euros to rent it for one flight: dearer than the ride, because nobody else is liable */
export const FLY_FARE = 260;
/** euros the company bills for a hard landing, taken from what the player has on them */
export const REPAIR_BILL = 400;
/** the most intoxication the pilot will rent to */
const SOBER_MAX = 20;
/** metres: the pilot's seat above the skids (the avatar stands hidden inside the cabin there) */
export const SEAT_LIFT = 0.6;
/** metres: the body's radius against buildings and trees */
const BODY_R = 2.4;
/** metres the player may be from the pinned seat before something else is taken to have moved them */
const MOVED_M = 5;
/** metres from a parked helicopter at which E gets back in, and from the camera at which it goes home */
const BOARD_M = 5;
const HOME_M = 110;
/** metres: the chase camera's distance while flying */
const CAM_DIST = 16;
/** seconds the flight controls stay on the prompt line after take-off */
const HINT_S = 8;
/** metres kept inside the world's edge */
const EDGE_IN = 40;
/** metres over the ground above which nothing is tall enough to hit (some solids have no height and reach the sky) */
const CLEAR_ABOVE_M = 40;

const HINT_FLY = "<b>W</b> <b>S</b> speed · <b>A</b> <b>D</b> turn · <b>Space</b> climb · <b>Shift</b> sink";
const HINT_LANDED = "<b>Space</b> lift off · <b>E</b> get out";
const HINT_SPOOL = "The rotors are winding up…";
const HINT_LAND_FIRST = "Land first. It is a long way down.";
/** seconds the land-first line shows after Get out is pressed in the air */
const LAND_FIRST_S = 3;
/** one pad for the whole flight: swapping buttons under a held finger would leave its key held */
const PAD = [
  { code: "Space", label: "Up" },
  { code: "ShiftLeft", label: "Down" },
  { code: "KeyE", label: "Get out" },
];

/** marks a save taken mid-flight, so loading it puts the player on the ground instead of in the sky */
type Marked = SimState & { heliFlight?: 1 };

const _probe = new THREE.Vector3();
const _wire: HeliWire = { pitch: 0, roll: 0, rpm: 0 };

export default defineFeature("heliFly", {
  after: ["heli", "net", "ride"],
  mount(ctx) {
    const heliPad = ctx.get("heli");
    const net = ctx.get("net");
    const world = ctx.simWorld;
    const ground = (x: number, z: number): number => world.heightAt(x, z);

    // other players' helicopters: drawn from the reindeer ride's hook, which this wraps
    const remote = new RemoteHelis(ground);
    ctx.world.root.add(remote.root);
    const prevPose = remoteMount.pose;
    remoteMount.pose = (id, s, on, tp, look, y, time, dt) => {
      if (on && heliFromWire(s.vcol, _wire)) {
        remote.see(id, s.x, y - SEAT_LIFT, s.z, s.yaw, _wire, dt);
        return null;
      }
      return prevPose?.(id, s, on, tp, look, y, time, dt) ?? null;
    };
    ctx.onFrame("afterRemotes", (f) => remote.frame(ctx.camera, f.paused ? 0 : f.dt));

    const model = buildHelicopter();
    const rotor = new FlatRotor();
    model.group.visible = false;
    ctx.world.root.add(model.group);
    const prevBits = net.mountBits;
    ctx.onDispose(() => {
      net.mountBits = prevBits;
      if (pad) touchPad.release("heliFly");
      remoteMount.pose = prevPose;
      remote.clear();
      rotor.stop();
      remote.root.removeFromParent();
      model.group.removeFromParent();
    });

    let flight: Flight | null = null;
    let bound: SimState | null = null;
    /** the rented helicopter stands where it was left, waiting */
    let parked: Flight | null = null;
    let engine = true;
    let flownT = 0;
    let landedT = 0;
    let landFirstUntil = 0;
    let camDist = 0;
    let pad = false;
    const stick: Stick = { fwd: 0, turn: 0, lift: 0 };
    /** a test may hold the stick itself */
    let held: Stick | null = null;
    const pin = { x: 0, y: 0, z: 0 };

    const edge = ctx.world.meta.size / 2 - EDGE_IN;
    const deck = heliPad.padPose;
    // where the model's origin rests: the snow, or the pad's deck
    const rest = (x: number, z: number): number => {
      const g = ground(x, z) + SKID_Y;
      return deck && Math.hypot(x - deck.x, z - deck.z) < PAD_R ? Math.max(g, deck.y) : g;
    };
    const probes: Probes = {
      heightAt: rest,
      edge,
      blocked: (x, y, z) => {
        if (y - ground(x, z) > CLEAR_ABOVE_M) return false;
        _probe.set(x, y + 1.5, z);
        return world.collide(_probe, BODY_R, y);
      },
    };

    net.mountBits = (
      (prev) => () =>
        flight && bound?.player.mode === "walk" ? heliToWire(flight.pitch, flight.roll, flight.rpm) : (prev?.() ?? 0)
    )(net.mountBits);

    const usePad = (want: boolean): void => {
      if (!TOUCH || want === pad) return;
      pad = want;
      if (want) touchPad.request("heliFly", PAD);
      else touchPad.release("heliFly");
    };

    function board(s: SimState, f: Flight): void {
      flight = f;
      bound = s;
      parked = null;
      engine = true;
      flownT = 0;
      landedT = 0;
      model.group.visible = true;
      camDist = ctx.rig.dist;
      ctx.rig.dist = Math.max(camDist, CAM_DIST);
      (s as Marked).heliFlight = 1;
      pinPlayer(s);
    }

    function start(s: SimState): boolean {
      if (flight || heliPad.riding || !heliPad.padPose) return false;
      if (s.player.mode !== "walk" || s.interior) return false;
      // a carried sled owns the same wire field, so others would see the sled and no helicopter
      if (net.sledBits?.()) {
        ctx.toast("The pilot eyes your sled. “That stays on the ground.”", "bad");
        return false;
      }
      if (s.stats.intox > SOBER_MAX) {
        ctx.toast("The pilot sniffs the air. “Not today. The scenic flight has a seat for you.”", "bad");
        return false;
      }
      if (s.stats.money < FLY_FARE) {
        ctx.toast(`Renting it is €${FLY_FARE}. You do not have it.`, "bad");
        return false;
      }
      s.stats.money -= FLY_FARE;
      const p = heliPad.padPose;
      heliPad.lend(true);
      board(s, newFlight(p.x, p.y, p.z, p.yaw));
      return true;
    }

    /** ends the flight; the helicopter stays where it is, on the ground below if it was in the air */
    function leave(s: SimState | null, how: "out" | "crash" | "lost"): void {
      const f = flight;
      flight = null;
      bound = null;
      usePad(false);
      if (camDist) ctx.rig.dist = camDist;
      camDist = 0;
      if (s) delete (s as Marked).heliFlight;
      ctx.avatar.root.visible = true;
      if (!f) return;
      f.y = rest(f.x, f.z);
      f.vx = f.vy = f.vz = f.yawRate = 0;
      f.landed = true;
      parked = f;
      if (!s || how === "lost") return;
      const side = f.yaw + Math.PI / 2;
      putDown(s, f.x + Math.sin(side) * 3.2, f.z + Math.cos(side) * 3.2);
      if (how === "crash") {
        f.rpm = 0;
        const bill = Math.min(REPAIR_BILL, Math.max(0, s.stats.money));
        s.stats.money -= bill;
        crash(s, "Hard landing.");
        ctx.toast(`The skids are a new shape now. The company bills you €${bill}.`, "bad");
      }
      ctx.rig.snap();
    }

    /** stands the player on open ground near x, z (settleOn steps clear of buildings and trees) */
    function putDown(s: SimState, x: number, z: number): void {
      const at = settleOn(world, x, z);
      const p = s.player;
      p.x = at ? at[0] : x;
      p.z = at ? at[1] : z;
      p.y = ground(p.x, p.z);
      p.vx = p.vy = p.vz = 0;
      p.airTime = 0;
      p.grounded = true;
    }

    function pinPlayer(s: SimState): void {
      const f = flight!;
      const p = s.player;
      p.x = pin.x = f.x;
      p.y = pin.y = f.y + SEAT_LIFT;
      p.z = pin.z = f.z;
      p.yaw = f.yaw;
      p.vx = p.vy = p.vz = 0;
      p.speed = 0;
      p.steer = 0;
      p.grounded = false;
      p.airTime = 0;
    }

    // the keys fly the helicopter, so the player's own legs get none of them
    ctx.onTick("steer", (t) => {
      if (!flight || t.state !== bound) return;
      const i = t.input;
      const c = ctx.controls;
      stick.fwd = held ? held.fwd : i.forward;
      stick.turn = held ? held.turn : i.right;
      stick.lift = held ? held.lift : (c.down("Space") ? 1 : 0) - (c.down("ShiftLeft") || c.down("ShiftRight") ? 1 : 0);
      i.forward = 0;
      i.right = 0;
      i.run = false;
      i.jump = false;
      i.jumpHeld = false;
      i.jumpCharge = false;
      i.jumpRelease = false;
      i.aim = false;
    });

    ctx.onTick("afterStep", (t) => {
      const s = t.state;
      const marked = s as Marked;
      if (!flight) {
        // a save from mid-flight: put the player down on the ground under where they were
        if (marked.heliFlight) {
          delete marked.heliFlight;
          putDown(s, s.player.x, s.player.z);
        }
        return;
      }
      if (s !== bound) return leave(null, "lost");
      const p = s.player;
      if (p.mode !== "walk" || s.interior || s.blackout || Math.hypot(p.x - pin.x, p.z - pin.z) > MOVED_M || Math.abs(p.y - pin.y) > MOVED_M) {
        // something else took the player (a teleport, the police, a blackout): the helicopter sets down unflown
        flight.x = pin.x;
        flight.z = pin.z;
        const teleported = Math.hypot(p.x - pin.x, p.z - pin.z) > MOVED_M || Math.abs(p.y - pin.y) > MOVED_M;
        leave(s, "lost");
        // still where the seat was (a blackout, a change of mode): down with the helicopter, not a fall from the sky
        if (!teleported && !s.interior) putDown(s, p.x + Math.cos(p.yaw) * 3.2, p.z - Math.sin(p.yaw) * 3.2);
        return;
      }
      const r = stepFlight(flight, stick, probes, t.dt, engine);
      if (r === "crash") return leave(s, "crash");
      if (flight.landed) landedT += t.dt;
      else {
        flownT += t.dt;
        landedT = 0;
      }
      pinPlayer(s);
    });

    const nearParked = (s: SimState): boolean =>
      !!parked && !flight && s.player.mode === "walk" && !s.interior && Math.hypot(s.player.x - parked.x, s.player.z - parked.z) < BOARD_M;

    // E gets out once landed; in the air E, Q and C do nothing, so nothing below is opened or picked up
    for (const key of ["E", "Q", "C"] as const)
      ctx.onDispose(
        registerAction({
          id: `heliFly:${key}`,
          key,
          priority: PRIORITY.interior + 100,
          blocks: true,
          label: (s) => (!flight || s !== bound ? null : key === "E" && flight.landed ? "Get out" : ""),
          run: (s) => {
            if (key === "E" && flight?.landed) leave(s, "out");
            else if (key === "E") landFirstUntil = performance.now() + LAND_FIRST_S * 1000;
            return true;
          },
        }),
      );
    ctx.onDispose(
      registerAction({
        id: "heliFly:board",
        priority: PRIORITY.vehicle,
        label: (s) => (nearParked(s) && s.player.grounded ? "Fly the helicopter" : null),
        at: () => (parked ? { x: parked.x, y: parked.y + 1.5, z: parked.z, r: 3 } : null),
        run: (s) => {
          if (!parked || !nearParked(s)) return false;
          board(s, parked);
          return true;
        },
      }),
    );

    ctx.onFrame("afterVehicles", (f) => {
      if (!flight || f.state !== bound) return;
      ctx.rig.follow(flight.yaw, f.pos.x, f.pos.z, f.paused ? 0 : f.dt, true);
    });

    ctx.onFrame("player", (f) => {
      const dt = f.paused ? 0 : f.dt;
      if (flight && f.state === bound) {
        ctx.avatar.root.visible = false;
        model.group.position.set(f.pos.x, f.pos.y - SEAT_LIFT, f.pos.z);
        model.group.rotation.set(flight.pitch, flight.yaw, -flight.roll, "YXZ");
        model.spin(dt, flight.rpm);
        rotor.update(flight.rpm, Math.hypot(flight.vx, flight.vz), flight.vy, f.paused);
        usePad(true);
        return;
      }
      if (!parked) {
        rotor.stop();
        return;
      }
      parked.rpm = Math.max(0, parked.rpm - dt / SPOOL_DOWN_S);
      model.group.position.set(parked.x, parked.y, parked.z);
      model.group.rotation.set(0, parked.yaw, 0);
      model.spin(dt, parked.rpm);
      rotor.update(parked.rpm, 0, 0, f.paused, Math.max(0, 1 - ctx.camera.position.distanceTo(model.group.position) / 80));
      if (ctx.camera.position.distanceTo(model.group.position) > HOME_M) {
        parked = null;
        model.group.visible = false;
        heliPad.lend(false);
      }
    });

    ctx.onPromptOverride((s) => {
      if (!flight || s !== bound) return null;
      if (flight.rpm < LIFT_RPM) return HINT_SPOOL;
      if (performance.now() < landFirstUntil) return HINT_LAND_FIRST;
      if (TOUCH) return "";
      if (flight.landed) return landedT < HINT_S ? HINT_LANDED : "";
      return flownT < HINT_S ? HINT_FLY : "";
    });

    heliPad.selfFly = { label: "Fly it yourself", price: FLY_FARE, start };

    const handle: HeliFly = {
      get flight() {
        return flight;
      },
      start,
    };
    ctx.debug("heliFly", {
      start: () => start(ctx.state()),
      get flight() {
        return flight;
      },
      get parked() {
        return parked;
      },
      get remotes() {
        return remote.count;
      },
      /** what the pilot asked for on the last tick */
      get stick() {
        return { ...stick };
      },
      /** holds the stick (fwd, turn, lift each -1..1) until released with null */
      hold: (st: Stick | null) => {
        held = st ? { ...st } : null;
      },
      /** switches the engine off or on */
      engine: (on: boolean) => {
        engine = on;
      },
      out: () => flight?.landed && leave(ctx.state(), "out"),
    });
    return handle;
  },
});
