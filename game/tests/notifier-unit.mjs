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
  const parts = { phone: {}, wheels: { isOpen: false }, net: { chat: { isOpen: false } } };
  const ctx = { get: (k) => parts[k], hud: { root: {} }, ui: { overlayOpen: () => false }, onFrame() {}, debugGlobal() {} };
  return { chat: parts.net.chat, covered: feature.mount(ctx).o.covered };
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

process.exit(failed ? 1 : 0);
