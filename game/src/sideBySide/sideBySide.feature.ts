import { joinKindOf, JK } from "../bus/wire";
import { type AppContext, defineFeature } from "../features/context";
import type { SimState, Vec3 } from "../sim";
import { isHeliPassenger } from "../heli/seats";
import { clearOfSolids, inTakenSpot } from "../sim/hopSpots";
import { driveOf } from "../sim/vehicle";
import { GAP_M, type Ground, type Place, placeBeside, TIGHT_GAP_M, TOUCHING_M } from "./rules";

/** seconds after an arrival in which friends who came at the same moment are still told apart */
const SETTLE_S = 4;
/** seconds the lower id waits for the other to step aside: longer than the news of that takes */
const PATIENCE_S = 1;
const JUMP_M = 8;
const WALKED_M = 0.3;
const STANDING_MPS = 0.3;
const SAME_FLOOR_M = 1.5;
const BODY_M = 0.35;
const CAR_M = 2.3;
const HELI_NEAR_M = 8;

const AT: Vec3 = { x: 0, y: 0, z: 0 };

export default defineFeature("sideBySide", {
  after: ["net", "airport", "tours", "join", "liftTop", "heliRide"],
  mount(ctx) {
    const net = ctx.get("net");
    const tours = ctx.get("tours");
    const { bus } = ctx.get("join");
    const before = { state: null as SimState | null, x: 0, z: 0, mode: "", room: null as string | null, woken: false };
    let named = false;
    let placed = false;
    let carried = false;
    let arrived = false;
    let settling = 0;
    let touching = 0;
    let full = false;
    const stand = { x: 0, z: 0 };

    ctx.onTick("preStep", (t) => {
      const p = t.state.player;
      if (before.state !== t.state) arrived = true;
      before.state = t.state;
      before.x = p.x;
      before.z = p.z;
      before.woken = !!t.state.blackout?.applied;
      named = placed = false;
      for (let i = 0; i < ctx.commands.length; i++) {
        const c = ctx.commands[i];
        if (c.type === "hop" || (c.type === "teleport" && c.apart)) named = true;
        else if (c.type === "teleport") placed = true;
      }
    });

    ctx.onTick("stepped", (t) => {
      const p = t.state.player;
      const was = before.mode;
      if (placed) arrived = false;
      else if (named || (t.state.interior?.id ?? null) !== before.room) arrived = true;
      else if (was === "lift" || p.mode === "lift") return;
      else if (p.mode === "walk" && (was === "inside" || was === "drive")) arrived = true;
      else if (!before.woken && t.state.blackout?.applied) arrived = true;
      else if (Math.hypot(p.x - before.x, p.z - before.z) > JUMP_M) arrived = true;
    });

    ctx.onTick("afterStep", (t) => {
      const s = t.state;
      // kept from here to the next step: a friend's car that goes puts its passengers down between two steps
      before.mode = s.player.mode;
      before.room = s.interior?.id ?? null;
      const riding = tours.riding || !!bus.riding || isHeliPassenger(s);
      if (carried && !riding) arrived = true;
      carried = riding;
      if (s.blackout && !s.blackout.applied) return;
      const here = s.interior ?? s.player;
      const now = arrived;
      if (arrived) {
        arrived = false;
        settling = SETTLE_S;
        touching = 0;
        full = false;
      } else if (settling <= 0) return;
      else if (Math.hypot(here.x - stand.x, here.z - stand.z) > WALKED_M) settling = 0;
      stand.x = here.x;
      stand.z = here.z;
      if (riding || !stands(s)) settling = 0;
      if (settling <= 0 || !net.client.isOnline || !net.selfId || net.holdSend) return;
      const inFilm = !s.interior && !!ctx.maybe("airport")?.away(s);
      if (!inFilm) settling -= t.dt;
      const lower = touched(ctx, s, here);
      if (lower < 0) {
        touching = 0;
        full = false;
        return;
      }
      touching += t.dt;
      if (!now && (lower === 0 || full) && touching < PATIENCE_S) return;
      touching = 0;
      const others = around(ctx, s, here);
      const from = { x: here.x, y: here.y, z: here.z };
      if (!s.interior) ctx.simWorld.collide(from, BODY_M);
      const beside = (gap: number, onRoad: boolean) => placeBeside(from, here.yaw, gap, others, now ? 0 : lower - 1, groundOf(ctx, s, from, onRoad));
      const to = s.interior ? beside(TIGHT_GAP_M, false) : (beside(GAP_M, false) ?? beside(TIGHT_GAP_M, false) ?? beside(TIGHT_GAP_M, true));
      full = !to;
      if (!to) return;
      here.x = stand.x = to.x;
      here.z = stand.z = to.z;
      here.y = s.interior ? (ctx.simWorld.interior?.(s.interior.id)?.floorAt(to.x, to.z) ?? here.y) : ctx.simWorld.heightAt(to.x, to.z);
    });
  },
});

