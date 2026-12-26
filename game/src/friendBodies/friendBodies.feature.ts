import { aboardBus, joinKindOf, JK } from "../bus/wire";
import { type AppContext, defineFeature, type TickInfo } from "../features/context";
import { isHeliPassenger } from "../heli/seats";
import { bathingOnWire, F, xcFromWire } from "../net/protocol";
import { remoteOutline, type RemotePlayer } from "../net/remotes";
import type { SimState, Vec3 } from "../sim";
import { aboveVehicle, climbBusy } from "../sim/climb";
import { isSurfaceLift, liftPace } from "../sim/physics";
import { pushOffVehicle, VEHICLE_PAD_M } from "../sim/vehicleBase";
import { sledSim } from "../sledhill/simHook";
import { towAt } from "../world/liftShapes";
import { alongRope, seatOnLine } from "./rope";
import {
  BODY_GAP_M,
  brakeFall,
  CAR_LETS_THROUGH_S,
  type Fallen,
  friendCars,
  LET_THROUGH_S,
  LetThrough,
  OVER_HEAD_M,
  pushFallen,
  pushFromBody,
  ROOM_GAP_M,
  SAME_LEVEL_M,
  SEATED_GAP_M,
  setFriendCar,
  slopeRoom,
} from "./rules";

const BODY_R = 0.4;
const ROOM_BODY_R = 0.3;
const CAR_NEAR_M = 6;
/** a friend's car pushes this fast at the most, so that one drawn late does not throw anybody aside */
const CAR_PUSH_MPS = 9;
const GLIDING_MPS = 0.5;
/** seconds it takes to push a falling body off a friend's head */
const DODGE_S = 0.1;
/** seconds in which whoever was stopped by a friend still rolls off them */
const ROLL_OFF_S = 0.3;
const NOT_STANDING = F.down | F.sleep | F.plunge;

const AT: Vec3 = { x: 0, y: 0, z: 0 };
const FALLEN: Fallen = { yaw: 0, vx: 0, vz: 0 };
const ME = { x: 0, y: 0, z: 0, yaw: 0 };

type Drawn = NonNullable<RemotePlayer["cur"]>;

