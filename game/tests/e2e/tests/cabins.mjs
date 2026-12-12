// Player cabins, one player offline (src/cabins): E at a for-rent cabin door offers rent or buy, renting takes the
// money and opens the door, the room has a bed and a sauna, the catalogue sells decorations that appear in the room,
// sleeping there names the cabin on the day recap, and a reload keeps the key and the decorations.
import { chromium } from "playwright";
import { GPU_ARGS, check, finish, until, watchErrors, checkNoErrors, boot, shot, skipFlagOff, waitTitle, hudLive, worldTo } from "../lib.mjs";

const browser = await chromium.launch({ args: GPU_ARGS });
const page = watchErrors(await browser.newPage({ viewport: { width: 1280, height: 720 } }));
await page.routeWebSocket(/.*/, (ws) => ws.close());
await boot(page, { query: "&lowgfx=1&recaptest" });
if (!(await page.evaluate(() => !!window.__levi.cabins))) await skipFlagOff(browser, "cabins");
await worldTo(page, 13 * 60);

// one E tap as a single key event pair: a slow software frame can turn a held press into Hold E
const tapE = () =>
  page.evaluate(() => {
    for (const type of ["keydown", "keyup"]) window.dispatchEvent(new KeyboardEvent(type, { code: "KeyE", key: "e", bubbles: true }));
  });
const pickId = async (id) => {
  // the wheel rebuilds its rows a moment after a pick
  await until(page, (want) => window.__levi.choice.info.ids.some((x) => x === want || x === "group:cabin"), id, 3000);
  const ids = await page.evaluate(() => window.__levi.choice.info.ids);
  let i = ids.indexOf(id);
  if (i < 0) {
    const grp = ids.indexOf("group:cabin");
    if (grp < 0) return false;
    await page.keyboard.press(grp === 9 ? "Digit0" : `Digit${grp + 1}`);
    await until(page, (want) => window.__levi.choice.info.ids.includes(want), id, 3000);
    i = await page.evaluate((want) => window.__levi.choice.info.ids.indexOf(want), id);
  }
  if (i < 0) return false;
  await page.keyboard.press(i === 9 ? "Digit0" : `Digit${i + 1}`);
  return true;
};

const doors = await page.evaluate(() => window.__levi.cabins.doors());
check(doors.length >= 3, `cabins with doors near the village (${doors.map((d) => d.name).join(", ")})`);
const drawn = await page.evaluate(() =>
  window.__levi.cabins.doors().map((d) => {
    let best = Infinity;
    for (const q of window.__levi.world.doors) best = Math.min(best, Math.hypot(q.x - d.door[0], q.z - d.door[1]));
    return best;
  }),
);
check(
  drawn.every((m) => m < 4),
  `every cabin is entered at the door the town drew on it (${drawn.map((m) => m.toFixed(1)).join(", ")} m)`,
);
const cab = doors[0];
await page.evaluate(({ door, yaw }) => {
  const L = window.__levi;
  L.state.stats.money = 5000;
  // a step out from the door, facing it
  L.commands.push({ type: "teleport", x: door[0] - Math.sin(yaw) * 1.5, z: door[1] - Math.cos(yaw) * 1.5 });
}, cab);
const near = await until(page, (d) => Math.hypot(window.__levi.state.player.x - d[0], window.__levi.state.player.z - d[1]) < 3, cab.door, 8000);
check(!!near, `stood at the ${cab.name} door`);
await page.waitForTimeout(800);
await shot(page, "door");

let menu = null;
for (let i = 0; i < 6 && !menu; i++) {
  await tapE();
  menu = await until(page, () => window.__levi.choice.info.open && window.__levi.choice.info.ids.length, null, 1500);
}
check(!!menu, "E at the door opens the cabin deal");
const deal = await page.evaluate(() => ({ ids: window.__levi.choice.info.ids, title: window.__levi.choice.info.title }));
console.log("deal:", JSON.stringify(deal));
check(await pickId(`cabin:rent:${cab.id}`), "the deal offers a rent");
const rented = await until(page, (id) => window.__levi.state.cabins?.rent?.id === id, cab.id, 3000);
const money = await page.evaluate(() => window.__levi.state.stats.money);
check(!!rented && money === 4850, `rented for €150 (€${money} left)`);
check(await pickId(`cabin:enter:${cab.id}`), "with the key the deal turns into Go in");
// each key holder's own room is the cabin id with a token after a colon, once guests can be invited
const inside = await until(
  page,
  (id) => /^[^:]+/.exec(window.__levi.state.interior?.id ?? "")?.[0] === id && window.__levi.state.player.mode === "inside",
  cab.id,
  15000,
);
check(!!inside, `walked into ${cab.name}`);
await page.waitForTimeout(800);
await shot(page, "inside-bare");

