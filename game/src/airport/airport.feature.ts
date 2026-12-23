import { type AppContext, defineFeature } from "../features/context";
import { PRIORITY, registerAction } from "../player/actions";
import { spawnYaw } from "../boot/spawnFacing";
import { addCounterExtra } from "../ui/counterExtras";
import { prefs } from "../ui/prefs";
import { TOUCH } from "../ui/device";
import type { MenuEntry } from "../sim/items";
import type { SimState } from "../sim";
import { hotelStartBlock } from "../sim/hotelStart";
import { BELT_RUN } from "./belt";
import { invited, markInvited, markPlayed, playedArrival, showInvite } from "./invite";
import { airportLayout, BELT_REACH, beltDistance, DESK_AT, DOORS_AT } from "./layout";
import { season } from "../season";
import { welcomeLine } from "../season/greeting";
import {
  AIRPORT_ID,
  BACK,
  BELT_LEAVE_M,
  BELT_WAIT_S,
  beltStops,
  inAirport,
  leave,
  LINES,
  newAirport,
  report,
  RIDES,
  ridesFor,
  type AirportState,
  type Ride,
  type WithAirport,
} from "./model";

export interface Airport {
  arrive(s: SimState, fresh: boolean): boolean;
  /** not in Levi yet: on the way into the hall, in it, or in the film of a ride */
  away(s: SimState): boolean;
  /** the ways into Levi offered at the doors, in order; another feature may push one */
  rides: Ride[];
  /** what became of this trip's bag, or null for a trip that did not start at the airport */
  bag(s: SimState): AirportState | null;
  visit(s: SimState): void;
  onLeave(fn: (s: SimState, ride: Ride) => void): () => void;
}

declare module "../features/context" {
  interface Handles {
    airport: Airport;
  }
}

/** seconds of black screen on the road to Levi */
const RIDE_MS = 2600;
const FADE_MS = 450;
const ENTER_FADE_MS = 150;
const ROW = "airport:";
/** seconds after a trip start without getting into the hall before the trip simply starts in Levi */
const ARRIVE_GIVE_UP_S = 8;

type AirportSt = ReturnType<typeof createState>;

function createState(ctx: AppContext) {
  const f = ctx.world.features;
  const search = new URLSearchParams(location.search);
  return {
    ctx,
    interiors: ctx.get("interiors"),
    profiles: ctx.get("profiles"),
    guide: ctx.get("guide"),
    spawn: f.spawns.find((s) => s.id === "village") ?? f.spawns[0] ?? { x: 0, z: 0 },
    rides: [...RIDES] as Ride[],
    leaveFns: [] as ((s: SimState, ride: Ride) => void)[],
    veil: document.createElement("div"),
    riding: false,
    /** the trip whose ride film is playing */
    filming: null as SimState | null,
    /** the trip that was sent to the airport and how long it has waited to get in */
    arriving: null as SimState | null,
    arriveT: 0,
    waitT: -1,
    midSaid: false,
    skipHall: search.has("debug") && search.has("noairport"),
  };
}

const stateOf = (s: SimState): AirportState => ((s as WithAirport).airport ??= newAirport(Date.now()));
const near = (s: SimState, at: { x: number; z: number; r: number }) => {
  const it = s.interior;
  return !!it && it.id === AIRPORT_ID && Math.hypot(it.x - at.x, it.z - at.z) < at.r;
};

function welcome(st: AirportSt): void {
  st.ctx.toast(`${welcomeLine(season())} Your hotel is right here.`, "info");
  // a new character has the arrival steps, which say this one step at a time
  if (!st.ctx.maybe("arrival")?.now())
    st.ctx.toast("Skis + lift pass: Ski Rental north of your hotel, a SkiBuddy hut at every lift base, or phone (P) → SkiBuddy delivers.", "good");
  const gh = st.guide.firstHint(TOUCH);
  if (gh) st.ctx.toast(gh, "info");
}

function go(st: AirportSt, r: Ride): void {
  const s = st.ctx.state();
  if (st.riding || !inAirport(s)) return;
  if (s.stats.money < r.price) return st.ctx.toast(LINES.broke(r.price), "bad");
  s.stats.money -= r.price;
  st.riding = true;
  st.veil.textContent = r.caption;
  st.veil.style.opacity = "1";
  window.setTimeout(() => st.ctx.push({ type: "leave" }), FADE_MS + 50);
  window.setTimeout(() => {
    const now = st.ctx.state();
    st.veil.style.opacity = "0";
    st.riding = false;
    // quit to the title or switched character on the way: the ride belonged to the trip that has gone
    if (now !== s) return;
    const a = stateOf(now);
    const lost = a.bag === "waiting";
    leave(a, r === BACK ? (a.ride ?? r.id) : r.id);
    st.profiles.save(now);
    st.veil.style.opacity = "0";
    st.riding = false;
    // a ride's film (src/roadride, src/heli) holds the welcome back until it ends
    st.filming = now;
    void Promise.resolve(r.land?.(now)).then(() => {
      if (st.filming === now) st.filming = null;
      if (st.ctx.state() !== now) return;
      st.profiles.save(now);
      if (lost) st.ctx.toast(LINES.leftBag, "info");
      if (!r.silent) welcome(st);
      if (r !== BACK) for (const fn of st.leaveFns) fn(now, r);
    });
  }, RIDE_MS);
}

