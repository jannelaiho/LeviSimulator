// Conga line, two clients: A starts a conga, B walks up and joins, A leads, B follows; B leaves; A stops.
// The party hour comes from the debug world clock (online, state.time is locked to the shared clock).
import { chromium } from "playwright";
import { GPU_ARGS, sleep, check, finish, until, shot, watchErrors, checkNoErrors, boot, sharedClock, worldTo } from "../lib.mjs";
const browser = await chromium.launch({ args: GPU_ARGS });
async function player() {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const page = watchErrors(await ctx.newPage());
  await boot(page, { online: true });
  await sharedClock(page);
  return page;
}
const [A, B] = await Promise.all([player(), player()]);
const info = (P) => P.evaluate(() => JSON.stringify(window.__levi.conga.info));
const infoO = async (P) => JSON.parse(await info(P));
const ids = { A: await A.evaluate(() => window.__leviNet.selfId), B: await B.evaluate(() => window.__leviNet.selfId) };
console.log("ids", ids);
// après-ski hour (16:30) for both worlds
const tods = await Promise.all([worldTo(A, 16.5 * 60), worldTo(B, 16.5 * 60)]);
check(tods[0] && tods[1], "both worlds fast-forwarded to 16:30");
// A at an après bar, B a few metres behind A
const spot = await A.evaluate(() => {
  const L = window.__levi;
  const vs = L.world.features.venues.filter((v) => v.kind === "bar");
  vs.sort((a, b) => Math.hypot(a.door[0] + 1450, a.door[1] + 1800) - Math.hypot(b.door[0] + 1450, b.door[1] + 1800));
  const v = vs[0];
  const ox = v.door[0] - v.x,
    oz = v.door[1] - v.z,
    l = Math.hypot(ox, oz) || 1;
  const x = v.door[0] + (ox / l) * 7,
    z = v.door[1] + (oz / l) * 7,
    yaw = Math.atan2(-ox, -oz);
  L.commands.push({ type: "teleport", x, z, yaw });
  return { x, z, yaw };
});
const bSpot = { x: spot.x + Math.sin(spot.yaw) * 2.2, z: spot.z + Math.cos(spot.yaw) * 2.2, yaw: spot.yaw };
await B.evaluate(({ x, z, yaw }) => {
  window.__levi.commands.push({ type: "teleport", x, z, yaw });
}, bSpot);
// each sees the other standing at its spot
const near = ({ x, z }) => {
  const r = [...window.__leviNet.remotes.map.values()][0];
  return !!r?.cur && Math.hypot(r.cur.x - x, r.cur.z - z) < 0.5;
};
const placed = await Promise.all([until(A, near, bSpot, 15000), until(B, near, spot, 15000)]);
check(placed[0] && placed[1], "A at the bar door, B 2.2 m behind (each sees the other there)");
// A line ends by itself after 12 s standing still (STILL_END in src/player/conga.ts). A stands still until B has
// joined, and on a busy machine the steps before the join took longer than that, so the line had ended before B
// pressed E. The debug switch holds it until B is in the line; walking is tested after the join.
const keepLine = (on) =>
  A.evaluate((on) => {
    window.__levi.conga.holdStill = on;
  }, on);
await keepLine(true);
await A.evaluate(() => window.__levi.conga["start"](window.__levi.state));
const started = await until(A, () => window.__levi.conga.info.mode === 1, null, 5000);
const bSees = await until(B, (id) => window.__levi.conga.info.heads.includes(id), ids.A, 10000);
console.log("A", await info(A));
console.log("B sees heads", await info(B));
check(!!started, "A leads a conga (mode 1)");
check(!!bSees, "B sees A's conga line");
const prompt = (P) =>
  P.evaluate(
    () =>
      [...document.querySelectorAll("div")]
        .map((d) => d.textContent)
        .concat(window.__leviPromptAll?.() ?? "")
        .find((t) => /Join the conga|Leave the conga|Stop the conga/.test(t ?? "") && t.length < 120) ?? "",
  ); // (prompt2) + the full line (standing controls fade)
