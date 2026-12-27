import { cleanMsg, hash32, makeReport, parseErrors, loadLoop, topFile, placesIn, isOwnFile, countLoad } from "../src/telemetry/errors.ts";
import { addErr, bumpRelease, mergeErrDays } from "../worker/statsAgg.ts";
import { cohortOf, visitEvent, cleanData, parseEvents, parseUid, newSteps } from "../src/telemetry/engage.ts";
import { helloOptOut } from "../worker/statsAgg.ts";
import { hllSlot, hllAdd, hllEmpty, hllMerge, hllCount } from "../worker/statsAgg.ts";
import { lenBucket, emptyAgg, mergeAgg, applyReport, onlineTotal, hourKey, hourStart, dayKey, MAP_CAP, ROOM_STALE_MS, LEN_LABELS } from "../worker/statsAgg.ts";

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};
const MIN = 60_000;

ok(lenBucket(0) === 0 && lenBucket(59_999) === 0, "<1 min -> bucket 0");
ok(lenBucket(MIN) === 1 && lenBucket(4.9 * MIN) === 1, "1–5 min -> bucket 1");
ok(lenBucket(15 * MIN) === 3, "15 min -> bucket 3 (15–30)");
ok(lenBucket(119 * MIN) === 5 && lenBucket(120 * MIN) === 6 && lenBucket(1e9) === 6, "1–2 h -> 5, 2 h+ -> 6");
ok(lenBucket(-5) === 0, "negative clamps to 0");
ok(emptyAgg().len.length === LEN_LABELS.length, "one count per label");

const a = emptyAgg();
mergeAgg(a, { n: 3, rc: 1, pk: 4, sec: 100, len: [1, 2], dev: { phone: 2 }, f: { chat: 5 } });
mergeAgg(a, { n: 2, pk: 2, sec: 50, len: [0, 1, 1], dev: { phone: 1, desktop: 1 }, f: { chat: 1, "bad key!": 9, neg: -3, nan: NaN } });
ok(a.n === 5 && a.rc === 1 && a.sec === 150, "counts sum");
ok(a.pk === 4, "peak is a max, not a sum");
ok(a.len[0] === 1 && a.len[1] === 3 && a.len[2] === 1, "length buckets sum");
ok(a.dev.phone === 3 && a.dev.desktop === 1, "maps sum");
ok(a.f.chat === 6 && !("bad key!" in a.f) && !("neg" in a.f) && !("nan" in a.f), "bad keys / values dropped");
mergeAgg(a, null);
mergeAgg(a, "x");
ok(a.n === 5, "null / non-object merge is a no-op");

const c = emptyAgg();
const many = {};
for (let i = 0; i < MAP_CAP.ver + 5; i++) many["b" + i] = 1;
mergeAgg(c, { ver: many });
ok(Object.keys(c.ver).length <= MAP_CAP.ver + 1 && c.ver.other === 5, `ver map capped at ${MAP_CAP.ver} (+other=${c.ver.other})`);

const t0 = Date.UTC(2026, 11, 6, 21, 30);
ok(hourKey(t0) === "2026120621", "hourKey");
ok(hourStart("2026120621") === Date.UTC(2026, 11, 6, 21), "hourStart");
ok(dayKey(t0) === "2026-12-06" && dayKey(t0 + 60 * MIN) === "2026-12-07", "dayKey uses Helsinki (22:30 UTC is the next day)");

const cur = { hk: "", h: emptyAgg(), rooms: {} };
let done = applyReport(cur, { room: "sirkka-1", on: 3, pk: 3, a: { n: 3 } }, t0);
ok(done === null && cur.hk === "2026120621" && cur.h.n === 3 && cur.h.pk === 3 && cur.h.rep === 1, "first report starts the hour");
applyReport(cur, { room: "party", on: 2, pk: 2, a: { n: 2, rep: 999 } }, t0 + MIN);
ok(cur.h.pk === 5 && cur.h.rep === 2, "peak = sum over rooms; rep cannot be forged by a room");
applyReport(cur, { room: "sirkka-1", on: 1, pk: 4, a: {} }, t0 + 2 * MIN);
ok(cur.h.pk === 6, "a room's peak since its last report counts (4 + 2)");
ok(onlineTotal({ ...cur.rooms }, t0 + 2 * MIN) === 3, "online now = 1 + 2");
applyReport(cur, { room: "party", on: 0, pk: 2, a: {} }, t0 + 3 * MIN);
ok(!("party" in cur.rooms), "empty room drops out");
done = applyReport(cur, { room: "sirkka-1", on: 1, pk: 1, a: { n: 1 } }, t0 + 40 * MIN);
ok(done && done.hk === "2026120621" && done.h.n === 5 && done.h.pk === 6, "roll-over returns the finished hour");
ok(cur.hk === "2026120622" && cur.h.n === 1 && cur.h.pk === 1, "new hour starts fresh");

