// (sled) sledhill, part 1 of 5: take a toboggan from the rack (E; on the wire), sit at the top of a lane (E), push
// off (W): through the speed trap at a sane speed, stops in the run-out, you stand up with the sled; heels in (S)
// is slower.
// (The parts of the old tests/sledhill.mjs: sledhill-run, sledhill-tube, sledhill-kids, sledhill-flow, sledhill-mp;
// shared setup in helpers/sledhill.mjs. Without SLEDHILL_ENABLED every part is skipped.)
import { check, finish, until, shot, sleep } from "../lib.mjs";
import { errorsOk } from "../helpers/part.mjs";
import { openSled } from "../helpers/sledhill.mjs";
const { browser, page, ev, sd, tp, pushOff, rideOut, upright, fast } = await openSled();
const prompt = () => ev(() => document.body.innerText);
void prompt;

// ---- the rack: E takes a toboggan
await tp(-8, -7.4);
check(await until(page, () => /Take a toboggan/.test(document.body.innerText), null, 8000), "at the rack the E prompt offers a toboggan");
await page.keyboard.press("KeyE");
await until(page, () => !!window.__levi.sled.carry, null, 3000);
let d = await sd();
check(d.carrying === "toboggan" && d.mode === "walk", `E takes a toboggan (carrying ${d.carrying})`);
check(
  await ev(() => {
    const v = window.__leviNet.sledBits?.() ?? 0;
    return (v & 0xf00000) === 0x600000 && (v & 2) === 2;
  }),
  "the wire carries the sled (vcol 0x600000, carried bit)",
);

// ---- sit at the top of the family lane, push off, through the trap, stop in the run-out
await tp(1.5, -3.5);
await until(page, () => /Sit on the toboggan/.test(document.body.innerText), null, 5000);
await page.keyboard.press("KeyE");
await until(page, () => window.__levi.sled.riding, null, 3000);
await sleep(800);
d = await sd();
check(d.riding && d.speed < 0.1, `E sits down at the gate, heels in (speed ${d.speed.toFixed(2)})`);
await pushOff();
await fast(4);
await until(page, () => window.__levi.sled.debug().s > 40, null, 15000);
await shot(page, "toboggan_run");
await rideOut();
d = await sd();
const tob = { kmh: d.lastKmh, dist: d.lastDist };
check(d.lastKmh > 33 && d.lastKmh < 56, `toboggan through the speed trap: ${d.lastKmh.toFixed(1)} km/h`);
check(d.lastDist > 15 && d.lastDist < 50, `toboggan run-out: ${d.lastDist.toFixed(1)} m`);
check(d.mode === "walk" && d.carrying === "toboggan", "stopped: you stand up with the sled");
console.log("toboggan", JSON.stringify(tob));

// ---- heels in all the way down: slower, shorter
await upright();
await ev(() => window.__levi.sled.start(0, 0));
await pushOff();
await page.keyboard.down("KeyS");
await rideOut();
await page.keyboard.up("KeyS");
d = await sd();
check(d.lastKmh < tob.kmh - 10, `S (heels in) is slower: ${d.lastKmh.toFixed(1)} km/h vs ${tob.kmh.toFixed(1)}`);

errorsOk("offline", page, true); // the old sledhill's offline console-error check (the other offline parts guard it)
await finish(browser);
