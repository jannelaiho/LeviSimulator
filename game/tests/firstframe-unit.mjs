import { build } from "./helpers/build.mjs";

const out = await build({
  stdin: {
    contents: `export { spawnYaw } from "./src/boot/spawnFacing.ts"; export { promptHtml } from "./src/ui/promptHtml.ts";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "neutral",
  write: false,
  logLevel: "silent",
});
const { spawnYaw, promptHtml } = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};
const near = (a, b) => Math.abs(a - b) < 1e-9;

const hotel = { x: 0, z: 0, door: [10, 0] };
const far = { x: 100, z: 100, door: [100, 90] };
for (const [door, label] of [
  [[10, 0], "east"],
  [[0, -10], "north"],
  [[-7, 7], "south-west"],
]) {
  const v = { ...hotel, door };
  const out = Math.hypot(door[0], door[1]);
  const spawn = { x: door[0] * (1 + 3 / out), z: door[1] * (1 + 3 / out) };
  const yaw = spawnYaw([far, v], spawn);
  const fwd = [-Math.sin(yaw), -Math.cos(yaw)];
  ok(near(fwd[0], -door[0] / out) && near(fwd[1], -door[1] / out), `door ${label}: the player faces the door`);
  const cam = [spawn.x + Math.sin(yaw) * 4, spawn.z + Math.cos(yaw) * 4];
  ok(Math.hypot(cam[0], cam[1]) > Math.hypot(spawn.x, spawn.z), `door ${label}: the camera stands farther out than the player`);
}
ok(spawnYaw([far], { x: 0, z: 0 }) === 0, "no door within 15 m: yaw 0");

const line = "<b>E</b> Enter Sokkelo Hotel Levi (your hotel) · <b>Hold E</b> Pick up a snow shovel";
const desk = promptHtml(line, true);
ok(
  desk ===
    '<span class="pc"><b>E</b> Enter Sokkelo Hotel Levi <span class="pd">your hotel</span></span><span class="pc-sep"> · </span><span class="pc"><b>Hold E</b> Pick up a snow shovel</span>',
  `desktop: one block per action (${desk})`,
);
ok(promptHtml(line, false) === line, "touch: the markup stays flat, split by ' · '");
ok(promptHtml("<b>E</b> Sit", true) === "<b>E</b> Sit", "a single action gets no wrapper");
ok(
  !promptHtml("Ice slalom: gate 3/11 · 24.5 s", true).includes("pc") &&
    promptHtml("<b>E</b>: Talk · <b>Hold E</b>: invite · give", true).includes("Invite · give</span>"),
  "a dot inside one action stays a dot; only the next key starts a new block",
);
ok(
  promptHtml("<b>E</b>: Sit · <b>WASD</b>: stand up", true).includes('<b>WASD</b><i class="kc-sep">:</i> Stand up'),
  "WASD is a key and the words after a key start with a capital",
);
ok(
  promptHtml("Change the music (now: Reggae (Dub Mix))", true) === 'Change the music <span class="pd">now: Reggae (Dub Mix)</span>',
  "a detail with a name in brackets is one detail",
);
ok(promptHtml("Skis off (then <b>E</b> again)", true) === "Skis off (then <b>E</b> again)", "brackets around a key stay brackets");
ok(
  promptHtml("<b>POLIISI!</b> Stop (<b>S</b>) · or floor it (bad idea)", true).endsWith('or floor it <span class="pd">bad idea</span>'),
  "a detail in brackets is set apart on a line without an action too",
);
ok(promptHtml("<b>Wheel</b> zoom", true) === "<strong>Wheel</strong> zoom", "a bold word that is not a key becomes strong");
ok(promptHtml("<b>F</b>: Punch", true) === '<b>F</b><i class="kc-sep">:</i> Punch', "a key followed by a colon keeps its separator");

console.log(bad ? `SOME FAILED (${bad})` : "ALL OK");
process.exit(bad ? 1 : 0);
