// The loudness and the clicks that the daily play-test reads from a recording of the game.
import { listenTo } from "./e2e/helpers/listen.mjs";

const RATE = 8000;
let bad = 0;
const ok = (good, what) => {
  console.log(`${good ? "ok  " : "FAIL"} ${what}`);
  if (!good) bad++;
};
const sound = (seconds, at) => Int16Array.from({ length: RATE * seconds }, (_, i) => at(i));

const silent = listenTo(
  sound(1, () => 0),
  RATE,
);
ok(silent.loudness === "-100 -100 -100 -100" && silent.clicks === 0, "silence is -100 dB four times a second, without clicks");

const tone = (level) => (i) => Math.round(Math.sin((i * 2 * Math.PI * 200) / RATE) * 32767 * level);
const steady = listenTo(sound(1, tone(0.5)), RATE);
ok(steady.loudness === "-9 -9 -9 -9" && steady.clicks === 0, "a steady tone at half height is -9 dB, without clicks");

const cut = listenTo(
  sound(1, (i) => (i < RATE / 2 ? 16000 : 0)),
  RATE,
);
ok(cut.clicks === 1, "a sound cut off at once is one click");
ok(cut.loudness.endsWith("-100 -100"), "the hole after it shows in the loudness");

process.exit(bad ? 1 : 0);
