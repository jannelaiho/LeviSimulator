import { buildArt } from "./helpers/art.mjs";
import { installBrowserStubs } from "./helpers/browser.mjs";

installBrowserStubs();
const out = await buildArt({
  contents: `
export { REMARKS, remarksFor, Noticing } from "./src/social/remarks.ts";
export { JustNow } from "./src/social/justNow.ts";
export { CalledOut, HEARD_M, nextNearest } from "./src/social/calledOut.ts";
export { WEAPON_IDS, isGun } from "./src/combat/weapons.ts";
export { wx } from "./src/weather/state.ts";
export { seasonAt } from "./src/season/calendar.ts";`,
});
const M = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const DEC = M.seasonAt(Date.UTC(2026, 11, 12, 10));
const JAN = M.seasonAt(Date.UTC(2027, 0, 20, 10));
const MARCH = M.seasonAt(Date.UTC(2027, 2, 10, 10));
const MAY = M.seasonAt(Date.UTC(2027, 4, 22, 10));
const YEAR_END = M.seasonAt(Date.UTC(2026, 11, 29, 10));
const EVE_NIGHT = M.seasonAt(Date.UTC(2026, 11, 31, 19));
const FIRST = M.seasonAt(Date.UTC(2027, 0, 1, 10));
const REAL_MIDNIGHT = M.seasonAt(Date.UTC(2026, 11, 31, 22, 5));
const THIRD = M.seasonAt(Date.UTC(2027, 0, 3, 10));
const SEVENTH = M.seasonAt(Date.UTC(2027, 0, 7, 10));

const VENUES = ["sauna", "bar", "club", "restaurant", "shop", "rental"].map((kind) => ({ id: kind, kind, name: `The ${kind}`, door: [0, 0] }));
const ROLES =
  "local tourist drunk instructor skier boarder kid liftop partier patrol bouncer bartender police hunter herder guide snowshoer photographer camper lost reindeer dog".split(
    " ",
  );
const NOW = 1000;

/** An ordinary morning in March: nothing has happened and the weather is plain. */
const moment = ({ at, ...o } = {}) => {
  const just = new M.JustNow();
  just.t = NOW;
  just.car = 7;
  just.lift = "chair";
  just.rode = 900;
  const m = {
    role: "local",
    x: 5,
    z: 0,
    hour: 10,
    times: 1,
    companion: false,
    tin: { x: 20, z: 0, cast: false },
    liftType: (id) => ({ chair: "chair_lift", carpet: "magic_carpet" })[id],
    just,
    wx: { ...M.wx, tempC: -6, hereC: -6, season: MARCH },
    venue: (id) => VENUES.find((v) => v.id === id),
    s: {
      time: 5000,
      player: { x: 0, z: 0, mode: "walk", onRoad: false, pisteId: null },
      stats: { energy: 80, warmth: 80, intox: 0, hangover: 0, bladder: 0, hasSkis: false },
      brawl: { bans: {}, heat: 0 },
      drive: { vehicles: [] },
    },
    ...o,
  };
  at?.(m);
  return m;
};
const happened = (what, ago, more) => (m) => {
  Object.assign(m.just[what], { t: NOW - ago, x: 0, z: 0 });
  more?.(m);
};
const cameFrom = (venue, more) =>
  happened("cameOut", 10, (m) => {
    m.just.venue = venue;
    more?.(m);
  });
const car = (v, x = 0) => happened("outOfCar", 10, (m) => m.s.drive.vehicles.push({ id: 7, x, z: 0, kind: "car", damage: 0, stolen: true, ...v }));
const holds =
  (item, sips = 4) =>
  (m) =>
    (m.s.carry = { hand: { item, sips, total: 5 } });
const armed = (id) => (m) => (m.s.crime = { weapon: { id, dur: 1 } });
const stats = (o) => (m) => Object.assign(m.s.stats, o);
const player = (o) => (m) => Object.assign(m.s.player, o);
const weather = (o) => (m) => Object.assign(m.wx, o);
const all =
  (...fs) =>
  (m) => {
    for (const f of fs) f(m);
  };
