// Node unit checks for the map's Open quests tab (src/openquests/model.ts): which section each open item lands in.
import { build } from "esbuild";

const out = await build({
  stdin: { contents: `export * from "./src/openquests/model.ts";`, resolveDir: new URL("..", import.meta.url).pathname, loader: "ts" },
  bundle: true,
  format: "esm",
  platform: "neutral",
  write: false,
  logLevel: "silent",
});
const m = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);
let failures = 0;
const check = (c, name) => {
  console.log(`${c ? "PASS" : "FAIL"} ${name}`);
  if (!c) failures++;
};
const place = { x: 1, z: 2, name: "Bar", icon: "!" };
const q = (o) => ({ id: "a", title: "A", text: "Do it", prog: "", step: 1, steps: 3, place: null, arc: null, ...o });
const base = { quests: [], coop: null, arcs: [], offers: [], met: [], arrival: null, stay: null, live: [] };

check(m.isEmpty(m.group(base)), "nothing open is empty");
const g = m.group({ ...base, quests: [q({ id: "happy_hour", arc: "Jonna" }), q({ id: "lost_tourist", place })] });
check(g.main.length === 1 && g.main[0].id === "q:happy_hour", "an arc quest is Main");
check(g.main[0].sub.includes("Jonna's story"), "the arc quest names whose story it is");
check(g.side.length === 1 && g.side[0].place === place, "an ordinary quest is a side quest and keeps its place");
check(g.side[0].prog === "1/3", "progress shows the step");

const a = m.group({ ...base, arcs: [{ giver: "bartender", name: "Jonna", problem: "Wants the Lonkero.", n: 1 }], quests: [q({ arc: "Jonna" })] });
check(a.main.length === 1, "an arc already shown through its open quest is not listed twice");
const b = m.group({ ...base, arcs: [{ giver: "bartender", name: "Jonna", problem: "Wants the Lonkero.", n: 2 }] });
check(b.main.length === 1 && b.main[0].prog === "2/3" && b.main[0].place === null, "a started arc with no quest on is a Main row without a place");

const c = m.group({
  ...base,
  arrival: { done: 2, total: 5, name: "First run", text: "Ski down.", place: null },
  stay: { text: "Check in.", place },
  coop: { title: "Moose hunt", step: "Find it", prog: "1/2", who: "you, Anna" },
  live: [
    { key: "k", title: "Reindeer herd", icon: "x", left: 12.2, place },
    { key: "j", title: "Bus", icon: "x", left: NaN, place: null },
  ],
});
check(c.main[0].id === "arrival" && c.main[0].prog === "2/5", "Arrival day is Main with its count");
check(c.side.map((r) => r.id).join() === "stay,coop", "hotel check-in and co-op are Side");
check(c.live[0].sub === "13 min left" && c.live[1].sub === "", "live rows show minutes left, none when unknown");
check(m.leftText(0) === "" && m.leftText(-3) === "", "an ended window shows no time");

const o = (id, giver, extra) => ({ id, title: id, pitch: '"First bit. Second bit."', money: 10, giver, name: giver, role: "r", place, begins: null, ...extra });
const av = m.givers({
  ...base,
  met: ["bartender"],
  offers: [o("a", "bartender"), o("b", "bartender", { begins: "Jonna's story" }), o("c", "herder")],
});
check(av.length === 2 && av[0].jobs.length === 2, "offers group under their giver, in the order offered");
check(av[0].jobs[0].id === "b", "a job that moves a story on comes first under its giver");
check(!av[0].fresh && av[1].fresh, "a giver the player has not met is marked new");
check(av[0].id === "giver:bartender" && av[0].place === place, "the giver row carries the waypoint id and place");
check(m.givers(base).length === 0, "no offers, no givers");
check(m.hook('"Disaster. The sauna is warming."') === "Disaster.", "a hook is the first sentence without quotes");
check(m.hook("x ".repeat(60)).endsWith("…") && m.hook("x ".repeat(60)).length <= 73, "a long hook is cut at a word");

if (failures) process.exit(1);
