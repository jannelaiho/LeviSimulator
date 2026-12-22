import { audio } from "../audio";
import { owns } from "../cabins/catalogue";
import { type AppContext, defineFeature } from "../features/context";
import { VEHICLES } from "../net/protocol";
import { PRIORITY, registerAction } from "../player/actions";
import type { MenuEntry } from "../sim/items";
import { hourOfDay } from "../sim/state";
import type { SimState } from "../sim/types";
import { currentVehicle } from "../sim/vehicle";
import { addCounterExtra } from "../ui/counterExtras";
import { SledBed } from "./bed";
import { isSledPaint, SLED_PAINTS } from "./paints";
import { ParkedSleds } from "./parked";
import {
  buySled,
  canMend,
  cleanSled,
  fetchPrice,
  fetchSled,
  isMoving,
  keepSled,
  mendSled,
  ownVehicle,
  RESCUE_PRICE,
  type SledDeal,
  sledOf,
  SLED_NAME,
  SLED_PRICE,
  standsAt,
} from "./rules";
import { OWNSLED_QID, type ParkedSled, SledShare } from "./share";
import { SledSolids } from "./solid";
import { findSledSpot, type SledSpot } from "./spot";

const PREFIX = "ownsled:";
const REACH_M = 2.6;
const CHECK_S = 0.5;
const SLED_WIRE = VEHICLES.indexOf("snowmobile") + 1;

interface Place {
  cabin: string;
  spot: SledSpot;
  bed: SledBed;
}

function layPlaces(ctx: AppContext): Place[] {
  const out: Place[] = [];
  const w = ctx.world;
  const flat = {
    collide: (p: { x: number; y: number; z: number }, r: number) => ctx.simWorld.collide(p, r),
    heightAt: (x: number, z: number) => w.heightAt(x, z),
    isOnRoad: (x: number, z: number) => w.isOnRoad(x, z),
  };
  for (const c of ctx.get("cabins").doors) {
    const spot = findSledSpot(flat, c.door, c.yaw);
    if (spot) out.push({ cabin: c.id, spot, bed: new SledBed(ctx.scene, spot, w) });
  }
  return out;
}

function placeActions(ctx: AppContext, places: Place[], changed: () => void): void {
  const profiles = ctx.get("profiles");
  const onFoot = (s: SimState): boolean => s.player.mode === "walk" || s.player.mode === "ski";
  const placeAt = (s: SimState): Place | null => {
    if (!onFoot(s)) return null;
    for (const p of places) if (Math.hypot(p.spot.x - s.player.x, p.spot.z - s.player.z) < REACH_M && owns(s, p.cabin)) return p;
    return null;
  };

  const settle = (s: SimState, r: SledDeal, price: number, line: string): boolean => {
    if (r.ok) {
      audio.play("cash", null, { gain: 0.6 });
      profiles.save(s);
      changed();
      ctx.toast(line, "good");
    } else if (r.why === "money")
      ctx.toast(`That's €${price}. You have €${Math.floor(s.stats.money)}. The delivery boards and the ski school pay by the job.`, "bad");
    else if (r.why === "blocked") ctx.toast("Something is parked on the place already. Move it first.", "bad");
    else if (r.why === "towed") ctx.toast("Hinaus-Pertti is already on the way to it. You can hear the truck.", "bad");
    return r.ok;
  };

  const rows = (): MenuEntry[] =>
    SLED_PAINTS.map((p, i) => ({
      kind: "action",
      id: `${PREFIX}${i}`,
      label: `${SLED_NAME}, ${p.name.toLowerCase()}`,
      short: p.name,
      price: SLED_PRICE,
      group: "cabin",
    }));

  const pick = (e: MenuEntry): boolean => {
    if (e.kind !== "action" || !e.id.startsWith(PREFIX)) return false;
    const s = ctx.state();
    const at = placeAt(s);
    if (!at) return true;
    const line = `The ${SLED_NAME} is yours. Reindeer hide on the seat, birch in the crate, an ice auger just in case. It waits here for you.`;
    if (settle(s, buySled(s, at.cabin, Number(e.id.slice(PREFIX.length)), at.spot, ctx.simWorld), SLED_PRICE, line)) ctx.ui.choice.close();
    return true;
  };
  ctx.onDispose(addCounterExtra({ rows: () => [], pick }));

  ctx.onDispose(
    registerAction({
      id: "ownsled:place",
      priority: PRIORITY.door,
      focus: "static",
      label: (s) => {
        const p = placeAt(s);
        if (!p) return null;
        if (!sledOf(s)) return `Buy your own snowmobile (€${SLED_PRICE})`;
        return standsAt(s, p.spot) ? null : `Have your snowmobile brought here (€${fetchPrice(s)})`;
      },
      at: (s) => placeAt(s)?.spot ?? null,
      run: (s) => {
        const p = placeAt(s);
        if (!p) return false;
        if (sledOf(s)) {
          const price = fetchPrice(s);
          settle(s, fetchSled(s, p.cabin, p.spot, ctx.simWorld), price, "The neighbour rides it over, parks it on the poles and walks home without a word.");
          return;
        }
        ctx.ui.openCounter(
          SLED_NAME,
          "a snowmobile of your own",
          'A note on the sign: "Wide track, warm seat. Pick a colour, it is here before your coffee is cold."',
          rows,
          () => !!placeAt(ctx.state()),
        );
      },
    }),
  );
  const wreckAt = (s: SimState): Place | null => {
    const v = ownVehicle(s);
    if (!v || !onFoot(s)) return null;
    const p = places.find((q) => owns(s, q.cabin) && canMend(s, q.spot));
    if (!p) return null;
    const near = ctx.drive.targetAt(s);
    return near && near.x === v.x && near.z === v.z ? p : null;
  };
  ctx.onDispose(
    registerAction({
      id: "ownsled:mend",
      // the same place and label as the plain "vehicle" action, so the higher priority decides
      priority: PRIORITY.vehicle + 1,
      label: (s) => (wreckAt(s) ? `Drive the ${SLED_NAME} (wrecked)` : null),
      at: (s) => ctx.drive.targetAt(s),
      run: (s, commands) => ctx.drive.eRun(s, commands),
      holdLabel: (s) => (wreckAt(s) ? `Have it mended (€${RESCUE_PRICE})` : null),
      hold: (s) => {
        const p = wreckAt(s);
        if (p)
          settle(s, mendSled(s, p.spot), RESCUE_PRICE, "The neighbour comes over with a welder and a flask. An hour's work, done in a minute. It runs again.");
      },
    }),
  );
  ctx.debug("ownsled", { places, rows, pick, sled: () => sledOf(ctx.state()), vehicle: () => ownVehicle(ctx.state()) });
}