const hour = (h, more) => (m) => {
  m.hour = h;
  more?.(m);
};
const by = (role, at) => (m) => {
  m.role = role;
  at(m);
};
const beside = (m) => (m.companion = true);
const noJacket = (m) => (m.s.coat = { at: "club" });
const far = (m) => (m.x = 60);
const on = (season, more) => (m) => {
  m.wx.season = season;
  more?.(m);
};
const rockets = (n) => (m) => (m.s.seasonRockets = n);
const tinRead = (m) => (m.tin.cast = true);
const awayFromTheTin = (m) => (m.tin.x = 200);
const firstDay = (m) => (m.s.time = 700);
const blizzard = weather({ kind: "blizzard", k: 1 });
const chase = (m) => (m.s.wanted = { phase: "chase", level: 2 });

/** For each remark: a moment in which it is true, and moments just beside it in which it is not. */
const SCENES = {
  fell: [happened("fell", 10), happened("fell", 60), happened("fell", 10, far), by("kid", happened("fell", 10))],
  "fell-kid": [by("kid", happened("fell", 10)), happened("fell", 10)],
  "fell-on-skis": [
    by(
      "skier",
      happened("fell", 10, (m) => (m.just.fellOnSkis = true)),
    ),
    by("skier", happened("fell", 10)),
    happened("fell", 10, (m) => (m.just.fellOnSkis = true)),
  ],
  "off-lift-on-foot": [
    happened("offLift", 10),
    happened("offLift", 10, stats({ hasSkis: true })),
    happened("offLift", 10, far),
    happened("offLift", 10, (m) => (m.just.lift = "carpet")),
    happened("offLift", 10, (m) => (m.just.rode = 15)),
  ],
  "off-lift": [happened("offLift", 10, stats({ hasSkis: true })), happened("offLift", 10)],
  "off-lift-kid": [
    by("kid", happened("offLift", 10, stats({ hasSkis: true }))),
    by("kid", happened("offLift", 10)),
    by("kid", happened("offLift", 50, stats({ hasSkis: true }))),
    happened("offLift", 10, stats({ hasSkis: true })),
  ],
  "smashed-car": [car({ damage: 60 }), car({ damage: 10 }), car({ damage: 60 }, 80), car({ damage: 60, kind: "snowmobile" })],
  "not-your-car": [car({}), car({ own: true }), car({ leftBy: {} }), car({ kind: "kicksled" }), car({ stolen: false })],
  "police-car": [car({ kind: "police" }), car({})],
  snowcat: [car({ kind: "snowcat" }), car({})],
  kicksled: [car({ kind: "kicksled" }), car({})],
  "through-the-ice": [(m) => (m.s.ice = { wet: 60 }), (m) => (m.s.ice = { wet: 0, plunges: 1 })],
  dipped: [
    all(happened("dipped", 60), happened("cameOut", 40)),
    all(happened("dipped", 60), happened("cameOut", 40), weather({ hereC: 2 })),
    all(happened("dipped", 200), happened("cameOut", 180)),
    all(happened("dipped", 80), happened("cameOut", 10)),
    all(happened("dipped", 60), happened("cameOut", 40), beside),
    all(happened("dipped", 60), happened("cameOut", 40), (m) => (m.just.warmthOnLeaving = 100)),
  ],
  "from-the-sauna": [
    cameFrom("sauna", stats({ warmth: 100 })),
    cameFrom("sauna"),
    cameFrom("sauna", all(stats({ warmth: 100 }), happened("dipped", 30))),
    cameFrom("bar", stats({ warmth: 100 })),
    cameFrom("sauna", all(stats({ warmth: 100 }), weather({ hereC: 3 }))),
  ],
  "thrown-out": [
    cameFrom("bar", (m) => (m.s.brawl.barOut = { bar: 6000 })),
    cameFrom("bar"),
    cameFrom("bar", (m) => (m.s.brawl.barOut = { bar: 4000 })),
    cameFrom("bar", (m) => (m.s.brawl.bans.bar = 6000)),
    cameFrom("bar", (m) => beside(m) && (m.s.brawl.barOut = { bar: 6000 })),
  ],
  "from-the-club": [cameFrom("club"), cameFrom("club", noJacket), cameFrom("club", (m) => (m.s.brawl.barOut = { club: 6000 })), cameFrom("bar")],
  "from-food": [
    cameFrom("restaurant"),
    cameFrom("shop"),
    cameFrom("restaurant", (m) => (m.just.cameOut.x = 30)),
    cameFrom("a cabin"),
    cameFrom("restaurant", beside),
  ],
  "from-the-shop": [cameFrom("shop"), cameFrom("bar")],
  "from-the-rental": [cameFrom("rental", (m) => (m.just.gotSkisThere = true)), cameFrom("rental", stats({ hasSkis: true }))],
  peed: [happened("peed", 10), happened("peed", 10, far), happened("peed", 90)],
  "peed-kid": [by("kid", happened("peed", 10)), happened("peed", 10)],
  "lit-rocket": [happened("litRocket", 10), happened("litRocket", 90), happened("litRocket", 10, far), by("kid", happened("litRocket", 10))],
  "lit-rocket-kid": [by("kid", happened("litRocket", 10)), happened("litRocket", 10)],
  "rockets-by-day": [on(YEAR_END, rockets(3)), on(YEAR_END, rockets(0)), on(YEAR_END, hour(19, rockets(3))), on(EVE_NIGHT, rockets(3)), rockets(3)],
  "tin-read": [on(YEAR_END, tinRead), on(YEAR_END), on(YEAR_END, all(tinRead, awayFromTheTin)), tinRead],
  "tin-unread": [on(YEAR_END), on(YEAR_END, tinRead), on(YEAR_END, awayFromTheTin), () => {}, by("tourist", on(YEAR_END))],
  "needs-toilet": [stats({ bladder: 85 }), stats({ bladder: 60 })],
  chased: [chase, (m) => (m.s.wanted = { phase: "none", level: 0 })],
  gun: [armed("rifle"), armed("pole"), by("hunter", armed("rifle")), by("kid", armed("rifle"))],
  snowball: [armed("snowball"), armed("pole")],
  "snowball-kid": [by("kid", armed("snowball")), armed("snowball")],
  "odd-thing": [armed("chicken"), armed("snowball"), armed("pistol")],
  "no-jacket": [noJacket, all(noJacket, weather({ hereC: 3 })), (m) => (m.s.coat = { at: null })],
  "no-jacket-kid": [by("kid", noJacket), noJacket],
  "skis-on-road": [
    player({ mode: "ski", onRoad: true }),
    player({ mode: "ski" }),
    player({ onRoad: true }),
    all(player({ mode: "ski", onRoad: true }), stats({ board: true, hasSkis: true })),
    all(player({ mode: "ski", onRoad: true }), (m) => (m.s.drive.skis = { kind: "board" })),
    player({ mode: "ski", onRoad: true, butt: true }),
    player({ mode: "ski", onRoad: true, onPath: true }),
    all(player({ mode: "ski", onRoad: true }), stats({ xcSkis: "classic" })),
  ],
  "on-foot-on-piste": [by("skier", player({ pisteId: "p1" })), by("skier", player({ pisteId: "p1", mode: "ski" })), by("skier", () => {})],
  "freezing-beer": [
    all(holds("beer"), weather({ hereC: -15 })),
    holds("beer"),
    all(holds("coffee"), weather({ hereC: -15 })),
    all(holds("beer", 0), weather({ hereC: -15 })),
  ],
  "hot-drink": [all(holds("coffee"), weather({ hereC: -15 })), all(holds("beer"), weather({ hereC: -15 }))],
  "late-coffee": [hour(23, holds("coffee")), holds("coffee"), hour(23, holds("beer")), hour(23, holds("coffee", 0))],
  "last-sip": [holds("beer", 1), holds("beer", 2), holds("beer", 0)],
  "smoke-or-breath": [all((m) => (m.s.carry = { smoke: { drags: 3 } }), weather({ hereC: -15 })), (m) => (m.s.carry = { smoke: { drags: 3 } })],
  drunk: [stats({ intox: 70 }), stats({ intox: 30 }), by("kid", stats({ intox: 70 }))],
  hungover: [stats({ hangover: 60 }), hour(12.5, stats({ hangover: 60 })), stats({ hangover: 60, intox: 40 })],
  "worn-out": [stats({ energy: 5 }), stats({ energy: 40 })],
  freezing: [stats({ warmth: 10 }), stats({ warmth: 50 })],
  "standing-about": [
    (m) => (m.just.stillFor = 120),
    (m) => (m.just.stillFor = 20),
    (m) => beside(m) && (m.just.stillFor = 120),
    all(
      (m) => (m.just.stillFor = 120),
      (m) => (m.times = 2),
    ),
  ],
  again: [(m) => (m.times = 3), (m) => (m.times = 2), (m) => (m.times = 11)],
  "again-kid": [by("kid", (m) => (m.times = 3)), by("kid", (m) => (m.times = 2))],

  "storm-coming": [weather({ closingIn: 12 }), weather({ closingIn: null }), weather({ closingIn: 0 })],
  storm: [weather({ kind: "blizzard", k: 1 }), weather({ kind: "blizzard", k: 0.1 }), weather({ kind: "powder", k: 1 })],
  "storm-kid": [by("kid", weather({ kind: "blizzard", k: 1 })), weather({ kind: "blizzard", k: 1 })],
  powder: [weather({ kind: "powder", k: 1 }), weather({ kind: "powder", k: 0.2 }), weather({ kind: "blizzard", k: 1 })],
  "powder-morning": [weather({ kind: "powder", k: 1 }), hour(20, weather({ kind: "powder", k: 1 }))],
  "cold-snap": [weather({ kind: "cold", k: 1 }), weather({ kind: "cold", k: 0.2 })],
  squeak: [weather({ squeak: true }), () => {}],
  bluebird: [weather({ kind: "bluebird", k: 1 }), weather({ kind: "bluebird", k: 0.2 })],
  slush: [by("skier", hour(14, weather({ slush: 0.8 }))), by("skier", weather({ slush: 0.1 }))],
  ice: [by("skier", weather({ ice: 0.8 })), by("skier", weather({ ice: 0.1 })), by("skier", hour(2, weather({ ice: 0.8 })))],
  thaw: [weather({ hereC: 3 }), weather({ hereC: 0.4 })],

  "fireworks-last-night": [on(YEAR_END), on(YEAR_END, hour(14)), on(YEAR_END, firstDay), () => {}, on(SEVENTH)],
  "show-tonight": [on(YEAR_END, hour(20)), on(YEAR_END, hour(15)), on(YEAR_END, hour(23.7)), on(YEAR_END, hour(20, blizzard)), hour(20)],
  "show-tonight-kid": [by("kid", on(YEAR_END, hour(20))), by("kid", hour(20)), on(YEAR_END, hour(20))],
  "show-on": [on(YEAR_END, hour(0.5)), on(YEAR_END, hour(23.95, blizzard)), on(YEAR_END, hour(1.7)), on(YEAR_END, hour(23)), hour(0.5)],
  "show-over": [on(YEAR_END, hour(2)), on(YEAR_END, hour(1.6)), on(YEAR_END, hour(4)), hour(2), on(REAL_MIDNIGHT, hour(2))],
  "year-ends": [on(YEAR_END), on(FIRST), on(DEC)],
  "new-year-day": [on(FIRST, hour(16)), on(YEAR_END), on(THIRD), on(JAN)],
  "new-year-day-kid": [by("kid", on(FIRST)), by("kid", on(THIRD)), on(FIRST)],
  "new-year-morning": [on(FIRST), on(FIRST, hour(16)), on(THIRD), on(YEAR_END), on(REAL_MIDNIGHT)],
  "new-year-pistes": [by("skier", on(FIRST)), by("skier", on(FIRST, hour(16))), on(FIRST), by("skier", on(THIRD))],
  "new-year-week": [on(THIRD), on(FIRST), on(YEAR_END), on(SEVENTH), on(JAN)],
  "small-hours": [hour(4), hour(7), hour(1)],
  "past-midnight": [by("drunk", hour(1)), by("drunk", hour(23)), by("drunk", hour(4))],
  early: [hour(6), hour(9), hour(4)],
  "polar-noon": [hour(12, weather({ season: DEC })), hour(12), hour(15, weather({ season: DEC })), hour(12, weather({ season: DEC, kind: "bluebird", k: 1 }))],
  "sun-comes-back": [weather({ season: DEC }), weather({ season: JAN }), () => {}],
  "always-dark": [by("tourist", hour(17, weather({ season: DEC }))), by("tourist", hour(17)), by("tourist", hour(12, weather({ season: DEC })))],
  "early-dark": [hour(15.2, weather({ season: JAN })), hour(12, weather({ season: JAN })), hour(15.2), hour(15.2, weather({ season: DEC }))],
  "light-evening": [hour(21.5, weather({ season: MAY })), hour(21.5), hour(21.5, weather({ season: DEC })), hour(15, weather({ season: MAY }))],
  "late-kid": [by("kid", hour(22)), by("kid", hour(15)), hour(22)],
  late: [hour(23), hour(20), hour(23, weather({ season: MAY }))],
};

