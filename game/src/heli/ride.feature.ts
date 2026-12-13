/**
 * Riding along in a helicopter another player flies. E beside it while it stands on its skids takes a free seat
 * (seats.ts); the passenger is pinned to the seat every tick, hidden inside the cabin, with the pilot's chase
 * camera, and E gets out once it has landed again. When the pilot climbs out or drops off the room the passenger
 * is put down on the ground. Others see the passenger through a WireState.vcol code (wire.ts PAX_TAG) and draw them
 * in their seat of the pilot's helicopter, posed after the pilot so they never trail behind it.
 *
 * Debug: window.__levi.heliRide.
 */
import { defineFeature } from "../features/context";
import { remoteAboard } from "../net/remotes";
import { PRIORITY, registerAction } from "../player/actions";
import type { SimState } from "../sim";
import { freeSeat, SEAT_LIFT, seatAt } from "./seats";
import type { HeliPose } from "./remoteHelis";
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

/** marks a save taken mid-ride, so loading it puts the player on the ground instead of in the sky */
type Marked = SimState & { heliRide?: 1 };

const _pax: PaxWire = { pilot: 0, seat: 0 };
const _seat = { x: 0, z: 0 };
/** the pilot's own helicopter as a pose, for seating others in it */
const _own = { x: 0, y: 0, z: 0, yaw: 0, landed: true };
const _at = { x: 0, y: 0, z: 0, r: 3 };

