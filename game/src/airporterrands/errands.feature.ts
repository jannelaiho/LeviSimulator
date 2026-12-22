import type * as THREE from "three";
import { type AppContext, defineFeature } from "../features/context";
import { PRIORITY, registerAction } from "../player/actions";
import { doneEncounters, keepStarted, recallClaimed, saveClaimed } from "../events/done";
import type { Happening } from "../events/schedule";
import { DESK_AT } from "../airport/layout";
import { AIRPORT_ID, callBack, collect, inAirport, newAirport, type WithAirport } from "../airport/model";
import { buildTourist } from "./tourist";
import { BAG_FEE, DOOR_REACH, FLIGHT_FEE, LINES, runLimit, SETTLE_S, settling, TOURIST_REACH, TRAIL_M, tip } from "./rules";
import { onFoot } from "../player/onFoot";

declare module "../features/context" {
  interface Handles {
    airporterrands: { tourist: THREE.Object3D; run: { id: string; left: number; limit: number } | null };
  }
}

const CLAIMED_KEY = "levi.flightrun.claimed";
type Sim = ReturnType<AppContext["state"]>;
type ErrSt = ReturnType<typeof createState>;

function createState(ctx: AppContext) {
  const events = ctx.get("events");
  const P = events.places;
  const [gx, gz] = P.airport;
  const tourist = buildTourist();
  tourist.visible = false;
  ctx.scene.add(tourist);
  return {
    ctx,
    events,
    airport: ctx.get("airport"),
    profiles: ctx.get("profiles"),
    P,
    gx,
    gz,
    tourist,
    claimed: recallClaimed(CLAIMED_KEY),
    forced: null as Happening | null,
    flight: null as Happening | null,
    luggage: null as Happening | null,
    lastMinute: -1,
    settle: SETTLE_S,
    lastState: null as Sim | null,
    run: null as { id: string; left: number; limit: number; x: number; z: number; warned: boolean } | null,
  };
}

const stateOf = (s: Sim) => (s as WithAirport).airport;

function owed(st: ErrSt, s: Sim) {
  const a = stateOf(s);
  return !!a?.called && a.bag !== "found";
}

function claim(st: ErrSt, id: string) {
  st.claimed = id;
  doneEncounters.add(id);
  saveClaimed(CLAIMED_KEY, id);
}

function nearTourist(st: ErrSt, s: Sim) {
  const h = st.flight;
  if (!h || st.run || st.claimed === h.id || !onFoot(s)) return false;
  return Math.hypot(s.player.x - h.x, s.player.z - h.z) < TOURIST_REACH;
}

function nearDoor(st: ErrSt, s: Sim) {
  return onFoot(s) && Math.hypot(s.player.x - st.gx, s.player.z - st.gz) < DOOR_REACH;
}

/** the tourist has kept up: a player who drove or sprinted ahead has not delivered anybody */
function touristAtDoor(st: ErrSt) {
  return !!st.run && Math.hypot(st.run.x - st.gx, st.run.z - st.gz) < DOOR_REACH + 3;
}

function stopRun(st: ErrSt): void {
  st.run = null;
  st.events.setErrand("flight", null);
}

function end(st: ErrSt, win: boolean, s: Sim): void {
  const r = st.run!;
  stopRun(st);
  claim(st, r.id);
  if (!win) {
    st.ctx.toast(LINES.late, "bad");
    return;
  }
  const eur = FLIGHT_FEE + tip(r.left, r.limit);
  st.ctx.push({ type: "crime", cmd: { a: "gain", amount: eur, text: LINES.win(eur), kind: "good" } });
  // somebody without a trip to the airport has no bag to ask about; a hall visit still needs its state
  const w = s as WithAirport;
  if (!w.airport) w.airport = { ...newAirport(Date.now()), bag: "found" };
  st.airport.visit(s);
}

