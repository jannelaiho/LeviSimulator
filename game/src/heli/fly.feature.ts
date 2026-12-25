import { deed } from "../sim/deeds";
import * as THREE from "three";
import { onStanding } from "./standing";
import { offLiftLines, type Push } from "../world/liftLines";
import { hitsTallSolid, offTallSolids } from "../world/tallSolids";
import { inTreeAt } from "../world/trunks";
import { defineFeature, type AppContext, type FrameInfo, type Handles, type TickInfo } from "../features/context";
import { remoteMount } from "../net/remotes";
import { freezeInput } from "../player/freezeInput";
import { PRIORITY, registerAction } from "../player/actions";
import { settleOn } from "../sim/hopSpots";
import { crash } from "../sim/crashState";
import type { SimState } from "../sim";
import { TOUCH } from "../ui/device";
import { touchPad } from "../ui/touch";
import { FLY_FARE } from "./fares";
import { buildHelicopter, SKID_Y } from "./model";
import { type Flight, LIFT_RPM, newFlight, type Probes, ROTOR_R, type Stick, TALL_M, SPOOL_DOWN_S, stepFlight } from "./pilot";
import { SEAT_LIFT } from "./seats";
import { PAD_R } from "./site";
import { CROWD_S, goesHome, HOME_M, nearPad, padTaken } from "./padShare";
import { HELI_QID, ParkedCall } from "./proto";
import { RemoteHelis } from "./remoteHelis";
import { FlatRotor } from "./rotorSound";
import { heliFromWire, heliToWire, type HeliWire } from "./wire";

declare module "../sim/deeds" {
  interface Deeds {
    heli: true;
  }
}

export interface HeliFly {
  readonly flight: Flight | null;
  readonly parked: Flight | null;
  start(s: SimState): boolean;
  readonly remotes: RemoteHelis;
  putDown(s: SimState, x: number, z: number): void;
}

declare module "../features/context" {
  interface Handles {
    heliFly: HeliFly;
  }
}

/** euros the company bills for a hard landing, taken from what the player has on them */
export const REPAIR_BILL = 400;
/** the most intoxication the pilot will rent to */
const SOBER_MAX = 20;
/** seconds after boarding in which another who boarded at the same moment may still turn up in the same place */
const YIELD_S = 4;
/** metres: the body's radius against buildings and trees */
const BODY_R = 2.4;
/** metres the player may be from the pinned seat before something else is taken to have moved them */
const MOVED_M = 5;
/** metres from a parked helicopter at which E gets back in */
const BOARD_M = 5;
/** metres: the chase camera's distance while flying */
const CAM_DIST = 16;
/** metres kept inside the world's edge */
const EDGE_IN = 40;
/** metres over the ground above which height-less solids (trees, props) are ignored; the radio masts are checked separately above it */
const CLEAR_ABOVE_M = 22;

const HINT_SPOOL = "The rotors are winding up…";
const HINT_LAND_FIRST = "Land first.";
/** seconds the land-first line shows after Get out is pressed in the air */
const LAND_FIRST_S = 3;
const HINT_FULL = "No room for another helicopter. Come back when one has left.";
/** one pad for the whole flight: swapping buttons under a held finger would leave its key held */
const PAD = [
  { code: "Space", label: "Up" },
  { code: "ShiftLeft", label: "Down" },
  { code: "KeyE", label: "Get out" },
];

/** marks a save taken mid-flight, so loading it puts the player on the ground instead of in the sky */
type Marked = SimState & { heliFlight?: 1; heliParked?: { x: number; z: number; yaw: number } };

const _probe = new THREE.Vector3();
const _wire: HeliWire = { pitch: 0, roll: 0, rpm: 0, landed: false };

type Ctx = AppContext;

interface Fly {
  ctx: Ctx;
  heliPad: Handles["heli"];
  net: Handles["net"];
  world: Ctx["simWorld"];
  remote: RemoteHelis;
  model: ReturnType<typeof buildHelicopter>;
  rotor: FlatRotor;
  probes: Probes;
  rest: (x: number, z: number) => number;
  ground: (x: number, z: number) => number;
  flight: Flight | null;
  bound: SimState | null;
  parked: Flight | null;
  trip: SimState | null;
  /** the parked one came with a loaded save, so another may have been left in its place meanwhile */
  restored: boolean;
  yieldT: number;
  crowdT: number;
  engine: boolean;
  landFirstUntil: number;
  camDist: number;
  pad: boolean;
  stick: Stick;
  held: Stick | null;
  pin: { x: number; y: number; z: number };
}

