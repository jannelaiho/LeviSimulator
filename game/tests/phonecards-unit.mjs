import { build } from "./helpers/build.mjs";

const load = async (contents) => {
  const out = await build({
    stdin: { contents, resolveDir: process.cwd(), loader: "ts" },
    bundle: true,
    format: "esm",
    platform: "node",
    write: false,
    logLevel: "silent",
    plugins: [
      {
        name: "no-settings-panel",
        setup: (b) => {
          b.onResolve({ filter: /\/(audioSettings|panelKeys)$/ }, () => ({ path: "settings", namespace: "stub" }));
          b.onLoad({ filter: /.*/, namespace: "stub" }, () => ({
            contents: "export const closeAudioSettings = () => false; export const focusFirst = () => {};",
          }));
        },
      },
    ],
  });
  return import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);
};

let failed = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) failed++;
};

globalThis.addEventListener = () => {};
globalThis.window = globalThis;
const fakeCard = () => ({ addEventListener() {}, replaceChildren() {}, classList: { add() {}, remove() {} } });
const { popCard, askedCardOpen, closePopCard } = await load(`export * from "./src/ui/popCard.ts";`);

const a = popCard(fakeCard(), 5);
const b = popCard(fakeCard(), 5);
a.show(true);
ok(a.isOpen() && !askedCardOpen(), "a card the game shows by itself leaves the player the controls");
b.show(false);
ok(b.isOpen() && !a.isOpen() && askedCardOpen(), "a card the player opened takes the screen");
closePopCard();
ok(!b.isOpen() && !askedCardOpen(), "closing it gives the controls back");
b.show(false);
a.show(true);
ok(a.isOpen() && !b.isOpen() && !askedCardOpen(), "a card that replaces it by itself gives them back too");
closePopCard();

process.exit(failed ? 1 : 0);
