import { build } from "./helpers/build.mjs";
import { installBrowserStubs, memStorage } from "./helpers/browser.mjs";

const out = await build({
  stdin: {
    contents: `export { EventsUi } from "./src/events/ui.ts";\nexport { PerspectiveCamera } from "three";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
  define: { "import.meta.env": '{"DEV":false}' },
});
const storage = memStorage();
installBrowserStubs({ storage });
const element = () => {
  const classes = new Set();
  const on = {};
  return {
    style: {},
    children: [],
    innerHTML: "",
    classList: { toggle: (c, v) => (v ? classes.add(c) : classes.delete(c)), contains: (c) => classes.has(c) },
    append(...kids) {
      this.children.push(...kids);
    },
    setAttribute() {},
    blur() {},
    addEventListener: (type, fn) => (on[type] = fn),
    click: () => on.click(),
  };
};
document.createElement = element;
document.getElementById = () => ({});
const { EventsUi, PerspectiveCamera } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let failures = 0;
const check = (c, name) => {
  console.log(`${c ? "PASS" : "FAIL"} ${name}`);
  if (!c) failures++;
};
storage.setItem("levisim.events.panel", "1");
const ui = new EventsUi(element());
const shown = () => ui.panel.classList.contains("show");
const button = ui.panel.children.find((c) => c.className === "ev-x");
check(!shown(), "a list left open in an older version starts closed");
check(!ui.close(), "with no list open there is nothing to close");
ui.toggle();
check(shown(), "J opens the list");
ui.renderPanel(1, 600, [], "", [], null);
check(
  ui.panel.children.includes(button) && ui.panel.children.some((c) => c.innerHTML.includes("Today in Levi")),
  "the close button stays when the list is drawn",
);
button.click();
check(!shown(), "the button closes the list");
ui.toggle();
check(ui.close() && !shown(), "closing an open list says that it did");

{
  Object.assign(globalThis, { innerWidth: 1280, innerHeight: 720 });
  let now = 1000;
  performance.now = () => now;
  const parent = element();
  parent.getBoundingClientRect = () => ({ left: 0, top: 0 });
  document.querySelectorAll = () => [];
  const marker = new EventsUi(parent);
  const arrow = parent.children[1];
  let reads = 0;
  let width = 200;
  Object.defineProperty(arrow, "offsetWidth", { get: () => (reads++, width) });
  const camera = new PerspectiveCamera(60, 1280 / 720, 0.1, 5000);
  camera.position.set(0, 6, 0);
  camera.updateMatrixWorld();
  const target = { key: "a", x: 0, y: 0, z: -100, label: "Sauna", kind: "event" };
  const left = () => Number(/translate\((-?\d+)px/.exec(arrow.style.transform)[1]);
  const step = (px = 0) => {
    now += 1;
    marker.updateArrow(target, camera, px, 0);
  };
  step();
  check(left() === 540, "the marker is centred on its target");
  for (let i = 0; i < 100; i++) step();
  check(reads === 1, `a marker that stays the same is measured once in 100 frames (${reads})`);
  width = 300;
  target.label = "Sauna on the lake";
  step();
  check(reads === 2 && left() === 490, "new words are measured at once");
  camera.rotation.y = Math.PI / 2;
  camera.updateMatrixWorld();
  step();
  check(reads === 3 && left() === 974, `the arrow at the edge is measured at once (${reads}, ${left()})`);
  width = 320;
  now += 1000;
  step();
  check(reads === 4 && left() === 954, "a width that changed by itself is picked up later");
}
process.exit(failures ? 1 : 0);