const usePad = (k: Fly, want: boolean): void => {
  if (!TOUCH || want === k.pad) return;
  k.pad = want;
  if (want) touchPad.request("heliFly", PAD);
  else touchPad.release("heliFly");
};

function pinPlayer(k: Fly, s: SimState): void {
  const f = k.flight!;
  const p = s.player;
  p.x = k.pin.x = f.x;
  p.y = k.pin.y = f.y + SEAT_LIFT;
  p.z = k.pin.z = f.z;
  p.yaw = f.yaw;
  p.vx = p.vy = p.vz = 0;
  p.speed = 0;
  p.steer = 0;
  p.grounded = false;
  p.airTime = 0;
}

function putDown(k: Fly, s: SimState, x: number, z: number): void {
  const at = settleOn(k.world, x, z);
  const p = s.player;
  p.x = at ? at[0] : x;
  p.z = at ? at[1] : z;
  p.y = k.ground(p.x, p.z);
  p.vx = p.vy = p.vz = 0;
  p.airTime = 0;
  p.grounded = true;
}

function putBeside(k: Fly, s: SimState, f: Flight): void {
  const side = f.yaw + Math.PI / 2;
  putDown(k, s, f.x + Math.sin(side) * 3.2, f.z + Math.cos(side) * 3.2);
}

function board(k: Fly, s: SimState, f: Flight): void {
  const { ctx } = k;
  k.flight = f;
  k.bound = s;
  k.parked = null;
  k.restored = false;
  k.crowdT = 0;
  k.yieldT = YIELD_S;
  k.engine = true;
  k.model.group.visible = true;
  k.camDist = ctx.rig.dist;
  ctx.rig.dist = Math.max(k.camDist, CAM_DIST);
  (s as Marked).heliFlight = 1;
  pinPlayer(k, s);
}

/** moves a helicopter standing on or near the pad to free ground beside it; false when it stands elsewhere or there is none */
function standAside(k: Fly, f: Flight): boolean {
  if (!nearPad(k.heliPad.padPose, f)) return false;
  const at = k.heliPad.standBeside((h) => k.remote.occupies(h));
  if (!at) return false;
  f.x = at.x;
  f.z = at.z;
  f.y = k.rest(at.x, at.z);
  return true;
}

function start(k: Fly, s: SimState): boolean {
  const { ctx, heliPad, net } = k;
  if (k.flight || heliPad.riding || !heliPad.padPose) return false;
  if (s.player.mode !== "walk" || s.interior) return false;
  // a carried sled owns the same wire field, so others would see the sled and no helicopter
  if (net.sledBits?.()) {
    ctx.toast("“That sled stays on the ground.”", "bad");
    return false;
  }
  if (s.stats.intox > SOBER_MAX) {
    ctx.toast("The pilot sniffs the air. “Come back sober.”", "bad");
    return false;
  }
  if (s.stats.money < FLY_FARE) {
    ctx.toast(`Renting it is €${FLY_FARE}. You do not have it.`, "bad");
    return false;
  }
  const p = heliPad.padPose;
  const f = newFlight(p.x, p.y, p.z, p.yaw);
  if (k.remote.occupies(p) && !standAside(k, f)) {
    s.venueLine = HINT_FULL;
    return false;
  }
  s.stats.money -= FLY_FARE;
  heliPad.lend(true);
  board(k, s, f);
  ctx.rig.snap();
  return true;
}

function leave(k: Fly, s: SimState | null, how: "out" | "crash" | "lost"): void {
  const { ctx } = k;
  const f = k.flight;
  k.flight = null;
  k.yieldT = 0;
  k.bound = null;
  usePad(k, false);
  if (k.camDist) ctx.rig.dist = k.camDist;
  k.camDist = 0;
  if (s) delete (s as Marked).heliFlight;
  ctx.avatar.root.visible = true;
  if (!f) return;
  f.y = k.rest(f.x, f.z);
  f.vx = f.vy = f.vz = f.yawRate = 0;
  f.landed = true;
  k.parked = f;
  if (!s || how === "lost") return;
  putBeside(k, s, f);
  if (how === "crash") {
    f.rpm = 0;
    const bill = Math.min(REPAIR_BILL, Math.max(0, s.stats.money));
    s.stats.money -= bill;
    crash(s, "Hard landing.");
    ctx.toast(`The skids are a new shape. The company bills you €${bill}.`, "bad");
  }
  ctx.rig.snap();
}

