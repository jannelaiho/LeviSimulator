// (radio) Radio Poronkusema, two clients: in one car (A drives, B rides along) both hear the same item, the same song
// and the same bar, within the sync tolerance; K toggles the car radio; a crash cuts it for a moment; in a radio
// venue (a rental shop by day) both hear it again, in sync; walking away from everything stops the feed.
// Sync is measured as the HEARD song position (output latency compensated) at a common wall-clock instant.
import { chromium } from "playwright";
import { GPU_ARGS, sleep, check, finish, skip, needRealTime, until, watchErrors, checkNoErrors, boot, sharedClock, worldTo } from "../lib.mjs";
const browser = await chromium.launch({ args: [...GPU_ARGS, "--autoplay-policy=no-user-gesture-required"] });
async function player() {
  const ctx = await browser.newContext({ viewport: { width: 1000, height: 600 } });
  const page = watchErrors(await ctx.newPage());
  await boot(page, { online: true });
  await sharedClock(page);
  return page;
}
const [A, B] = await Promise.all([player(), player()]);
await needRealTime(browser, [A, B], "radio");
const running = await Promise.all([A, B].map((P) => until(P, () => window.__leviAudio.state === "running" && !!window.__leviRadio, null, 15000)));
if (!running[0] || !running[1]) await skip(browser, "radio: no running AudioContext (no audio output device), nothing to measure");
await Promise.all([worldTo(A, 10.5 * 60), worldTo(B, 10.5 * 60)]);

const ri = (P) => P.evaluate(() => ({ ...window.__leviRadio.info, wall: Date.now() }));
/** heard song position minus wall time: equal on both clients when they are in sync (same machine clock) */
const phase = (r) => r.songPos - (r.wall - 1.7e12) / 1000;
async function syncMs(what) {
  // sample a few times while a song plays on both; report the median difference
  const ds = [];
  for (let i = 0; i < 5; i++) {
    const [a, b] = await Promise.all([ri(A), ri(B)]);
    if (a.songPos > 0 && b.songPos > 0 && a.item === b.item) ds.push((phase(a) - phase(b)) * 1000);
    await sleep(400);
  }
  ds.sort((x, y) => x - y);
  const med = ds.length ? ds[Math.floor(ds.length / 2)] : null;
  const [a, b] = await Promise.all([ri(A), ri(B)]);
  console.log(
    `${what}: A ${a.item} "${a.song}" ${a.songPos}s lag ${a.lagMs} ms · B ${b.item} "${b.song}" ${b.songPos}s lag ${b.lagMs} ms · diffs ${ds.map((d) => d.toFixed(1)).join(" ")} ms`,
  );
  return { a, b, med };
}
// a song must be on air for the position check: seek both to just before the next song (same debug shift)
async function toSong() {
  const shift = await A.evaluate(() => {
    window.__leviRadio.seek("song", 1);
    return window.__leviRadio.debugShift;
  });
  await B.evaluate((s) => {
    window.__leviRadio.debugShift = s;
  }, shift);
  await sleep(4000);
}