export default defineFeature("heliRide", {
  after: ["heliFly", "heli", "net"],
  mount(ctx) {
    const fly = ctx.get("heliFly");
    const heliPad = ctx.get("heli");
    const net = ctx.get("net");
    const helis = fly.remotes;

    let pilot = -1;
    let seat = 0;
    let bound: SimState | null = null;
    let lostT = 0;
    let seatCheckT = 0;
    let camDist = 0;
    const pin = { x: 0, y: 0, z: 0 };
    let note = "";
    let noteUntil = 0;
    const say = (text: string): void => {
      note = text;
      noteUntil = performance.now() + NOTE_S * 1000;
    };

    const nickOf = (id: number): string => net.remotes.map.get(id)?.nick ?? "The pilot";

    /** the helicopter `id` flies: this client's own when `id` is ours, else the one drawn for that remote */
    const heliOf = (id: number): HeliPose | null => {
      if (id === net.selfId) {
        const f = fly.flight;
        if (!f) return null;
        _own.x = f.x;
        _own.y = f.y;
        _own.z = f.z;
        _own.yaw = f.yaw;
        _own.landed = f.landed;
        return _own;
      }
      return helis.pose(id);
    };

    /** seats in pilot `id`'s helicopter that other players hold, as a bit mask */
    const taken = (id: number): number => {
      let m = 0;
      for (const r of net.remotes.map.values()) if (r.cur && paxFromWire(r.cur.vcol, _pax) && _pax.pilot === id) m |= 1 << _pax.seat;
      return m;
    };

    /** true while `id`'s newest state is recent: a dropped player's last state is redrawn for half a minute */
    const sending = (id: number): boolean => {
      const S = net.remotes.map.get(id)?.samples;
      return !!S && S.length > 0 && net.remotes.serverNow() - S[S.length - 1].t < STALE_MS;
    };

    /** true when a player with a lower id than ours sits in seat `at` of `id`'s helicopter */
    const clash = (id: number, at: number): boolean => {
      for (const [rid, r] of net.remotes.map)
        if (rid < net.selfId && r.cur && paxFromWire(r.cur.vcol, _pax) && _pax.pilot === id && _pax.seat === at) return true;
      return false;
    };

    // others in someone's helicopter (ours too) are drawn in their seat, after the pilots were posed
    remoteAboard.rides = (vcol) => paxFromWire(vcol, _pax);
    remoteAboard.at = (s) => {
      if (!paxFromWire(s.vcol, _pax)) return;
      const h = heliOf(_pax.pilot);
      if (!h) return;
      seatAt(h.x, h.z, h.yaw, _pax.seat, _seat);
      s.x = _seat.x;
      s.z = _seat.z;
      s.y = h.y + SEAT_LIFT;
      s.yaw = h.yaw;
    };

    const prevBits = net.mountBits;
    net.mountBits = () => (pilot >= 0 && bound?.player.mode === "walk" ? paxToWire(pilot, seat) : (prevBits?.() ?? 0));
    ctx.onDispose(() => {
      net.mountBits = prevBits;
      remoteAboard.rides = null;
      remoteAboard.at = null;
      if (pilot >= 0) {
        ctx.avatar.root.visible = true;
        if (camDist) ctx.rig.dist = camDist;
      }
    });

    function pinPlayer(s: SimState, h: HeliPose): void {
      seatAt(h.x, h.z, h.yaw, seat, _seat);
      const p = s.player;
      p.x = pin.x = _seat.x;
      p.y = pin.y = h.y + SEAT_LIFT;
      p.z = pin.z = _seat.z;
      p.yaw = h.yaw;
      p.vx = p.vy = p.vz = 0;
      p.speed = 0;
      p.steer = 0;
      p.grounded = false;
      p.airTime = 0;
    }

    function board(s: SimState, id: number, at: number): void {
      const h = helis.pose(id);
      if (!h) return;
      pilot = id;
      seat = at;
      bound = s;
      lostT = 0;
      seatCheckT = 0;
      camDist = ctx.rig.dist;
      ctx.rig.dist = Math.max(camDist, CAM_DIST);
      (s as Marked).heliRide = 1;
      pinPlayer(s, h);
      ctx.rig.snap();
    }

    /** ends the ride; with the helicopter still about the passenger steps out beside it, else drops to the snow below */
    function leave(s: SimState | null, why = ""): void {
      const id = pilot;
      pilot = -1;
      bound = null;
      if (camDist) ctx.rig.dist = camDist;
      camDist = 0;
      ctx.avatar.root.visible = true;
      if (why) say(why);
      if (!s) return;
      delete (s as Marked).heliRide;
      const h = helis.pose(id);
      if (h && h.landed) {
        const side = h.yaw - Math.PI / 2;
        fly.putDown(s, h.x + Math.sin(side) * OUT_M, h.z + Math.cos(side) * OUT_M);
      } else fly.putDown(s, s.player.x, s.player.z);
      ctx.rig.snap();
    }

    // aboard, the keys belong to the pilot: the passenger's legs get none of them
    ctx.onTick("steer", (t) => {
      if (pilot < 0 || t.state !== bound) return;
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

    ctx.onTick("afterStep", (t) => {
      const s = t.state;
      if (pilot < 0) {
        // a save from mid-ride: put the player down on the ground under where they were
        if ((s as Marked).heliRide) {
          delete (s as Marked).heliRide;
          fly.putDown(s, s.player.x, s.player.z);
        }
        return;
      }
      if (s !== bound) return leave(null);
      const p = s.player;
      if (p.mode !== "walk" || s.interior || s.blackout || Math.hypot(p.x - pin.x, p.z - pin.z) > MOVED_M || Math.abs(p.y - pin.y) > MOVED_M) {
        // something else took the player (a teleport, the police, a blackout): they leave the ride where they are
        const moved = Math.hypot(p.x - pin.x, p.z - pin.z) > MOVED_M || Math.abs(p.y - pin.y) > MOVED_M;
        const id = pilot;
        pilot = -1;
        bound = null;
        if (camDist) ctx.rig.dist = camDist;
        camDist = 0;
        ctx.avatar.root.visible = true;
        delete (s as Marked).heliRide;
        if (!moved && !s.interior) {
          const h = helis.pose(id);
          fly.putDown(s, h ? h.x : p.x, h ? h.z : p.z);
        }
        return;
      }
      const h = helis.pose(pilot);
      const nick = nickOf(pilot);
      if (h && helis.flown(pilot) && sending(pilot) && net.client.isOnline) {
        lostT = 0;
        pinPlayer(s, h);
        // two who pressed E at once may hold one seat: the lower id keeps it, the other moves along
        seatCheckT += t.dt;
        if (seatCheckT >= SEAT_CHECK_S) {
          seatCheckT = 0;
          if (clash(pilot, seat)) {
            const at = freeSeat(taken(pilot));
            if (at >= 0) seat = at;
          }
        }
        return;
      }
      // the helicopter vanished in the air: straight down to the snow, not a fall from the sky
      if (!h) return leave(s, `${nick} vanished, and so did the helicopter. You land in the snow.`);
      lostT += t.dt;
      pinPlayer(s, h);
      if (lostT < LOST_S) return;
      if (!net.client.isOnline) leave(s, "The connection dropped. You climb down out of the helicopter.");
      else if (sending(pilot) && h.landed) leave(s, `${nick} is out of the helicopter, so you get out too.`);
      else leave(s, `${nick} stopped answering. You climb down and land in the snow.`);
    });

    const near = (s: SimState): number => {
      if (pilot >= 0 || fly.flight || heliPad.riding || s.player.mode !== "walk" || s.interior || !s.player.grounded) return -1;
      return helis.nearestLanded(s.player.x, s.player.z, BOARD_M);
    };

    ctx.onDispose(
      registerAction({
        id: "heliRide:board",
        priority: PRIORITY.vehicle,
        label: (s) => {
          const id = near(s);
          return id < 0 ? null : `Ride along with ${nickOf(id)}`;
        },
        at: (s) => {
          const id = near(s);
          const h = id < 0 ? null : helis.pose(id);
          if (!h) return null;
          _at.x = h.x;
          _at.y = h.y + 1.5;
          _at.z = h.z;
          return _at;
        },
        run: (s) => {
          const id = near(s);
          if (id < 0) return false;
          // a carried sled owns the same wire field, so others would see the sled and no passenger
          if (net.sledBits?.()) {
            say("The pilot eyes your sled. “That stays on the ground.”");
            return true;
          }
          const at = freeSeat(taken(id));
          if (at < 0) say(`All ${PAX_SEATS} seats are taken.`);
          else board(s, id, at);
          return true;
        },
      }),
    );

    // E gets out once landed; in the air E, Q and C do nothing, so nothing below is opened or picked up
    for (const key of ["E", "Q", "C"] as const)
      ctx.onDispose(
        registerAction({
          id: `heliRide:${key}`,
          key,
          priority: PRIORITY.interior + 100,
          blocks: true,
          label: (s) => (pilot < 0 || s !== bound ? null : key === "E" && helis.pose(pilot)?.landed ? "Get out" : ""),
          run: (s) => {
            if (key === "E" && helis.pose(pilot)?.landed) leave(s);
            else if (key === "E") say("Not up here. Wait until it lands.");
            return true;
          },
        }),
      );

    ctx.onFrame("afterVehicles", (f) => {
      if (pilot < 0 || f.state !== bound) return;
      const h = helis.pose(pilot);
      if (h) ctx.rig.follow(h.yaw, f.pos.x, f.pos.z, f.paused ? 0 : f.dt, true);
    });

    ctx.onFrame("player", (f) => {
      if (pilot >= 0 && f.state === bound) ctx.avatar.root.visible = false;
    });

    ctx.onPromptOverride((s) => {
      if (performance.now() < noteUntil) return note;
      // in the air nothing below may be offered; landed, the line shows E Get out
      return pilot >= 0 && s === bound && !helis.pose(pilot)?.landed ? "" : null;
    });

    ctx.debug("heliRide", {
      get pilot() {
        return pilot;
      },
      get seat() {
        return seat;
      },
      /** boards the nearest landed helicopter within reach, as E would */
      board: () => {
        const s = ctx.state();
        const id = near(s);
        const at = id < 0 ? -1 : freeSeat(taken(id));
        if (at < 0) return false;
        board(s, id, at);
        return true;
      },
      out: () => (pilot >= 0 && helis.pose(pilot)?.landed ? (leave(ctx.state()), true) : false),
    });
  },
});
