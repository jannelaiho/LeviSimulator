import { build } from "./helpers/build.mjs";

const out = await build({
  entryPoints: [new URL("../src/events/done.ts", import.meta.url).pathname],
  bundle: true,
  write: false,
  format: "esm",
  platform: "node",
});
const m = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));

let fails = 0;
const eq = (name, a, b) => {
  if (a !== b) {
    console.log(`FAIL ${name}: ${a} != ${b}`);
    fails++;
  }
};
const store = new Map();
globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => void store.set(k, v) };
const ROOM = "620000:wallet:0";
const TRIP = "5:wallet:0";
const reopen = (character) => {
  m.openTrip(character);
  return new m.Claim("k");
};
const anna = {};
const ben = {};
let c = reopen(anna);
eq("nothing is dealt with yet", c.has(TRIP) || c.has(ROOM), false);
c.set(TRIP);
eq("offline, it is kept in the character's own game", anna.claims.k, TRIP);
eq("and not in the browser", store.size, 0);
eq("it is dealt with at once", c.has(TRIP) && m.doneEncounters.has(TRIP), true);
eq("a second character finds the same day's happening waiting", reopen(ben).has(TRIP) || m.doneEncounters.has(TRIP), false);
c = reopen(JSON.parse(JSON.stringify(anna)));
eq("after a reload the first one still has it done", c.has(TRIP) && m.doneEncounters.has(TRIP), true);
c.set(ROOM);
eq("online, one prize per device", reopen(ben).has(ROOM), true);
eq("and the offline one is not forgotten for it", reopen(anna).has(TRIP), true);

store.set("k", `${ROOM}|7:wallet:0`);
c = reopen({});
eq("a list saved by the version before gives its online happening", c.has(ROOM), true);
eq("and not the offline one, which may be another character's", c.has("7:wallet:0"), false);
c.forget();
eq("forgotten for a test", c.has(ROOM), false);

m.openTrip(anna);
m.saveNote("n", TRIP, "mine");
m.saveNote("n", ROOM, "ours");
eq("notes are kept apart too", `${m.noteOn("n", TRIP)} ${m.noteOn("n", ROOM)}`, "mine ours");
m.saveNote("n", "5:moose:0", "5:moose:0|||5|0");
m.openTrip(anna);
eq("a note that starts with its happening keeps it dealt with", m.doneEncounters.has("5:moose:0"), true);
m.openTrip(ben);
eq("per character", `${m.noteOn("n", TRIP)} ${m.noteOn("n", ROOM)}`, " ours");

globalThis.localStorage = {
  getItem: () => {
    throw new Error("blocked");
  },
  setItem: () => {
    throw new Error("blocked");
  },
};
eq("blocked read", m.loadClaimed("k"), "");
new m.Claim("k").set(ROOM);
console.log(fails ? "claimed-unit: FAILED" : "claimed-unit: ok");
process.exit(fails ? 1 : 0);
