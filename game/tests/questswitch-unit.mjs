import { build } from "esbuild";

globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.location = { search: "", href: "http://localhost/" };
globalThis.addEventListener ??= () => {};
globalThis.matchMedia ??= () => ({ matches: false, addEventListener() {} });
const node = () => new Proxy(function () {}, { get: (_t, k) => (k === Symbol.toPrimitive ? () => "" : node()), apply: () => node(), set: () => true });
globalThis.document ??= node();

const out = await build({
  stdin: {
    contents: `export { QuestSystem, questsOf } from "./src/quests/index"; export { newState } from "./src/sim";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "neutral",
  mainFields: ["module", "main"],
  define: { "import.meta.env": "{}" },
  loader: { ".css": "empty" },
  nodePaths: [new URL("../node_modules", import.meta.url).pathname],
  write: false,
  logLevel: "error",
});
const M = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const seen = [];
const q = Object.create(M.QuestSystem.prototype);
Object.assign(q, {
  o: { events: { rules: { around: () => [] }, places: {} }, toast() {}, world: { collide: () => false } },
  ctx: { toast() {}, sayAt() {}, giver: () => ({ x: 0, z: 0 }) },
  last: { of: null, flip: null },
  trail: [],
  trailBase: 0,
  v: { x: 0, z: 0, set() {} },
  coop: { tick: (_s, c) => seen.push({ plunged: c.plunged, drinks: c.drinks, crashed: c.crashed, blackout: c.blackout }) },
});
const quest = () => ({ id: "avanto", step: 0, n: 0, t: 0, x: 0, z: 0, k: 0, a: 0, b: 0, day: 1 });
const aino = M.newState(0, 0);
const bertta = M.newState(0, 0);
bertta.dips = 3;
bertta.party = { day: 0, today: 4 };
bertta.player.mode = "crashed";
M.questsOf(bertta).active.push(quest());

q.tick(aino, 0.05);
q.state = bertta;
q.tick(bertta, 0.05);
const first = seen.at(-1);
ok(M.questsOf(bertta).active[0]?.step === 0, "switching to a character who has dipped before does not complete the dip");
ok(!first.plunged && !first.drinks && !first.crashed && !first.blackout, "nothing that happened in an older trip counts as happening now");
bertta.dips = 4;
q.tick(bertta, 0.05);
ok(M.questsOf(bertta).active[0]?.step === 1, "a real dip after the switch still does");

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
