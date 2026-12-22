import { build } from "esbuild";
import { installBrowserStubs } from "./helpers/browser.mjs";

const out = await build({
  stdin: {
    contents: `import "./src/render/flagSim.ts"; export { Notifier } from "./src/ui/notif.ts"; export { newState } from "./src/sim/state.ts";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  nodePaths: [new URL("../node_modules", import.meta.url).pathname],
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
const { Notifier, newState } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let failed = 0;
const ok = (condition, message) => {
  console.log(`${condition ? "PASS" : "FAIL"} ${message}`);
  if (!condition) failed++;
};

const run = () => {
  const classes = new Set(["racing"]);
  const n = new Notifier({ hudRoot: { classList: { contains: (c) => classes.has(c) } }, open() {}, phoneOpen: () => false, covered: () => false });
  const shown = [];
  n.badges = () => {};
  n.show = (it) => shown.push(it.key);
  let clock = 1e12;
  Date.now = () => clock;
  const wait = (seconds) => {
    for (let t = 0; t < seconds; t++, clock += 1000) n.update(1, newState(), true);
  };
  return { classes, n, shown, wait };
};

{
  const { classes, n, shown, wait } = run();
  n.push({ app: "maps", key: "car", text: "A car is stuck", alert: { title: "Frozen car", still: () => true } });
  wait(200);
  ok(!shown.length, "news waits while a race is on, however long it takes");
  classes.clear();
  wait(20);
  ok(shown.join() === "car", "and is told once after the race");
}
{
  const { classes, n, shown, wait } = run();
  n.push({ app: "maps", key: "own", text: "Your errand", alert: { title: "Errand", own: true, still: () => true } });
  n.push({ app: "maps", key: "old", text: "Over already", alert: { title: "Old", still: () => false } });
  n.push({ app: "feed", key: "like", text: "Somebody liked your photo" });
  wait(30);
  ok(!shown.length, "the player's own errand and phone messages wait too");
  classes.clear();
  wait(60);
  ok(shown.includes("own") && shown.includes("like") && !shown.includes("old"), "after the race those still true are told");
}

{
  const { classes, n, shown, wait } = run();
  n.holdAlerts = () => true;
  n.push({ app: "maps", key: "car", text: "A car is stuck", alert: { title: "Frozen car", still: () => true } });
  n.push({ app: "maps", key: "own", text: "Your errand", alert: { title: "Errand", own: true, still: () => true } });
  classes.clear();
  wait(60);
  ok(shown.join() === "own", "a new player still in the arrival steps hears of the own errand after the race, and of nothing else");
}

process.exit(failed ? 1 : 0);
