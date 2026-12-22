import { build } from "esbuild";
import { installBrowserStubs, memStorage } from "./helpers/browser.mjs";

const SAVED = {
  "levi.wallet.claimed": "popups/popups",
  "levi.rescue.claimed": "rescue/rescue",
  "levi.impostor.claimed": "impostor/impostor",
  "levi.strandedguide.claimed": "strandedGuide/strandedGuide",
  "levi.flightrun.claimed": "airporterrands/errands",
  "levi.losttourist.claimed": "lostTourist/lostTourist",
  "levi.droneshow.claimed": "droneShow/droneShow",
  "levi.fusebox.fixed": "fusebox/fusebox",
  "levi.whiteout.claimed": "whiteout/whiteout",
  "levi.weddingcake.claimed": "weddingCake/weddingCake",
};

const storage = memStorage();
installBrowserStubs({ storage });
for (const key of Object.keys(SAVED)) storage.setItem(key, `620000:${key}`);

const out = await build({
  stdin: {
    contents: [
      `export { doneEncounters } from "./src/events/done.ts";`,
      `export const features = {};`,
      ...Object.entries(SAVED).map(([key, file], i) => `import f${i} from "./src/${file}.feature.ts"; features[${JSON.stringify(key)}] = f${i};`),
    ].join("\n"),
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "neutral",
  mainFields: ["module", "main"],
  nodePaths: [new URL("../node_modules", import.meta.url).pathname],
  loader: { ".glsl": "text", ".css": "text" },
  write: false,
  logLevel: "silent",
});
const { doneEncounters, features } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

const anything = () =>
  new Proxy(() => {}, {
    get: (_t, k) => (k === Symbol.iterator ? () => [0, 0, 0, 0][Symbol.iterator]() : k === Symbol.toPrimitive ? () => 0 : anything()),
    apply: () => anything(),
    set: () => true,
  });

let bad = 0;
for (const [key, feature] of Object.entries(features)) {
  const before = doneEncounters.has(`620000:${key}`);
  let error = "";
  try {
    feature.mount(anything());
  } catch (e) {
    error = ` (${e.message})`;
  }
  const ok = !before && doneEncounters.has(`620000:${key}`);
  console.log(`${ok ? "PASS" : "FAIL"} ${SAVED[key]}: finished before the reload, still finished after it${ok ? "" : error}`);
  if (!ok) bad++;
}
process.exit(bad ? 1 : 0);
