/**
 * Two errands that send players to the Kittilä airport hall (a seeded happening each, events/schedule.ts):
 * "luggage": a player whose bag went missing on arrival gets the airport's call (the phone alert comes from
 * ALERTS in events/index.ts) and collects the bag at the lost-luggage desk, now or any later day;
 * "flight": a tourist at the bus stop has a flight to catch. E starts a timed run to the village airport door
 * (the hall opens there); getting in before the clock runs out pays a fee and a tip.
 * Both are local to the player, like the lost wallet; the happening only decides when the moment comes.
 * Debug: window.__levi.airporterrands (forceFlight(), run).
 */
import * as THREE from "three";
import { AIRPORT_ENABLED } from "../flags";
import { defineFeature } from "../features/context";
import { PRIORITY, registerAction } from "../player/actions";
import { doneEncounters } from "../events/done";
import type { Happening } from "../events/schedule";
import { DESK_AT } from "../airport/layout";
import { AIRPORT_ID, callBack, collect, inAirport, newAirport, type WithAirport } from "../airport/model";
import { BAG_FEE, DOOR_REACH, FLIGHT_FEE, LINES, runLimit, TOURIST_REACH, TRAIL_M, tip } from "./rules";

declare module "../features/context" {
  interface Handles {
    airporterrands: { tourist: THREE.Object3D; run: { id: string; left: number; limit: number } | null };
  }
}

const CLAIMED_KEY = "levi.flightrun.claimed";
const mats = {
  coat: new THREE.MeshLambertMaterial({ color: "#2f7d6b" }),
  skin: new THREE.MeshLambertMaterial({ color: "#e0ac8a" }),
  hat: new THREE.MeshLambertMaterial({ color: "#d94f3a" }),
  case: new THREE.MeshLambertMaterial({ color: "#3a3f8f" }),
};

/** a tourist in a bright coat with a suitcase: a handful of meshes, no textures */
function buildTourist(): THREE.Group {
  const g = new THREE.Group();
  const add = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number) => {
    const o = new THREE.Mesh(geo, m);
    o.position.set(x, y, z);
    o.castShadow = true;
    g.add(o);
  };
  add(new THREE.BoxGeometry(0.5, 0.8, 0.3), mats.coat, 0, 1.1, 0);
  add(new THREE.BoxGeometry(0.4, 0.7, 0.26), mats.coat, 0, 0.35, 0);
  add(new THREE.SphereGeometry(0.15, 10, 8), mats.skin, 0, 1.68, 0);
  add(new THREE.SphereGeometry(0.17, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), mats.hat, 0, 1.72, 0);
  add(new THREE.BoxGeometry(0.4, 0.55, 0.2), mats.case, 0.5, 0.28, 0.05);
  return g;
}