function sendHome(k: Fly): void {
  k.parked = null;
  k.model.group.visible = false;
  k.heliPad.lend(false);
}

function openTrip(k: Fly, s: Marked): void {
  k.trip = s;
  if (k.parked) sendHome(k);
  const at = s.heliParked;
  if (!at) return;
  const y = k.rest(at.x, at.z);
  if (!Number.isFinite(y) || !Number.isFinite(at.yaw) || goesHome({ x: at.x, y, z: at.z }, s.player)) return;
  k.parked = newFlight(at.x, y, at.z, at.yaw);
  k.restored = true;
  k.model.group.visible = true;
  k.heliPad.lend(true);
}

/** the rented one's place, also in flight: a save taken in the seat finds it on the ground below */
function savePlace(k: Fly, s: Marked): void {
  const at = k.parked ?? k.flight;
  if (!at) {
    if (s.heliParked) delete s.heliParked;
    return;
  }
  s.heliParked ??= { x: 0, z: 0, yaw: 0 };
  s.heliParked.x = at.x;
  s.heliParked.z = at.z;
  s.heliParked.yaw = at.yaw;
}

const onSteer = (k: Fly, t: TickInfo): void => {
  k.ctx.controls.latches.flying = !!k.flight;
  if (!k.flight || t.state !== k.bound) return;
  const { stick, held } = k;
  const i = t.input;
  const c = k.ctx.controls;
  stick.fwd = held ? held.fwd : i.forward;
  stick.turn = held ? held.turn : i.right;
  stick.lift = held ? held.lift : (c.goingOn("Space") ? 1 : 0) - (c.goingOn("ShiftLeft") || c.down("ShiftRight") ? 1 : 0);
  freezeInput(i);
};

const onAfterStep = (k: Fly, t: TickInfo): void => {
  const s = t.state;
  const marked = s as Marked;
  const { pin } = k;
  if (k.flight && s !== k.bound) return leave(k, null, "lost");
  if (s !== k.trip) openTrip(k, marked);
  savePlace(k, marked);
  if (!k.flight) {
    if (marked.heliFlight) {
      delete marked.heliFlight;
      if (k.parked && Math.hypot(s.player.x - k.parked.x, s.player.z - k.parked.z) < MOVED_M) putBeside(k, s, k.parked);
      else putDown(k, s, s.player.x, s.player.z);
    }
    return;
  }
  const p = s.player;
  if (p.mode !== "walk" || s.interior || s.blackout || Math.hypot(p.x - pin.x, p.z - pin.z) > MOVED_M || Math.abs(p.y - pin.y) > MOVED_M) {
    // something else took the player (a teleport, the police, a blackout): the helicopter sets down unflown
    k.flight.x = pin.x;
    k.flight.z = pin.z;
    const teleported = Math.hypot(p.x - pin.x, p.z - pin.z) > MOVED_M || Math.abs(p.y - pin.y) > MOVED_M;
    leave(k, s, "lost");
    // still where the seat was (a blackout, a change of mode): down with the helicopter, not a fall from the sky
    if (!teleported && !s.interior) putDown(k, s, p.x + Math.cos(p.yaw) * 3.2, p.z - Math.sin(p.yaw) * 3.2);
    return;
  }
  if (!k.flight.landed) k.yieldT = 0;
  if (k.yieldT > 0) {
    if (k.net.client.isOnline) k.yieldT -= t.dt;
    if (k.remote.outranks(k.net.selfId, k.flight)) {
      if (standAside(k, k.flight)) k.ctx.rig.snap();
      else k.yieldT = 0;
    }
  }
  const grounded = k.flight.landed;
  const r = stepFlight(k.flight, k.stick, k.probes, t.dt, k.engine);
  if (r === "crash") return leave(k, s, "crash");
  if (grounded && !k.flight.landed) deed(s, "heli");
  pinPlayer(k, s);
};

const nearParked = (k: Fly, s: SimState): boolean =>
  !!k.parked && !k.flight && s.player.mode === "walk" && !s.interior && Math.hypot(s.player.x - k.parked.x, s.player.z - k.parked.z) < BOARD_M;

