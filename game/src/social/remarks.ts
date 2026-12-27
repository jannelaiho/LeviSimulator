import { isGun, WEAPONS } from "../combat/weapons";
import type { ItemId } from "../sim/itemTypes";
import { PEE_URGENT } from "../sim/pee";
import { onBoard } from "../sim/board";
import { jacketOff } from "../sim/coat";
import type { VehicleKind } from "../sim/driveTypes";
import type { SimState } from "../sim/types";
import { pursuitActive } from "../sim/wanted";
import { clock, sunSets } from "../season/firstSunrise";
import { lightNight } from "../season/evening";
import { rocketCount, rocketsAllowed } from "../season/rockets";
import type { LiftType, VenueData } from "../types";
import type { WxLive } from "../weather/state";
import type { JustNow, Trace } from "./justNow";
import { isPerson, pickR } from "./rules";

export interface Moment {
  role: string;
  /** where the villager stands */
  x: number;
  z: number;
  hour: number;
  s: SimState;
  wx: WxLive;
  just: JustNow;
  /** how many times in a row the player has spoken to this one, this time included */
  times: number;
  /** walks with the player, or came out of the last room with them */
  companion: boolean;
  /** the New Year's tin stand, and whether the player has had a fortune there this winter */
  tin: { x: number; z: number; cast: boolean };
  venue: (id: string) => VenueData | undefined;
  liftType: (id: string) => LiftType | undefined;
}

export type CalledOutAbout = "fell" | "offLift";

type Say = string | ((m: Moment) => string);

export interface Remark {
  id: string;
  /** `did`: what the player just did. `you`: how the player is now. */
  about: "did" | "you" | "sky" | "hour" | "season";
  when: (m: Moment) => boolean;
  /** only these say it; without it everybody does but children, who have lines of their own */
  who?: readonly string[];
  /** somebody near enough calls it out unasked, soon after this happened */
  calledOut?: CalledOutAbout;
  say: readonly Say[];
}