function rows(st: AirportSt): MenuEntry[] {
  return ridesFor(stateOf(st.ctx.state()), st.rides).map((r) => ({
    kind: "action",
    id: ROW + r.id,
    label: r.label,
    ...(r.price ? { price: r.price } : { note: "free" }),
  }));
}

function installVeil(st: AirportSt): void {
  st.veil = document.createElement("div");
  st.veil.className = "screen-fade";
  st.veil.style.cssText = `position:fixed;inset:0;z-index:41;background:#000;opacity:0;pointer-events:none;transition:opacity ${FADE_MS}ms ease;display:flex;align-items:center;justify-content:center;padding:0 12%;color:#e8eef6;font:500 clamp(15px,2.4vw,22px)/1.45 system-ui,sans-serif;text-align:center`;
  st.ctx.app.append(st.veil);
  st.ctx.onDispose(() => st.veil.remove());
}

function installBelt(st: AirportSt): void {
  // belt 1: wait, watch everyone else's bag, then the belt stops
  st.ctx.onFrame("late", (fr) => {
    const s = fr.state as WithAirport;
    if (st.arriving) {
      // the hall never opened (its builder failed or was slow, or the player walked off): start in Levi instead
      if (st.arriving !== s || inAirport(s)) st.arriving = null;
      else if (!fr.paused && (st.arriveT += fr.dt) > ARRIVE_GIVE_UP_S) {
        st.arriving = null;
        delete s.airport;
        welcome(st);
      }
    }
    if (!inAirport(s)) {
      st.waitT = -1;
      return;
    }
    BELT_RUN.on = !s.airport || s.airport.bag === "waiting";
    if (st.waitT < 0 || fr.paused) return;
    const it = s.interior!;
    if (beltDistance(it.x, it.z) > BELT_LEAVE_M) {
      st.waitT = -1;
      st.ctx.toast(LINES.beltGiveUp, "info");
      return;
    }
    st.waitT -= fr.dt;
    if (!st.midSaid && st.waitT < BELT_WAIT_S / 2) {
      st.midSaid = true;
      st.ctx.toast("A ski bag. Not yours. A box of frozen salmon. Not yours. A single rubber boot. Possibly someone's.", "info");
    }
    if (st.waitT > 0) return;
    st.waitT = -1;
    if (beltStops(stateOf(s))) {
      st.ctx.toast(LINES.beltStop, "bad");
      st.profiles.save(s);
    }
  });
}

function installBagActions(st: AirportSt): void {
  st.ctx.onDispose(
    registerAction({
      id: "airport:belt",
      priority: PRIORITY.interior + 5,
      where: "indoors",
      label: (s) => {
        const it = s.interior;
        if (!it || it.id !== AIRPORT_ID || st.waitT >= 0 || beltDistance(it.x, it.z) > BELT_REACH) return null;
        return stateOf(s).bag === "waiting" ? "Wait for your bag at belt 1" : "Look at the empty belt";
      },
      run: (s) => {
        if (stateOf(s).bag !== "waiting") return st.ctx.toast(LINES.beltAgain, "info");
        st.waitT = BELT_WAIT_S;
        st.midSaid = false;
        st.ctx.toast(LINES.beltStart, "info");
      },
    }),
  );
  st.ctx.onDispose(
    registerAction({
      id: "airport:desk",
      priority: PRIORITY.interior + 5,
      where: "indoors",
      label: (s) => {
        if (!near(s, DESK_AT)) return null;
        const bag = stateOf(s).bag;
        if (bag === "found") return null;
        return bag === "waiting" ? "Ask about your bag" : bag === "lost" ? "Report your missing bag" : "Ask about your bag again";
      },
      run: (s) => {
        const a = stateOf(s);
        if (a.bag === "waiting") return st.ctx.toast(LINES.noBagYet, "info");
        if (!report(a)) return st.ctx.toast(LINES.reportedAgain(a.ref), "info");
        st.ctx.toast(LINES.reported(a.ref), "good");
        st.profiles.save(s);
      },
    }),
  );
}

function installDoors(st: AirportSt): void {
  st.ctx.onDispose(
    addCounterExtra({
      rows: () => [],
      pick: (e) => {
        if (!e.id.startsWith(ROW)) return false;
        const r = ridesFor(stateOf(st.ctx.state()), st.rides).find((q) => ROW + q.id === e.id);
        if (r) go(st, r);
        return true;
      },
    }),
  );
  st.ctx.onDispose(
    registerAction({
      id: "airport:doors",
      priority: PRIORITY.interior + 5,
      where: "indoors",
      label: (s) => (near(s, DOORS_AT) && !st.riding ? "Go out to the buses and taxis to Levi" : null),
      run: () =>
        st.ctx.ui.openCounter(
          "Kittilä Airport",
          "buses and taxis",
          "Outside: a row of coaches, three taxis and a man selling reindeer sausages from a van.",
          () => rows(st),
          () => near(st.ctx.state(), DOORS_AT),
        ),
    }),
  );
}

