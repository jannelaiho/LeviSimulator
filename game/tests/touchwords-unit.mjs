import { build } from "./helpers/build.mjs";

const out = await build({
  stdin: { contents: `export { TouchWords } from "./src/ui/touchWords.ts";`, resolveDir: new URL("..", import.meta.url).pathname, loader: "ts" },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
});

let failed = 0;
const ok = (c, name) => {
  console.log(`${c ? "PASS" : "FAIL"} ${name}`);
  if (!c) failed++;
};

const element = (cls, text) => {
  const node = { nodeValue: text };
  return {
    cls,
    node,
    style: {},
    classList: { contains: (c) => c === cls },
    get textContent() {
      return node.nodeValue;
    },
    querySelectorAll: () => [],
    normalize() {},
  };
};
const page = [element("toasts", "")];
let observer = null;
const watched = [];
globalThis.NodeFilter = { SHOW_TEXT: 4 };
globalThis.MutationObserver = class {
  constructor(fn) {
    observer = fn;
  }
  observe(el) {
    watched.push(el);
  }
  takeRecords() {
    return [];
  }
};
globalThis.document = {
  documentElement: { classList: { contains: () => false } },
  querySelectorAll: (sel) => page.filter((e) => sel.split(", ").includes(`.${e.cls}`)),
  createTreeWalker(el) {
    const left = [el.node];
    return { nextNode: () => left.shift() ?? null };
  },
};
const { TouchWords } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

const words = new TouchWords(() => "Brake");
words.now();
words.now();
ok(watched.length === 1, "the message area is watched once");

const show = (cls, text) => {
  const e = element(cls, text);
  page.push(e);
  observer();
  return e;
};
ok(show("toast", "Press C to put skis on.").textContent === "Tap the Skis button to put skis on.", "a new toast names the button before it is drawn");
ok(show("toast", "Space to stop.").textContent.includes("BRAKE button"), "and the jump button by the name it has now");
ok(show("toast", "E get in · Q honk").style.display === "none", "a toast of key hints only is hidden");
ok(
  show("ph-foot", "C camera · tap the heart to like · ⋯ report / hide · Esc back").textContent === "tap the heart to like · ⋯ report / hide",
  "a phone footer drops its key hints",
);
const late = element("ph-scr", "");
page.push(late);
words.now();
ok(watched.includes(late), "a phone made later is watched too");

process.exit(failed ? 1 : 0);
