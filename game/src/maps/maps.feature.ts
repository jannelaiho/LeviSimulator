/**
 * Wires the reworked maps (built in main.ts in place of the old ones) to the rest of the game: the target the
 * arrow follows, the map waypoint (the "Show on map" slot of src/events, cleared on arrival), other players,
 * ATMs, the teleport hotspots (src/maps/hotspots.ts, refused and recharged by src/sim/hop.ts), a teleport to
 * anywhere in debug builds, the day and night palettes, the phone minimap's tap, and the debug handle
 * window.__levi.maps. With the flag off, none of it is built.
 */
import { defineFeature } from "../features/context";
import { MAPREWORK_ENABLED, XC_ENABLED } from "../flags";
import { weather } from "../render/weather";
import { HOP_BLOCK_TEXT, hopBlock, hopWait } from "../sim/hop";
import { xcNet } from "../sim/xcTrack";
import { freeSpotNear } from "../social/freeSpot";
import { hotspotsOf } from "./hotspots";
import { mapNight, waitText } from "./mapMath";
import { mapTiles } from "./tiles";
import type { BigMap } from "./bigMap";
import type { MiniMap } from "./miniMap";
import type { Place } from "./mapData";
import { venueDoors } from "./players";

declare module "../features/context" {
  interface Handles {
    /** published by main.ts: the reworked maps, null with the flag off */
    maps: { big: BigMap; mini: MiniMap } | null;
  }
}

/** metres from a waypoint that count as there (as the Visit Sirkka waypoint) */
const ARRIVE_M = 14;
/** rings (m) searched for free ground round a hotspot that is not a spawn point */
const SETTLE_RINGS = [0, 3, 6, 10, 15, 22];
const NO_PLACES: readonly Place[] = [];

export default defineFeature(
  "mapWiring",
  MAPREWORK_ENABLED && {
    after: ["maps", "events", "net", "interiors"],
    mount(ctx) {
      const maps = ctx.get("maps");
      if (!maps) return;
      const { big, mini } = maps;
      const events = ctx.get("events");
      const interiors = ctx.get("interiors");
      const inner = (id: string) => interiors.interiorWorld(id)?.door ?? null;
      big.connect(ctx.get("net"), inner);
      const doorOf = venueDoors(ctx.world.features.venues, inner);
      big.debugTeleport = ctx.debugOn;
      const tracked = () => events.tracked;
      big.target = tracked;
      mini.target = tracked;

      // ATMs are placed once the things feature is built; read them the first time they are there
      let atms: readonly Place[] | null = null;
      const extra = () => {
        if (!atms) {
          const things = ctx.maybe("things");
          if (things)
            atms = things.machines.filter((m) => m.kind === "atm").map((m) => ({ kind: "atm" as const, x: m.x, z: m.z, name: m.name, what: "Cash machine" }));
        }
        return atms ?? NO_PLACES;
      };
      big.extraPlaces = extra;
      mini.extraPlaces = extra;

      // the waypoint is the one slot Visit Sirkka's "Show on map" uses: beacon, map pin and edge arrow
      let wp: { x: number; z: number; label: string; icon: string } | null = null;
      big.onWaypoint = (p) => {
        wp = p ? { x: p.x, z: p.z, label: p.label, icon: "📍" } : null;
        events.guideTarget = wp;
      };
      big.waypoint = () => (wp && events.guideTarget === wp ? wp : null);
      ctx.onFrame("afterNpcs", (f) => {
        if (!wp) return;
        // replaced by a Visit Sirkka waypoint, or cleared there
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

      // teleport hotspots: a short fixed list; the sim refuses and recharges (src/sim/hop.ts)
      const f = ctx.world.features;
      const sq = events.places.square;
      const xc = XC_ENABLED ? (xcNet(f).course?.start ?? xcNet(f).kota) : null;
      const foam = events.places.foam;
      big.hotspots = hotspotsOf(
        f,
        { x: sq[0], z: sq[1] },
        xc ? { x: xc.x, z: xc.z } : null,
        foam ? { x: foam.door[0], z: foam.door[1], name: foam.name } : null,
        (x, z) => freeSpotNear(ctx.world, x, z, SETTLE_RINGS),
      );
      big.hopWhy = () => {
        const busy = big.hopBusy();
        if (busy) return busy;
        const s = ctx.state();
        const b = hopBlock(s);
        if (!b) return null;
        // the game clock runs a minute a second, so the wait in game minutes is the wait in seconds
        return b === "cooldown" ? `recharging, ready in ${waitText(hopWait(s))}` : HOP_BLOCK_TEXT[b];
      };
      big.onHop = (h) => {
        ctx.push({ type: "hop", x: h.x, z: h.z, yaw: h.yaw });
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
        const night = mapNight((((fr.state.time % 1440) + 1440) % 1440) / 60, weather.dayLen ?? 0);
        if (night === tiles.night) return;
        mini.crossFade();
        tiles.setNight(night);
      });

      ctx.debug("maps", { big, mini, hotspots: big.hotspots });
    },
  },
);
