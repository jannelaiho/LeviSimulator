// Plays a phone page as a person does, for step files and one-off scripts: lib.thumbs(page) (docs/agent-testing-run.md).
import fs from "node:fs";
import path from "node:path";
import { OUT, sleep, syntheticFinger, until } from "../lib.mjs";
import { listenTo } from "./listen.mjs";
import { toasts } from "./play.mjs";
import { buttonWords, installFilmClock, installRecorder, installThumbs } from "./thumbsPage.mjs";

const SIM_HZ = 60;
const wav = (pcm, rate) => {
  const head = Buffer.alloc(44);
  head.write("RIFF", 0);
  head.writeUInt32LE(36 + pcm.length, 4);
  head.write("WAVEfmt ", 8);
  head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20);
  head.writeUInt16LE(1, 22);
  head.writeUInt32LE(rate, 24);
  head.writeUInt32LE(rate * 2, 28);
  head.writeUInt16LE(2, 32);
  head.writeUInt16LE(16, 34);
  head.write("data", 36);
  head.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([head, pcm]);
};

const clockNote = (seconds, { ahead, gap }) => {
  const off = (ms) => Math.abs(ms) > 1000;
  const notes = [];
  if (off(ahead)) notes.push(`${seconds} s of film took ${(seconds - ahead / 1000).toFixed(1)} s of real time`);
  if (off(gap)) notes.push(`the game's server clock is now ${(Math.abs(gap) / 1000).toFixed(1)} s ${gap > 0 ? "ahead" : "behind"}`);
  return notes.length ? ` (${notes.join("; ")})` : "";
};

async function contactSheet(page, frames, { fps, cols, width }) {
  const paper = await page.context().browser().newPage();
  try {
    const cells = frames.map((f, i) => `<div><img src="data:image/jpeg;base64,${f.toString("base64")}"><b>${(i / fps).toFixed(2)}</b></div>`);
    const css = `body{margin:0;display:grid;grid-template-columns:repeat(${cols},${width}px)}div{position:relative}img{width:100%;display:block}b{position:absolute;left:3px;bottom:2px;color:red;font:12px sans-serif}`;
    await paper.setViewportSize({ width: cols * width, height: 100 });
    await paper.setContent(`<style>${css}</style>${cells.join("")}`);
    await paper.evaluate(() => Promise.all([...document.images].map((i) => i.decode())));
    return await paper.screenshot({ type: "jpeg", quality: 85, fullPage: true });
  } finally {
    await paper.close();
  }
}