const ids = M.REMARKS.map((r) => r.id);
ok(new Set(ids).size === ids.length, "every remark has a name of its own");
const untested = ids.filter((id) => !SCENES[id]);
ok(!untested.length, `every remark has its moments below${untested.length ? `, but not ${untested}` : ""}`);

const idsAt = (at) => M.remarksFor(moment({ at })).map((r) => r.id);
for (const [id, [when, ...not]] of Object.entries(SCENES)) {
  const said = idsAt(when).includes(id);
  const wrong = not.findIndex((at) => idsAt(at).includes(id));
  ok(
    said && wrong < 0,
    `"${id}" is said when it is true, and only then${said ? "" : " (never said)"}${wrong < 0 ? "" : ` (said in wrong moment ${wrong + 1})`}`,
  );
}

const plain = ROLES.flatMap((role) => M.remarksFor(moment({ role })).map((r) => `${role}: ${r.id}`));
ok(!plain.length, `nobody finds anything to remark on in an ordinary moment${plain.length ? ` (${plain})` : ""}`);
const busy = all(happened("fell", 5), stats({ intox: 90, energy: 1 }), weather({ kind: "blizzard", k: 1 }));
ok(
  ["police", "lost", "reindeer", "dog"].every((role) => !M.remarksFor(moment({ role, at: (m) => busy(Object.assign(m, { role })) })).length),
  "the police, the lost and the animals keep their own lines",
);