const joinPrompt = await until(
  B,
  () => [...document.querySelectorAll("div")].some((d) => /Join the conga/.test(d.textContent ?? "") && d.textContent.length < 120),
  null,
  8000,
);
console.log("B prompt:", await prompt(B));
check(!!joinPrompt, "B is offered 'Join the conga'");
await B.keyboard.press("KeyE");
const joined = await until(B, () => window.__levi.conga.info.mode === 3, null, 8000);
const inRoster = await until(A, (id) => window.__levi.conga.info.roster.includes(id), ids.B, 8000);
console.log("A after join", await info(A));
console.log("B after join", await info(B));
check(!!joined && !!inRoster, "B joined: B follows (mode 3), A's roster has B");
await keepLine(false);
// A leads: walk forward with small turns; B is steered along behind
const pos = (P) =>
  P.evaluate(() => {
    const p = window.__levi.state.player;
    return [p.x, p.z];
  });
const [a0, b0] = await Promise.all([pos(A), pos(B)]);
let maxD = 0;
let a1 = a0,
  b1 = b0,
  aMoved = 0;
for (let i = 0; i < 12 && (i < 4 || aMoved < 3); i++) {
  // 4 legs; more only when a busy machine slows the sim
  await A.keyboard.down("KeyW");
  await sleep(1500);
  await A.keyboard.up("KeyW");
  await A.keyboard.down("KeyD");
  await sleep(200);
  await A.keyboard.up("KeyD");
  [a1, b1] = await Promise.all([pos(A), pos(B)]);
  aMoved = Math.hypot(a1[0] - a0[0], a1[1] - a0[1]);
  const d = Math.hypot(a1[0] - b1[0], a1[1] - b1[1]);
  maxD = Math.max(maxD, d);
  console.log(" A-B distance", d.toFixed(2));
}
const bMoved = Math.hypot(b1[0] - b0[0], b1[1] - b0[1]);
check(aMoved > 3 && bMoved > aMoved * 0.5 && maxD < 5, `B followed A: A moved ${aMoved.toFixed(1)} m, B ${bMoved.toFixed(1)} m, max gap ${maxD.toFixed(1)} m`);
const still = await Promise.all([infoO(A), infoO(B)]);
check(still[0].mode === 1 && still[1].mode === 3, "the line held together while walking");
const flags = await Promise.all([
  A.evaluate((id) => ((window.__leviNet.remotes.map.get(id)?.cur?.flags ?? 0) >>> 20) & 15, ids.B),
  B.evaluate((id) => ((window.__leviNet.remotes.map.get(id)?.cur?.flags ?? 0) >>> 20) & 15, ids.A),
]);
console.log("emote on the wire: A sees B", flags[0], "B sees A", flags[1]);
check(flags[0] > 0 && flags[1] > 0, `conga emotes on the wire both ways (A sees B ${flags[0]}, B sees A ${flags[1]})`);
await A.evaluate(() => {
  const L = window.__levi;
  L.rig.autoFollow = false;
  L.rig.dist = 10;
  L.rig.pitch = 0.45;
  L.rig.yaw = L.state.player.yaw + Math.PI * 0.6;
});
await sleep(500);
await Promise.all([shot(A, "A_sees_B_behind"), shot(B, "B_in_line")]);
console.log("A npcs in line", (await infoO(A)).npcs);
// B leaves with Esc
await B.keyboard.press("Escape");
const left = await until(B, () => window.__levi.conga.info.mode === 0, null, 8000);
const outRoster = await until(A, (id) => !window.__levi.conga.info.roster.includes(id), ids.B, 8000);
console.log("A after B left", await info(A));
console.log("B after leave", await info(B));
check(!!left && !!outRoster, "B left with Esc: B free (mode 0), A's roster without B");
// A stops: E when nothing else is under E (a door / a person keeps E), else Q
const aPrompt = await prompt(A);
console.log("A prompt:", aPrompt);
await A.keyboard.press(/Stop the conga/.test(aPrompt) && !/Q.{0,3}Stop the conga/.test(aPrompt) ? "KeyE" : "KeyQ");
const stopped = await until(A, () => window.__levi.conga.info.mode === 0, null, 8000);
const gone = await until(B, () => window.__levi.conga.info.heads.length === 0, null, 8000);
console.log("A after stop", await info(A), "B heads", (await infoO(B)).heads);
check(!!stopped && !!gone, "A stopped the conga: A mode 0, B sees no line");
checkNoErrors("A", A);
checkNoErrors("B", B);
await finish(browser);