/** Films and recordings go to `dir`. */
export async function thumbs(page, { dir = path.join(OUT, "playtest") } = {}) {
  fs.mkdirSync(dir, { recursive: true });
  await page.evaluate(installFilmClock);
  await page.evaluate(`window.__finger = ${syntheticFinger}`);
  await page.evaluate(`window.__buttonWords = ${buttonWords}`);
  await page.evaluate(installThumbs);
  await toasts(page);

  const finish = async (seconds) => {
    const until = Date.now() + seconds * 1000;
    while (Date.now() < until) {
      const end = await page.evaluate(() => window.__thumbs.end);
      if (end) return end;
      await sleep(100);
    }
    await page.evaluate(() => window.__thumbs.done("time"));
    return "time ran out";
  };
  const find = (selector, text) => page.evaluate(([selector, text]) => window.__thumbs.button(selector, text), [selector, text]);
  const offered = () =>
    page.evaluate(() =>
      [...document.querySelectorAll(".tc .b")]
        .filter((e) => e.getBoundingClientRect().width && e.innerText.trim())
        .map((e) => e.innerText.replace(/\s+/g, " ").trim()),
    );

  const hands = {
    /** Walks round walls to a point with the stick, turning the camera with the other thumb. `wait: false` returns at once. */
    async walk({ x, z }, { stop = 1, push = 1, camera = true, seconds = 60, wait = true } = {}) {
      const { points, short } = await page.evaluate(
        ([x, z, stop]) => {
          const { walk } = window.__play;
          walk.to = [x, z];
          walk.stop = stop;
          walk.plan();
          return { points: walk.points, short: walk.short };
        },
        [x, z, stop],
      );
      await page.evaluate(([line, how]) => window.__thumbs.walk(line, how), [points, { stop, push, camera }]);
      if (!wait) return "walking";
      const end = await finish(seconds);
      return end === "there" && short ? `ended ${short.toFixed(1)} m short` : end;
    },
    /** Skis, or drives what the player sits in, along [x, z] points; `top` is in m/s. */
    async ride(line, { top = 13, seconds = 60, wait = true } = {}) {
      await page.evaluate(([line, top]) => window.__thumbs.ride(line, { top }), [line, top]);
      return wait ? finish(seconds) : "riding";
    },
    /** Lifts the thumbs, and says how the walk or ride had gone so far. */
    stop: () =>
      page.evaluate(() => {
        const end = window.__thumbs.end ?? "still going";
        window.__thumbs.done("stopped");
        return end;
      }),
    /** Waits until `condition` holds in the page, and throws what did not happen when it never does. */
    async sees(what, condition, seconds = 10) {
      if (!(await until(page, condition, null, seconds * 1000))) throw new Error(`${what}: did not happen`);
    },
    /** Brakes to a stop and gets out of the car. */
    async getOut() {
      await page.evaluate(() => window.__thumbs.brake());
      await finish(20);
      return hands.act("", 8);
    },
    /** Taps the first button shown that matches, and gives its size, its text and what covers its middle. */
    async tap(selector, text = null) {
      const b = await find(selector, text);
      if (!b) throw new Error(`tap: no ${selector} ${text ?? ""} on the screen, which offers ${JSON.stringify(await offered())}`);
      await page.touchscreen.tap(b.x, b.y);
      await sleep(250);
      return b;
    },
    /** Waits until the action button says `text`, then taps it. */
    async act(text, seconds = 4) {
      const until = Date.now() + seconds * 1000;
      while (Date.now() < until && !(await find(".tc-e", text))) await sleep(200);
      return (await hands.tap(".tc-e", text)).text;
    },
    /** Taps a slice of the open wheel by its id, such as "airport:bus". */
    async pick(id) {
      const ids = await page.evaluate(() => (window.__levi.choice.info.open ? window.__levi.choice.info.ids : []));
      if (!ids.includes(id)) throw new Error(`pick: the wheel offers ${JSON.stringify(ids)}, not ${id}`);
      return hands.tap(`.rwheel.choice .slot[data-i="${ids.indexOf(id)}"] .lb`);
    },
    offered,
    /** Frame lengths and script time in ms since the last call, and what the graphics card holds. */
    vitals: () =>
      page.evaluate(() => {
        const at = (all, part) => Math.round([...all].sort((a, b) => a - b)[Math.min(all.length - 1, Math.floor(all.length * part))] ?? 0);
        const { lengths, script } = window.__film;
        const { memory } = window.__gfx.renderer.info;
        const seen = {
          frames: lengths.length,
          frame: { half: at(lengths, 0.5), slowest1in100: at(lengths, 0.99), worst: at(lengths, 1) },
          script: { half: at(script, 0.5), slowest1in100: at(script, 0.99), worst: at(script, 1), over50: script.filter((v) => v > 50).length },
          shapes: memory.geometries,
          pictures: memory.textures,
          elements: document.getElementsByTagName("*").length,
        };
        lengths.length = script.length = 0;
        return seen;
      }),
    /** Films the screen with its buttons, stepping the game's clock so that no frame is lost; gives the sheet's file. */
    async film(name, { seconds = 6, fps = 4, cols = 6, width = 420 } = {}) {
      const frames = [];
      const steps = Math.round(SIM_HZ / fps / 2);
      const shadowless = (on) =>
        page.evaluate((on) => {
          const sheet = document.getElementById("e2e-no-shadows");
          if (sheet) sheet.disabled = !on;
        }, on);
      let clocks;
      await shadowless(false);
      await page.evaluate(() => window.__film.start());
      try {
        await page.evaluate(async () => {
          window.__e2eDraw = 1;
          await window.__film.tick(1);
        });
        await page.screenshot({ type: "jpeg", scale: "css" }); // the first picture still shows what was drawn before the film
        for (let i = 0; i < seconds * fps; i++) {
          await page.evaluate(
            async ([steps, ms]) => {
              for (let k = 1; k <= steps; k++) {
                if (k === steps) window.__e2eDraw = 1;
                await window.__film.tick(ms);
              }
            },
            [steps, 1000 / fps / steps],
          );
          frames.push(await page.screenshot({ type: "jpeg", quality: 80, scale: "css" }));
        }
      } finally {
        clocks = await page.evaluate(() => window.__film.stop());
        await shadowless(true);
      }
      const file = path.join(dir, `${name}.jpg`);
      fs.writeFileSync(file, await contactSheet(page, frames, { fps, cols, width }));
      return file + clockNote(frames.length / fps, clocks);
    },
    /** Records the game's sound in real time while `during` runs: the file, its loudness and its clicks. */
    async record(name, during) {
      await page.evaluate(installRecorder);
      await page.evaluate(() => window.__recorder.start());
      let result;
      let sound;
      try {
        result = await during();
      } finally {
        sound = await page.evaluate(() => window.__recorder.stop());
      }
      const pcm = Buffer.from(sound.samples, "base64");
      const file = path.join(dir, `${name}.wav`);
      fs.writeFileSync(file, wav(pcm, sound.rate));
      return { result, file, ...listenTo(new Int16Array(pcm.buffer.slice(pcm.byteOffset, pcm.byteOffset + pcm.length)), sound.rate) };
    },
  };
  return hands;
}