const text = (l, m) => (typeof l === "string" ? l : l(m));
const lines = M.REMARKS.flatMap((r) => r.say.map((l) => ({ id: r.id, line: text(l, moment({ at: SCENES[r.id][0] })) })));
const odd = lines.filter(({ line }) => line.length > 110 || !/[.?!]$/.test(line) || /undefined|null|NaN/.test(line));
ok(!odd.length, `all ${lines.length} lines are short and whole${odd.length ? `: ${JSON.stringify(odd)}` : ""}`);
const carried = M.WEAPON_IDS.filter((id) => !M.isGun(id) && id !== "snowball").flatMap((id) => {
  const m = moment({ at: armed(id) });
  return M.remarksFor(m).flatMap((r) => r.say.map((l) => text(l, m)));
});
ok(
  carried.every((l) => / an? [a-z]/.test(l) && !/undefined/.test(l)),
  "whatever is carried is called by its name",
);
ok(
  M.REMARKS.filter((r) => r.who?.includes("kid")).every((r) => r.who.length === 1),
  "children share no line with the grown-ups",
);

const noticing = new M.Noticing();
const fallen = moment({ at: happened("fell", 5) });
const first = [0, 0, 0].map(() => noticing.pick(fallen, () => 0));
ok(
  new Set(first).size === 3 && !first.includes(null) && noticing.pick(fallen, () => 0) === null,
  "a line rests once it is said, and then there is nothing to add",
);
fallen.just.t += 301;
fallen.just.fell.t = fallen.just.t;
ok(first.includes(noticing.pick(fallen, () => 0)), "and comes back after five minutes");
ok(new M.Noticing().pick(fallen, () => 0.99) === null, "not every remark is made");
const both = moment({ at: all(happened("fell", 5), stats({ energy: 1 }), weather({ kind: "blizzard", k: 1 })) });
ok(M.REMARKS.find((r) => r.id === "fell").say.includes(new M.Noticing().pick(both, () => 0)), "what just happened goes before the weather");