function stands(s: SimState): boolean {
  const p = s.player;
  if (p.fall || p.trip || p.bench || p.perch || p.clm || p.liftDrop) return false;
  return s.interior ? s.interior.seat < 0 : (p.mode === "walk" || p.mode === "ski") && p.grounded;
}

type Sample = NonNullable<ReturnType<typeof newest>>;
const newest = (r: { samples: { x: number; y: number; z: number; mode: string; speed: number; interior: string; vcol: number }[] }) =>
  r.samples[r.samples.length - 1];

function onFeetBeside(c: Sample | undefined, s: SimState, y: number): boolean {
  if (!c || c.interior !== (s.interior?.id ?? "") || Math.abs(c.y - y) > SAME_FLOOR_M) return false;
  if (s.interior) return true;
  if (c.mode !== "walk" && c.mode !== "ski" && c.mode !== "crashed") return false;
  const joined = joinKindOf(c);
  return joined !== JK.bus && joined !== JK.coach;
}

/** How many of the players standing in the same place have a lower id than mine; -1 when nobody stands there. */
function touched(ctx: AppContext, s: SimState, here: Vec3): number {
  const net = ctx.get("net");
  const { list } = net.remotes;
  let lower = -1;
  for (let i = 0; i < list.length; i++) {
    const c = newest(list[i]);
    if (!onFeetBeside(c, s, here.y) || c.speed > STANDING_MPS || Math.hypot(c.x - here.x, c.z - here.z) >= TOUCHING_M) continue;
    lower = Math.max(lower, 0) + (list[i].id < net.selfId ? 1 : 0);
  }
  return lower;
}

function around(ctx: AppContext, s: SimState, here: Vec3): Place[] {
  const out: Place[] = [];
  for (const r of ctx.get("net").remotes.list) {
    const c = newest(r);
    if (onFeetBeside(c, s, here.y)) out.push(c);
  }
  return out;
}

function groundOf(ctx: AppContext, s: SimState, from: Place, roadToo: boolean): Ground {
  const w = ctx.simWorld;
  const room = s.interior ? w.interior?.(s.interior.id) : null;
  if (room)
    return {
      heightAt: (x, z) => room.floorAt(x, z),
      free(x, z) {
        AT.x = x;
        AT.y = room.floorAt(x, z);
        AT.z = z;
        room.collide(AT, BODY_M);
        return Math.hypot(AT.x - x, AT.z - z) < 0.02;
      },
    };
  const p = s.player;
  const onRoad = roadToo || w.isOnRoad(p.x, p.z);
  const cars: Place[] = [...driveOf(s).vehicles];
  for (const r of ctx.get("net").remotes.list) {
    const c = newest(r);
    if (c?.mode === "drive") cars.push(c);
  }
  const helis = ctx.maybe("heliFly")?.remotes;
  const heli = helis?.pose(helis.nearestLanded(from.x, from.z, HELI_NEAR_M));
  if (heli) cars.push({ x: heli.x, z: heli.z });
  // a parked car's own yard counts as taken, and whoever got out of it stands there
  const inYard = inTakenSpot(from.x, from.z);
  // whoever has just got out stands within the circle already, and may only move away from the vehicle
  const inCar = (c: Place, x: number, z: number) => Math.hypot(c.x - x, c.z - z) < Math.min(CAR_M, Math.hypot(c.x - from.x, c.z - from.z));
  return {
    heightAt: (x, z) => w.heightAt(x, z),
    free: (x, z) => clearOfSolids(w, x, z) && (inYard || !inTakenSpot(x, z)) && (onRoad || !w.isOnRoad(x, z)) && !cars.some((c) => inCar(c, x, z)),
  };
}
