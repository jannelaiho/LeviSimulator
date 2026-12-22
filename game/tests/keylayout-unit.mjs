import { build } from "./helpers/build.mjs";

const handlers = [];
const saved = {};
globalThis.window = { addEventListener: (_type, fn) => handlers.push(fn) };
globalThis.screen = { width: 1280, height: 800 };
globalThis.location = { search: "" };
globalThis.localStorage = { getItem: (k) => saved[k] ?? null, setItem: (k, v) => (saved[k] = v) };

const out = await build({
  stdin: {
    contents: `export * from "./src/ui/keyLayout.ts"; export { promptHtml } from "./src/ui/promptHtml.ts"; export { helpCard } from "./src/ui/helpCard.ts";`,
    resolveDir: process.cwd(),
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
});
const code = `data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`;
const { helpCard, keyLayout, keyText, promptHtml, relabel, withKeyLayout } = await import(code);

let failed = 0;
const same = (got, want, msg) => {
  const good = got === want;
  console.log(`${good ? "PASS" : "FAIL"} ${msg}${good ? "" : `: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`}`);
  if (!good) failed++;
};
const type = (code, key, more = {}) => {
  for (const fn of handlers) fn({ code, key, isTrusted: true, ...more });
};

const prompt = "<b>Q</b>: sip · <b>WASD</b>: stand up";
same(promptHtml(prompt).includes("<b>Q</b>"), true, "the prompt says Q before anything is typed");
let drawn = 0;
withKeyLayout(() => drawn++);
type("KeyQ", "q");
type("KeyY", "y");
type("Digit1", "&");
same(keyLayout(), "", "an English or Finnish keyboard changes nothing");
type("KeyW", "z", { ctrlKey: true });
type("KeyW", "KeyW");
type("KeyW", "z", { isTrusted: false });
type(undefined, undefined);
same(keyLayout(), "", "browser shortcuts and made-up keys teach nothing");

type("KeyW", "z");
same(keyLayout(), "azerty", "the first step forward shows a French keyboard");
same(saved["levisim.keys"], "azerty", "it is kept for the next visit");
same(drawn, 2, "texts already on the screen are drawn again once");
same(promptHtml(prompt).includes("<b>A</b>") && promptHtml(prompt).includes("<b>ZQSD</b>"), true, "the prompt names the French keys");
type("KeyM", ",");
type("KeyE", "e");
same(keyLayout(), "azerty", "other keys leave it alone");
globalThis.location = { search: "?touch" };
const tablet = await import(`${code}#touch`);
same(`${tablet.keyLayout()} ${tablet.keyText("Q: sip.")}`, "azerty Q: sip.", "a tablet with a French keyboard keeps Q for its button names");
type("KeyA", "a");
same(keyLayout(), "", "the player went back to an English keyboard");

same(relabel("Hold Q: throw it. A/D steer, W push", "azerty"), "Hold A: throw it. Q/D steer, Z push", "key names inside a message");
same(relabel("A tourist hands you a €5 note. A DJ nods.", "azerty"), "A tourist hands you a €5 note. A DJ nods.", "the English word A is no key");
same(relabel('<b data-code="KeyQ">A</b> / <b>D</b>', "azerty"), '<b data-code="KeyQ">Q</b> / <b>D</b>', "the code behind a key cap stays");
same(relabel("H help · M map", "azerty"), "H help · , map", "the map key");
same(relabel("Hold Y: emotes · Z zoom", "qwertz"), "Hold Z: emotes · Y zoom", "a German keyboard");
same(relabel(helpCard(false), "azerty").includes("<kbd>Z</kbd> <kbd>Q</kbd> <kbd>S</kbd> <kbd>D</kbd>"), true, "the controls card");
same(keyText("W A S D"), "W A S D", "no change without a known layout");

process.exit(failed ? 1 : 0);