const rooms = { a: [2, 0], b: [3, ROOM_STALE_MS + 10] };
ok(onlineTotal(rooms, ROOM_STALE_MS + 20) === 3 && !("a" in rooms), "rooms silent for 15 min no longer count");

ok(cohortOf(null, "2026-12-11") === "new", "no stored day -> new");
ok(cohortOf("2026-12-11", "2026-12-11") === "d0" && cohortOf("2026-12-12", "2026-12-11") === "d0", "same day (or clock went back) -> d0");
ok(cohortOf("2026-12-10", "2026-12-11") === "d1" && cohortOf("2026-12-31", "2027-01-01") === "d1", "next day, also over a year end -> d1");
ok(cohortOf("2026-12-01", "2026-12-04") === "d2" && cohortOf("2026-12-01", "2026-12-08") === "d7", "2-6 days -> d2, 7+ -> d7");
ok(
  cleanData("junk", "2026-12-11").first === "2026-12-11" && cleanData({ first: "2026-02-31x", steps: ["ski", "bad", "ski"] }, "2026-12-11").steps.length === 1,
  "stored data is cleaned",
);
ok(parseEvents({ e: ["v:new", "s:ski", "s:ski", "x:evil", 5, "v:d1", "s:lift", "s:drink"] }).length === 4, "only known names, deduped, at most 4");
ok(parseEvents(null).length === 0 && parseEvents({ e: "v:new" }).length === 0, "bad bodies give nothing");
const U1 = "0123456789abcdef0123456789abcdef";
ok(parseUid({ e: ["v:new"], u: U1 }) === U1, "a visit with a good id gives the id");
ok(
  parseUid({ e: ["s:ski"], u: U1 }) === null && parseUid({ e: ["v:new"], u: "XYZ" }) === null && parseUid({ e: ["v:new"] }) === null,
  "no visit, bad id or no id gives nothing",
);
ok(cleanData({ uid: U1 }, "2026-12-11").uid === U1 && cleanData({ uid: "nope" }, "2026-12-11").uid === "", "stored id is cleaned");
const rnd = async (i) => new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode("p" + i)));
for (const n of [10, 1000, 20000]) {
  const regs = hllEmpty();
  const slots = [];
  for (let i = 0; i < n; i++) slots.push(hllSlot(await rnd(i)));
  for (let i = 0; i < slots.length; i += 256) hllAdd(regs, slots.slice(i, i + 256));
  hllAdd(regs, slots.slice(0, 256));
  const c = hllCount(regs);
  ok(Math.abs(c - n) <= Math.max(1, n * 0.1), `sketch of ${n} players counts ${c}`);
}
const ra = hllEmpty();
const rb = hllEmpty();
hllAdd(ra, [hllSlot(await rnd(1)), hllSlot(await rnd(2))]);
hllAdd(rb, [hllSlot(await rnd(2)), hllSlot(await rnd(3))]);
ok(hllCount(hllMerge(ra, rb)) === 3, "merging day sketches counts a repeat player once");
ok(!hllAdd(hllEmpty(), [-1, 1.5, "x", 1e9, 5 * 64 + 0, 5 * 64 + 40]) && hllCount(hllEmpty()) === 0, "bad slots are ignored");
const vd = { first: "2026-12-10", last: "", steps: [] };
ok(visitEvent(vd, false, "2026-12-11") === "v:new" && vd.last === "2026-12-11", "first ever visit counts as new");
ok(visitEvent(vd, true, "2026-12-11") === null, "a reload the same day counts nothing");
ok(visitEvent(vd, true, "2026-12-12") === "v:d2", "a visit on a later day counts once");
const be = emptyAgg();
for (const k of ["a", "b", "c"]) mergeAgg(be, { f: { [k]: 1 } });
const cap = {};
for (let i = 0; i < MAP_CAP.f; i++) cap["x" + i] = 1;
mergeAgg(be, { f: { ...cap, "s:ski": 4 } });
ok(be.f["s:ski"] === 4, "fixed event names are never folded into other");
mergeAgg(be, { f: { "villager:fault": 2, "villager:answer": 1, late: 1 } });
ok(be.f["villager:fault"] === 2 && be.f["villager:answer"] === 1 && !("late" in be.f), "nor is what the server counts about the talking villager");
const ed = { first: "2026-12-11", last: "", steps: [] };
const pr = { skied: 10, lift: true, inside: false, drinks: 0, drive: false, crashed: false, played: 301 };
ok(newSteps(ed, pr).join() === "lift,min5", "new steps reported");
ok(newSteps(ed, pr).length === 0, "a step is reported once");