// ---- one car: A drives, B rides along
const car = await A.evaluate(() => {
  const L = window.__levi,
    p = L.state.player;
  L.commands.push({ type: "drive", cmd: { a: "enterNpc", kind: "car", x: p.x + 3, z: p.z, yaw: p.yaw, color: "#2e8cc0" } });
  return { x: p.x + 3, z: p.z, yaw: p.yaw };
});
await until(A, () => window.__levi.state.player.mode === "drive", null, 10000);
const aId = await A.evaluate(() => window.__leviNet.selfId);
await B.evaluate(
  ([c, id]) => {
    window.__levi.commands.push({ type: "drive", cmd: { a: "hopIn", driver: id, nick: "A", kind: "car", seat: 1, x: c.x, y: 0, z: c.z, yaw: c.yaw } });
  },
  [car, aId],
);
const rode = await until(B, () => window.__levi.state.player.mode === "drive" && !!window.__levi.state.drive.ride, null, 10000);
check(!!rode, "B rides along in A's car");
const onA = await until(A, () => window.__leviRadio.info.car > 0.1, null, 8000);
const onB = await until(B, () => window.__leviRadio.info.car > 0.1, null, 8000);
check(!!onA && !!onB, "the car radio is on by default for the driver and the passenger");
await toSong();
const s1 = await syncMs("in the car");
check(s1.a.item === s1.b.item && s1.a.song === s1.b.song && !!s1.a.song, `same song for both: "${s1.a.song}"`);
check(s1.med !== null && Math.abs(s1.med) < 40, `same position in the song (${s1.med?.toFixed(1)} ms apart)`);
// K toggles (low -> loud -> off -> low)
const vols = [];
for (let i = 0; i < 3; i++) {
  await A.keyboard.press("KeyK");
  await sleep(300);
  vols.push(await A.evaluate(() => window.__leviRadio.pref.vol));
}
check(vols.join() === "2,0,1", `K cycles the radio: loud, off, low (${vols.join()})`);
// a crash cuts the radio for a moment
await A.evaluate(() => {
  window.__levi.state.record.crashes++;
});
await sleep(200);
const cut = await A.evaluate(() => window.__leviRadio.car.cut.gain.value);
await sleep(2200);
const back = await A.evaluate(() => window.__leviRadio.car.cut.gain.value);
check(cut < 0.1 && back > 0.7, `a crash cuts the radio for a moment (${cut.toFixed(2)} -> ${back.toFixed(2)})`);

// ---- one radio venue (the rental shop at 10:30): both inside
await A.evaluate(() => window.__levi.commands.push({ type: "drive", cmd: { a: "exit" } }));
await B.evaluate(() => window.__levi.commands.push({ type: "drive", cmd: { a: "hopOut" } }));
await Promise.all([
  until(A, () => window.__levi.state.player.mode !== "drive", null, 8000),
  until(B, () => window.__levi.state.player.mode !== "drive", null, 8000),
]);
const vid = await A.evaluate(() => {
  const L = window.__levi;
  const v = L.world.features.venues
    .filter((q) => q.kind === "rental" && L.interiors.layout(q.id))
    .sort((a, b) => Math.hypot(a.door[0] + 1450, a.door[1] + 1800) - Math.hypot(b.door[0] + 1450, b.door[1] + 1800))[0];
  return v?.id ?? null;
});
check(!!vid, `a rental shop to stand in (${vid})`);
if (vid) {
  for (const P of [A, B]) {
    await P.evaluate((id) => {
      const L = window.__levi,
        v = L.world.features.venues.find((q) => q.id === id);
      L.commands.push({ type: "teleport", x: v.door[0], z: v.door[1] });
    }, vid);
    await sleep(1200);
    await P.evaluate((id) => window.__levi.commands.push({ type: "enter", venueId: id }), vid);
  }
  const inA = await until(A, () => !!window.__levi.state.interior && window.__leviRadio.info.venue > 0.1, null, 10000);
  const inB = await until(B, () => !!window.__levi.state.interior && window.__leviRadio.info.venue > 0.1, null, 10000);
  check(!!inA && !!inB, "the radio plays inside the rental shop for both");
  const own = await A.evaluate(() => window.__leviAudio.nowPlaying.filter((q) => q.inside && q.key).length);
  check(own === 0, "the shop's own playlist gives way to the radio");
  await toSong();
  const s2 = await syncMs("in the shop");
  check(s2.med !== null && Math.abs(s2.med) < 40 && s2.a.song === s2.b.song, `same song, same position in the shop (${s2.med?.toFixed(1)} ms apart)`);
}
// ---- nothing to hear: the feed stops
await A.evaluate(() => {
  const L = window.__levi;
  L.commands.push({ type: "exit" });
});
await sleep(1500);
await A.evaluate(() => {
  const L = window.__levi;
  L.commands.push({ type: "teleport", x: 1500, z: -1500 });
});
const idle = await until(A, () => !window.__leviRadio.info.active, null, 12000);
check(!!idle, "out in the forest with no radio around: nothing is synthesised");
checkNoErrors("A", A);
checkNoErrors("B", B);
await finish(browser);