const passerBy = new M.Noticing();
const calls = [0, 0, 0, 0].map(() => passerBy.callOut(fallen, "fell", () => 0));
ok(
  new Set(calls.slice(0, 3)).size === 3 && !calls.slice(0, 3).includes(null) && calls[3] === null,
  "a passer-by always has a word for a fall, until the lines rest",
);
ok(
  new M.Noticing().callOut(both, "fell", () => 0.99) !== null && passerBy.pick(fallen, () => 0) === null,
  "and a line called out is not said again when asked",
);
const hungry = moment({ at: all(stats({ energy: 1 }), weather({ kind: "blizzard", k: 1 })) });
ok(
  new M.Noticing().pick(hungry, () => 0) !== null &&
    new M.Noticing().callOut(hungry, "fell", () => 0) === null &&
    new M.Noticing().callOut(hungry, "offLift", () => 0) === null,
  "nobody calls out about the weather or how the player looks",
);
const offWithSkis = (role) => moment({ at: by(role, happened("offLift", 5, stats({ hasSkis: true }))) });
ok(
  M.REMARKS.find((r) => r.id === "off-lift-kid").say.includes(new M.Noticing().callOut(offWithSkis("kid"), "offLift", () => 0)) &&
    M.REMARKS.find((r) => r.id === "off-lift").say.includes(new M.Noticing().callOut(offWithSkis("skier"), "offLift", () => 0)),
  "a child and a skier at the top each have a line for a rider who got off on skis",
);
ok(new M.Noticing().callOut(moment({ at: by("police", happened("fell", 5)) }), "fell", () => 0) === null, "the police call out nothing");
const fellAtTheTop = (role) => moment({ at: by(role, all(happened("offLift", 20, stats({ hasSkis: true })), happened("fell", 5))) });
const aboutTheFall = M.REMARKS.filter((r) => r.calledOut === "fell").flatMap((r) => r.say);
ok(
  ["tourist", "skier", "kid"].every((role) => {
    const n = new M.Noticing();
    const lines = [0, 0, 0, 0, 0, 0, 0, 0].map(() => n.callOut(fellAtTheTop(role), "fell", () => 0)).filter(Boolean);
    return lines.length > 1 && lines.every((l) => aboutTheFall.includes(l));
  }),
  "nobody praises the way off the lift to a rider who then fell",
);
ok(
  M.REMARKS.filter((r) => /^(fell|off-lift)/.test(r.id)).every((r) => r.calledOut === (r.id.startsWith("fell") ? "fell" : "offLift")),
  "each line about a fall or a ride is called out about that and nothing else",
);

