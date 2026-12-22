import { build } from "esbuild";
import { installBrowserStubs, memStorage } from "./helpers/browser.mjs";

const out = await build({
  stdin: { contents: `export { EventsUi } from "./src/events/ui.ts";`, resolveDir: new URL("..", import.meta.url).pathname, loader: "ts" },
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
const { EventsUi } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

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
check(!ui.close(), "with no list open, Esc is free for the menu");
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
check(ui.close() && !shown(), "Esc closes an open list and is used up by it");
process.exit(failures ? 1 : 0);
