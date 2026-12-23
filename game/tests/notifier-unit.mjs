import { build } from "./helpers/build.mjs";
import { installBrowserStubs } from "./helpers/browser.mjs";

const out = await build({
  stdin: { contents: `export { default } from "./src/ui/notifier.feature.ts";`, resolveDir: new URL("..", import.meta.url).pathname, loader: "ts" },
  bundle: true,
  format: "esm",
  write: false,
  logLevel: "silent",
  loader: { ".css": "empty" },
  define: { "import.meta.env.DEV": "false" },
  plugins: [
    {
      name: "bare-notifier",
      setup(b) {
        b.onResolve({ filter: /\/notif$/ }, () => ({ path: "notif", namespace: "bare" }));
        b.onLoad({ filter: /.*/, namespace: "bare" }, () => ({ contents: "export class Notifier { constructor(o) { this.o = o; } }" }));
        b.onResolve({ filter: /\/popCard$/ }, () => ({ path: "popCard", namespace: "bare-card" }));
        b.onLoad({ filter: /.*/, namespace: "bare-card" }, () => ({ contents: "export const popCardOpen = () => !!globalThis.cardOpen;" }));
      },
    },
  ],
});

const mounted = async (search) => {
  installBrowserStubs();
  globalThis.location = { search, href: "http://localhost/" };
  globalThis.document.documentElement = { classList: { add() {} } };
  const { default: feature } = await import(`data:text/javascript;base64,${Buffer.from(`${out.outputFiles[0].text}\n//${search}`).toString("base64")}`);
  const parts = { phone: {}, wheels: { isOpen: false }, net: { chat: { isOpen: false } }, maps: { big: {} } };
  const ctx = { get: (k) => parts[k], hud: { root: {} }, ui: { overlayOpen: () => false }, onFrame() {}, debugGlobal() {} };
  const notifier = feature.mount(ctx);
  return { chat: parts.net.chat, covered: notifier.o.covered, notifier, big: parts.maps.big };
};

let failed = 0;
const ok = (condition, message) => {
  console.log(`${condition ? "PASS" : "FAIL"} ${message}`);
  if (!condition) failed++;
};

const phone = await mounted("?touch");
ok(!phone.covered(), "a notification may show on a phone while nobody types");
phone.chat.isOpen = true;
ok(phone.covered(), "a notification waits on a phone while the chat line is open");
phone.chat.isOpen = false;
ok(!phone.covered(), "it may show once the chat line closes");

globalThis.cardOpen = true;
ok(phone.covered(), "a notification waits while the Today card is open");
globalThis.cardOpen = false;

const desktop = await mounted("?notouch");
desktop.chat.isOpen = true;
ok(!desktop.covered(), "typing on a desktop holds nothing back: the line is not under the notification there");

const seen = [];
desktop.notifier.unread = (app) => (app === "maps" ? 1 : 0);
desktop.notifier.seen = (app) => seen.push(app);
ok(desktop.big.unread(), "the map knows that it has unread news");
desktop.big.onOpen();
ok(seen.join() === "maps", "and opening it, by any key or button, reads them");

process.exit(failed ? 1 : 0);