function installInvite(st: AirportSt): void {
  // players with a trip already: one big invite on the title, then a small link until they have flown in once
  const FLY_KEY = "KeyF";
  const fly = () => {
    st.profiles.playActive("fly");
  };
  let linked = false;
  let closeInvite: (() => void) | null = null;
  const titleEl = document.querySelector(".title");
  let inviteT = 0;
  st.ctx.onFrame("late", (fr) => {
    // a fly-in request belongs to the start it was made for: a start that never asked (?meet, one already running) drops it
    if (st.profiles.flyIn && st.ctx.playing()) st.profiles.flyIn = false;
    if ((inviteT -= fr.dt) > 0) return;
    inviteT = 0.5;
    // a trip saved since the arrival shipped has flown in already
    if (!playedArrival() && st.profiles.activeSave()?.includes('"airport":')) markPlayed();
    const want =
      !st.ctx.playing() &&
      !playedArrival() &&
      !!st.profiles.activeSave() &&
      !!titleEl?.classList.contains("show") &&
      !document.querySelector(".pf-code.show, .overlay.help.show");
    if (want && !linked) {
      st.profiles.addTitleLink(FLY_KEY, "F", "Fly in to Kittilä airport", fly);
      linked = true;
    } else if (!want && linked && (playedArrival() || st.ctx.playing())) {
      st.profiles.removeTitleLink(FLY_KEY);
      linked = false;
    }
    if (want && !invited() && !closeInvite) {
      markInvited();
      closeInvite = showInvite(st.ctx.app, fly, () => {});
    }
  });
  st.ctx.onDispose(() => closeInvite?.());
  st.leaveFns.push(() => markPlayed());
}

function buildApi(st: AirportSt): Airport {
  return {
    arrive(s, fresh) {
      const once = st.profiles.flyIn;
      st.profiles.flyIn = false;
      if (st.skipHall || (fresh ? prefs.spawnNear : !once)) return false;
      // the jump to the village strands a vehicle, a chase or a swim, as it would for the title's hotel start
      if (!fresh && hotelStartBlock(s)) return false;
      if (!fresh) {
        // a saved trip flies in from wherever it was left: back to the village on foot first, by the hall's door
        if (s.player.mode === "ski") st.ctx.push({ type: "toggleSkis" });
        st.ctx.push({ type: "teleport", x: st.spawn.x, z: st.spawn.z, yaw: 0, apart: true });
      }
      (s as WithAirport).airport = newAirport(Date.now());
      st.arriving = s;
      st.arriveT = 0;
      st.interiors.requestEnter(AIRPORT_ID);
      return true;
    },
    away: (s) => inAirport(s) || st.riding || st.arriving === s || st.filming === s || !!st.ctx.maybe("heli")?.riding,
    rides: st.rides,
    visit(s) {
      if (s.player.mode === "ski") st.ctx.push({ type: "toggleSkis" });
      st.interiors.requestEnter(AIRPORT_ID);
      // the hall's door is the village spawn: the jump there waits until the fade has covered the screen
      window.setTimeout(() => {
        if (st.ctx.state() === s && !s.interior) st.ctx.push({ type: "teleport", x: st.spawn.x, z: st.spawn.z, yaw: 0, apart: true });
      }, ENTER_FADE_MS);
    },
    bag: (s) => (s as WithAirport).airport ?? null,
    onLeave(fn) {
      st.leaveFns.push(fn);
      return () => {
        const i = st.leaveFns.indexOf(fn);
        if (i >= 0) st.leaveFns.splice(i, 1);
      };
    },
  };
}

export default defineFeature("airport", {
  after: ["interiors", "profiles", "guide"],
  mount(ctx) {
    const st = createState(ctx);
    st.interiors.addRoom({ id: AIRPORT_ID, door: [st.spawn.x, st.spawn.z], yaw: spawnYaw(ctx.world.features.venues, st.spawn), layout: airportLayout });
    installVeil(st);
    installBelt(st);
    installBagActions(st);
    installDoors(st);
    installInvite(st);
    const api = buildApi(st);
    ctx.debug("airport", {
      ...api,
      visitHall() {
        ctx.push({ type: "teleport", x: st.spawn.x, z: st.spawn.z, yaw: 0, apart: true });
        window.setTimeout(() => {
          stateOf(ctx.state());
          st.interiors.requestEnter(AIRPORT_ID);
        }, 300);
      },
      rows: () => rows(st),
      doors: DOORS_AT,
    });
    return api;
  },
});