function shareSled(ctx: AppContext): { refresh(s: SimState): void; block(s: SimState): void } {
  const net = ctx.get("net");
  const solids = new SledSolids();
  const parked = new ParkedSleds(ctx.scene, ctx.world, (x, z) => solids.without(() => !ctx.simWorld.collide({ x, y: 0, z }, 0.7)));
  let moved = false;
  ctx.onDispose(() => {
    parked.dispose();
    solids.dispose();
  });
  const share = new SledShare((op, data) => net.sendQuest(op, OWNSLED_QID, data));
  const prevWelcome = net.onWelcome;
  net.onWelcome = (room, resumed) => {
    prevWelcome?.(room, resumed);
    share.welcome();
  };
  net.listenQuest(OWNSLED_QID, (id, _nick, op, data) => {
    if (id !== net.selfId) share.receive(id, op, data, performance.now());
  });
  const online = (id: number) => net.remotes.map.has(id);
  const ridden = (id: number) => {
    const cur = net.remotes.map.get(id)?.cur;
    return !!cur && cur.mode === "drive" && cur.veh === SLED_WIRE && isSledPaint(`#${cur.vcol.toString(16).padStart(6, "0")}`);
  };
  const refresh = (s: SimState): void => {
    const v = ownVehicle(s);
    const o = sledOf(s);
    const mine: ParkedSled | null = o && v && !v.impounded && currentVehicle(s) !== v ? { x: v.x, z: v.z, yaw: v.yaw, paint: o.paint } : null;
    share.forget(online);
    const moving = !!mine && !!v && isMoving(v);
    if (net.client.isOnline) share.tick(mine, performance.now(), moving);
    moved = parked.refresh(share.others, mine, s.player.x, s.player.z, hourOfDay(s), ridden) || moved;
  };
  const block = (s: SimState): void => {
    solids.update(parked.stands, s, moved);
    moved = false;
  };
  ctx.debug("parkedSleds", { stands: parked.stands });
  return { refresh, block };
}

export default defineFeature("ownsled", {
  after: ["cabins", "profiles", "net", "quests"],
  mount(ctx) {
    const places = layPlaces(ctx);
    ctx.onDispose(() => {
      for (const p of places) p.bed.dispose();
    });
    const profiles = ctx.get("profiles");
    const spotOf = (cabin: string): SledSpot | null => places.find((p) => p.cabin === cabin)?.spot ?? null;
    let wait = 0;
    placeActions(ctx, places, () => {
      wait = 0;
    });
    const shared = shareSled(ctx);
    let last: SimState | null = null;
    ctx.onFrame("late", (f) => {
      const s = f.state;
      if (s !== last) {
        last = s;
        cleanSled(s);
        wait = 0;
      }
      wait -= f.dt;
      if (wait > 0) return shared.block(s);
      wait = CHECK_S;
      if (f.playing && !f.paused && keepSled(s, spotOf, ctx.simWorld)) profiles.save(s);
      const buying = !sledOf(s);
      for (const p of places) p.bed.show(owns(s, p.cabin), buying, s.player.x, s.player.z);
      shared.refresh(s);
      shared.block(s);
    });
  },
});
