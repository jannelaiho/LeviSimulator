import { build } from "./helpers/build.mjs";
import { installBrowserStubs } from "./helpers/browser.mjs";

const out = await build({
  stdin: {
    contents: `export { keyHint, keyCodeOf } from "./src/social/keyHint.ts"; export { padFor } from "./src/ui/touchModes.ts";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  write: false,
  logLevel: "silent",
  loader: { ".css": "empty" },
  define: { "import.meta.env.DEV": "false" },
});
installBrowserStubs();
const { keyHint, keyCodeOf, padFor } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let failed = 0;
const ok = (condition, message) => {
  console.log(`${condition ? "PASS" : "FAIL"} ${message}`);
  if (!condition) failed++;
};
const words = (html) => html.replace(/<[^>]+>/g, " ").trim();

ok(words(keyHint("U", "join", true)) === "join", "a touch screen shows the word, not the key");
const [, code, text] = keyHint("U", "join", true).match(/<b data-code="(\w+)">(.*)<\/b>/);
const cap = (textContent, code) => ({ dataset: { code }, textContent });
ok(keyCodeOf(cap(text, code)) === "KeyU", "a tap on its button still presses the key");
ok(
  keyCodeOf(cap("3")) === "Digit3" && keyCodeOf(cap("Esc")) === "Escape" && keyCodeOf(cap("darts")) === null,
  "a cap that names a key presses that key, a plain word none",
);
ok(/^U\s+join$/.test(words(keyHint("U", "join", false))), "a keyboard shows the key and the word");

const long = padFor("molkky").filter((b) => ["r2", "r3"].includes(b.pos) && b.label.length > 1);
ok(!long.length, "the small round power buttons carry one sign each");

process.exit(failed ? 1 : 0);
