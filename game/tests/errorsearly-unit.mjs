import { build } from "./helpers/build.mjs";

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};
const out = await build({
  stdin: {
    contents: `import "./src/telemetry/errorsEarly.ts"; export { report } from "./src/telemetry/report.ts";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  write: false,
  logLevel: "silent",
  define: { "import.meta.env.DEV": "false" },
});
const sent = [];
const heard = {};
const storage = () => {
  const m = new Map();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
};
const put = (name, value) => Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
put("window", globalThis);
put("location", { hostname: "game.example", origin: "https://game.example", search: "" });
put("localStorage", storage());
put("sessionStorage", storage());
put("navigator", { userAgent: "x", maxTouchPoints: 0, sendBeacon: (_, blob) => void sent.push(blob) });
put("matchMedia", () => ({ matches: false, addEventListener() {} }));
put("addEventListener", (type, fn) => (heard[type] = fn));
put("document", { querySelector: (q) => (q.includes("release") ? { content: "v1.2.3" } : null), documentElement: { classList: { add() {}, toggle() {} } } });
const real = { warn: console.warn, error: console.error };
const written = [];
console.warn = (...a) => written.push(a);
const { report } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);
const news = async () => (await Promise.all(sent.splice(0).map((b) => b.text()))).map((t) => JSON.parse(t).x[0]);

const err = new RangeError("too far");
console.warn("[shop] prices", err);
console.warn("[shop] prices again", err);
console.warn("only words");
let got = await news();
ok(written.length === 3, "the console still gets everything");
ok(
  got.length === 1 && got[0].k === "caught" && got[0].m === "[shop] prices RangeError: too far" && got[0].b === "v1.2.3",
  "an error the game logs is reported once, with the text beside it and the release",
);
const foreign = new Error("wallet");
foreign.stack = "Error: wallet\n at f (chrome-extension://abc/x.js:1:2)";
console.warn(foreign);
ok((await news()).length === 0, "an extension's error is not the game's");
for (let i = 0; i < 9; i++) console.warn(`fault ${"abcdefghi"[i]}`, new Error("x"));
got = await news();
ok(got.length === 2, "at most three errors that the game carried on from are reported in one load");
heard.error({ message: "Uncaught Error: boom", filename: "https://game.example/assets/a-Ab12Cd34.js", lineno: 1, colno: 2, error: null });
report("room", "no room for a minute");
got = await news();
ok(got.length === 2 && got[0].k === "error" && got[1].k === "room", "and they leave room for the faults that stop something");
Object.assign(console, real);

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
