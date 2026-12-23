import { defineFeature, type AppContext, type FrameInfo, type Handles, type TickInfo } from "../features/context";
import { remoteAboard, remoteMount } from "../net/remotes";
import { SEAT_WAIT_S, SeatPatience } from "../net/resume";
import { benchPose } from "../player/sit";
import { PRIORITY, registerAction } from "../player/actions";
import type { SimState } from "../sim";
import { freeSeat, lean, SEAT_LIFT, seatAt, tiltedSeat } from "./seats";
import type { HeliPose, RemoteHelis } from "./remoteHelis";
import { freezeInput } from "../player/freezeInput";
import { PAX_SEATS, paxFromWire, paxToWire, type PaxWire } from "./wire";

/** metres from a landed helicopter's centre at which E gets in */
const BOARD_M = 5;
/** metres the passenger may be from the seat before something else is taken to have moved them */
const MOVED_M = 8;
/** seconds without the pilot's helicopter on the wire before the passenger is put down */
const LOST_S = 0.8;
/** ms since the pilot's last state after which they are taken to be gone: a flown helicopter sends every second */
const STALE_MS = 4000;
/** seconds between checks that no one with a lower id sits in this passenger's seat */
const SEAT_CHECK_S = 0.5;
/** metres: the chase camera's distance while aboard, as the pilot's */
const CAM_DIST = 16;
/** metres beside the cabin a passenger steps out to (the pilot gets out on the other side) */
const OUT_M = 3.4;
/** seconds a line about the ride stays on the prompt line */
const NOTE_S = 4;
/** how quickly a passenger's body follows the cabin's lean, per second: at once, or it would swing out through the shell */
const LEAN_K = 60;
/** metres: the bench in the back over the cabin floor */
const BENCH_M = 0.3;

/** marks a save taken mid-ride, so loading it puts the player on the ground instead of in the sky */
type Marked = SimState & { heliRide?: 1 };

const _pax: PaxWire = { pilot: 0, seat: 0 };
const _seat = { x: 0, z: 0 };
const _own = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, landed: true };
const _at = { x: 0, y: 0, z: 0, r: 3 };

interface Ride {
  ctx: AppContext;
  fly: Handles["heliFly"];
  heliPad: Handles["heli"];
  net: Handles["net"];
  helis: RemoteHelis;
  pilot: number;
  seat: number;
  bound: SimState | null;
  lostT: number;
  patience: SeatPatience;
  seatCheckT: number;
  camDist: number;
  pin: { x: number; y: number; z: number };
  note: string;
  noteUntil: number;
}

const say = (k: Ride, text: string): void => {
  k.note = text;
  k.noteUntil = performance.now() + NOTE_S * 1000;
};

const nickOf = (k: Ride, id: number): string => k.net.remotes.map.get(id)?.nick ?? "The pilot";

const heliOf = (k: Ride, id: number): HeliPose | null => {
  if (id === k.net.selfId) {
    const f = k.fly.flight;
    if (!f) return null;
    _own.x = f.x;
    _own.y = f.y;
    _own.z = f.z;
    _own.yaw = f.yaw;
    _own.pitch = f.pitch;
    _own.roll = f.roll;
    _own.landed = f.landed;
    return _own;
  }
  return k.helis.pose(id);
};

const taken = (k: Ride, id: number): number => {
  let m = 0;
  for (const r of k.net.remotes.map.values()) if (r.cur && paxFromWire(r.cur.vcol, _pax) && _pax.pilot === id) m |= 1 << _pax.seat;
  return m;
};

/** true while `id`'s newest state is recent: a dropped player's last state is redrawn for half a minute */
const sending = (k: Ride, id: number): boolean => {
  return !!k.net.remotes.map.get(id)?.heardWithin(k.net.remotes.serverNow(), STALE_MS);
};

const clash = (k: Ride, id: number, at: number): boolean => {
  for (const [rid, r] of k.net.remotes.map)
    if (rid < k.net.selfId && r.cur && paxFromWire(r.cur.vcol, _pax) && _pax.pilot === id && _pax.seat === at) return true;
  return false;
};

function pinPlayer(k: Ride, s: SimState, h: HeliPose): void {
  seatAt(h.x, h.z, h.yaw, k.seat, _seat);
  const p = s.player;
  p.x = k.pin.x = _seat.x;
  p.y = k.pin.y = h.y + SEAT_LIFT;
  p.z = k.pin.z = _seat.z;
  p.yaw = h.yaw;
  p.vx = p.vy = p.vz = 0;
  p.speed = 0;
  p.steer = 0;
  p.grounded = false;
  p.airTime = 0;
}

function board(k: Ride, s: SimState, id: number, at: number): void {
  const { ctx } = k;
  const h = k.helis.pose(id);
  if (!h) return;
  k.pilot = id;
  k.seat = at;
  k.bound = s;
  k.lostT = 0;
  k.patience.reset();
  k.seatCheckT = 0;
  k.camDist = ctx.rig.dist;
  ctx.rig.dist = Math.max(k.camDist, CAM_DIST);
  (s as Marked).heliRide = 1;
  pinPlayer(k, s, h);
  ctx.rig.snap();
}

