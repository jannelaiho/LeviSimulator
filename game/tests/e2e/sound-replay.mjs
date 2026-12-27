// Plays a file of recorded sound calls (lib.saveSounds) through the game's own sound code in an offline scene and prints how loud it is.
// sh tests/e2e/gate.sh node tests/e2e/sound-replay.mjs FILE [--scene recorded|square|quiet|bar|club|cafe|hotel|restaurant] [--hour H] [--only all,sfx,ambience,music] [--window S] [--wav FILE]
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { chromium } from "playwright";
import { build } from "../helpers/build.mjs";
import { header, report, sceneOf } from "./helpers/soundLog.mjs";

const GAME = fileURLToPath(new URL("../..", import.meta.url));
const SETTLE_S = 4;
const USAGE = "sh tests/e2e/gate.sh node tests/e2e/sound-replay.mjs FILE [--scene NAME] [--hour H] [--only all,sfx,ambience,music] [--window S] [--wav FILE]";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    scene: { type: "string", default: "recorded" },
    hour: { type: "string" },
    only: { type: "string", default: "all" },
    window: { type: "string", default: "10" },
    wav: { type: "string" },
  },
});
const fail = (text) => {
  console.error(text);
  process.exit(2);
};
if (positionals.length !== 1) fail(USAGE);
const replay = JSON.parse(readFileSync(positionals[0], "utf8"));
if (!Array.isArray(replay.events) || !(replay.seconds > 0)) fail(`${positionals[0]} is not a file written by lib.saveSounds`);
const windowS = Number(values.window);
if (!(windowS > 0)) fail("--window takes seconds");
const mixes = values.only.split(",");
const badMix = mixes.find((m) => !["all", "sfx", "ambience", "music"].includes(m));
if (badMix) fail(`--only takes all, sfx, ambience or music, not "${badMix}"`);
const features = JSON.parse(readFileSync(`${GAME}public/world/features.json`, "utf8"));
let scene;
try {
  scene = sceneOf(values.scene, replay, features);
} catch (e) {
  fail(e.message);
}
if (values.hour !== undefined) {
  if (!(Number(values.hour) >= 0 && Number(values.hour) < 24)) fail("--hour takes an hour of the day, such as 23.9");
  scene.minute = Number(values.hour) * 60;
}

