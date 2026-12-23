import { build } from "./helpers/build.mjs";
import { installBrowserStubs } from "./helpers/browser.mjs";

const out = await build({
  stdin: {
    contents: `import "./src/render/flagSim.ts"; export { Notifier } from "./src/ui/notif.ts"; export { newState } from "./src/sim/state.ts";`,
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
Object.assign(document, {
  documentElement: { classList: { contains: () => false } },
  getElementById: () => null,
  querySelectorAll: () => [],
  head: { append() {} },
});
const element = document.createElement;
document.createElement = (n) => ({ setAttribute() {}, append() {}, remove() {}, classList: { remove() {}, add() {}, toggle() {} }, ...element(n) });
const { Notifier, newState } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let failed = 0;
const ok = (condition, message) => {
  console.log(`${condition ? "PASS" : "FAIL"} ${message}`);
  if (!condition) failed++;
};

const run = (...at) => {
  const classes = new Set(at);
  const panels = [{ style: { display: "" } }];
  const n = new Notifier({
    hudRoot: { classList: { contains: (c) => classes.has(c) }, querySelectorAll: () => panels, style: { setProperty() {}, removeProperty() {} } },
    open() {},
    phoneOpen: () => false,
    covered: () => false,
  });
  const shown = [];
  n.badges = n.stack = () => {};
  n.show = (it) => {
    shown.push(it.key);
    n.shown = { it, until: clock + 7000 };
  };
  let clock = 1e12;
  Date.now = () => clock;
  const wait = (seconds) => {
    for (let t = 0; t < seconds; t++, clock += 1000) n.update(1, newState(), true);
  };
  return { classes, n, shown, wait, panels };
};

{
  const { classes, n, shown, wait } = run("racing");
  n.push({ app: "maps", key: "car", text: "A car is stuck", alert: { title: "Frozen car", still: () => true } });
  wait(200);
  ok(!shown.length, "news waits while a race is on, however long it takes");
  classes.clear();
  wait(20);
  ok(shown.join() === "car", "and is told once after the race");
}
{
  const { classes, n, shown, wait } = run("racing");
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
  const { classes, n, shown, wait } = run("racing");
  n.holdAlerts = () => true;
  n.push({ app: "maps", key: "car", text: "A car is stuck", alert: { title: "Frozen car", still: () => true } });
  n.push({ app: "maps", key: "own", text: "Your errand", alert: { title: "Errand", own: true, still: () => true } });
  classes.clear();
  wait(60);
  ok(shown.join() === "own", "a new player still in the arrival steps hears of the own errand after the race, and of nothing else");
}

{
  const { classes, n, shown, wait } = run();
  const alert = { title: "Frozen car", still: () => true };
  n.push({ app: "maps", key: "early", text: "Just before", alert });
  classes.add("racing");
  wait(200);
  ok(!shown.length, "news queued just before a race waits too");
  classes.clear();
  wait(6);
  ok(shown.join() === "early", "and is not lost in a long match");
  classes.add("racing");
  wait(200);
  classes.clear();
  wait(60);
  ok(shown.join() === "early,early", "a banner cut short by a race start is told again");
}
{
  const { n, shown, wait, panels } = run("racing");
  panels[0].style.display = "none";
  n.push({ app: "maps", key: "car", text: "A car is stuck", alert: { title: "Frozen car", still: () => true } });
  wait(20);
  ok(shown.join() === "car", "with no live panel up nothing is held back");
}

{
  const { classes, n, shown, wait } = run();
  n.push({ app: "maps", key: "car", text: "A car is stuck", alert: { title: "Frozen car", still: () => true } });
  classes.add("racing");
  wait(5);
  n.clear("maps");
  classes.clear();
  wait(60);
  ok(!shown.length, "news read on the phone during the race is not told again");
}

{
  const { classes, n, shown, wait } = run();
  n.push({ app: "maps", key: "car", text: "A car is stuck", alert: { title: "Frozen car", still: () => true } });
  classes.add("racing");
  wait(5);
  for (const it of n.items) n.listed.add(it.id);
  wait(5);
  classes.clear();
  wait(60);
  ok(!shown.length, "nor news read in the phone's list");
}

{
  const { n, wait } = run();
  let going = true;
  n.push({ app: "maps", key: "moose", text: "A moose", alert: { title: "Moose on the road", still: () => going } });
  n.push({ app: "maps", key: "tree", text: "A tree", alert: { title: "Fallen tree", still: () => true } });
  n.push({ app: "feed", key: "like", text: "Somebody liked your photo" });
  wait(60);
  ok(n.unread("maps") === 2, "news still going on is counted on the map app until it is read");
  going = false;
  wait(1);
  ok(n.unread("maps") === 1 && n.unread("feed") === 1, "news that is over leaves the count, the rest stays");
}
{
  const { n, shown, wait } = run("racing");
  let going = true;
  n.push({ app: "maps", key: "moose", text: "A moose", alert: { title: "Moose on the road", still: () => going } });
  going = false;
  wait(1);
  ok(!shown.length && n.unread("maps") === 0, "and a banner that waits for something over is never shown");
}

{
  const styles = new Map();
  const banStyles = new Map();
  const root = { ...document.createElement("div"), querySelector: () => null };
  root.style = { setProperty: (k, v) => styles.set(k, v), removeProperty: (k) => styles.delete(k) };
  const showOn = (touch) => {
    document.documentElement = { classList: { contains: (c) => touch && c === "touch" } };
    document.body.append = root.append;
    const n = new Notifier({ hudRoot: root, open() {}, phoneOpen: () => false, covered: () => false });
    Object.assign(n.ban, { offsetTop: 8, offsetHeight: 94, querySelector: () => ({}), style: { setProperty: (k, v) => banStyles.set(k, v) } });
    n.show({ app: "maps", key: "car", text: "A car is stuck", alert: { title: "Frozen car", still: () => true } }, 0);
    return n;
  };
  const later = [];
  const { setTimeout } = globalThis;
  globalThis.setTimeout = (f) => later.push(f);
  showOn(false);
  ok(!styles.size, "on a computer a banner moves no message");
  const n = showOn(true);
  ok(styles.get("--ban-b") === "102px", "on a touch screen messages are told where the banner ends");
  Object.assign(n, { badges() {}, racing: () => false });
  n.shown.until = Infinity;
  n.ban.offsetHeight = 131;
  n.update(1, null, false);
  ok(styles.get("--ban-b") === "139px", "and told again when it grows beside a clock");
  ok(banStyles.get("--clock-b") === "0px", "with no clock the banner keeps its place");
  document.querySelector = (q) => (q.startsWith(".clock-plate") ? { getBoundingClientRect: () => ({ bottom: 64 }) } : null);
  n.update(1, null, false);
  ok(banStyles.get("--clock-b") === "64px", "a clock that starts while a banner is up moves it below");
  document.querySelector = () => null;
  n.update(1, null, false);
  ok(banStyles.get("--clock-b") === "0px", "and the banner goes back up when the clock stops");
  n.hide();
  ok(styles.has("--ban-b"), "they stay below it while it fades");
  later.pop()();
  ok(!styles.size, "and go back up once it is gone");
  globalThis.setTimeout = setTimeout;
}

process.exit(failed ? 1 : 0);