export default defineFeature("friendBodies", {
  after: ["net", "interiors", "ride", "join", "tours", "conga", "minigames", "sledHill", "tow", "liftExit"],
  mount(ctx) {
    const net = ctx.get("net");
    const through = new LetThrough();
    const touching: number[] = [];
    let place: string | null = null;
    let atCar = false;
    let rollOff = 0;

    /** Keeps my falling body out of a friend's, and remembers when that stopped it. */
    const fallAgainst = (
      body: { x: number; z: number; yaw: number },
      v: SimState["player"],
      x: number,
      z: number,
      dt: number,
      friend: Fallen | null,
    ): boolean => {
      const towards = v.vx * (x - body.x) + v.vz * (z - body.z) > 0;
      const touched = pushFallen(body, v, body.yaw, x, z, dt, friend);
      if (touched && towards) rollOff = ROLL_OFF_S;
      return touched;
    };

    const indoors = (s: SimState, dt: number, wants: boolean): number => {
      const it = s.interior!;
      const room = ctx.simWorld.interior?.(it.id);
      if (!room || !wants) return 0;
      const { list } = net.remotes;
      const down = knockedDown(s);
      let n = 0;
      let moved = false;
      let nearest: { readonly x: number; readonly z: number } | null = null;
      let apart = Infinity;
      for (let i = 0; i < list.length; i++) {
        const r = list[i];
        const c = r.cur;
        if (r.muted || !c || c.interior !== it.id || c.flags & (NOT_STANDING | F.carried)) continue;
        const at = ctx.get("interiors").remoteAt(r.id);
        if (!at || Math.abs(c.y - it.y) > SAME_LEVEL_M) continue;
        const gap = c.flags & F.seated ? SEATED_GAP_M : ROOM_GAP_M;
        if (through.lets(r.id)) {
          if (Math.hypot(at.x - it.x, at.z - it.z) > gap) through.clear(r.id);
        } else if (down ? fallAgainst(it, s.player, at.x, at.z, dt, null) : pushFromBody(it, s.player, at.x, at.z, gap, false, dt)) {
          touching[n++] = r.id;
          moved = true;
          const d = Math.hypot(at.x - it.x, at.z - it.z);
          if (d < apart) {
            apart = d;
            nearest = at;
          }
        }
      }
      if (moved && room.collide(it, ROOM_BODY_R) && down && nearest) brakeFall(it, s.player, nearest.x, nearest.z, dt);
      return n;
    };

    const outdoors = (s: SimState, dt: number, wants: boolean): number => {
      const p = s.player;
      const { list } = net.remotes;
      const falling = p.mode === "crashed" || knockedDown(s);
      const reach = p.grounded ? SAME_LEVEL_M : OVER_HEAD_M + (falling ? Math.max(0, -p.vy) * DODGE_S : 0);
      let n = 0;
      let moved = false;
      let nearest: RemotePlayer | null = null;
      let apart = Infinity;
      for (let i = 0; i < list.length; i++) {
        const r = list[i];
        const c = r.cur;
        if (r.muted || !r.visible || !c || c.interior) continue;
        const { car } = r;
        if (car) {
          if (Math.abs(car.x - p.x) > CAR_NEAR_M || Math.abs(car.z - p.z) > CAR_NEAR_M || aboveVehicle(s, car.y - (car.seatUp ?? 0), car.kind)) continue;
          AT.x = p.x;
          AT.z = p.z;
          const inside = pushOffVehicle(car, AT, VEHICLE_PAD_M, remoteOutline(car.kind, c.vcol ?? 0));
          if (through.lets(r.id)) {
            if (!inside) through.clear(r.id);
          } else if (inside) {
            stepTowards(p, AT, CAR_PUSH_MPS * dt);
            touching[n++] = r.id;
            moved = atCar = true;
          }
          continue;
        }
        if (!wants) continue;
        const lies = falling && lying(c);
        if (!lies && !onOwnFeet(c)) continue;
        const room = falling && p.grounded ? slopeRoom(p, r.held.x, r.held.z) : 0;
        if (c.y - p.y > SAME_LEVEL_M + room || p.y - c.y > reach + room) continue;
        if (through.lets(r.id)) {
          if (Math.hypot(r.held.x - p.x, r.held.z - p.z) > BODY_GAP_M) through.clear(r.id);
        } else if (
          falling
            ? fallAgainst(p, p, r.held.x, r.held.z, dt, lies ? fallen(r) : null)
            : pushFromBody(p, p, r.held.x, r.held.z, BODY_GAP_M, p.mode === "ski", dt)
        ) {
          touching[n++] = r.id;
          moved = true;
          const d = Math.hypot(r.held.x - p.x, r.held.z - p.z);
          if (d < apart) {
            apart = d;
            nearest = r;
          }
        }
      }
      if (moved) {
        AT.x = p.x;
        AT.y = p.y;
        AT.z = p.z;
        const walled = ctx.simWorld.collide(AT, BODY_R, p.mode === "ski" ? undefined : p.y);
        if (walled && falling && nearest) brakeFall(AT, p, nearest.held.x, nearest.held.z, dt);
        p.x = AT.x;
        p.z = AT.z;
      }
      return n;
    };

    ctx.onTick("afterStep", (t) => {
      const s = t.state;
      gatherCars(net.remotes.list);
      const now = s.interior?.id ?? "";
      if (now !== place || !net.client.isOnline || !free(ctx, s)) {
        place = now;
        through.reset();
        rollOff = 0;
        return;
      }
      const wants = moving(t) || (rollOff > 0 && knockedDown(s));
      rollOff = Math.max(0, rollOff - t.dt);
      atCar = false;
      const n = s.interior ? indoors(s, t.dt, wants) : outdoors(s, t.dt, wants);
      through.step(touching, wants ? n : 0, s.interior ?? s.player, t.dt, atCar ? CAR_LETS_THROUGH_S : LET_THROUGH_S);
    });
    const types = new Map(ctx.world.features.lifts.map((l) => [l.id, l.type]));
    const ropes = ctx.world.features.lifts
      .filter((l) => !isSurfaceLift(l.type))
      .map((l) => ctx.simWorld.liftPath(l.id))
      .filter((path) => path !== null);
    net.remotes.lift.seatAt = (x, z) => seatOnLine(ropes, x, z, ctx.world.heightAt);
    net.remotes.lift.ropes = {
      hurries(x, z) {
        const s = ctx.state();
        const path = liftPace(s) > 1 && s.player.liftId ? ctx.simWorld.liftPath(s.player.liftId) : null;
        return !!path && alongRope(path, x, z) >= 0;
      },
      hasCarriers: (kind, x, z) => kind !== "tow" || !!towAt(ctx.world.features.lifts, x, z),
      roomBeside: (x, z) => ctx.world.roomBesideLift?.(x, z) ?? false,
      clearOfCarriers: (x, y, z, fx, fz) => ctx.world.clearOfCarriers?.(x, y, z, fx, fz) ?? 0,
    };
    net.remotes.placeMe = (lift, id, dt) => {
      const { avatar } = ctx;
      const p = ctx.state().player;
      avatar.chairSide = 0;
      if (p.mode !== "lift" || !p.liftId) {
        const left = ctx.maybe("liftExit");
        if (!left?.chair?.visible) return;
        const { place, chair } = left;
        const { chairSide } = lift.place(id, "chair", place, dt, ctx.world.heightAt);
        chair.position.x = place.x + Math.cos(place.yaw) * chairSide;
        chair.position.z = place.z - Math.sin(place.yaw) * chairSide;
        return;
      }
      const type = types.get(p.liftId) ?? "chair_lift";
      const kind = type === "gondola" ? "cabin" : type === "chair_lift" || type === "other" ? "chair" : "tow";
      const { x, y, z } = avatar.root.position;
      ME.x = x;
      ME.y = y;
      ME.z = z;
      ME.yaw = p.yaw;
      avatar.chairSide = lift.place(id, kind, ME, dt, ctx.world.heightAt, 0, liftPace(ctx.state()) > 1).chairSide;
    };
    ctx.world.setRiddenChairs(net.remotes.lift.chairs);
    ctx.onDispose(() => {
      ctx.world.setRiddenChairs([]);
      net.remotes.placeMe = null;
      net.remotes.lift.seatAt = null;
      net.remotes.lift.ropes = null;
      friendCars.length = 0;
    });
  },
});

