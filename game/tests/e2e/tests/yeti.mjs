// The Yeti photo: E near it on foot posts the shot to Frostagram with a caption and still earns the achievement; the
// same works at the wheel of a car, and the Yeti waves at a vehicle that is crawling.
import { chromium } from "playwright";
import { GPU_ARGS, check, finish, until, boot, watchErrors, shot } from "../lib.mjs";

const browser = await chromium.launch({ args: GPU_ARGS });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 760 } });
const A = await boot(watchErrors(await ctx.newPage()), { online: true });
const L = "window.__levi";
const tp = (x, z, yaw) =>
  A.evaluate(
    (a) => {
      window.__levi.commands.push({ type: "teleport", ...a });
      window.__levi.rig.yaw = a.yaw;
    },
    { x, z, yaw },
  );
const pos = () => A.evaluate(() => ({ x: window.__levi.state.player.x, z: window.__levi.state.player.z, mode: window.__levi.state.player.mode }));
const tapE = () => A.keyboard.press("KeyE");
const posts = () => A.evaluate(() => window.__levi.phone.feed.st.mine.length);
const near = (mode) =>
  A.evaluate(() => {
    const p = window.__levi.state.player;
    window.__levi.yeti.spawnAhead(p.x, p.z, window.__levi.rig.yaw, 25);
    window.__levi.yeti.brain.state = "wave";
    window.__levi.yeti.brain.st = -1000;
    return p.mode;
  });

await tp(0, 0, 0);
await A.waitForTimeout(1500);
const p0 = await pos();
check(p0.mode === "walk" || p0.mode === "ski", `on foot (${p0.mode})`);
check((await A.evaluate(() => window.__levi.yeti.seen)) === false, "a new player has not seen it yet, so nothing calls it by name");
const base = await posts();
await near();
check(!!(await until(A, () => window.__levi.yeti.canPhoto(), null, 8000)), "on foot: the Yeti can be photographed");
await until(A, () => /photo/i.test(document.querySelector(".hud-prompt")?.innerText ?? ""), null, 8000);
await tapE();
check(!!(await until(A, (n) => window.__levi.phone.feed.st.mine.length > n, base, 20000)), "on foot: the photo became a Frostagram post");
const mine = await A.evaluate(() => window.__levi.phone.feed.st.mine.slice(-1)[0]);
const listed = await A.evaluate(async (id) => {
  const f = window.__levi.phone.feed;
  const r = await f.api("GET", "", undefined, {});
  return (r?.posts ?? []).find((x) => x.id === id) ?? null;
}, mine);
console.log("post:", listed && { cap: listed.cap, place: listed.place });
check(!!listed && /\S/.test(listed.cap ?? ""), `the post carries a caption (${listed?.cap})`);
check(
  !!(await A.evaluate(() => window.__levi.yeti.photographed && window.__levi.yeti.seen)),
  "the photo is counted (achievement path kept) and now it has a name",
);
await shot(A, "yeti_post");

// at the wheel (the server takes one post per 30 s)
await A.waitForTimeout(31000);
await A.evaluate(() => {
  const p = window.__levi.state.player;
  window.__levi.commands.push({ type: "drive", cmd: { a: "enterNpc", kind: "car", x: p.x + 3, z: p.z, yaw: p.yaw, color: "#2e8cc0" } });
});
const driving = await until(A, () => window.__levi.state.player.mode === "drive", null, 8000);
check(!!driving, "at the wheel of a car");
await A.evaluate(() => {
  window.__levi.yeti.wait = 0;
});
await near();
check(!!(await until(A, () => window.__levi.yeti.canPhoto(), null, 8000)), "driving: the Yeti can be photographed");
await until(A, () => /photo/i.test(document.querySelector(".hud-prompt")?.innerText ?? ""), null, 8000);
const before = await posts();
await tapE();
check(!!(await until(A, (n) => window.__levi.phone.feed.st.mine.length > n, before, 20000)), "driving: E took the photo and posted it");
check((await pos()).mode === "drive", "still in the car (E did not get out)");