// effects live beside their features, so every file that defines one is loaded
const effectFiles = [`${GAME}src`, `${GAME}../places`].flatMap((dir) =>
  readdirSync(dir, { recursive: true })
    .filter((f) => f.endsWith(".ts"))
    .map((f) => `${dir}/${f}`)
    .filter((f) => /\bdefSfx\(/.test(readFileSync(f, "utf8"))),
);
const bundle = await build({
  stdin: {
    contents: `
      ${effectFiles.map((f) => `import ${JSON.stringify(f)};`).join("\n")}
      export { GameAudio } from "./src/audio/index.ts";
      export { DEFAULT_SETTINGS } from "./src/audio/engine.ts";
      export { hasSfx } from "./src/audio/sfx.ts";
      export { wavBase64 } from "./src/audio/wav.ts";
      export { newState } from "./src/sim/state.ts";
      export { TIME_SCALE } from "./src/sim/timeScale.ts";
      export { wx } from "./src/weather/state.ts";
      export { loudness, smallSpeaker } from "./tests/helpers/loudness.mjs";`,
    resolveDir: GAME,
    loader: "ts",
  },
  bundle: true,
  format: "iife",
  globalName: "S",
  define: { "import.meta.env": '{"DEV":false}', "import.meta.glob": "__glob" },
  banner: { js: "var __glob = () => ({});" },
  loader: { ".bin": "empty", ".css": "text" },
  write: false,
  logLevel: "error",
});

const browser = await chromium.launch();
const page = await browser.newPage();
page.on("pageerror", (e) => console.error(`page error: ${e.message}`));
await page.route("**/*", (r) => r.fulfill({ contentType: "text/html", body: "<body>" }));
await page.goto("http://localhost/");
await page.addScriptTag({ content: bundle.outputFiles[0].text });

console.log(header(values.scene, scene, replay));
let failed = false;
for (const only of mixes) {
  const r = await page.evaluate(
    async ({ features, replay, scene, only, windowS, settleS, wantWav }) => {
      const S = window.S;
      const RATE = 24000;
      const FPS = 30;
      const LOUDEST_S = 0.4;
      const GROUND = 200;
      const NEVER = 1e9;
      let seed = 5;
      Math.random = () => {
        seed = (seed + 0x6d2b79f5) | 0;
        let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };

      const s = S.newState(0, 0, 1);
      const p = s.player;
      Object.assign(p, { x: scene.x, z: scene.z, y: GROUND, mode: scene.venue ? "inside" : "walk", venueId: scene.venue, onRoad: scene.crowd > 0 });
      s.interior = null;
      s.stats.hangover = 0;
      s.time = 1440 + scene.minute - (replay.events[0]?.at ?? 0) * S.TIME_SCALE;
      S.wx.windGain = 1;
      const bodies = Array.from({ length: scene.crowd }, (_, i) => ({ x: p.x + Math.cos(i) * (4 + i), z: p.z + Math.sin(i) * (4 + i), y: GROUND, role: null }));
      const info = { playing: true, npcs: scene.crowd ? { ctx: { bodies }, vehicles: { list: [], police: null } } : null };
      const world = { features, heightAt: () => GROUND };
      const ear = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, p.x, p.y + 2, p.z + 4, 1];
      const camera = { matrixWorld: { elements: ear } };

      const ctx = new OfflineAudioContext(2, RATE * replay.seconds, RATE);
      const audio = new S.GameAudio();
      audio.setSettings(only === "all" ? S.DEFAULT_SETTINGS : { music: 0, sfx: 0, ambience: 0, [only]: S.DEFAULT_SETTINGS[only] });
      await audio.attach(ctx);
      audio.e.setDuck(1, 0.01);
      audio.setScenarioTimers({ wallBase: 1764600000, loylyT: NEVER, forestT: NEVER, dogT: NEVER });

      const queue = [...replay.events].sort((a, b) => a.at - b.at);
      const refused = [];
      const unknown = [];
      let next = 0;
      let voices = 0;
      const play = audio.play.bind(audio);
      const silent = () => false;
      const tick = (t) => {
        s.time += S.TIME_SCALE / FPS;
        // the recording already holds the steps, laughs and glasses the game's own scene made
        audio.play = silent;
        audio.update(1 / FPS, s, camera, world, info);
        audio.play = play;
        for (; next < queue.length && queue[next].at <= t; next++) {
          const e = queue[next];
          const pos = e.rel ? { x: ear[12] + e.rel[0], y: ear[13] + e.rel[1], z: ear[14] + e.rel[2] } : null;
          if (!S.hasSfx(e.name)) unknown.push(e.name);
          else if (!audio.play(e.name, pos, e.opts)) refused.push({ name: e.name, at: e.at });
          voices = Math.max(voices, audio.voices);
        }
      };
      tick(0);
      for (let i = 1; i / FPS < replay.seconds - 0.05; i++)
        ctx.suspend(i / FPS).then(() => {
          tick(i / FPS);
          ctx.resume();
        });
      const rendered = await ctx.startRendering();

      const full = [0, 1].map((c) => rendered.getChannelData(c));
      const small = full.map((x) => S.smallSpeaker(x, RATE));
      const from = (channels, a, b) =>
        S.loudness(
          channels.map((x) => x.subarray(RATE * a, b === undefined ? undefined : RATE * b)),
          RATE,
          LOUDEST_S,
        );
      const windows = (channels) => {
        const out = [];
        for (let a = settleS; a < replay.seconds; a += windowS) out.push(from(channels, a, Math.min(a + windowS, replay.seconds)));
        return out;
      };
      return {
        whole: from(full, settleS),
        phone: from(small, settleS),
        windows: windows(full),
        phoneWindows: windows(small),
        asked: queue.length - unknown.length,
        refused,
        unknown,
        voices,
        wav: wantWav ? S.wavBase64(rendered) : null,
      };
    },
    { features, replay, scene, only, windowS, settleS: SETTLE_S, wantWav: !!values.wav },
  );
  for (const line of report(only, r, windowS, SETTLE_S)) console.log(line);
  if (r.unknown.length) failed = true;
  if (r.wav) {
    const file = mixes.length > 1 ? values.wav.replace(/(\.wav)?$/, `-${only}.wav`) : values.wav;
    writeFileSync(file, Buffer.from(r.wav, "base64"));
    console.log(`  saved ${file}`);
  }
}
await browser.close();
process.exit(failed ? 1 : 0);