function registerActions(k: Fly): void {
  const { ctx } = k;
  // E gets out once landed; in the air E, Q and C do nothing, so nothing below is opened or picked up
  for (const key of ["E", "Q", "C"] as const)
    ctx.onDispose(
      registerAction({
        id: `heliFly:${key}`,
        standing: true,
        kind: () => "leave",
        key,
        priority: PRIORITY.interior + 100,
        blocks: true,
        label: (s) => (!k.flight || s !== k.bound ? null : key === "E" && k.flight.landed ? "Get out" : ""),
        run: (s) => {
          if (key === "E" && k.flight?.landed) leave(k, s, "out");
          else if (key === "E") k.landFirstUntil = performance.now() + LAND_FIRST_S * 1000;
          return true;
        },
      }),
    );
  ctx.onDispose(
    registerAction({
      id: "heliFly:board",
      priority: PRIORITY.vehicle,
      label: (s) => (nearParked(k, s) && s.player.grounded ? "Fly the helicopter" : null),
      at: () => (k.parked ? { x: k.parked.x, y: k.parked.y + 1.5, z: k.parked.z, r: 3 } : null),
      run: (s) => {
        if (!k.parked || !nearParked(k, s)) return false;
        board(k, s, k.parked);
        return true;
      },
    }),
  );
}

