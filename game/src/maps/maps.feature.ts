/**
 * Wires the maps (built in main.ts) to the rest of the game: the target the
 * arrow follows, the map waypoint (the "Show on map" slot of src/events, cleared on arrival), other players,
 * ATMs, the teleport hotspots (src/sim/hopSpots.ts, refused and recharged by src/sim/hop.ts), a teleport to
 * anywhere in debug builds, the day and night palettes, the phone minimap's tap, and the debug handle
 * window.__levi.maps.
 */
import { CABINS, hasKey } from "../cabins/catalogue";
import { defineFeature } from "../features/context";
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

/** metres from a waypoint that count as there (as the Visit Sirkka waypoint) */
const ARRIVE_M = 14;
const NO_PLACES: readonly Place[] = [];

export default defineFeature("mapWiring", {
  after: ["maps", "miniMap", "events", "net", "interiors"],
  mount(ctx) {
    const maps = ctx.get("maps");
    const { big } = maps;
    const mini = ctx.get("miniMap");
    const events = ctx.get("events");
    const interiors = ctx.get("interiors");
    const inner = (id: string) => interiors.interiorWorld(id)?.door ?? null;
    big.connect(ctx.get("net"), inner);
    const doorOf = venueDoors(ctx.world.features.venues, inner);
    big.debugTeleport = ctx.debugOn;
    const tracked = () => events.tracked;
    big.target = tracked;
    mini.target = tracked;

    let atms: readonly Place[] | null = null;
    const extra = () => {
      if (!atms) {
        const things = ctx.maybe("things");
        if (things)
          atms = things.machines
            .filter((m) => m.kind === "atm")
            .map((m) => ({ kind: "atm" as const, x: m.x, z: m.z, name: m.name, what: "Cash machine: withdraw money" }));
      }
      return atms ?? NO_PLACES;
    };
    // cabins to rent or buy: one stable Place each, rewritten when the state changes so a frame allocates nothing
    const cabinPlaces: Place[] = [];
    const cabinIds: string[] = [];
    {
      for (const def of CABINS) {
        const pts = ctx.world.features.buildings.find((q) => q.id === def.building)?.points;
        if (!pts?.length) continue;
        let x = 0,
          z = 0;
        for (const q of pts) {
          x += q[0];
          z += q[1];
        }
        cabinPlaces.push({ kind: "cabin", x: x / pts.length, z: z / pts.length, name: def.name, what: "" });
        cabinIds.push(def.id);
      }
    }
    // every meeting room, from its door; they never change, so one Place each, built once the doors exist
    let meetPlaces: Place[] | null = null;
    const meets = (): readonly Place[] => {
      if (!meetPlaces) {
        meetPlaces = [];
        for (const site of MEET_SITES) {
          if (site.id === MEET_ID) continue; // the guide already pins this one
          const d = inner(site.id);
          if (d)
            meetPlaces.push({
              kind: "activity",
              x: d.x,
              z: d.z,
              name: site.name.replace(/ \(meeting room\)/, ""),
              what: "Meeting room: stand-ups, screen sharing",
            });
        }
      }
      return meetPlaces;
    };
    let helipad: Place | null = null;
    const merged: Place[] = [];
    const withCabins = (): readonly Place[] => {
      const base = extra();
      const meet = meets();
      const pad = ctx.maybe("heli")?.pad;
      if (pad && !helipad) helipad = { kind: "heli", x: pad.x, z: pad.z, name: "Helipad", what: "Helicopter rides to the fell top" };
      if (!cabinPlaces.length && !meet.length && !helipad) return base;
      const s = ctx.state();
      for (let i = 0; i < cabinPlaces.length; i++) {
        const mine = hasKey(s, cabinIds[i]);
        cabinPlaces[i].kind = mine ? "home" : "cabin";
        cabinPlaces[i].what = mine ? "Your cabin" : "Cabin to rent or buy";
      }
      if (merged.length !== base.length + cabinPlaces.length + meet.length + (helipad ? 1 : 0)) {
        merged.length = 0;
        merged.push(...base, ...cabinPlaces, ...meet);
        if (helipad) merged.push(helipad);
      }
      return merged;
    };
    big.extraPlaces = withCabins;
    const zones: { x: number; z: number; r: number; a: number }[] = [];
    big.zones = () => {
      zones.length = 0;
      for (const z of ctx.maybe("yeti")?.zones ?? []) zones.push(z);
      for (const z of ctx.maybe("ufo")?.zones ?? []) zones.push(z);
      return zones;
    };
    mini.zones = big.zones;
    mini.extraPlaces = withCabins;

    let wp: { x: number; z: number; label: string; icon: string } | null = null;
    big.onWaypoint = (p) => {
      wp = p ? { x: p.x, z: p.z, label: p.label, icon: "📍" } : null;
      events.guideTarget = wp;
    };
    big.waypoint = () => (wp && events.guideTarget === wp ? wp : null);
    ctx.onFrame("afterNpcs", (f) => {
      if (!wp) return;
      if (events.guideTarget !== wp) {
        wp = null;
        return;
      }
      const p = f.state.player;
      const id = f.state.interior?.id;
      const at = id ? (doorOf(id) ?? doorOf(id.split(":")[0])) : null;
      const x = at ? at.x : p.x,
        z = at ? at.z : p.z;
      if (Math.hypot(wp.x - x, wp.z - z) < ARRIVE_M) {
        events.guideTarget = null;
        wp = null;
      }
    });

    big.hotspots = () => hopSpots(ctx.simWorld);
    big.hopWhy = () => {
      const busy = big.hopBusy();
      if (busy) return busy;
      const s = ctx.state();
      const b = hopBlock(s);
      if (!b) return null;
      // the wait is in game minutes: show it in real seconds
      return b === "cooldown" ? `recharging, ready in ${waitText(hopWait(s) / TIME_SCALE)}` : HOP_BLOCK_TEXT[b];
    };
    big.onHop = (h) => {
      ctx.push({ type: "hop", id: h.id });
      ctx.ui.toggleMap(false);
      ctx.rig.snap();
    };
    mini.onTap = () => {
      if (ctx.active() && !ctx.ui.overlayOpen()) ctx.ui.toggleMap(true);
    };

    // the palette follows the sky; never under an open big map, and the minimap cross-fades
    const tiles = mapTiles(ctx.world);
    ctx.onFrame("afterNpcs", (fr) => {
      if (!fr.playing || big.isOpen) return;
      const night = mapNight((((fr.state.time % 1440) + 1440) % 1440) / 60, weather.sunHalf ?? 0, weather.sunNoon ?? 12);
      if (night === tiles.night) return;
      mini.crossFade();
      tiles.setNight(night);
    });

    ctx.debug("maps", {
      big,
      mini,
      get hotspots() {
        return big.hotspots();
      },
      /** each hotspot's landing now: free of solids and placed things, metres to the nearest vehicle, ground height */
      landings: () =>
        big.hotspots().map((h) => {
          let car = Infinity;
          for (const v of ctx.state().drive?.vehicles ?? []) car = Math.min(car, Math.hypot(v.x - h.x, v.z - h.z));
          return { id: h.id, free: landingFree(ctx.simWorld, h.x, h.z), car, y: ctx.simWorld.heightAt(h.x, h.z) };
        }),
    });
  },
});