const heard = new M.JustNow();
const calledOut = new M.CalledOut();
const at = (t) => {
  heard.t = t;
  return calledOut.open(heard, () => 0);
};
ok(at(100) === null, "with nothing fallen and nobody off a lift there is nothing to call out about");
heard.fell.t = 100;
ok(at(100.5) === null && at(101.2) === heard.fell, "a fall is called out about once the player has landed");
ok(at(101.4) === null && at(101.8) === heard.fell, "and tried again twice a second while nobody has");
heard.offLift.t = 103;
ok(at(104.5) === heard.offLift, "the later of a fall and a ride counts");
calledOut.close(heard.offLift);
ok(at(106) === null, "nobody adds to what was called out");
heard.fell.t = 110;
ok(at(136) === null, "half a minute later it is too late");
heard.fell.t = 160;
ok(at(162) === heard.fell, "the next fall is news again");

const quiet = new M.CalledOut();
heard.offLift.t = 200;
heard.t = 202;
ok(quiet.open(heard, () => 0.5) === null && (heard.t = 203) && quiet.open(heard, () => 0) === null, "most rides end without a word, and that is decided once");
heard.fell.t = 210;
heard.t = 212;
ok(quiet.open(heard, () => 0.99) === heard.fell, "a fall always gets one");

const body = (role, x, more) => ({ x, y: 0, z: 0, yaw: 0, r: 0.3, h: 1.8, role, ...more });
const skier = body("skier", 12);
const crowd = [
  body("reindeer", 2),
  body("skier", 4, { fight: {} }),
  body("local", 5, { noTalk: true }),
  body(null, 6),
  skier,
  body("kid", 15),
  body("skier", M.HEARD_M + 1),
];
ok(M.nextNearest(crowd, 0, 0, 0) === skier, "the nearest person free to speak calls out, not an animal, a fighter or a stand's host");
ok(M.nextNearest(crowd, 0, 0, 12)?.role === "kid" && M.nextNearest(crowd, 0, 0, 15) === null, "then the next one, and nobody out of earshot");