const onPlayerFrame = (k: Fly, f: FrameInfo): void => {
  const { ctx, model, rotor, flight, parked } = k;
  const dt = f.paused ? 0 : f.dt;
  if (flight && f.state === k.bound) {
    ctx.avatar.root.visible = false;
    model.group.position.set(f.pos.x, f.pos.y - SEAT_LIFT, f.pos.z);
    model.group.rotation.set(flight.pitch, flight.yaw, -flight.roll, "YXZ");
    model.spin(dt, flight.rpm);
    rotor.update(flight.rpm, Math.hypot(flight.vx, flight.vz), flight.vy, f.paused);
    usePad(k, true);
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
  if (goesHome(parked, f.state.player)) sendHome(k);
};

function mountRemotes(ctx: Ctx, remote: RemoteHelis, heliPad: Handles["heli"], own: () => Flight | null): typeof remoteMount.pose {
  ctx.world.root.add(remote.root);
  const prevPose = remoteMount.pose;
  remoteMount.pose = (id, s, on, tp, look, y, time, dt) => {
    if (on && heliFromWire(s.vcol, _wire)) {
      remote.see(id, s.x, y - SEAT_LIFT, s.z, s.yaw, _wire, dt);
      return null;
    }
    return prevPose?.(id, s, on, tp, look, y, time, dt) ?? null;
  };
  let taken = false;
  ctx.onFrame("afterRemotes", (f) => {
    const pad = heliPad.padPose;
    const flight = own();
    remote.frame(ctx.camera, f.paused ? 0 : f.dt, pad, flight?.landed ? flight : null);
    if (!pad) return;
    const now = padTaken(taken, remote.occupies(pad), ctx.camera.position.distanceTo(_probe.set(pad.x, pad.y, pad.z)), HOME_M);
    if (now === taken) return;
    taken = now;
    heliPad.giveWay(now);
  });
  return prevPose;
}

function createProbes(ctx: Ctx, heliPad: Handles["heli"], ground: Fly["ground"], others: (x: number, y: number, z: number, push: Push) => void) {
  const world = ctx.simWorld;
  const deck = heliPad.padPose;
  const rest = (x: number, z: number): number => {
    const g = ground(x, z) + SKID_Y;
    return deck && Math.hypot(x - deck.x, z - deck.z) < PAD_R ? Math.max(g, deck.y) : g;
  };
  const probes: Probes = {
    heightAt: rest,
    edge: ctx.world.meta.size / 2 - EDGE_IN,
    blocked: (x, y, z) => {
      if (hitsTallSolid(x, y, z, BODY_R) || onStanding(x, y, z, BODY_R)) return true;
      if (y - ground(x, z) > CLEAR_ABOVE_M) return false;
      _probe.set(x, y + 1.5, z);
      return world.collide(_probe, BODY_R, y) || inTreeAt(_probe, BODY_R, y, ground);
    },
    offWalls: (at, y, r) => {
      _probe.set(at.x, y, at.z);
      const wall = ctx.world.collideBuildings(_probe, r, y);
      const tree = inTreeAt(_probe, r, y, ground);
      const hit = offTallSolids(_probe, y, r) || tree || wall;
      at.x = _probe.x;
      at.z = _probe.z;
      return hit;
    },
    offAir: (x, y, z, push) => {
      offLiftLines(x, y, z, ROTOR_R, TALL_M, push);
      others(x, y, z, push);
    },
  };
  return { rest, probes };
}

function debugHandle(k: Fly) {
  const { ctx } = k;
  return {
    start: () => start(k, ctx.state()),
    get flight() {
      return k.flight;
    },
    get parked() {
      return k.parked;
    },
    get remotes() {
      return k.remote.count;
    },
    get stick() {
      return { ...k.stick };
    },
    hold: (st: Stick | null) => {
      k.held = st ? { ...st } : null;
    },
    engine: (on: boolean) => {
      k.engine = on;
    },
    out: () => k.flight?.landed && leave(k, ctx.state(), "out"),
  };
}

export default defineFeature("heliFly", {
  after: ["heli", "net", "ride", "quests"],
  mount(ctx) {
    const heliPad = ctx.get("heli");
    const net = ctx.get("net");
    const world = ctx.simWorld;
    const ground = (x: number, z: number): number => world.heightAt(x, z);

    const remote = new RemoteHelis(ground);
    const prevPose = mountRemotes(ctx, remote, heliPad, () => k.flight);

    const model = buildHelicopter();
    const rotor = new FlatRotor();
    model.group.visible = false;
    ctx.world.root.add(model.group);
    const prevBits = net.mountBits;
    const { rest, probes } = createProbes(ctx, heliPad, ground, (x, y, z, push) => remote.offFlying(x, y, z, net.selfId, push));
    const k: Fly = {
      ctx,
      heliPad,
      net,
      world,
      remote,
      model,
      rotor,
      probes,
      rest,
      ground,
      flight: null,
      bound: null,
      parked: null,
      trip: null,
      restored: false,
      yieldT: 0,
      crowdT: 0,
      engine: true,
      landFirstUntil: 0,
      camDist: 0,
      pad: false,
      stick: { fwd: 0, turn: 0, lift: 0 },
      held: null,
      pin: { x: 0, y: 0, z: 0 },
    };
    const stopListening = net.listenQuest(HELI_QID, (id, _nick, op, data) => remote.hear(id, net.selfId, op, data, rest));
    const call = new ParkedCall((op, data) => net.sendQuest(op, HELI_QID, data));
    ctx.onDispose(() => {
      net.mountBits = prevBits;
      stopListening();
      if (k.pad) touchPad.release("heliFly");
      remoteMount.pose = prevPose;
      remote.clear();
      rotor.stop();
      remote.root.removeFromParent();
      model.group.removeFromParent();
    });

    net.mountBits = (
      (prev) => () =>
        k.flight && k.bound?.player.mode === "walk"
          ? heliToWire(k.flight.pitch, k.flight.roll, k.flight.rpm, k.flight.landed, (performance.now() / 1000) % 2 >= 1)
          : (prev?.() ?? 0)
    )(net.mountBits);

    ctx.onTick("steer", (t) => onSteer(k, t));
    ctx.onTick("afterStep", (t) => onAfterStep(k, t));
    registerActions(k);

    // a pilot who came too late to see the parked one starts in its place, so the empty one makes room
    ctx.onFrame("afterRemotes", (f) => {
      remote.keepReports(net.remotes.map);
      call.update(k.parked, !!k.flight, performance.now());
      if (!k.parked) return;
      k.crowdT = remote.crowds(k.parked) || (k.restored && remote.occupies(k.parked)) ? k.crowdT + (f.paused ? 0 : f.dt) : 0;
      if (k.crowdT <= CROWD_S) return;
      k.crowdT = 0;
      standAside(k, k.parked);
    });
    ctx.onFrame("afterVehicles", (f) => {
      if (!k.flight || f.state !== k.bound) return;
      ctx.rig.follow(k.flight.yaw, f.pos.x, f.pos.z, f.paused ? 0 : f.dt, true);
    });
    ctx.onFrame("player", (f) => onPlayerFrame(k, f));

    ctx.onPromptOverride((s) => {
      if (!k.flight || s !== k.bound) return null;
      if (k.flight.rpm < LIFT_RPM) return HINT_SPOOL;
      if (performance.now() < k.landFirstUntil) return HINT_LAND_FIRST;
      return "";
    });

    heliPad.selfFly = { label: "Fly it yourself", price: FLY_FARE, start: (s) => start(k, s) };

    const handle: HeliFly = {
      get flight() {
        return k.flight;
      },
      get parked() {
        return k.parked;
      },
      start: (s) => start(k, s),
      remotes: remote,
      putDown: (s, x, z) => putDown(k, s, x, z),
    };
    ctx.debug("heliFly", debugHandle(k));
    return handle;
  },
});