// a rumour reaches the player anywhere: a rough circle on the map, a phone notice that opens the map and never names the
// creature, and the creature waiting inside the circle
await A.keyboard.press("KeyE").catch(() => {});
await A.evaluate(() => {
  const y = window.__levi.yeti;
  y.active = false;
  y.rig.root.visible = false;
  y.wait = 0.2;
  window.__levi.commands.push({ type: "drive", cmd: { a: "exit" } });
});
check(
  !!(await until(A, () => window.__levi.yeti.zones.length === 1 && window.__levi.yeti.lurking, null, 15000)),
  "a rumour circle appears with the creature waiting in it",
);
const rum = await A.evaluate(() => {
  const y = window.__levi.yeti;
  const p = window.__levi.state.player;
  const z = y.zones[0];
  return {
    d: Math.hypot(y.brain.x - z.x, y.brain.z - z.z),
    dp: Math.hypot(y.brain.x - p.x, y.brain.z - p.z),
    r: z.r,
    notes: (window.__leviNotif?.items ?? []).map((x) => ({ t: x.text, app: x.app })),
  };
});
console.log("rumour:", rum);
check(rum.d < rum.r && rum.d > 5, `the creature is inside the circle but not at its centre (${Math.round(rum.d)} m of ${rum.r})`);
check(rum.r <= 100, `the circle starts small (${Math.round(rum.r)} m)`);
check(rum.dp > 150, `and well away from the player (${Math.round(rum.dp)} m)`);
check(rum.notes.some((n) => /mystical/.test(n.t) && n.app === "maps") && !rum.notes.some((n) => /yeti/i.test(n.t)), "the notice is vague and opens the map");
// it stays put until the player comes looking, then the circle clears once it has been in view
await A.evaluate(() => {
  const y = window.__levi.yeti;
  window.__levi.commands.push({ type: "teleport", x: y.brain.x + 100, z: y.brain.z, yaw: 0 });
  window.__levi.rig.yaw = 0;
});
check(!!(await until(A, () => !window.__levi.yeti.lurking && window.__levi.yeti.active, null, 15000)), "walking into the area wakes the sighting");
check((await A.evaluate(() => window.__levi.yeti.zones[0]?.r)) <= 60, "the circle has shrunk as the player got close");
check((await A.evaluate(() => window.__levi.yeti.zones.length)) === 1, "the circle stays while the creature is not yet found");
await A.evaluate(() => {
  const y = window.__levi.yeti;
  const p = window.__levi.state.player;
  y.spawnAhead(p.x, p.z, window.__levi.rig.yaw, 25);
});
check(!!(await until(A, () => window.__levi.yeti.zones.length === 0, null, 8000)), "the circle clears once the creature has been in view");
// a rumour nobody follows fades and the creature goes
await A.evaluate(() => {
  const y = window.__levi.yeti;
  y.active = false;
  y.rig.root.visible = false;
  y.wait = 0.2;
});
check(!!(await until(A, () => window.__levi.yeti.lurking, null, 15000)), "a second rumour");
await A.evaluate(() => {
  window.__levi.yeti.rumourLeft = 0.2;
});
check(
  !!(await until(A, () => !window.__levi.yeti.active && window.__levi.yeti.zones.length === 0, null, 8000)),
  "an unanswered rumour fades and the creature leaves",
);
await A.evaluate(() => {
  const y = window.__levi.yeti;
  y.active = false;
  y.rig.root.visible = false;
  y.rumourLeft = 600;
  y.zones.push({ x: window.__levi.state.player.x + 250, z: window.__levi.state.player.z, r: 150, a: 1 });
});
await A.waitForTimeout(1500);
await shot(A, "yeti_rumour_minimap");
await A.keyboard.press("KeyM");
await A.waitForTimeout(1500);
await shot(A, "yeti_rumour_map");
await finish(browser);