ok(
  cleanMsg("fail https://levi.example/play?room=secret&x=1 at 1234567 id deadbeefcafe") === "fail <url> at <n> id <id>",
  "urls, numbers and long ids are removed from messages",
);
ok(cleanMsg("x".repeat(500)).length === 160 && cleanMsg(undefined) === "" && cleanMsg("a\nb") === "a b", "messages are capped and cleaned");
ok(cleanMsg(`Unexpected token 'a' in JSON "my secret nick" `) === "Unexpected token <q> in JSON <q>", "quoted text (it may be player input) is removed");
ok(
  !/Matti|salainen/.test(cleanMsg(`Unexpected token 'M', ..."{"nick":"Matti","room":"salainen"}"... is not valid JSON`)) &&
    !/Matti/.test(cleanMsg(`Unexpected end of "nick":"Matti`)) &&
    !/Matti/.test(cleanMsg("couldn't read 'Matti's hut' again")),
  "text with quotes inside quotes, cut short or with an apostrophe before it is removed too",
);
ok(cleanMsg("couldn't start, can't go on") === "couldn't start, can't go on", "an apostrophe in a word is no quote");
ok(
  cleanMsg("Failed to fetch dynamically imported module: https://levi.example/assets/build-DIglXY_9.js") ===
    "Failed to fetch dynamically imported module: build.js",
  "a missing file of the game is named, without the address",
);
const hA = hash32("abc");
ok(hA === hash32("ab" + "c") && hash32("a") !== hash32("b") && /^[0-9a-f]{8}$/.test(hash32("")), "hash is stable, 8 hex");
ok(
  topFile("Error\n at f (https://x/assets/main-abc12345.js?v=1:10:20)") === "main.js" &&
    topFile(5) === "" &&
    topFile("at x (https://a/assets/selfie-CGFjQs-8.js:1:2)") === "selfie.js",
  "top stack frame is the file name without chunk hash, line or column",
);
const chrome = "TypeError: x\n at f (https://x/assets/app-Ab12Cd34.js:3:1200)\n at https://x/assets/sim-Ef56Gh78.js:1:98";
const safari = "f@https://x/assets/app-Ab12Cd34.js:3:1200\nglobal code@https://x/assets/sim-Ef56Gh78.js:1:98";
ok(
  placesIn(chrome) === "app-Ab12Cd34.js:3:1200<sim-Ef56Gh78.js:1:98" && placesIn(safari) === placesIn(chrome),
  "the places in the code come from any browser's stack",
);
ok(
  placesIn("at f (chrome-extension://abc/x.js:1:2)\n at g (https://x/play?room=secret:1:2)") === "" && placesIn(undefined) === "",
  "only the game's own files are places",
);
ok(
  parseErrors({ x: [makeReport("error", "x", chrome, "v1.2.3", "phone")] })[0].p === placesIn(chrome) &&
    parseErrors({ x: [{ ...makeReport("error", "x", chrome, "v1.2.3", "phone"), p: "<b>Matti</b>" }] })[0].p === undefined,
  "the server keeps a place and drops anything else in its field",
);
const early = parseErrors({ x: [{ k: "start", m: "did not load: sim.js", b: "v1.2.3" }] });
ok(
  early.length === 1 && early[0].h === parseErrors({ x: [{ k: "start", m: "did not load: sim.js", b: "v1.2.4" }] })[0].h && early[0].d === "unknown",
  "a game that never started is reported without a hash, and gets the same one in every release",
);
ok(parseErrors({ x: [{ k: "error", m: "x", b: "v1.2.3" }] }).length === 0, "any other report needs its hash");
ok(
  makeReport("error", "x", "at https://a/assets/index-AAAAAA11.js:1:99", "b1", "phone").h ===
    makeReport("error", "x", "at https://a/assets/index-BBBBBB22.js:7:3", "b2", "phone").h,
  "one bug is one hash across releases",
);
ok(
  isOwnFile("", "https://a.b") &&
    isOwnFile("https://a.b/assets/x.js", "https://a.b") &&
    !isOwnFile("chrome-extension://abc/x.js", "https://a.b") &&
    !isOwnFile("https://a.bc/x.js", "https://a.b"),
  "only own-origin script errors are reported",
);
ok(
  !countLoad([1000, 2000], 3000, true).loop && countLoad([1000, 2000], 3000, false).loop,
  "a reload after a finished load is no loop; reloads that never finished loading are",
);
const rep = makeReport("error", "boom 12345", "at a.js:1:2", "abc123", "phone");
ok(rep.h === makeReport("error", "boom 99999", "at a.js:1:2", "abc123", "phone").h, "numbers don't split one error into many");
ok(parseErrors({ x: [rep, { ...rep, k: "evil" }, { ...rep, h: "zz" }, null, rep] }).length === 1, "bad kinds, hashes and entries are dropped");
ok(parseErrors({ x: [rep, rep, rep, rep, rep] }).length === 3, "at most 3 reports are read per request");
ok(
  parseErrors({ x: [{ ...rep, m: "http://a.b/c", b: "bad build!", d: "tv" }] })[0].b === "unknown" &&
    parseErrors({ x: [{ ...rep, d: "tv" }] })[0].d === "unknown",
  "build and device class are re-validated",
);
ok(parseErrors("x").length === 0 && parseErrors({ x: 3 }).length === 0, "bad bodies give nothing");
let ll = loadLoop([], 1000);
ll = loadLoop(ll.times, 2000);
ok(!ll.loop, "two loads are no loop");
ll = loadLoop(ll.times, 3000);
ok(ll.loop && ll.times.length === 0, "third load within a minute is a loop and resets");
ok(!loadLoop([0, 1000], 120_000).loop, "old loads don't count");
const rows = {};
addErr(rows, rep, 2);
addErr(rows, rep, 1);
ok(rows[rep.h].n === 3 && rows[rep.h].d.phone === 3, "error rows add up");
for (let i = 0; i < 150; i++) addErr(rows, { ...rep, h: i.toString(16).padStart(8, "0") }, 1);
ok(Object.keys(rows).length === 100, "a day keeps at most 100 error rows");
addErr(rows, { ...rep, h: "ffffffff" }, 5);
ok(rows.ffffffff.n === 5 && Object.keys(rows).length === 100 && rows[rep.h].n === 3, "a full day evicts the lowest-count row for a new hash");
ok(
  helloOptOut([0, 0, 2, "abc", 1]) && !helloOptOut([0, 0, 2, "abc"]) && !helloOptOut(null) && !helloOptOut([0, 0, 2, "abc", 0]),
  "only the trailing 1 opts a hello out",
);