export default defineFeature(
  "airporterrands",
  AIRPORT_ENABLED && {
    after: ["events", "airport", "interiors", "profiles"],
    mount(ctx) {
      const events = ctx.get("events");
      const interiors = ctx.get("interiors");
      const profiles = ctx.get("profiles");
      const P = events.places;
      const [gx, gz] = P.airport;

      const tourist = buildTourist();
      tourist.visible = false;
      ctx.scene.add(tourist);
      let claimed = ((): string => {
        try {
          return localStorage.getItem(CLAIMED_KEY) ?? "";
        } catch {
          return "";
        }
      })();
      let forced: Happening | null = null;
      let flight: Happening | null = null;
      let luggage: Happening | null = null;
      let lastMinute = -1;
      let lastState: ReturnType<typeof ctx.state> | null = null;
      let run: { id: string; left: number; limit: number; x: number; z: number; warned: boolean } | null = null;
      const stateOf = (s: ReturnType<typeof ctx.state>) => (s as WithAirport).airport;
      const owed = (s: ReturnType<typeof ctx.state>) => {
        const a = stateOf(s);
        return !!a?.called && a.bag !== "found";
      };
      const enterHall = () => interiors.requestEnter(AIRPORT_ID);
      const onFoot = (s: ReturnType<typeof ctx.state>) => !s.interior && (s.player.mode === "walk" || s.player.mode === "ski");
      const claim = (id: string) => {
        claimed = id;
        doneEncounters.add(id);
        try {
          localStorage.setItem(CLAIMED_KEY, id);
        } catch {}
      };

      const nearTourist = (s: ReturnType<typeof ctx.state>) => {
        const h = flight;
        if (!h || run || claimed === h.id || !onFoot(s)) return false;
        return Math.hypot(s.player.x - h.x, s.player.z - h.z) < TOURIST_REACH;
      };
      const nearDoor = (s: ReturnType<typeof ctx.state>) => onFoot(s) && Math.hypot(s.player.x - gx, s.player.z - gz) < DOOR_REACH;

      /** the tourist has kept up: a player who drove or sprinted ahead has not delivered anybody */
      const touristAtDoor = () => !!run && Math.hypot(run.x - gx, run.z - gz) < DOOR_REACH + 3;

      function end(win: boolean, s: ReturnType<typeof ctx.state>): void {
        const r = run!;
        run = null;
        claim(r.id);
        if (!win) {
          ctx.toast(LINES.late, "bad");
          return;
        }
        const eur = FLIGHT_FEE + tip(r.left, r.limit);
        ctx.push({ type: "crime", cmd: { a: "gain", amount: eur, text: LINES.win(eur), kind: "good" } });
        // somebody without a trip to the airport has no bag to ask about; a hall visit still needs its state
        const w = s as WithAirport;
        if (!w.airport) w.airport = { ...newAirport(Date.now()), bag: "found" };
        enterHall();
      }

      ctx.onFrame("afterNpcs", (f) => {
        if (f.paused || !f.playing) return;
        const s = f.state;
        if (s !== lastState) {
          // a new trip or another character: an unfinished run belonged to the one that has gone
          lastState = s;
          run = null;
          forced = null;
          lastMinute = -1;
        }
        const now = s.time;
        const minute = Math.floor(now);
        if (minute !== lastMinute) {
          lastMinute = minute;
          flight = forced && now < forced.end ? forced : events.rules.active(now, "flight");
          luggage = events.rules.active(now, "luggage");
          const a = stateOf(s);
          if (luggage && a && !a.called && callBack(a)) {
            ctx.toast(LINES.call, "info");
            profiles.save(s);
          }
        }
        if (run) {
          run.left -= f.dt;
          if (!run.warned && run.left < 10) {
            run.warned = true;
            ctx.toast(LINES.hurry, "bad");
          }
          if (inAirport(s)) end(true, s);
          else if (run.left <= 0) end(false, s);
          else {
            // trail the player: close in to TRAIL_M at a jog, never faster than one
            const dx = s.player.x - run.x,
              dz = s.player.z - run.z;
            const d = Math.hypot(dx, dz) || 1;
            const step = Math.min(Math.max(0, d - TRAIL_M), 9 * f.dt);
            run.x += (dx / d) * step;
            run.z += (dz / d) * step;
          }
        }
        const h = flight && claimed !== flight.id ? flight : null;
        tourist.visible = !!h;
        if (h) {
          const tx = run && run.id === h.id ? run.x : h.x,
            tz = run && run.id === h.id ? run.z : h.z;
          tourist.position.set(tx, ctx.world.heightAt(tx, tz), tz);
          tourist.rotation.y = Math.atan2(s.player.x - tx, s.player.z - tz);
        }
      });

      // outdoors at the airport door: the hall opens for a bag to collect, and for the tourist's run
      ctx.onDispose(
        registerAction({
          id: "airporterrands.door",
          key: "E",
          priority: PRIORITY.event - 10,
          label: (s) => {
            if (!nearDoor(s)) return null;
            if (run) return touristAtDoor() ? "Rush the tourist into the airport" : null;
            return owed(s) ? "Go in to the airport for your bag" : null;
          },
          run: (s) => {
            if (!nearDoor(s)) return false;
            if (run) return touristAtDoor() ? end(true, s) : false;
            if (!owed(s)) return false;
            enterHall();
          },
          at: () => (run || owed(ctx.state()) ? { x: gx, z: gz, y: ctx.world.heightAt(gx, gz) } : null),
        }),
      );
      ctx.onDispose(
        registerAction({
          id: "airporterrands.tourist",
          key: "E",
          priority: PRIORITY.event - 10,
          label: (s) => (nearTourist(s) ? "Help the tourist reach their flight" : null),
          run: (s) => {
            const h = flight;
            if (!h || !nearTourist(s)) return false;
            const limit = runLimit(Math.hypot(h.x - gx, h.z - gz));
            run = { id: h.id, left: limit, limit, x: h.x, z: h.z, warned: false };
            ctx.toast(LINES.start(limit), "info");
          },
          at: () => (flight && !run && claimed !== flight.id ? { x: flight.x, z: flight.z, y: ctx.world.heightAt(flight.x, flight.z) } : null),
        }),
      );
      ctx.onDispose(
        registerAction({
          id: "airporterrands.collect",
          key: "E",
          priority: PRIORITY.interior + 6,
          where: "indoors",
          label: (s) => {
            const it = s.interior;
            return it && it.id === AIRPORT_ID && owed(s) && Math.hypot(it.x - DESK_AT.x, it.z - DESK_AT.z) < DESK_AT.r ? "Collect your bag" : null;
          },
          run: (s) => {
            const a = stateOf(s);
            if (!a || !collect(a)) return false;
            ctx.push({ type: "crime", cmd: { a: "gain", amount: BAG_FEE, text: LINES.collect(BAG_FEE), kind: "good" } });
            if (luggage) doneEncounters.add(luggage.id);
            profiles.save(s);
          },
        }),
      );

      const handle = {
        tourist,
        get run() {
          return run;
        },
        /** Debug: a tourist waits at (x, z) for the next few game hours, whatever the schedule says. */
        forceFlight(x: number, z: number) {
          const now = ctx.state().time;
          claimed = "";
          forced = {
            id: `debug:flight:${Math.round(now)}`,
            kind: "flight",
            icon: "✈️",
            title: "",
            place: "",
            blurb: "",
            x,
            z,
            start: now - 1,
            end: now + 180,
            announce: -1,
            surprise: true,
          };
          lastMinute = -1;
        },
      };
      ctx.debug("airporterrands", handle);
      ctx.onDispose(() => {
        ctx.scene.remove(tourist);
        tourist.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
      });
      return handle;
    },
  },
);
