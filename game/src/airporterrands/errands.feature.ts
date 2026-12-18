import type * as THREE from "three";
import { defineFeature } from "../features/context";
import { PRIORITY, registerAction } from "../player/actions";
import { doneEncounters } from "../events/done";
import type { Happening } from "../events/schedule";
import { DESK_AT } from "../airport/layout";
import { AIRPORT_ID, callBack, collect, inAirport, newAirport, type WithAirport } from "../airport/model";
import { buildTourist } from "./tourist";
import { BAG_FEE, DOOR_REACH, FLIGHT_FEE, LINES, runLimit, TOURIST_REACH, TRAIL_M, tip } from "./rules";

declare module "../features/context" {
  interface Handles {
    airporterrands: { tourist: THREE.Object3D; run: { id: string; left: number; limit: number } | null };
  }
}

const CLAIMED_KEY = "levi.flightrun.claimed";
export default defineFeature("airporterrands", {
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
        if (inAirport(s)) end(touristAtDoor(), s);
        else if (run.left <= 0) end(false, s);
        else {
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
});
