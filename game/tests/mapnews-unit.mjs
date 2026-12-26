import { build } from "./helpers/build.mjs";
import { installBrowserStubs } from "./helpers/browser.mjs";

const out = await build({
  stdin: {
    contents: `import "./src/render/flagSim.ts"; export { EventSystem } from "./src/events/index.ts"; export { eventMarkers, NewsMarks } from "./src/events/markers.ts"; export { doneEncounters } from "./src/events/done.ts"; export { BigMap } from "./src/maps/bigMap.ts"; export { Notifier } from "./src/ui/notif.ts";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
  loader: { ".css": "empty" },
  define: { "import.meta.env": '{"DEV":false}' },
});
installBrowserStubs();
Object.assign(document, { getElementById: () => null, querySelectorAll: () => [], head: { append() {} } });
const element = document.createElement;
document.createElement = (n) => ({ setAttribute() {}, append() {}, remove() {}, classList: { remove() {}, add() {}, toggle() {} }, ...element(n) });
const M = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);
const { EventSystem, eventMarkers, NewsMarks, doneEncounters, BigMap, Notifier } = M;

let failed = 0;
const ok = (condition, message) => {
  console.log(`${condition ? "PASS" : "FAIL"} ${message}`);
  if (!condition) failed++;
};

const notifier = new Notifier({
  hudRoot: { classList: { contains: () => false }, querySelectorAll: () => [] },
  open() {},
  phoneOpen: () => false,
  covered: () => true,
});
notifier.badges = () => {};

const events = Object.assign(Object.create(EventSystem.prototype), {
  o: { world: { heightAt: () => 0 } },
  P: {},
  stage: { camPos: { x: 9000, y: 0, z: 9000 } },
  rules: { inHeat: () => false },
  alerted: new Set(),
  encounters: [],
  encounterN: 0,
  targets: [],
  beacons: { add() {} },
  holdSurprises: () => false,
  news: new NewsMarks(),
  fxOn: {},
});
const wallet = { id: "w1", kind: "wallet", icon: "👛", title: "Lost wallet on the street", x: 100, z: -200, start: 840, end: 960, surprise: true };
const frame = (time) => {
  eventMarkers.length = 0;
  events.encounterN = 0;
  events.lastState = { time, player: { x: 0, z: 0 } };
  events.scanHappenings([wallet], events.lastState, null, time, false);
  notifier.update(1, null, true);
  return eventMarkers.filter((m) => m.news);
};

const [mark] = frame(841);
ok(
  mark?.label === "Lost wallet on the street · until 16:00" && mark.x === 100 && mark.z === -200,
  `an announced surprise is on the map with its name and end (${mark?.label})`,
);
ok(notifier.unread("maps") === 1, "and the phone counts it");
ok(frame(842)[0] === mark, "the same mark is used again in the next frame");
ok(frame(955).length === 1 && notifier.unread("maps") === 1, "both stay until the end, the last minutes too");
ok(frame(960).length === 0 && notifier.unread("maps") === 0, "both go when it ends");

events.alerted.clear();
frame(841);
ok(notifier.unread("maps") === 1, "told again");
doneEncounters.add("w1");
ok(frame(842).length === 0 && notifier.unread("maps") === 0, "both go when it is solved");
doneEncounters.delete("w1");

eventMarkers.length = 0;
const box = { x: 5, z: 6, label: "Power cut: fuse box", icon: "🔌", end: 1170 };
events.pinTarget(box, "errand", "ping", true, undefined, true);
ok(eventMarkers[0].news && eventMarkers[0].label === "Power cut: fuse box · until 19:30", "an errand's mark is named with its end too");
ok(events.targets[0].label === "🔌 Power cut: fuse box", "and the arrow keeps the short name");

const banner = { app: "maps", key: "late", text: "t", alert: { title: "Late", still: () => false, over: () => false } };
notifier.push(banner);
notifier.update(1, null, true);
ok(notifier.unread("maps") === 1 && !notifier.queue.has("late"), "news in its last minutes stays on the phone, but no banner comes up for it any more");
notifier.clear();

const open = (unread, legendRight = 0) => {
  const map = Object.assign(Object.create(BigMap.prototype), {
    view: { cx: 0, cz: 0, mpp: 0.9, w: 740, h: 540 },
    maxMpp: 9,
    px: 0,
    pz: 0,
    legendRight,
    tiles: { data: { half: 2700 } },
    zones: () => [],
    unread: () => unread,
  });
  map.frameNews();
  return map.view;
};
const onScreen = (v, m) => ({ x: (m.x - v.cx) / v.mpp + v.w / 2, y: (m.z - v.cz) / v.mpp + v.h / 2 });
wallet.x = 1500;
const [far] = frame(850);
ok(open(false).cx === 0 && open(false).mpp === 0.9, "with nothing unread the map opens as it was, on the player");
for (const legend of [0, 250]) {
  const v = open(true, legend);
  const at = onScreen(v, far),
    me = onScreen(v, { x: 0, z: 0 });
  ok(
    [at, me].every((p) => p.x > legend && p.x < v.w && p.y > 0 && p.y < v.h),
    `with unread news both it and the player are in view${legend ? ", beside the legend" : ""}`,
  );
}
wallet.x = 9000;
frame(851);
ok(open(true).mpp === 0.9, "news off the map does not move the view");

process.exit(failed ? 1 : 0);