const room = await page.evaluate(() => {
  const lay = window.__levi.interiors.layout(window.__levi.state.interior.id);
  return { points: lay.points.map((p) => p.kind), props: lay.props.length };
});
check(room.points.includes("bed") && room.points.includes("kiuas"), `the room has a bed and a sauna stove (${room.points.join(",")})`);

await page.evaluate(() => {
  const L = window.__levi;
  const at = L.cabins.catalogueAt;
  L.state.interior.x = at.x;
  L.state.interior.z = at.z + 0.4;
});
menu = null;
for (let i = 0; i < 6 && !menu; i++) {
  await tapE();
  menu = await until(page, () => window.__levi.choice.info.open && window.__levi.choice.info.ids.length, null, 1500);
}
check(!!menu, "E at the coffee table opens the decoration catalogue");
const shelf = await page.evaluate(() => window.__levi.choice.info.ids);
check(await pickId("cabin:decor:rug"), `the catalogue sells a rag rug (${shelf.join(",")})`);
await until(page, () => window.__levi.state.cabins?.decor.includes("rug"), null, 3000);
await page.evaluate(() => {
  const pick = window.__levi.cabins.pick;
  for (const id of ["lights", "antlers", "armchair", "bookshelf", "skis", "lamp", "plant"])
    pick({ kind: "action", id: `cabin:decor:${id}`, label: id, price: 0 });
});
await page.keyboard.press("Escape");
const decor = await page.evaluate(() => {
  const L = window.__levi;
  return { money: L.state.stats.money, owned: L.state.cabins.decor, props: L.interiors.layout(L.state.interior.id).props.map((p) => p.t) };
});
check(decor.owned.length === 8, `eight decorations bought (${decor.owned.join(",")})`);
check(decor.money === 4850 - 40 - 45 - 180 - 260 - 320 - 90 - 60 - 25, `each costs its price (€${decor.money} left)`);
check(
  ["rug", "stringLights", "antlers", "armchair", "bookshelf", "wallSkis"].every((t) => decor.props.includes(t)),
  "the decorations stand in the room at once",
);
await page.evaluate(() => {
  const L = window.__levi;
  L.state.interior.x = -2.5;
  L.state.interior.z = 2.4;
  L.state.interior.yaw = 0.35;
  L.rig.yaw = 0.35;
});
await page.waitForTimeout(800);
await shot(page, "inside-decorated");

// a night in the cabin: the recap names it
await page.evaluate(() => {
  const L = window.__levi;
  const bed = L.interiors.layout(L.state.interior.id).points.find((p) => p.kind === "bed");
  L.state.interior.x = bed.x;
  L.state.interior.z = bed.z;
  L.state.time = Math.floor(L.state.time / 1440) * 1440 + 22 * 60;
});
const dayBefore = await page.evaluate(() => Math.floor(window.__levi.state.time / 1440));
let slept = null;
for (let i = 0; i < 4 && !slept; i++) {
  await tapE();
  slept = await until(page, (d) => Math.floor(window.__levi.state.time / 1440) > d, dayBefore, 6000);
}
check(!!slept, "the bed sleeps the night away");
const card = await until(
  page,
  () => {
    const el = document.querySelector(".recap");
    return el?.classList.contains("show") && el.innerText;
  },
  null,
  10000,
);
check(!!card && /slept at/.test(card) && card.includes(cab.name), `the day recap names the cabin (${card})`);
await shot(page, "recap");

await page.reload();
await waitTitle(page);
await page.click(".pf-acts [data-k=play]");
await until(page, hudLive, null, 45000);
await page.waitForTimeout(1000);
const kept = await page.evaluate(
  (id) => ({
    rent: window.__levi.state.cabins?.rent?.id === id,
    decor: window.__levi.state.cabins?.decor.length,
  }),
  cab.id,
);
check(kept.rent && kept.decor === 8, `a reload keeps the key and the decorations (${JSON.stringify(kept)})`);
checkNoErrors("cabins", page);
await finish(browser);