const crowd = {};
for (let i = 1; i <= 70; i++) bumpRelease(crowd, `v1.0.${i}`, 1, 60);
ok(
  crowd["v1.0.70"] === 1 && crowd["v1.0.1"] === undefined && Object.values(crowd).reduce((a, b) => a + b) === 70,
  "with many releases in a day the newest keep their own count and the oldest are added together",
);
bumpRelease(crowd, "v1.0.70", 2, 60);
ok(crowd["v1.0.70"] === 3, "a release that is known makes nobody move");

const mk = (n, b, d, more) => ({ k: "error", m: "x", n, b: { [b]: n }, d: { [d]: n }, ...more });
const { top, releases, hardToday, now } = mergeErrDays(
  [
    ["2026-12-10", { cccccccc: mk(50, "b0", "phone"), dddddddd: mk(9, "b0", "phone") }],
    ["2026-12-17", { aaaaaaaa: mk(5, "b1", "phone", { p: "a.js:1:1", pb: "b1" }), bbbbbbbb: mk(1, "b1", "phone") }],
    [
      "2026-12-18",
      { aaaaaaaa: mk(2, "b2", "desktop", { p: "a.js:2:2", pb: "b2" }), cccccccc: mk(9, "b2", "desktop"), eeeeeeee: mk(99, "b2", "phone", { k: "caught" }) },
    ],
  ],
  "2026-12-12",
  "2026-12-18",
  2,
);
ok(
  top.length === 3 &&
    top[2].h === "bbbbbbbb" &&
    top[0].h === "cccccccc" &&
    top[1].h === "aaaaaaaa" &&
    top[1].n === 7 &&
    top[1].today === 2 &&
    top[1].b.b1 === 5 &&
    top[1].b.b2 === 2,
  "errors merge days, count today, sort by total and list every fault of the week, also below the top, but not more of what was caught",
);
ok(
  now
    .map((f) => `${f.h} ${f.k} ${f.lately} ${f.first}`)
    .sort()
    .join() === "aaaaaaaa error 7 2026-12-17,bbbbbbbb error 1 2026-12-17,cccccccc error 9 2026-12-10",
  "every fault of today and yesterday is listed for the watch, with its first day",
);
ok(hardToday === 11, "the day's faults are counted over every row, without what the game carried on from");
ok(top[0].n === 9 && top[0].first === "2026-12-10" && top[1].first === "2026-12-17", "a fault from before the week is not counted but keeps its first day");
ok(top[1].p === "a.js:2:2" && top[1].pb === "b2", "the place is the newest one, with its release");
ok(
  releases.b1.hard === 6 && releases.b2.hard === 11 && releases.b2.caught === 99 && !("b0" in releases),
  "a release counts every fault of the week, also those below the top of the list",
);
console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
