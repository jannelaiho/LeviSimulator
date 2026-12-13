/**
 * Hotel stay: after a helicopter arrival from Kittilä airport the player is set down on the fell top and never passes
 * the hotel. This guides them: ski down (a waypoint on the hotel door and a prompt line), check in at the reception
 * counter, take the lift to the room, and open the welcome basket on the bed. It only runs for those arrivals, the
 * state is the save's `stay` field, and it shows nothing but the prompt line and the usual map marker.
 * Debug: window.__levi.hotelstay (state, step(name)).
 */
import { defineFeature } from "../features/context";
import { PRIORITY, registerAction } from "../player/actions";
import { addCounterExtra } from "../ui/counterExtras";
import type { MenuEntry } from "../sim/items";
import type { SimState } from "../sim";
import {
  active,
  BASKET_EUR,
  begin,
  canCheckIn,
  canOpenBasket,
  CHECKIN_ROW,
  DESK_SUB,
  inRoomBox,
  LINES,
  next,
  PROMPT_S,
  startsFor,
  type StayStep,
  type WithStay,
} from "./model";

const WP = "stay.hotel";
const CHECK_S = 0.5;

export default defineFeature("hotelstay", {
  after: ["airport", "heli", "interiors", "guide", "profiles"],
  mount(ctx) {
    const interiors = ctx.get("interiors");
    const guide = ctx.get("guide");
    const profiles = ctx.get("profiles");
    const heli = ctx.maybe("heli");
    const hotel = ctx.world.features.venues.find((v) => /your hotel/i.test(v.name));
    if (!hotel) return;
    const door = { x: hotel.door[0], z: hotel.door[1] };
    const hotelName = hotel.name.replace(/\s*\(your hotel\)/i, "");

    const stayOf = (s: SimState) => (s as SimState & WithStay).stay;
    const inHotel = (s: SimState) => s.interior?.id === hotel.id;

    // the room is the box beside the lobby: its centre is where the lobby lift lands, the bed is the basket's spot
    let geo: { roomX: number; bed: { x: number; z: number } } | null = null;
    const geometry = () => {
      if (geo) return geo;
      const lay = interiors.layout(hotel.id);
      const up = lay?.points.find((p) => p.kind === "lift" && !!p.to && /^Take the lift/.test(p.label));
      const bed = lay?.points.find((p) => p.kind === "bed");
      if (up?.to && bed) geo = { roomX: up.to.x, bed: { x: bed.x, z: bed.z } };
      return geo;
    };
    const inRoom = (s: SimState): boolean => {
      const g = geometry();
      return !!g && inHotel(s) && !!s.interior && inRoomBox(s.interior.x, s.interior.z, g.roomX);
    };

    let announced = false;
    let promptText = "";
    let promptUntil = 0;
    const say = (text: string) => {
      promptText = text;
      promptUntil = performance.now() + PROMPT_S * 1000;
    };
    const mark = () => guide.setWaypoint({ id: WP, name: hotelName, icon: "★" }, door);
    const unmark = () => guide.isMarked(WP) && guide.clearWaypoint();

    function setStep(s: SimState, step: StayStep): void {
      const st = stayOf(s);
      if (!st || st.step === step) return;
      st.step = step;
      announced = true;
      if (step !== "ski") unmark();
      if (step === "desk") say(LINES.desk);
      else if (step === "room") say(LINES.room);
      profiles.save(s);
    }

    ctx.maybe("airport")?.onLeave((s, ride) => {
      if (!startsFor(ride.id, stayOf(s))) return;
      (s as SimState & WithStay).stay = begin();
      profiles.save(s);
    });

    ctx.onDispose(
      addCounterExtra({
        rows: (sub): MenuEntry[] =>
          sub === DESK_SUB && inHotel(ctx.state()) && canCheckIn(stayOf(ctx.state()))
            ? [{ kind: "action", id: CHECKIN_ROW, label: "Check in", note: "your room is on the upper floor" }]
            : [],
        pick: (e) => {
          if (e.id !== CHECKIN_ROW) return false;
          const s = ctx.state();
          if (canCheckIn(stayOf(s))) {
            ctx.toast(LINES.checkedIn, "info");
            setStep(s, "room");
          }
          return true;
        },
      }),
    );

    ctx.onDispose(
      registerAction({
        id: "hotelstay:basket",
        priority: PRIORITY.interior + 5,
        where: "indoors",
        label: (s) => {
          const g = geometry();
          if (!g || !canOpenBasket(stayOf(s), inRoom(s)) || !s.interior) return null;
          return Math.hypot(s.interior.x - g.bed.x, s.interior.z - g.bed.z) < 2.2 ? "Open the welcome basket" : null;
        },
        run: (s) => {
          setStep(s, "done");
          ctx.push({ type: "crime", cmd: { a: "gain", amount: BASKET_EUR, text: LINES.basket(BASKET_EUR), kind: "good" } });
          return true;
        },
      }),
    );

    ctx.onPromptOverride((s) => (promptText && performance.now() < promptUntil && active(stayOf(s)) ? promptText : null));

    let lastState: SimState | null = null;
    let since = CHECK_S;
    ctx.onFrame("afterNpcs", (f) => {
      const s = f.state;
      if (s !== lastState) {
        lastState = s;
        announced = false;
        promptText = "";
        since = CHECK_S;
      }
      const st = stayOf(s);
      if (!f.active || !active(st) || heli?.running) return;
      since += f.dt;
      if (since < CHECK_S) return;
      since = 0;
      if (st.step === "ski" && !announced) {
        announced = true;
        mark();
        say(LINES.ski(s.stats.hasSkis));
      } else if (st.step === "desk" && !announced) {
        announced = true;
        say(LINES.desk);
      } else if (st.step === "room" && !announced) {
        announced = true;
        say(LINES.room);
      }
      const to = next(st, {
        inHotel: inHotel(s),
        distToHotel: s.interior ? Infinity : Math.hypot(s.player.x - door.x, s.player.z - door.z),
        inRoom: inRoom(s),
      });
      if (to) setStep(s, to);
    });

    ctx.debug("hotelstay", {
      state: () => stayOf(ctx.state()),
      step: (n: StayStep) => setStep(ctx.state(), n),
      start: () => ((ctx.state() as SimState & WithStay).stay = begin()),
    });
  },
});
