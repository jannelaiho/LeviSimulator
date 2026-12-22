import { build } from "esbuild";
import { installBrowserStubs } from "./helpers/browser.mjs";

installBrowserStubs();

const out = await build({
  stdin: {
    contents: `export { castPeople } from "./src/render/next/castPeople.ts"; export { NpcShare } from "./src/npcshare/share.ts";
      export { NPC_KIND } from "./src/net/protocol.ts";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  loader: { ".css": "text" },
  bundle: true,
  nodePaths: [new URL("../node_modules", import.meta.url).pathname],
  format: "esm",
  platform: "neutral",
  mainFields: ["module", "main"],
  write: false,
  logLevel: "silent",
});
const { castPeople, NpcShare, NPC_KIND } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let bad = 0;
const ok = (condition, message) => {
  console.log(`${condition ? "PASS" : "FAIL"} ${message}`);
  if (!condition) bad++;
};

const villager = { x: 1, y: 0, z: 0, h: 1.7, r: 0.3, role: null };
const skier = { x: 2, y: 0, z: 0, h: 1.9, r: 0.3, role: null };
const remote = (x, mode, visible = true, look = {}) => ({ group: { visible }, cur: { mode }, held: { x, y: 0.5, z: 3 }, look });
const remotes = [remote(10, "walk"), remote(11, "ski", true, { scale: 0.8 }), remote(12, "drive"), remote(13, "crashed"), remote(14, "walk", false)];
const copies = new Map([
  ["a", { kind: NPC_KIND.skier, r: remote(20, "ski") }],
  ["b", { kind: NPC_KIND.walker, r: remote(21, "walk") }],
]);
const hunter = (x) => ({ kind: NPC_KIND.hunter, locked: true, swaps: true, r: { ...remote(x, "walk"), cur: { mode: "walk", x, z: 0 } } });
const share = Object.assign(Object.create(NpcShare.prototype), { copies, d: { getState: () => ({ player: { x: 0, z: 0 } }) } });
const people = castPeople({
  hittables: (list) => {
    list.length = 0;
    list.push(villager, skier);
  },
  remotes: () => remotes,
  eachCopy: (fn) => share.eachCopy(fn),
});

const list = people();
ok(
  list.map((p) => p.x).join() === "1,2,10,11,20",
  `villagers, moving skiers, players on foot or skis and shared skiers cast one figure each, and shared walkers are not counted twice (${list.map((p) => p.x)})`,
);
ok(list[2].y === 0.5 && list[2].h === 1.75 && Math.abs(list[3].h - 1.4) < 1e-9, "a player's figure stands where they are drawn, at their own height");
const first = [...list];
remotes[0].held.x = 15;
const again = people();
ok(again === list && again.every((p, i) => p === first[i]) && again[2].x === 15, "the next frame moves the same objects instead of making new ones");
remotes[0].group.visible = false;
ok(!people().some((p) => p.x === 15), "a player who teleports out of sight leaves no shadow behind");
copies.set("c", hunter(29)).set("d", hunter(31));
ok(
  people()
    .map((p) => p.x)
    .join() === "1,2,11,20,31",
  "of a friend's hunting party only those too far off to stand in the crowd are added",
);
copies.delete("c");
copies.delete("d");
remotes.length = 0;
ok(people().length === 3, "a player who left casts nothing");

process.exit(bad ? 1 : 0);