function leave(k: Ride, s: SimState | null, why = ""): void {
  const { ctx } = k;
  const id = k.pilot;
  k.pilot = -1;
  k.bound = null;
  if (k.camDist) ctx.rig.dist = k.camDist;
  k.camDist = 0;
  ctx.avatar.root.visible = true;
  if (why) say(k, why);
  if (!s) return;
  delete (s as Marked).heliRide;
  const h = k.helis.pose(id);
  if (h && h.landed) {
    const side = h.yaw - Math.PI / 2;
    k.fly.putDown(s, h.x + Math.sin(side) * OUT_M, h.z + Math.cos(side) * OUT_M);
  } else k.fly.putDown(s, s.player.x, s.player.z);
  ctx.rig.snap();
}

// aboard, the keys belong to the pilot: the passenger's legs get none of them
const onSteer = (k: Ride, t: TickInfo): void => {
  if (k.pilot < 0 || t.state !== k.bound) return;
  const i = t.input;
  freezeInput(i);
};

const dropOut = (k: Ride, s: SimState): void => {
  const p = s.player;
  const { pin } = k;
  const moved = Math.hypot(p.x - pin.x, p.z - pin.z) > MOVED_M || Math.abs(p.y - pin.y) > MOVED_M;
  const id = k.pilot;
  k.pilot = -1;
  k.bound = null;
  if (k.camDist) k.ctx.rig.dist = k.camDist;
  k.camDist = 0;
  k.ctx.avatar.root.visible = true;
  delete (s as Marked).heliRide;
  if (!moved && !s.interior) {
    const h = k.helis.pose(id);
    k.fly.putDown(s, h ? h.x : p.x, h ? h.z : p.z);
  }
};

const onAfterStep = (k: Ride, t: TickInfo): void => {
  const { net, helis, fly } = k;
  const s = t.state;
  if (k.pilot < 0) {
    if ((s as Marked).heliRide) {
      delete (s as Marked).heliRide;
      fly.putDown(s, s.player.x, s.player.z);
    }
    return;
  }
  if (s !== k.bound) return leave(k, null);
  const p = s.player;
  if (p.mode !== "walk" || s.interior || s.blackout || Math.hypot(p.x - k.pin.x, p.z - k.pin.z) > MOVED_M || Math.abs(p.y - k.pin.y) > MOVED_M) {
    // something else took the player (a teleport, the police, a blackout): they leave the ride where they are
    return dropOut(k, s);
  }
  const h = helis.pose(k.pilot);
  const nick = nickOf(k, k.pilot);
  const shaky = k.patience.tick(net.client.isOnline, t.dt);
  if (h && helis.flown(k.pilot) && sending(k, k.pilot) && net.client.isOnline) {
    k.lostT = 0;
    pinPlayer(k, s, h);
    // two who pressed E at once may hold one seat: the lower id keeps it, the other moves along
    k.seatCheckT += t.dt;
    if (k.seatCheckT >= SEAT_CHECK_S) {
      k.seatCheckT = 0;
      if (clash(k, k.pilot, k.seat)) {
        const at = freeSeat(taken(k, k.pilot));
        if (at >= 0) k.seat = at;
      }
    }
    return;
  }
  // the helicopter vanished in the air: straight down to the snow, not a fall from the sky
  if (!h) return leave(k, s, `${nick} vanished, and so did the helicopter. You land in the snow.`);
  const before = k.lostT;
  k.lostT += t.dt;
  pinPlayer(k, s, h);
  if (k.lostT < LOST_S) return;
  if (k.lostT < SEAT_WAIT_S && (shaky || !sending(k, k.pilot))) {
    if (before < LOST_S) say(k, "The connection is gone for a moment. Hold on tight.");
    return;
  }
  if (!net.client.isOnline) leave(k, s, "The connection dropped. You climb down out of the helicopter.");
  else if (sending(k, k.pilot) && h.landed) leave(k, s, `${nick} is out of the helicopter, so you get out too.`);
  else leave(k, s, `${nick} stopped answering. You climb down and land in the snow.`);
};

const near = (k: Ride, s: SimState): number => {
  if (k.pilot >= 0 || k.fly.flight || k.heliPad.riding || s.player.mode !== "walk" || s.interior || !s.player.grounded) return -1;
  return k.helis.nearestLanded(s.player.x, s.player.z, BOARD_M);
};

