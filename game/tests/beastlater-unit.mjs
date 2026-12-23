import { readFileSync } from "node:fs";
import { build } from "./helpers/build.mjs";

globalThis.localStorage = { getItem: () => null, setItem() {} };
globalThis.location = { search: "", hash: "", href: "http://localhost/" };
let online = false;
globalThis.fetch = async (url) => {
  if (!online) return new Response("", { status: 404 });
  return new Response(readFileSync(new URL(`../src/npc/beast/${String(url).split("/").pop()}`, import.meta.url)));
};
const out = await build({
  stdin: {
    contents: `export * from "./src/npc/beast/data.ts";
      export { BeastBatch } from "./src/npc/beast/batch.ts";
      export { newBeastPose } from "./src/npc/beast/pose.ts";
      export { BEASTS, TITLE_BEASTS } from "./src/npc/beast/list.ts";
      export { Color, Matrix4 } from "three";`,
    resolveDir: process.cwd(),
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
  define: { "import.meta.url": '"file:///x/"' },
});
const M = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);
let failed = 0;
const ok = (condition, message) => {
  console.log(`${condition ? "PASS" : "FAIL"} ${message}`);
  if (!condition) failed++;
};
const coat = Array.from({ length: 8 }, () => new M.Color());
const drawn = (batch) => {
  batch.begin();
  batch.add(new M.Matrix4(), M.newBeastPose(), coat);
  batch.end();
  return batch.group.children.filter((m) => m.visible).length;
};

const moose = new M.BeastBatch("moose", 2, "moose");
const gone = new M.BeastBatch("bear", 2, "bear");
gone.dispose();
ok(drawn(moose) === 0 && !M.allBeastsHere(), "an animal whose body is on its way is not drawn, and nothing breaks");
const refused = await M.loadOtherBeasts().then(
  () => false,
  () => true,
);
ok(refused && !M.allBeastsHere(), "a failed load is reported");
let asked = 0;
const answer = globalThis.fetch;
globalThis.fetch = (url) => (asked++, answer(url));
const askedIn = async (dt) => {
  asked = 0;
  M.askForBeasts(dt);
  await new Promise((r) => setTimeout(r, 20));
  return asked > 0;
};
const asks = [await askedIn(0.1), await askedIn(5), await askedIn(6)];
ok(asks.join() === "true,false,true", `the webcams ask again some seconds after a failure (${asks})`);
await new Promise((r) => setTimeout(r, 20));
online = true;
await M.loadBeasts(M.TITLE_BEASTS);
ok(drawn(new M.BeastBatch("reindeer", 1, "deer")) === 1 && !M.allBeastsHere(), "the title screen's animals come first");
await M.loadOtherBeasts();
ok(M.allBeastsHere(), "the next try brings all the others");
ok(drawn(moose) === 1, "an animal made before its body came is drawn with it");
ok(gone.group.children.length === 0, "one thrown away meanwhile stays away");
process.exit(failed ? 1 : 0);
