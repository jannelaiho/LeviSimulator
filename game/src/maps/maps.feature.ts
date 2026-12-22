import { CABINS, hasKey } from "../cabins/catalogue";
import { type AppContext, defineFeature } from "../features/context";
import { MEET_ID, MEET_SITES } from "../interiors/meetroom";
import { weather } from "../render/weather";
import { HOP_BLOCK_TEXT, hopBlock, hopWait } from "../sim/hop";
import { TIME_SCALE } from "../sim/timeScale";
import { hopSpots, landingFree } from "../sim/hopSpots";
import { mapNight, waitText } from "./mapMath";
import { mapTiles } from "./tiles";
import type { BigMap } from "./bigMap";
import type { Place } from "./mapData";
import { venueDoors } from "./players";

declare module "../features/context" {
  interface Handles {
    maps: { big: BigMap };
  }
}

const ARRIVE_M = 14;
const NO_PLACES: readonly Place[] = [];

type MapSt = ReturnType<typeof createState>;

// cabins to rent or buy: one stable Place each, rewritten when the state changes so a frame allocates nothing
function cabinSites(ctx: AppContext): { places: Place[]; ids: string[] } {
  const places: Place[] = [];
  const ids: string[] = [];
  for (const def of CABINS) {
    const pts = ctx.world.features.buildings.find((q) => q.id === def.building)?.points;
    if (!pts?.length) continue;
    let x = 0,
      z = 0;
    for (const q of pts) {
      x += q[0];
      z += q[1];
    }
    places.push({ kind: "cabin", x: x / pts.length, z: z / pts.length, name: def.name, what: "" });
    ids.push(def.id);
  }
  return { places, ids };
}

function createState(ctx: AppContext) {
  const big = ctx.get("maps").big;
  const interiors = ctx.get("interiors");
  const inner = (id: string) => interiors.interiorWorld(id)?.door ?? null;
  big.connect(ctx.get("net"), inner);
  const cabins = cabinSites(ctx);
  return {
    ctx,
    big,
    mini: ctx.get("miniMap"),
    events: ctx.get("events"),
    inner,
    doorOf: venueDoors(ctx.world.features.venues, inner),
    atms: null as readonly Place[] | null,
    cabinPlaces: cabins.places,
    cabinIds: cabins.ids,
    meetPlaces: null as Place[] | null,
    helipad: null as Place | null,
    merged: [] as Place[],
    zones: [] as { x: number; z: number; r: number; a: number }[],
    wp: null as { x: number; z: number; label: string; icon: string } | null,
    tiles: mapTiles(ctx.world),
  };
}

function extra(st: MapSt) {
  if (!st.atms) {
    const things = st.ctx.maybe("things");
    if (things)
      st.atms = things.machines
        .filter((m) => m.kind === "atm")
        .map((m) => ({ kind: "atm" as const, x: m.x, z: m.z, name: m.name, what: "Cash machine: withdraw money" }));
  }
  return st.atms ?? NO_PLACES;
}

// every meeting room, from its door; they never change, so one Place each, built once the doors exist
function meets(st: MapSt): readonly Place[] {
  if (!st.meetPlaces) {
    st.meetPlaces = [];
    for (const site of MEET_SITES) {
      if (site.id === MEET_ID) continue; // the guide already pins this one
      const d = st.inner(site.id);
      if (d)
        st.meetPlaces.push({
          kind: "activity",
          x: d.x,
          z: d.z,
          name: site.name.replace(/ \(meeting room\)/, ""),
          what: "Meeting room: stand-ups, screen sharing",
        });
    }
  }
  return st.meetPlaces;
}

function withCabins(st: MapSt): readonly Place[] {
  const base = extra(st);
  const meet = meets(st);
  const pad = st.ctx.maybe("heli")?.pad;
  if (pad && !st.helipad) st.helipad = { kind: "heli", x: pad.x, z: pad.z, name: "Helipad", what: "Helicopter rides to the fell top" };
  if (!st.cabinPlaces.length && !meet.length && !st.helipad) return base;
  const s = st.ctx.state();
  for (let i = 0; i < st.cabinPlaces.length; i++) {
    const mine = hasKey(s, st.cabinIds[i]);
    st.cabinPlaces[i].kind = mine ? "home" : "cabin";
    st.cabinPlaces[i].what = mine ? "Your cabin" : "Cabin to rent or buy";
  }
  if (st.merged.length !== base.length + st.cabinPlaces.length + meet.length + (st.helipad ? 1 : 0)) {
    st.merged.length = 0;
    st.merged.push(...base, ...st.cabinPlaces, ...meet);
    if (st.helipad) st.merged.push(st.helipad);
  }
  return st.merged;
}

