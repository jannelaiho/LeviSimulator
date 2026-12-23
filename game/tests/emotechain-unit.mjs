import { build } from "esbuild";
import { installBrowserStubs, noop } from "./helpers/browser.mjs";

installBrowserStubs();
let clock = 5000;
performance.now = () => clock;
const out = await build({
  stdin: {
    contents: `export { Wheels } from "./src/player/wheels.ts"; export { newPose } from "./src/npc/rig.ts";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  nodePaths: [new URL("../node_modules", import.meta.url).pathname],
  write: false,
  logLevel: "silent",
  plugins: [
    {
      name: "no-menu",
      setup(b) {
        b.onResolve({ filter: /\/tabWheel$/ }, () => ({ path: "tabWheel", namespace: "stub" }));
        b.onLoad({ filter: /.*/, namespace: "stub" }, () => ({ contents: "export class TabWheel {}" }));
      },
    },
  ],
});
const { Wheels, newPose } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const state = { player: { mode: "walk", grounded: true, speed: 0 }, stats: {} };
const asked = [];
const avatar = {
  emote: (_t, mode, time) => {
    asked.push([mode, time]);
    return 16;
  },
};
const wheels = new Wheels({
  controls: {},
  avatar,
  npcs: { nearestTalkable: () => null, bubbles: { say: noop } },
  interiors: { chatBubble: () => true },
  net: { id: {} },
  rig: { yaw: 0, pitch: 0 },
  commands: [],
  getState: () => state,
  toast: noop,
});
ok(avatar.emote(newPose(), "walk", 3) === 16 && avatar.emote(newPose(), "ski", 4) === 16, "a pose set before the wheels still shows");
ok(
  JSON.stringify(asked) ===
    JSON.stringify([
      ["walk", 3],
      ["ski", 4],
    ]),
  "and gets the mode and the time",
);
wheels.start(1);
asked.length = 0;
const wave = avatar.emote(newPose(), "walk", 5);
ok(wheels.emote === 1 && wave !== null && asked.length === 0, "an emote from the wheel goes first");
const sent = () => wheels.o.net.emoteBits() !== 0;
ok(sent(), "and friends are told");
clock += 1000;
wheels.start(1);
ok(!sent(), "the same emote again leaves a short gap, so that friends see it start over");
clock += 300;
ok(sent(), "and is sent again after it");
wheels.stop();
ok(avatar.emote(newPose(), "walk", 6) === 16, "and hands back afterwards");
avatar.emote = null;
new Wheels({ ...wheels.o, avatar });
ok(avatar.emote(newPose(), "walk", 7) === null, "with no pose before it, nothing shows");
process.exit(bad ? 1 : 0);