const SAW_M = 40;
const AT_DOOR_M = 15;
const LONG_RIDE_M = 300;
const TIN_TALK_M = 80;
const DAY_MIN = 1440;
/** The midnight show starts at 0 and its last village rocket is gone by this hour. */
const SHOW_ENDS_H = 1.75;
/** Wet hair is still wet when leaving this soon after a dip. */
const DRIES_S = 40;
/** What a sauna round gives, and a warm room in the end: the hair is dry too. */
const FULLY_WARM = 99;
const NUMBERS = ["", "", "", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
const HOT: ReadonlySet<ItemId> = new Set(["coffee", "kaakao", "glogi", "teraglogi"]);
const COLD_BEER: ReadonlySet<ItemId> = new Set(["beer", "ipa", "stout", "haalarikalja"]);
const HAS_ITS_OWN_LINE: ReadonlySet<VehicleKind> = new Set(["kicksled", "police", "snowcat"]);
const CARS: ReadonlySet<VehicleKind> = new Set(["car", "taxi", "pickup", "police"]);
const UPHILL_RIDES: ReadonlySet<LiftType | undefined> = new Set(["gondola", "chair_lift"]);
const KID = ["kid"];
const VISITORS = ["tourist", "snowshoer", "photographer", "skier", "boarder"];
const SKI_FOLK = ["skier", "boarder", "instructor", "patrol", "liftop"];
const VILLAGERS = ["local", "herder", "hunter", "camper"];
const PARTY = ["drunk", "partier"];

const ago = (m: Moment, at: Trace): number => m.just.t - at.t;
/** It happened less than `seconds` ago, where this villager could see it. */
const saw = (m: Moment, at: Trace, seconds: number): boolean => ago(m, at) < seconds && Math.hypot(at.x - m.x, at.z - m.z) < SAW_M;
/** What is in the glass: an empty one stays in the hand for a while. */
const hand = (m: Moment): ItemId | null => {
  const h = m.s.carry?.hand;
  return h && h.sips > 0 ? h.item : null;
};
const hairFrozen = (m: Moment): boolean => {
  const { dipped, cameOut, warmthOnLeaving } = m.just;
  return ago(m, dipped) < 90 && cameOut.t >= dipped.t && cameOut.t - dipped.t < DRIES_S && warmthOnLeaving < FULLY_WARM && m.wx.hereC < -4;
};
const weapon = (m: Moment) => m.s.crime?.weapon?.id ?? null;
const cameFrom = (m: Moment, ...kinds: string[]): boolean => {
  if (m.companion || !saw(m, m.just.cameOut, 60)) return false;
  const v = m.venue(m.just.venue);
  const { x, z } = m.just.cameOut;
  return !!v && kinds.includes(v.kind) && Math.hypot(v.door[0] - x, v.door[1] - z) < AT_DOOR_M;
};
const thrownOut = (m: Moment): boolean => (m.s.brawl?.barOut?.[m.just.venue.split(":")[0]] ?? 0) > m.s.time;
const leftCar = (m: Moment) => {
  if (ago(m, m.just.outOfCar) > 60) return undefined;
  const v = m.s.drive?.vehicles.find((c) => c.id === m.just.car);
  return v && Math.hypot(v.x - m.x, v.z - m.z) < SAW_M ? v : undefined;
};
const storm = (m: Moment): boolean => m.wx.kind === "blizzard" && m.wx.k > 0.5;
const noSun = (m: Moment): boolean => m.wx.season.sun.half <= 0;
const newYear = (m: Moment): boolean => m.wx.season.id === "nye";
const firstOfJanuary = (m: Moment): boolean => newYear(m) && m.wx.season.month === 1 && m.wx.season.day === 1;
const byTheTin = (m: Moment): boolean => newYear(m) && Math.hypot(m.tin.x - m.x, m.tin.z - m.z) < TIN_TALK_M;
/** Then the sign, the crowd and the shells follow the real clock, whatever the game's hour is. */
const realMidnight = (m: Moment): boolean => {
  const { month, day, hour, minute } = m.wx.season;
  return (month === 12 && day === 31 && hour === 23 && minute >= 50) || (month === 1 && day === 1 && hour === 0 && minute < 20);
};
const slowMorning = (m: Moment): boolean => firstOfJanuary(m) && m.hour >= 6 && m.hour < 13 && !realMidnight(m);
const beforeTheShow = (m: Moment): boolean => newYear(m) && m.hour >= 18 && m.hour < 23.5 && !storm(m);
const sinceSunset = (m: Moment): number => (noSun(m) ? -1 : m.hour - sunSets(m.wx.season.sun));

export const REMARKS: readonly Remark[] = [
  {
    id: "fell",
    about: "did",
    calledOut: "fell",
    when: (m) => saw(m, m.just.fell, 45),
    say: ["I saw that. I'll tell it better every year.", "You went down like a deckchair.", "Nobody saw that. Except me, and I'm very social."],
  },
  {
    id: "fell-kid",
    about: "did",
    who: KID,
    calledOut: "fell",
    when: (m) => saw(m, m.just.fell, 45),
    say: ["I give that fall a seven.", "Do it again! I wasn't ready!"],
  },
  {
    id: "fell-on-skis",
    about: "did",
    who: SKI_FOLK,
    calledOut: "fell",
    when: (m) => m.just.fellOnSkis && saw(m, m.just.fell, 45),
    say: ["Good fall. Very committed.", "The skis are meant to stay under you. It's a detail."],
  },
  {
    id: "off-lift-on-foot",
    about: "did",
    calledOut: "offLift",
    when: (m) => saw(m, m.just.offLift, 60) && m.just.rode > LONG_RIDE_M && !m.s.stats.hasSkis && UPHILL_RIDES.has(m.liftType(m.just.lift)),
    say: ["You took the lift and forgot the skis. That's a long walk with a view."],
  },
  {
    id: "off-lift",
    about: "did",
    calledOut: "offLift",
    when: (m) => saw(m, m.just.offLift, 40) && m.s.stats.hasSkis,
    say: ["You got off that lift on your feet. I've lost money on that.", "Off the lift and still standing. Somebody should film this."],
  },
  {
    id: "off-lift-kid",
    about: "did",
    who: KID,
    calledOut: "offLift",
    when: (m) => saw(m, m.just.offLift, 40) && m.s.stats.hasSkis,
    say: ["You got off without falling over. My dad can't."],
  },
  {
    id: "smashed-car",
    about: "did",
    when: (m) => {
      const v = leftCar(m);
      return !!v && v.damage >= 40 && CARS.has(v.kind);
    },
    say: ["That car used to be longer."],
  },
  {
    id: "not-your-car",
    about: "did",
    when: (m) => {
      const v = leftCar(m);
      return !!v && v.stolen && !v.own && !v.leftBy && !HAS_ITS_OWN_LINE.has(v.kind);
    },
    say: ["You didn't lock it. So it isn't yours."],
  },
  { id: "police-car", about: "did", when: (m) => leftCar(m)?.kind === "police", say: ["You're the first officer I've seen without the trousers."] },
  { id: "snowcat", about: "did", when: (m) => leftCar(m)?.kind === "snowcat", say: ["You came in a piste machine. Was the bus full?"] },
  { id: "kicksled", about: "did", when: (m) => leftCar(m)?.kind === "kicksled", say: ["Nice kick sled. My grandmother does corners faster."] },
  {
    id: "through-the-ice",
    about: "did",
    when: (m) => (m.s.ice?.wet ?? 0) > 0,
    say: ["You're wet to the ears. Was the lake shut?"],
  },
  {
    id: "dipped",
    about: "did",
    when: (m) => !m.companion && hairFrozen(m),
    say: ["Your hair is frozen solid. Ice hole or very strong gel?"],
  },
  {
    id: "from-the-sauna",
    about: "did",
    when: (m) => cameFrom(m, "sauna") && m.s.stats.warmth > 90 && m.wx.hereC < -4 && !hairFrozen(m),
    say: ["You're steaming. Stand here a minute, my hands are cold."],
  },
  {
    id: "thrown-out",
    about: "did",
    when: (m) => cameFrom(m, "bar", "club") && thrownOut(m),
    say: ["They threw you out? I didn't know they had rules in there."],
  },
  {
    id: "from-the-club",
    about: "did",
    when: (m) => cameFrom(m, "club") && !thrownOut(m) && !jacketOff(m.s),
    say: ["You came out of there with a jacket. Is it the one you went in with?"],
  },
  {
    id: "from-food",
    about: "did",
    when: (m) => cameFrom(m, "restaurant", "cafe") && !thrownOut(m),
    say: [(m) => `How was ${m.venue(m.just.venue)?.name}? Don't say "fine". Everybody says "fine".`],
  },
  {
    id: "from-the-shop",
    about: "did",
    when: (m) => cameFrom(m, "shop") && !thrownOut(m),
    say: ["What did you forget? Everybody forgets one thing. Mine is always milk."],
  },
  {
    id: "from-the-rental",
    about: "did",
    when: (m) => cameFrom(m, "rental") && m.just.gotSkisThere,
    say: ["Do the boots hurt? It stops once you can't feel your feet."],
  },
  {
    id: "peed",
    about: "did",
    when: (m) => saw(m, m.just.peed, 60),
    say: ["I saw nothing. The snow says otherwise."],
  },
  { id: "peed-kid", about: "did", who: KID, when: (m) => saw(m, m.just.peed, 60), say: ["I know what you did. I'm not allowed to do that."] },
  {
    id: "lit-rocket",
    about: "did",
    when: (m) => saw(m, m.just.litRocket, 60),
    say: ["Was that yours? It went sideways. The good ones do.", "Nice one. I felt that in my fillings."],
  },
  { id: "lit-rocket-kid", about: "did", who: KID, when: (m) => saw(m, m.just.litRocket, 60), say: ["Again! Do you have more? I'll only hold it."] },
  {
    id: "needs-toilet",
    about: "you",
    when: (m) => (m.s.stats.bladder ?? 0) >= PEE_URGENT,
    say: ["You look like somebody who needs a door. Any door."],
  },
  { id: "chased", about: "you", when: (m) => pursuitActive(m.s), say: ["The police are asking about somebody your height. I said taller."] },
  {
    id: "gun",
    about: "you",
    who: [...VISITORS, ...PARTY, "local"],
    when: (m) => isGun(weapon(m)),
    say: ["I'm going to look at the snow until you put that away."],
  },
  {
    id: "rockets-by-day",
    about: "you",
    when: (m) => newYear(m) && rocketCount(m.s) > 0 && !rocketsAllowed(m.wx.season, m.hour),
    say: ["Rockets in your pocket? Wait till six in the evening. Before that the police charge forty euros."],
  },
  {
    id: "tin-read",
    about: "season",
    when: (m) => byTheTin(m) && m.tin.cast,
    say: ["Had your tin read? Mine was a boot. Third winter running.", "Whatever Tuula saw in your tin, she told me the same."],
  },
  {
    id: "tin-unread",
    about: "season",
    who: VILLAGERS,
    when: (m) => byTheTin(m) && !m.tin.cast,
    say: ["Tuula melts tin by the square. Mine came out as a potato. Beat that."],
  },
  { id: "snowball", about: "you", when: (m) => weapon(m) === "snowball", say: ["That snowball. Is it for me, or are you just walking it?"] },
  {
    id: "snowball-kid",
    about: "you",
    who: KID,
    when: (m) => weapon(m) === "snowball",
    say: ["Yours is too small. I have a bigger one at home. In the freezer."],
  },
  {
    id: "odd-thing",
    about: "you",
    when: (m) => {
      const w = weapon(m);
      return !!w && !isGun(w) && w !== "snowball";
    },
    say: [
      (m) => `You're carrying ${WEAPONS[weapon(m)!].a}. I won't ask. No, I will. Why?`,
      (m) => `I came out without a hat, you came out with ${WEAPONS[weapon(m)!].a}. We're both badly packed.`,
    ],
  },
  {
    id: "no-jacket",
    about: "you",
    when: (m) => jacketOff(m.s) && m.wx.hereC < 0,
    say: ["Where's your jacket? I'm cold just looking at you.", "Somewhere there's a cloakroom with one very warm hanger."],
  },
  { id: "no-jacket-kid", about: "you", who: KID, when: (m) => jacketOff(m.s) && m.wx.hereC < 0, say: ["Mum! That one is allowed out with NO JACKET!"] },
  {
    id: "skis-on-road",
    about: "you",
    when: (m) => {
      const p = m.s.player;
      return p.mode === "ski" && p.onRoad && !p.onPath && !p.butt && !onBoard(m.s) && !m.s.stats.xcSkis;
    },
    say: ["Skis on a road. I can hear the edges crying."],
  },
  {
    id: "on-foot-on-piste",
    about: "you",
    who: SKI_FOLK,
    when: (m) => m.s.player.mode === "walk" && !!m.s.player.pisteId,
    say: ["You're walking on a piste. To us you're a slow gate."],
  },
  {
    id: "freezing-beer",
    about: "you",
    when: (m) => COLD_BEER.has(hand(m) as ItemId) && m.wx.hereC < -8,
    say: ["Drink faster. That beer is turning into a lolly."],
  },
  {
    id: "hot-drink",
    about: "you",
    when: (m) => HOT.has(hand(m) as ItemId) && m.wx.hereC < -8,
    say: ["Is that warm? Can I just stand near it?"],
  },
  {
    id: "late-coffee",
    about: "you",
    when: (m) => hand(m) === "coffee" && (m.hour >= 21 || m.hour < 3),
    say: ["Coffee at this hour? Say hello to the ceiling from me."],
  },
  { id: "last-sip", about: "you", when: (m) => m.s.carry?.hand?.sips === 1, say: ["One sip left. Don't rush into anything."] },
  {
    id: "smoke-or-breath",
    about: "you",
    when: (m) => !!m.s.carry?.smoke && m.wx.hereC < -8,
    say: ["In this cold I'm smoking too. Mine is just free."],
  },
  { id: "drunk", about: "you", when: (m) => m.s.stats.intox > 60, say: ["You're walking in cursive.", "Hold on to something. Not me."] },
  {
    id: "hungover",
    about: "you",
    when: (m) => m.s.stats.hangover > 40 && m.s.stats.intox < 25 && m.hour >= 6 && m.hour < 12,
    say: ["Good morning. I'll say it quietly."],
  },
  { id: "worn-out", about: "you", when: (m) => m.s.stats.energy < 15, say: ["You look like you'd sleep on a kick sled."] },
  { id: "freezing", about: "you", when: (m) => m.s.stats.warmth < 20, say: ["Your lips are blue. Go in somewhere. Anywhere with a door."] },
  {
    id: "standing-about",
    about: "you",
    when: (m) => m.just.stillFor > 90 && m.times === 1 && !m.companion,
    say: ["Are you waiting for somebody, or are you part of the view?"],
  },
  {
    id: "again",
    about: "you",
    when: (m) => m.times >= 3 && m.times < NUMBERS.length,
    say: [(m) => `That's ${NUMBERS[m.times]} times now. People will think we're friends.`, "You again. I've already told you everything I know."],
  },
  { id: "again-kid", about: "you", who: KID, when: (m) => m.times >= 3, say: ["Why do you keep asking me? I'm small."] },

  {
    id: "storm-coming",
    about: "sky",
    when: (m) => (m.wx.closingIn ?? 0) >= 2,
    say: [(m) => `Blizzard coming. The upper lifts close in ${m.wx.closingIn} minutes. I closed at breakfast.`],
  },
  {
    id: "storm",
    about: "sky",
    when: storm,
    say: [
      "Come closer. I can't tell if you're a person or a road sign.",
      "I had a map. The wind is reading it now.",
      "The snow is coming sideways. I've only dressed for down.",
    ],
  },
  { id: "storm-kid", about: "sky", who: KID, when: storm, say: ["If I jump now I'll land in the next village!"] },
  {
    id: "powder",
    about: "sky",
    who: [...SKI_FOLK, ...VILLAGERS],
    when: (m) => m.wx.kind === "powder" && m.wx.k > 0.5,
    say: ["I've just brushed a whole car clean. It wasn't mine."],
  },
  {
    id: "powder-morning",
    about: "sky",
    who: [...SKI_FOLK, ...VILLAGERS],
    when: (m) => m.wx.kind === "powder" && m.wx.k > 0.5 && m.hour >= 7 && m.hour < 15,
    say: ["Fresh snow. Half the village has called in sick."],
  },
  {
    id: "cold-snap",
    about: "sky",
    when: (m) => m.wx.kind === "cold" && m.wx.k > 0.5,
    say: ["Don't lick anything today.", "I went out to start the car. The car and I agreed to stay home."],
  },
  { id: "squeak", about: "sky", when: (m) => m.wx.squeak, say: ["Hear the snow squeak? Nobody sneaks home in this."] },
  {
    id: "bluebird",
    about: "sky",
    when: (m) => m.wx.kind === "bluebird" && m.wx.k > 0.5,
    say: ["Not one cloud. I don't trust it.", "Clear sky. Now everybody can see how I ski."],
  },
  { id: "slush", about: "sky", who: SKI_FOLK, when: (m) => m.wx.slush > 0.4, say: ["The piste is porridge. Bring a spoon."] },
  {
    id: "ice",
    about: "sky",
    who: SKI_FOLK,
    when: (m) => m.wx.ice > 0.4 && m.hour >= 7,
    say: ["The piste is a mirror this morning. I saw my own face the whole way down."],
  },
  { id: "thaw", about: "sky", when: (m) => m.wx.hereC >= 1, say: ["Above zero. Somewhere a snowman is writing his will."] },

  {
    id: "fireworks-last-night",
    about: "season",
    when: (m) => newYear(m) && m.hour >= 6 && m.hour < 12 && m.s.time >= DAY_MIN,
    say: ["They were still firing at one. My dog wants to move to Sweden.", "Did you sleep? I counted rockets, not sheep. I lost count at ninety."],
  },
  { id: "show-tonight", about: "season", when: beforeTheShow, say: ["Midnight on the square? I'll be the one looking the wrong way."] },
  { id: "show-tonight-kid", about: "season", who: KID, when: beforeTheShow, say: ["I'm staying up till midnight. I slept all day for it."] },
  {
    id: "show-on",
    about: "season",
    when: (m) => newYear(m) && (m.hour >= 23.9 || m.hour < SHOW_ENDS_H - 0.1) && !storm(m),
    say: ["Look up, not at me."],
  },
  {
    id: "show-over",
    about: "season",
    when: (m) => newYear(m) && m.hour >= SHOW_ENDS_H && m.hour < 3 && !realMidnight(m),
    say: ["That's the fireworks done. Now come three hours of people explaining them."],
  },
  {
    id: "year-ends",
    about: "season",
    when: (m) => newYear(m) && m.wx.season.month === 12,
    say: ["What are you promising for next year? I'm promising less.", "The year's nearly out. I've stopped starting things."],
  },
  {
    id: "new-year-day",
    about: "season",
    when: firstOfJanuary,
    say: ["Happy New Year. I've broken one promise already, so that's the pressure off."],
  },
  { id: "new-year-day-kid", about: "season", who: KID, when: firstOfJanuary, say: ["I stayed up till midnight! I don't remember it, but I did."] },
  {
    id: "new-year-morning",
    about: "season",
    when: slowMorning,
    say: ["Not so loud. It's the first of January in my head too.", "First morning of the year and I'm upright. Write that down."],
  },
  {
    id: "new-year-pistes",
    about: "season",
    who: SKI_FOLK,
    when: slowMorning,
    say: ["First run of the year. I'm calling it a personal best, whatever happens."],
  },
  {
    id: "new-year-week",
    about: "season",
    when: (m) => newYear(m) && m.wx.season.month === 1 && m.wx.season.day > 1,
    say: [(m) => `Day ${m.wx.season.day} of the new year. Still the old me.`],
  },
  {
    id: "small-hours",
    about: "hour",
    when: (m) => m.hour >= 3 && m.hour < 5.5,
    say: ["Are you up early, or is this still yesterday?"],
  },
  {
    id: "past-midnight",
    about: "hour",
    who: PARTY,
    when: (m) => m.hour >= 0.25 && m.hour < 3,
    say: ["I said one drink. That was yesterday, so it doesn't count."],
  },
  {
    id: "early",
    about: "hour",
    when: (m) => m.hour >= 5.5 && m.hour < 8,
    say: ["You're up before the coffee."],
  },
  {
    id: "polar-noon",
    about: "hour",
    when: (m) => noSun(m) && m.hour >= 11.5 && m.hour < 13 && m.wx.kind !== "bluebird",
    say: ["It's noon. This is as bright as it gets.", "Take your photo now. The daylight has a meeting at one."],
  },
  {
    id: "sun-comes-back",
    about: "hour",
    who: VILLAGERS,
    when: (m) => noSun(m) && m.wx.season.month === 12,
    say: ["The sun? It comes back in January. Probably."],
  },
  {
    id: "always-dark",
    about: "hour",
    who: ["tourist"],
    when: (m) => noSun(m) && m.hour >= 14.5 && m.hour < 19,
    say: ["Is it always dark? Like, ALWAYS?"],
  },
  {
    id: "early-dark",
    about: "hour",
    when: (m) => sinceSunset(m) > 0.5 && sinceSunset(m) < 2.5 && m.hour < 16,
    say: [(m) => `The sun went down at ${clock(sunSets(m.wx.season.sun))}. I hadn't had lunch.`],
  },
  {
    id: "light-evening",
    about: "hour",
    when: (m) => m.hour >= 21 && sinceSunset(m) < 0.25 && !noSun(m),
    say: ["Past nine in the evening and still light. My curtains have given up."],
  },
  { id: "late-kid", about: "hour", who: KID, when: (m) => m.hour >= 21, say: ["Are you allowed to be out this late? I'm not."] },
  {
    id: "late",
    about: "hour",
    who: [...VILLAGERS, "tourist"],
    when: (m) => m.hour >= 22.5 && !lightNight(m.wx.season.sun),
    say: ["I came out for five minutes of fresh air. That was at eight."],
  },
];

const REST_S = 300;
/** Tried in this order: how often a villager who has something of the kind to say does say it. */
const TURNS: readonly { about: readonly Remark["about"][]; chance: number }[] = [
  { about: ["did"], chance: 0.85 },
  { about: ["you"], chance: 0.7 },
  { about: ["sky", "hour", "season"], chance: 0.5 },
];

const mayBeSaid = (r: Remark, m: Moment): boolean => (r.who ? r.who.includes(m.role) : m.role !== "kid") && r.when(m);

/** Everything this villager could truly say about the moment. */
export function remarksFor(m: Moment): readonly Remark[] {
  if (!isPerson(m.role) || m.role === "police" || m.role === "lost") return [];
  return REMARKS.filter((r) => mayBeSaid(r, m));
}

/** Chooses something true to say about the moment, or nothing. A line rests for a while once it has been said. */
export class Noticing {
  private readonly saidAt = new Map<Say, number>();

  pick(m: Moment, rng: () => number): string | null {
    const open = remarksFor(m);
    for (const { about, chance } of TURNS) {
      const lines = this.restedOf(
        open.filter((r) => about.includes(r.about)),
        m,
      );
      if (!lines.length || rng() >= chance) continue;
      return this.say(pickR(lines, rng()), m);
    }
    return null;
  }

  /** What this villager calls out unasked about the fall or the ride, or nothing. */
  callOut(m: Moment, about: CalledOutAbout, rng: () => number): string | null {
    const lines = this.restedOf(
      remarksFor(m).filter((r) => r.calledOut === about),
      m,
    );
    return lines.length ? this.say(pickR(lines, rng()), m) : null;
  }

  private restedOf(open: readonly Remark[], m: Moment): Say[] {
    return open.flatMap((r) => r.say.filter((l) => this.rested(l, m.just.t)));
  }

  private say(line: Say, m: Moment): string {
    this.saidAt.set(line, m.just.t);
    return typeof line === "string" ? line : line(m);
  }

  private rested(line: Say, now: number): boolean {
    return now - (this.saidAt.get(line) ?? Number.NEGATIVE_INFINITY) > REST_S;
  }
}
