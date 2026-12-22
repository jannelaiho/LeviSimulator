import { build } from "esbuild";

const out = await build({
  entryPoints: [new URL("../src/render/next/castPeople.ts", import.meta.url).pathname],
  bundle: true,
  format: "esm",
  write: false,
  logLevel: "silent",
});
const { castPeople } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let bad = 0;
const ok = (condition, message) => {
  console.log(`${condition ? "PASS" : "FAIL"} ${message}`);
  if (!condition) bad++;
};

const villager = { x: 1, y: 0, z: 0, h: 1.7, r: 0.3, role: null };
const skier = { x: 2, y: 0, z: 0, h: 1.9, r: 0.3, role: null };
const remote = (x, mode, visible = true, look = {}) => ({ visible, cur: { mode }, held: { x, y: 0.5, z: 3 }, look });
const remotes = [remote(10, "walk"), remote(11, "ski", true, { scale: 0.8 }), remote(12, "drive"), remote(13, "crashed"), remote(14, "walk", false)];
const copy = remote(20, "ski");
const people = castPeople({
  hittables: (list) => {
    list.length = 0;
    list.push(villager, skier);
  },
  remotes: () => remotes,
  eachCopy: (fn) => fn(copy),
});

const list = people();
ok(
  list.map((p) => p.x).join() === "1,2,10,11,20",
  `villagers, moving skiers, players on foot or skis and shared copies cast a figure (${list.map((p) => p.x)})`,
);
ok(list[2].y === 0.5 && list[2].h === 1.75 && Math.abs(list[3].h - 1.4) < 1e-9, "a player's figure stands where they are drawn, at their own height");
const first = [...list];
remotes[0].held.x = 15;
const again = people();
ok(again === list && again.every((p, i) => p === first[i]) && again[2].x === 15, "the next frame moves the same objects instead of making new ones");
remotes.length = 0;
ok(people().length === 3, "a player who left casts nothing");

process.exit(bad ? 1 : 0);
