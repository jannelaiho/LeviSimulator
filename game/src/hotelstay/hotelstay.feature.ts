import { defineFeature } from "../features/context";
import { findTagged } from "../place/venues";
import { HOTEL_ROOM_X } from "../interiors/layout";
import { PRIORITY, registerAction } from "../player/actions";
import { isNewCharacter } from "../arrival/model";
import type { SimState } from "../sim";
import {
  AT_DOOR_M,
  active,
  BASKET_EUR,
  begin,
  canCheckIn,
  canOpenBasket,
  hutNear,
  inRoomBox,
  LINES,
  next,
  PROMPT_S,
  remindOutside,
  startsFor,
  type StayStep,
  type WithStay,
} from "./model";

const WP = "stay.hotel";
const CHECK_S = 0.5;

export default defineFeature("hotelstay", {
  after: ["airport", "heli", "interiors", "guide", "profiles", "skiHire"],
  mount(ctx) {
    const interiors = ctx.get("interiors");
    const guide = ctx.get("guide");
    const profiles = ctx.get("profiles");
    const heli = ctx.maybe("heli");
    const hotel = findTagged(ctx.world.features.venues, "playerHotel");
    if (!hotel) return;
    const door = { x: hotel.door[0], z: hotel.door[1] };
    const hotelName = hotel.name.replace(/\s*\(your hotel\)/i, "");

    const stayOf = (s: SimState) => (s as SimState & WithStay).stay;
    const inHotel = (s: SimState) => s.interior?.id === hotel.id;

    // the room is the box beside the lobby: its centre is where the lobby lift lands, the bed is the basket's spot
    let geo: { roomX: number; bed: { x: number; z: number }; desk: { x: number; z: number; r: number } } | null = null;
    const geometry = () => {
      if (geo) return geo;
      const lay = interiors.layout(hotel.id);
      const up = lay?.points.find((p) => p.kind === "lift" && p.to?.x === HOTEL_ROOM_X);
      const bed = lay?.points.find((p) => p.kind === "bed");
      const desk = lay?.points.find((p) => p.kind === "counter");
      if (up?.to && bed && desk) geo = { roomX: up.to.x, bed: { x: bed.x, z: bed.z }, desk: { x: desk.x, z: desk.z, r: desk.r } };
      return geo;
    };
    const inRoom = (s: SimState): boolean => {
      const g = geometry();
      return !!g && inHotel(s) && !!s.interior && inRoomBox(s.interior.x, s.interior.z, g.roomX);
    };

    let announced = false;
    /** the line for the current step was said since the player came into the hotel */
    let inSaid = false;
    let promptText = "";
    let promptUntil = 0;
    const say = (text: string) => {
      promptText = text;
      promptUntil = performance.now() + PROMPT_S * 1000;
    };
    const mark = () => guide.setWaypoint({ id: WP, name: hotelName, icon: "★" }, door, true);
    let hutFirst = false;
    /** a new player lands on the fell top without skis, so the hut up there comes before the hotel */
    const markWayDown = (s: SimState): string => {
      const p = s.player;
      const hut = s.stats.hasSkis ? null : hutNear(ctx.get("skiHire").huts, p.x, p.z);
      hutFirst = !!hut;
      if (hut) guide.setWaypoint({ id: WP, name: "SkiBuddy hut", icon: "★" }, { x: hut.x, z: hut.z }, true);
      else mark();
      return hut ? LINES.hut : LINES.ski(s.stats.hasSkis);
    };
    const unmark = () => guide.isMarked(WP) && guide.clearWaypoint();

    function setStep(s: SimState, step: StayStep): void {
      const st = stayOf(s);
      if (!st || st.step === step) return;
      st.step = step;
      announced = true;
      if (step !== "ski") unmark();
      inSaid = step === "room";
      profiles.save(s);
    }

    ctx.maybe("airport")?.onLeave((s, ride) => {
      const probe = { hasSkis: s.stats.hasSkis, hasPass: s.stats.hasLiftPass, mode: s.player.mode, distance: s.record.distanceSkied, drinks: s.record.drinks };
      if (!startsFor(ride.id, stayOf(s), isNewCharacter(probe))) return;
      (s as SimState & WithStay).stay = begin(ride.id);
      profiles.save(s);
    });

    const atDesk = (s: SimState): boolean => {
      const g = geometry();
      return !!g && inHotel(s) && !!s.interior && canCheckIn(stayOf(s)) && Math.hypot(s.interior.x - g.desk.x, s.interior.z - g.desk.z) < g.desk.r + 1;
    };
    ctx.onDispose(
      registerAction({
        id: "hotelstay:desk",
        priority: PRIORITY.interior + 5,
        where: "indoors",
        label: (s) => (atDesk(s) ? "Check in" : null),
        run: (s) => {
          if (!atDesk(s)) return false;
          setStep(s, "room");
          say(LINES.checkedIn);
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
          return Math.hypot(s.interior.x - g.bed.x, s.interior.z - g.bed.z) < 1.3 ? "Open the welcome basket" : null;
        },
        run: (s) => {
          if (!canOpenBasket(stayOf(s), inRoom(s))) return false;
          setStep(s, "done");
          ctx.push({ type: "crime", cmd: { a: "gain", amount: BASKET_EUR, text: LINES.basket(BASKET_EUR), kind: "good" } });
          return true;
        },
      }),
    );

    ctx.onPromptNote((s) => (promptText && performance.now() < promptUntil && active(stayOf(s)) ? promptText : null));

    let lastState: SimState | null = null;
    let since = CHECK_S;
    ctx.onFrame("afterNpcs", (f) => {
      const s = f.state;
      if (s !== lastState) {
        lastState = s;
        announced = false;
        hutFirst = false;
        promptText = "";
        since = CHECK_S;
      }
      const st = stayOf(s);
      if (!f.active || !active(st) || heli?.riding) return;
      since += f.dt;
      if (since < CHECK_S) return;
      since = 0;
      if (ctx.ui.overlayOpen()) return;
      const here = inHotel(s);
      if (!here) inSaid = false;
      if (st.step === "ski" && !announced) {
        announced = true;
        say(markWayDown(s));
      } else if (st.step === "ski" && hutFirst && s.stats.hasSkis) {
        hutFirst = false;
        if (guide.isMarked(WP) || !guide.hasMark()) say(markWayDown(s));
      } else if (!announced && !here && st.step !== "ski") {
        announced = true;
        // the bus and the taxi stop at the door: a line here would cover the door's own prompt
        if (Math.hypot(s.player.x - door.x, s.player.z - door.z) > AT_DOOR_M) {
          const line = remindOutside(st);
          if (line) {
            mark();
            say(line);
            profiles.save(s);
          }
        }
      } else if (here && !inSaid && (st.step === "desk" || st.step === "room")) {
        // said when the player walks in, so it never covers the door's own prompt
        inSaid = true;
        say(st.step === "desk" ? LINES.desk : LINES.room);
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