function gatherCars(list: readonly RemotePlayer[]): void {
  let n = 0;
  for (let i = 0; i < list.length; i++) {
    const r = list[i];
    if (r.car && r.visible && !r.muted) setFriendCar(n++, r.car);
  }
  friendCars.length = n;
}

function stepTowards(p: { x: number; z: number; vx: number; vz: number }, to: { x: number; z: number }, most: number): void {
  const dx = to.x - p.x;
  const dz = to.z - p.z;
  const d = Math.hypot(dx, dz);
  if (d < 1e-6) return;
  const k = Math.min(1, most / d);
  p.x += dx * k;
  p.z += dz * k;
  const into = (p.vx * dx + p.vz * dz) / d;
  if (into >= 0) return;
  p.vx -= (dx / d) * into;
  p.vz -= (dz / d) * into;
}

function moving(t: TickInfo): boolean {
  const { input, state } = t;
  const { player } = state;
  if (!state.interior && !player.grounded) return true;
  if (knockedDown(state)) return Math.hypot(player.vx, player.vz) > GLIDING_MPS;
  if (player.mode === "crashed") return player.speed > GLIDING_MPS;
  return Math.abs(input.forward) + Math.abs(input.right) > 0.05 || (player.mode === "ski" && player.speed > GLIDING_MPS);
}

/** Whether a crashed player still falls or slides, on the ground or through the air, and has not come to lie. */
function tumbling(p: SimState["player"]): boolean {
  return p.mode === "crashed" && !p.fall?.phase && (!p.perch || p.perch.air !== undefined);
}

/** Whether a blow or a stumble has put me on the ground, where I slide and then lie. */
const knockedDown = (s: SimState): boolean => (s.brawl?.downT ?? 0) > 0;

/** Whether my own feet or skis carry me, or a fall does, and nothing else moves me. */
function free(ctx: AppContext, s: SimState): boolean {
  const p = s.player;
  if (s.blackout || s.brawl?.eject || ctx.maybe("conga")?.active || ctx.maybe("minigames")?.current) return false;
  if (s.interior) return s.interior.seat < 0;
  if (((p.mode !== "walk" && p.mode !== "ski") || p.fall) && !tumbling(p)) return false;
  if (p.bench || sledSim.riding || climbBusy(s) || isHeliPassenger(s)) return false;
  return (
    !ctx.maybe("ride")?.riding &&
    !ctx.maybe("join")?.busy &&
    !ctx.maybe("tours")?.riding &&
    !ctx.maybe("heliFly")?.flight &&
    (ctx.maybe("tow")?.towing ?? -1) < 0
  );
}

function onOwnFeet(c: Drawn): boolean {
  if (c.veh !== 0 || c.flags & F.down || bathingOnWire(c.mode, c.flags) || aboardBus(c)) return false;
  if (c.mode === "ski") return c.vcol === 0 || !!xcFromWire(c.vcol);
  if (c.mode !== "walk") return false;
  const held = joinKindOf(c);
  return c.vcol === 0 || held === JK.torch || held === JK.sparkler;
}

/** Whether a friend has fallen or been knocked down in the open. */
function lying(c: Drawn): boolean {
  if (c.veh !== 0 || c.flags & F.carried || aboardBus(c)) return false;
  return c.mode === "crashed" || ((c.mode === "walk" || c.mode === "ski") && (c.flags & F.down) !== 0);
}

function fallen(r: RemotePlayer): Fallen {
  FALLEN.yaw = r.held.yaw;
  FALLEN.vx = r.velocityX;
  FALLEN.vz = r.velocityZ;
  return FALLEN;
}