const p = { x: 0, z: 0, mode: "lift", speed: 0, venueId: null };
const s = { player: p, stats: {}, interior: null, dips: 4, ice: { climbSeq: 2 }, drive: { current: -1 } };
const just = new M.JustNow();
const never = (what) => just[what].t === Number.NEGATIVE_INFINITY;
const step = (o = {}, more = {}) => {
  Object.assign(p, o);
  Object.assign(s, more);
  just.update(1, s);
};
step();
ok(["fell", "offLift", "outOfCar", "cameOut", "dipped", "peed", "litRocket"].every(never), "a loaded game brings no news");
step({ mode: "walk", x: 500 });
ok(never("offLift"), "a jump away from a lift is not a ride to its end");
step({ mode: "lift", liftId: "chair" });
step({ mode: "ski", x: 501, liftId: null });
ok(just.offLift.t === just.t && just.offLift.x === 501 && just.lift === "chair" && just.rode === 1, "getting off a lift is noticed");
step({ mode: "crashed", fallWearingSkis: true });
step({ mode: "crashed" });
ok(just.fell.t === just.t - 1 && just.fellOnSkis, "a fall counts once, with what was on the feet");
step({ mode: "ski" });
step({ mode: "crashed" }, { stats: { hasSkis: true, board: true } });
ok(just.fell.t === just.t && !just.fellOnSkis, "a fall on a snowboard is not one on skis");
step({ mode: "walk" });
step({ mode: "crashed", fallWearingSkis: undefined }, { ice: { climbSeq: 3 } });
ok(just.fell.t < just.t, "climbing out of the ice is no fall");
step({ mode: "walk" }, { stats: {} });
step({ mode: "drive" }, { drive: { current: 3 } });
step({ mode: "walk" }, { drive: { current: -1 } });
ok(just.outOfCar.t === just.t && just.car === 3, "getting out of a car remembers which");
step({ mode: "drive" });
step({ mode: "walk" });
ok(just.outOfCar.t === just.t - 2, "getting out of somebody else's car does not");
step({ mode: "inside" }, { interior: { id: "v1" }, dips: 5, stats: { warmth: 100 } });
step({ mode: "walk" }, { interior: null });
ok(just.warmthOnLeaving === 100, "how warm the player was on leaving is kept");
ok(!just.gotSkisThere, "a room without skis gives none");
ok(just.cameOut.t === just.t && just.venue === "v1" && just.dipped.t === just.t - 1, "leaving a room and a dip are noticed");
step({ pee: { t: 0 } });
step({ pee: null });
ok(just.peed.t === just.t, "so is a pause by a tree");
step({ mode: "inside" }, { interior: { id: "hire" } });
step({}, { stats: { hasSkis: true } });
step({ mode: "walk" }, { interior: null });
const got = just.gotSkisThere;
step({ mode: "inside" }, { interior: { id: "hire" } });
step({ mode: "walk" }, { interior: null });
ok(got && !just.gotSkisThere, "skis count as new only on the way out of the visit that gave them");
step({}, { seasonRockets: 3 });
ok(never("litRocket"), "buying rockets lights none");
step({}, { seasonRockets: 2 });
ok(just.litRocket.t === just.t, "a rocket gone from the pocket was lit");
const withRockets = new M.JustNow();
withRockets.update(1, { ...s, seasonRockets: 2 });
ok(withRockets.litRocket.t === Number.NEGATIVE_INFINITY, "a game loaded with rockets has lit none");
step();
const loaded = new M.JustNow();
const indoors = { ...s, player: { ...p, mode: "inside" }, interior: { id: "hire" }, stats: { hasSkis: true } };
loaded.update(1, indoors);
loaded.update(1, { ...indoors, player: { ...p, mode: "walk" }, interior: null });
ok(loaded.venue === "hire" && !loaded.gotSkisThere, "a game loaded indoors does not make old skis new");
const stood = just.stillFor;
step();
step({ speed: 2 });
ok(stood > 0 && just.stillFor === 0, "standing still ends with the first step");

console.log(bad ? `${bad} FAILED` : "all passed");
process.exit(bad ? 1 : 0);
