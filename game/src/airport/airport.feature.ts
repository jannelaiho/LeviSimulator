/**
 * Kittilä airport, where a new trip starts. The arrivals hall is a private interior room (InteriorSystem.addRoom)
 * whose door is the Levi spawn, so leaving it puts the player where every trip used to start. The 15 km road is a
 * black screen with one line on it. Your bag never comes out on belt 1; the lost-luggage desk takes the report.
 *
 * Hooks for later work: the save's `airport` field (model.ts) says what became of the bag and its reference, `rides`
 * takes another way into Levi (a helicopter), and `onLeave` runs when the player has left for Levi.
 */
import { defineFeature } from "../features/context";
import { AIRPORT_ENABLED } from "../flags";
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
import {
  AIRPORT_ID,
  BELT_LEAVE_M,
  BELT_WAIT_S,
  beltStops,
  inAirport,
  leave,
  LINES,
  newAirport,
  report,
  RIDES,
  type AirportState,
  type Ride,
  type WithAirport,
} from "./model";

export interface Airport {
  /**
   * Called as every trip starts: a brand-new trip (`fresh`) starts in the arrivals hall, and so does a saved trip the
   * player chose to fly in on from the title. False when the trip starts in Levi as before.
   */
  arrive(s: SimState, fresh: boolean): boolean;
  /** the ways into Levi offered at the doors, in order; another feature may push one */
  rides: Ride[];
  /** what became of this trip's bag, or null for a trip that did not start at the airport */
  bag(s: SimState): AirportState | null;
  /** runs once the player has left the hall for Levi */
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
const ROW = "airport:";
/** seconds after a trip start without getting into the hall before the trip simply starts in Levi */
const ARRIVE_GIVE_UP_S = 8;

export default defineFeature(
  "airport",
  AIRPORT_ENABLED && {
    after: ["interiors", "profiles", "guide"],
    mount(ctx) {
      const interiors = ctx.get("interiors");
      const profiles = ctx.get("profiles");
      const guide = ctx.get("guide");
      const f = ctx.world.features;
      const spawn = f.spawns.find((s) => s.id === "village") ?? f.spawns[0] ?? { x: 0, z: 0 };
      interiors.addRoom({ id: AIRPORT_ID, door: [spawn.x, spawn.z], yaw: spawnYaw(f.venues, spawn), layout: airportLayout });

      const rides: Ride[] = [...RIDES];
      const leaveFns: ((s: SimState, ride: Ride) => void)[] = [];
      const stateOf = (s: SimState): AirportState => ((s as WithAirport).airport ??= newAirport(Date.now()));
      const near = (s: SimState, at: { x: number; z: number; r: number }) => {
        const it = s.interior;
        return !!it && it.id === AIRPORT_ID && Math.hypot(it.x - at.x, it.z - at.z) < at.r;
      };

      // the black screen on the way to Levi: one fixed element, shown only during a ride
      const veil = document.createElement("div");
      veil.style.cssText = `position:fixed;inset:0;z-index:41;background:#000;opacity:0;pointer-events:none;transition:opacity ${FADE_MS}ms ease;display:flex;align-items:center;justify-content:center;padding:0 12%;color:#e8eef6;font:500 clamp(15px,2.4vw,22px)/1.45 system-ui,sans-serif;text-align:center`;
      ctx.app.append(veil);
      ctx.onDispose(() => veil.remove());
      let riding = false;

      function welcome(): void {
        ctx.toast("Welcome to Levi. −22 °C, no sun until January. Your hotel is right here.", "info");
        ctx.toast("Skis + lift pass: Ski Rental north of your hotel, a SkiBuddy hut at every lift base, or phone (P) → SkiBuddy delivers.", "good");
        const gh = guide.firstHint(TOUCH);
        if (gh) ctx.toast(gh, "info");
      }

      /** the trip that was sent to the airport and how long it has waited to get in */
      let arriving: SimState | null = null;
      let arriveT = 0;

      function go(r: Ride): void {
        const s = ctx.state();
        if (riding || !inAirport(s)) return;
        if (s.stats.money < r.price) return ctx.toast(LINES.broke(r.price), "bad");
        s.stats.money -= r.price;
        riding = true;
        veil.textContent = r.caption;
        veil.style.opacity = "1";
        window.setTimeout(() => ctx.push({ type: "leave" }), FADE_MS + 50);
        window.setTimeout(() => {
          const now = ctx.state();
          veil.style.opacity = "0";
          riding = false;
          // quit to the title or switched character on the way: the ride belonged to the trip that has gone
          if (now !== s) return;
          const a = stateOf(now);
          const lost = a.bag === "waiting";
          leave(a, r.id);
          r.land?.(now);
          veil.style.opacity = "0";
          riding = false;
          profiles.save(now);
          if (lost) ctx.toast(LINES.leftBag, "info");
          ctx.toast("Welcome to Levi. −22 °C, no sun until January. Your hotel is right here.", "info");
          ctx.toast("Skis + lift pass: Ski Rental north of your hotel, a SkiBuddy hut at every lift base, or phone (P) → SkiBuddy delivers.", "good");
          const gh = guide.firstHint(TOUCH);
          if (gh) ctx.toast(gh, "info");
          for (const fn of leaveFns) fn(now, r);
        }, RIDE_MS);
      }

      // belt 1: wait, watch everyone else's bag, then the belt stops
      let waitT = -1;
      let midSaid = false;
      ctx.onFrame("late", (fr) => {
        const s = fr.state as WithAirport;
        if (arriving) {
          // the hall never opened (its builder failed or was slow, or the player walked off): start in Levi instead
          if (arriving !== s || inAirport(s)) arriving = null;
          else if (!fr.paused && (arriveT += fr.dt) > ARRIVE_GIVE_UP_S) {
            arriving = null;
            delete s.airport;
            welcome();
          }
        }
        if (!inAirport(s)) {
          waitT = -1;
          return;
        }
        BELT_RUN.on = !s.airport || s.airport.bag === "waiting";
        if (waitT < 0 || fr.paused) return;
        const it = s.interior!;
        if (beltDistance(it.x, it.z) > BELT_LEAVE_M) {
          waitT = -1;
          ctx.toast(LINES.beltGiveUp, "info");
          return;
        }
        waitT -= fr.dt;
        if (!midSaid && waitT < BELT_WAIT_S / 2) {
          midSaid = true;
          ctx.toast("A ski bag. Not yours. A box of frozen salmon. Not yours. A single rubber boot. Possibly someone's.", "info");
        }
        if (waitT > 0) return;
        waitT = -1;
        if (beltStops(stateOf(s))) {
          ctx.toast(LINES.beltStop, "bad");
          profiles.save(s);
        }
      });

      ctx.onDispose(
        registerAction({
          id: "airport:belt",
          priority: PRIORITY.interior + 5,
          where: "indoors",
          label: (s) => {
            const it = s.interior;
            if (!it || it.id !== AIRPORT_ID || waitT >= 0 || beltDistance(it.x, it.z) > BELT_REACH) return null;
            return stateOf(s).bag === "waiting" ? "Wait for your bag at belt 1" : "Look at the empty belt";
          },
          run: (s) => {
            if (stateOf(s).bag !== "waiting") return ctx.toast(LINES.beltAgain, "info");
            waitT = BELT_WAIT_S;
            midSaid = false;
            ctx.toast(LINES.beltStart, "info");
          },
        }),
      );
      ctx.onDispose(
        registerAction({
          id: "airport:desk",
          priority: PRIORITY.interior + 5,
          where: "indoors",
          label: (s) => {
            if (!near(s, DESK_AT)) return null;
            const bag = stateOf(s).bag;
            return bag === "waiting" ? "Ask about your bag" : bag === "lost" ? "Report your missing bag" : "Ask about your bag again";
          },
          run: (s) => {
            const a = stateOf(s);
            if (a.bag === "waiting") return ctx.toast(LINES.noBagYet, "info");
            if (!report(a)) return ctx.toast(LINES.reportedAgain(a.ref), "info");
            ctx.toast(LINES.reported(a.ref), "good");
            profiles.save(s);
          },
        }),
      );

      const rows = (): MenuEntry[] => rides.map((r) => ({ kind: "action", id: ROW + r.id, label: r.label, price: r.price }));
      ctx.onDispose(
        addCounterExtra({
          rows: () => [],
          pick: (e) => {
            if (!e.id.startsWith(ROW)) return false;
            const r = rides.find((q) => ROW + q.id === e.id);
            if (r) go(r);
            return true;
          },
        }),
      );
      ctx.onDispose(
        registerAction({
          id: "airport:doors",
          priority: PRIORITY.interior + 5,
          where: "indoors",
          label: (s) => (near(s, DOORS_AT) && !riding ? "Out to the buses and taxis to Levi" : null),
          run: () =>
            ctx.ui.openCounter(
              "Kittilä Airport",
              "buses and taxis",
              "Outside: −24 °C, a row of coaches, three taxis and a man selling reindeer sausages from a van.",
              rows,
              () => near(ctx.state(), DOORS_AT),
            ),
        }),
      );

      // players with a trip already: one big invite on the title, then a small link until they have flown in once
      let flyNext = false;
      const FLY_KEY = "KeyF";
      const fly = () => {
        flyNext = true;
        profiles.playActive();
      };
      let linked = false;
      let closeInvite: (() => void) | null = null;
      const titleEl = document.querySelector(".title");
      let inviteT = 0;
      ctx.onFrame("late", (fr) => {
        // a fly-in request belongs to the start it was made for: a start that never asked (?meet, one already running) drops it
        if (flyNext && ctx.playing()) flyNext = false;
        if ((inviteT -= fr.dt) > 0) return;
        inviteT = 0.5;
        // a trip saved since the arrival shipped has flown in already
        if (!playedArrival() && profiles.activeSave()?.includes('"airport":')) markPlayed();
        const want =
          !ctx.playing() &&
          !playedArrival() &&
          !!profiles.activeSave() &&
          !!titleEl?.classList.contains("show") &&
          !document.querySelector(".pf-code.show, .overlay.help.show");
        if (want && !linked) {
          profiles.addTitleLink(FLY_KEY, "F", "Fly in to Kittilä airport", fly);
          linked = true;
        } else if (!want && linked && (playedArrival() || ctx.playing())) {
          profiles.removeTitleLink(FLY_KEY);
          linked = false;
        }
        if (want && !invited() && !closeInvite) {
          markInvited();
          closeInvite = showInvite(ctx.app, fly, () => {});
        }
      });
      ctx.onDispose(() => closeInvite?.());
      leaveFns.push(() => markPlayed());

      const api: Airport = {
        arrive(s, fresh) {
          const once = flyNext;
          flyNext = false;
          if (fresh ? prefs.spawnNear : !once) return false;
          // the jump to the village strands a vehicle, a chase or a swim, as it would for the title's hotel start
          if (!fresh && hotelStartBlock(s)) return false;
          if (!fresh) {
            // a saved trip flies in from wherever it was left: back to the village on foot first, by the hall's door
            if (s.player.mode === "ski") ctx.push({ type: "toggleSkis" });
            ctx.push({ type: "teleport", x: spawn.x, z: spawn.z, yaw: 0 });
          }
          (s as WithAirport).airport = newAirport(Date.now());
          arriving = s;
          arriveT = 0;
          interiors.requestEnter(AIRPORT_ID);
          return true;
        },
        rides,
        bag: (s) => (s as WithAirport).airport ?? null,
        onLeave(fn) {
          leaveFns.push(fn);
          return () => {
            const i = leaveFns.indexOf(fn);
            if (i >= 0) leaveFns.splice(i, 1);
          };
        },
      };
      ctx.debug("airport", {
        ...api,
        /** walks to the Levi spawn and into the hall, for tests and screenshots of a saved character */
        visit() {
          ctx.push({ type: "teleport", x: spawn.x, z: spawn.z, yaw: 0 });
          window.setTimeout(() => {
            stateOf(ctx.state());
            interiors.requestEnter(AIRPORT_ID);
          }, 300);
        },
        rows,
        doors: DOORS_AT,
      });
      return api;
    },
  },
);