function installPlaces(st: MapSt): void {
  const { big, mini, ctx } = st;
  const tracked = () => st.events.tracked;
  big.debugTeleport = ctx.debugOn;
  big.target = tracked;
  mini.target = tracked;
  const places = () => withCabins(st);
  big.extraPlaces = places;
  st.big.zones = () => {
    st.zones.length = 0;
    if (st.events.holdSurprises()) return st.zones;
    for (const z of st.ctx.maybe("yeti")?.zones ?? []) st.zones.push(z);
    for (const z of st.ctx.maybe("ufo")?.zones ?? []) st.zones.push(z);
    return st.zones;
  };
  st.mini.zones = st.big.zones;
  mini.extraPlaces = places;
}

function installWaypoint(st: MapSt): void {
  st.big.onWaypoint = (p) => {
    st.wp = p ? { x: p.x, z: p.z, label: p.label, icon: "📍" } : null;
    st.events.guideTarget = st.wp;
  };
  st.big.waypoint = () => (st.wp && st.events.guideTarget === st.wp ? st.wp : null);
  st.ctx.onFrame("afterNpcs", (f) => {
    if (!st.wp) return;
    if (st.events.guideTarget !== st.wp) {
      st.wp = null;
      return;
    }
    const p = f.state.player;
    const id = f.state.interior?.id;
    const at = id ? (st.doorOf(id) ?? st.doorOf(id.split(":")[0])) : null;
    const x = at ? at.x : p.x,
      z = at ? at.z : p.z;
    if (Math.hypot(st.wp.x - x, st.wp.z - z) < ARRIVE_M) {
      st.events.guideTarget = null;
      st.wp = null;
    }
  });
}

function installHop(st: MapSt): void {
  st.big.hotspots = () => hopSpots(st.ctx.simWorld);
  st.big.hopWhy = () => {
    const busy = st.big.hopBusy();
    if (busy) return busy;
    const s = st.ctx.state();
    const b = hopBlock(s);
    if (!b) return null;
    // the wait is in game minutes: show it in real seconds
    return b === "cooldown" ? `recharging, ready in ${waitText(hopWait(s) / TIME_SCALE)}` : HOP_BLOCK_TEXT[b];
  };
  st.big.onHop = (h) => {
    st.ctx.ui.jump(`Teleporting to ${h.name}…`, () => {
      st.ctx.push({ type: "hop", id: h.id });
      st.ctx.rig.snap();
    });
    st.ctx.ui.toggleMap(false);
  };
  st.mini.onTap = () => {
    if (st.ctx.active() && !st.ctx.ui.overlayOpen()) st.ctx.ui.toggleMap(true);
  };
}

function installNight(st: MapSt): void {
  // the palette follows the sky; never under an open big map, and the minimap cross-fades
  st.ctx.onFrame("afterNpcs", (fr) => {
    if (!fr.playing || st.big.isOpen) return;
    const night = mapNight((((fr.state.time % 1440) + 1440) % 1440) / 60, weather.sunHalf ?? 0, weather.sunNoon ?? 12);
    if (night === st.tiles.night) return;
    st.mini.crossFade();
    st.tiles.setNight(night);
  });
}

export default defineFeature("mapWiring", {
  after: ["maps", "miniMap", "events", "net", "interiors"],
  mount(ctx) {
    const st = createState(ctx);
    installPlaces(st);
    installWaypoint(st);
    installHop(st);
    installNight(st);
    const { big, mini } = st;
    ctx.debug("maps", {
      big,
      mini,
      get hotspots() {
        return big.hotspots();
      },
      landings: () =>
        big.hotspots().map((h) => {
          let car = Infinity;
          for (const v of ctx.state().drive?.vehicles ?? []) car = Math.min(car, Math.hypot(v.x - h.x, v.z - h.z));
          return { id: h.id, free: landingFree(ctx.simWorld, h.x, h.z), car, y: ctx.simWorld.heightAt(h.x, h.z) };
        }),
    });
  },
});