function registerActions(k: Ride): void {
  const { ctx, net, helis } = k;
  ctx.onDispose(
    registerAction({
      id: "heliRide:board",
      priority: PRIORITY.vehicle,
      label: (s) => {
        const id = near(k, s);
        return id < 0 ? null : `Ride along with ${nickOf(k, id)}`;
      },
      at: (s) => {
        const id = near(k, s);
        const h = id < 0 ? null : helis.pose(id);
        if (!h) return null;
        _at.x = h.x;
        _at.y = h.y + 1.5;
        _at.z = h.z;
        return _at;
      },
      run: (s) => {
        const id = near(k, s);
        if (id < 0) return false;
        // a carried sled owns the same wire field, so others would see the sled and no passenger
        if (net.sledBits?.()) {
          say(k, "The pilot eyes your sled. “That stays on the ground.”");
          return true;
        }
        const at = freeSeat(taken(k, id));
        if (at < 0) say(k, `All ${PAX_SEATS} seats are taken.`);
        else board(k, s, id, at);
        return true;
      },
    }),
  );

  // E gets out once landed; in the air E, Q and C do nothing, so nothing below is opened or picked up
  for (const key of ["E", "Q", "C"] as const)
    ctx.onDispose(
      registerAction({
        id: `heliRide:${key}`,
        standing: true,
        kind: () => "leave",
        key,
        priority: PRIORITY.interior + 100,
        blocks: true,
        label: (s) => (k.pilot < 0 || s !== k.bound ? null : key === "E" && helis.pose(k.pilot)?.landed ? "Get out" : ""),
        run: (s) => {
          if (key === "E" && helis.pose(k.pilot)?.landed) leave(k, s);
          else if (key === "E") say(k, "Not up here. Wait until it lands.");
          return true;
        },
      }),
    );
}

const onFollowFrame = (k: Ride, f: FrameInfo): void => {
  if (k.pilot < 0 || f.state !== k.bound) return;
  const h = k.helis.pose(k.pilot);
  if (h) k.ctx.rig.follow(h.yaw, f.pos.x, f.pos.z, f.paused ? 0 : f.dt, true);
};

function mountWire(k: Ride): void {
  const { ctx, net } = k;
  remoteAboard.rides = (vcol) => paxFromWire(vcol, _pax);
  remoteAboard.at = (s) => {
    if (!paxFromWire(s.vcol, _pax)) return;
    const h = heliOf(k, _pax.pilot);
    if (!h) return;
    tiltedSeat(h, _pax.seat, s);
    s.yaw = h.yaw;
  };

  const prevPose = remoteMount.pose;
  remoteMount.pose = (id, s, on, tp, look, y, time, dt) => {
    const h = on && paxFromWire(s.vcol, _pax) ? heliOf(k, _pax.pilot) : null;
    if (!h) return prevPose?.(id, s, on, tp, look, y, time, dt) ?? null;
    benchPose(tp, time, id, BENCH_M, look.scale);
    lean(h, tp);
    return LEAN_K;
  };

  const prevBits = net.mountBits;
  net.mountBits = () => (k.pilot >= 0 && k.bound?.player.mode === "walk" ? paxToWire(k.pilot, k.seat) : (prevBits?.() ?? 0));
  ctx.onDispose(() => {
    net.mountBits = prevBits;
    remoteMount.pose = prevPose;
    remoteAboard.rides = null;
    remoteAboard.at = null;
    if (k.pilot >= 0) {
      ctx.avatar.root.visible = true;
      if (k.camDist) ctx.rig.dist = k.camDist;
    }
  });
}

export default defineFeature("heliRide", {
  after: ["heliFly", "heli", "net"],
  mount(ctx) {
    const fly = ctx.get("heliFly");
    const k: Ride = {
      ctx,
      fly,
      heliPad: ctx.get("heli"),
      net: ctx.get("net"),
      helis: fly.remotes,
      pilot: -1,
      seat: 0,
      bound: null,
      lostT: 0,
      patience: new SeatPatience(),
      seatCheckT: 0,
      camDist: 0,
      pin: { x: 0, y: 0, z: 0 },
      note: "",
      noteUntil: 0,
    };
    mountWire(k);
    ctx.onTick("steer", (t) => onSteer(k, t));
    ctx.onTick("afterStep", (t) => onAfterStep(k, t));
    registerActions(k);
    ctx.onFrame("afterVehicles", (f) => onFollowFrame(k, f));
    ctx.onFrame("player", (f) => {
      if (k.pilot >= 0 && f.state === k.bound) ctx.avatar.root.visible = false;
    });

    const noteNow = () => (performance.now() < k.noteUntil ? k.note : null);
    ctx.onPromptOverride((s) => (k.pilot >= 0 && s === k.bound && !k.helis.pose(k.pilot)?.landed ? (noteNow() ?? "") : null));
    ctx.onPromptNote(noteNow);

    ctx.debug("heliRide", {
      get pilot() {
        return k.pilot;
      },
      get seat() {
        return k.seat;
      },
      board: () => {
        const s = ctx.state();
        const id = near(k, s);
        const at = id < 0 ? -1 : freeSeat(taken(k, id));
        if (at < 0) return false;
        board(k, s, id, at);
        return true;
      },
      out: () => (k.pilot >= 0 && k.helis.pose(k.pilot)?.landed ? (leave(k, ctx.state()), true) : false),
    });
  },
});
