import { build } from "./helpers/build.mjs";
import { installBrowserStubs } from "./helpers/browser.mjs";

let bad = 0;
const ok = (good, what) => {
  console.log(`${good ? "PASS" : "FAIL"} ${what}`);
  if (!good) bad++;
};

installBrowserStubs();
document.documentElement = { classList: { add() {}, toggle() {} }, style: {} };
const later = [];
globalThis.setTimeout = (fn) => later.push(fn);
const saved = [];
const createElement = document.createElement;
document.createElement = (n) =>
  n === "a"
    ? {
        click: () => {},
        set href(url) {
          saved.push(url);
        },
      }
    : createElement(n);
const open = new Set();
let made = 0;
URL.createObjectURL = () => {
  const url = `blob:${++made}`;
  open.add(url);
  return url;
};
URL.revokeObjectURL = (url) => open.delete(url);

const out = await build({
  stdin: { contents: `export { PhoneCamera } from "./src/player/phoneCamera.ts";`, resolveDir: new URL("..", import.meta.url).pathname, loader: "ts" },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
  loader: { ".css": "empty" },
  define: { "import.meta.env.DEV": "false" },
});
const code = Buffer.from(out.outputFiles[0].text).toString("base64");

const camera = async (userAgent) => {
  Object.defineProperty(globalThis, "navigator", { value: { userAgent, maxTouchPoints: 5 }, configurable: true });
  const { PhoneCamera } = await import(`data:text/javascript;base64,${code}#${userAgent}`);
  const packing = [];
  const toasts = [];
  const phone = Object.create(PhoneCamera.prototype);
  Object.assign(phone, {
    host: { showing: () => true },
    sceneCap: null,
    shots: 0,
    filter: 0,
    lastShot: null,
    photo: null,
    sfShot: { src: "", style: { display: "none" } },
    flash: { style: {} },
    feed: { prompts: false },
    o: { net: { client: { isOnline: false } }, toast: (text) => toasts.push(text) },
    postcard: () => ({ toBlob: (done) => packing.push(done) }),
  });
  const snap = () => {
    phone.wantShot = true;
    phone.afterRender({});
  };
  return { phone, packing, toasts, snap };
};

{
  const { phone, packing, toasts, snap } = await camera("desktop");
  snap();
  ok(phone.lastShot && toasts.length === 1 && !saved.length, "a snap counts at once, before the picture is packed");
  packing[0]("A");
  ok(phone.photo === "A" && phone.sfShot.style.display === "block" && saved.length === 1, "the packed picture is shown and saved");
  snap();
  snap();
  ok(phone.photo === null, "after a new snap the last picture is no longer the one to keep");
  packing[2]("C");
  packing[1]("B");
  ok(phone.photo === "C" && phone.sfShot.src === saved[1] && saved.length === 3, "of two quick snaps both are saved and the newest is shown");
  for (const fn of later) fn();
  ok(open.size === 1 && open.has(phone.sfShot.src), "only the picture on show stays in memory");
  snap();
  packing[3](null);
  ok(toasts.length === 4 && phone.photo === null, "a picture that cannot be packed says nothing more");
}

{
  open.clear();
  saved.length = 0;
  const { phone, packing, snap } = await camera("iPhone");
  snap();
  phone.lastShot = null;
  packing[0]("A");
  ok(phone.photo === null && open.size === 0, "an iPhone forgets a picture that was packed after the camera closed");
  snap();
  packing[1]("B");
  ok(phone.photo === "B" && open.size === 1 && !saved.length, "and keeps the next one for a tap, without a download");
}

process.exit(bad ? 1 : 0);