function installFrame(st: ErrSt): void {
  st.ctx.onFrame("afterNpcs", (f) => {
    if (f.paused || !f.playing) return;
    const s = f.state;
    if (s !== st.lastState) {
      // a new trip or another character: an unfinished run belonged to the one that has gone
      st.lastState = s;
      stopRun(st);
      st.forced = null;
      st.lastMinute = -1;
    }
    const now = s.time;
    st.settle = settling(st.settle, !!stateOf(s)?.ride && !inAirport(s), f.dt);
    const minute = Math.floor(now);
    if (minute !== st.lastMinute) {
      st.lastMinute = minute;
      const next = st.forced && now < st.forced.end ? st.forced : st.events.rules.active(now, "flight");
      st.flight = keepStarted(next, st.flight, !!st.run, now);
      const ringing = st.events.rules.active(now, "luggage");
      st.luggage = keepStarted(ringing, st.luggage, owed(st, s), now);
      const a = stateOf(s);
      if (st.luggage && st.settle <= 0 && a && !a.called && callBack(a)) {
        st.ctx.toast(LINES.call, "info");
        st.profiles.save(s);
      }
      const unmarked = !ringing && !!st.luggage && owed(st, s);
      st.events.setErrand("luggage", unmarked ? { x: st.gx, z: st.gz, label: "Airport: your bag", icon: "🧳" } : null);
    }
    if (st.run) {
      st.run.left -= f.dt;
      if (!st.run.warned && st.run.left < 10) {
        st.run.warned = true;
        st.ctx.toast(LINES.hurry, "bad");
      }
      if (inAirport(s)) end(st, touristAtDoor(st), s);
      else if (st.run.left <= 0) end(st, false, s);
      else {
        const dx = s.player.x - st.run.x,
          dz = s.player.z - st.run.z;
        const d = Math.hypot(dx, dz) || 1;
        const step = Math.min(Math.max(0, d - TRAIL_M), 9 * f.dt);
        st.run.x += (dx / d) * step;
        st.run.z += (dz / d) * step;
      }
    }
    const h = st.flight && st.claimed !== st.flight.id ? st.flight : null;
    st.tourist.visible = !!h;
    if (h) {
      const tx = st.run && st.run.id === h.id ? st.run.x : h.x,
        tz = st.run && st.run.id === h.id ? st.run.z : h.z;
      st.tourist.position.set(tx, st.ctx.world.heightAt(tx, tz), tz);
      st.tourist.rotation.y = Math.atan2(s.player.x - tx, s.player.z - tz);
    }
  });
}

function installDoorAction(st: ErrSt): void {
  st.ctx.onDispose(
    registerAction({
      id: "airporterrands.door",
      key: "E",
      priority: PRIORITY.event - 10,
      blocks: true,
      label: (s) => {
        if (!nearDoor(st, s)) return null;
        if (st.run) return touristAtDoor(st) ? "Rush the tourist into the airport" : null;
        return owed(st, s) ? "Go in to the airport for your bag" : null;
      },
      run: (s) => {
        if (!nearDoor(st, s)) return false;
        if (st.run) return touristAtDoor(st) ? end(st, true, s) : false;
        if (!owed(st, s)) return false;
        st.airport.visit(s);
      },
      at: () => (st.run || owed(st, st.ctx.state()) ? { x: st.gx, z: st.gz, y: st.ctx.world.heightAt(st.gx, st.gz) } : null),
    }),
  );
}

function installTouristAction(st: ErrSt): void {
  st.ctx.onDispose(
    registerAction({
      id: "airporterrands.tourist",
      key: "E",
      priority: PRIORITY.event - 10,
      blocks: true,
      label: (s) => (nearTourist(st, s) ? "Help the tourist reach their flight" : null),
      run: (s) => {
        const h = st.flight;
        if (!h || !nearTourist(st, s)) return false;
        const limit = runLimit(Math.hypot(h.x - st.gx, h.z - st.gz));
        st.run = { id: h.id, left: limit, limit, x: h.x, z: h.z, warned: false };
        st.events.setErrand("flight", { x: st.gx, z: st.gz, label: "Airport", icon: "✈️" });
        st.ctx.toast(LINES.start(limit), "info");
      },
      at: () =>
        st.flight && !st.run && st.claimed !== st.flight.id ? { x: st.flight.x, z: st.flight.z, y: st.ctx.world.heightAt(st.flight.x, st.flight.z) } : null,
    }),
  );
}

function installCollectAction(st: ErrSt): void {
  st.ctx.onDispose(
    registerAction({
      id: "airporterrands.collect",
      key: "E",
      priority: PRIORITY.interior + 6,
      where: "indoors",
      label: (s) => {
        const it = s.interior;
        return it && it.id === AIRPORT_ID && owed(st, s) && Math.hypot(it.x - DESK_AT.x, it.z - DESK_AT.z) < DESK_AT.r ? "Collect your bag" : null;
      },
      run: (s) => {
        const a = stateOf(s);
        if (!a || !collect(a)) return false;
        st.ctx.push({ type: "crime", cmd: { a: "gain", amount: BAG_FEE, text: LINES.collect(BAG_FEE), kind: "good" } });
        if (st.luggage) doneEncounters.add(st.luggage.id);
        st.profiles.save(s);
      },
    }),
  );
}

export default defineFeature("airporterrands", {
  after: ["events", "airport", "interiors", "profiles"],
  mount(ctx) {
    const st = createState(ctx);
    installFrame(st);
    installDoorAction(st);
    installTouristAction(st);
    installCollectAction(st);
    const handle = {
      tourist: st.tourist,
      get run() {
        return st.run;
      },
      forceFlight(x: number, z: number) {
        const now = st.ctx.state().time;
        st.claimed = "";
        st.forced = {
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
        st.lastMinute = -1;
      },
    };
    ctx.debug("airporterrands", handle);
    ctx.onDispose(() => {
      stopRun(st);
      st.events.setErrand("luggage", null);
      ctx.scene.remove(st.tourist);
      st.tourist.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
    });
    return handle;
  },
});
