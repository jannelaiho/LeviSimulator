// Cabin guests, two players online (src/cabins/guests.ts): each character gets a room of their own in a cabin, an
// uninvited player has no way into the host's, the host's invitation lets the guest in with E at the door, the guest
// sees the host there and the host's decorations, and a decoration the host buys while the guest is in appears too.
import { chromium } from "playwright";
import { GPU_ARGS, check, finish, until, untilNode, watchErrors, checkNoErrors, boot, shot, skipFlagOff, worldTo } from "../lib.mjs";

const browser = await chromium.launch({ args: GPU_ARGS });
const player = async () => watchErrors(await (await browser.newContext({ viewport: { width: 1100, height: 650 } })).newPage());
const [A, B] = await Promise.all([player(), player()]);
await Promise.all([A, B].map((p) => boot(p, { query: "&lowgfx=1", online: true })));
const guestsOn = await A.evaluate(() => !!window.__levi.cabins && window.__levi.cabins.room("cabin1") !== "cabin1");
if (!guestsOn) await skipFlagOff(browser, "cabin_guests");
await worldTo(A, 13 * 60);
check(
  !!(await untilNode(
    async () => (await A.evaluate(() => window.__leviNet.remotes.map.size)) && (await B.evaluate(() => window.__leviNet.remotes.map.size)),
    20000,
  )),
  "A and B see each other",
);
const idA = await A.evaluate(() => window.__leviNet.selfId);
const cab = (await A.evaluate(() => window.__levi.cabins.doors()))[0];

const pick = (P, id) => P.evaluate((id) => window.__levi.cabins.pick({ kind: "action", id, label: id, price: 0 }), id);
const toDoor = (P) =>
  P.evaluate(({ door, yaw }) => {
    const L = window.__levi;
    L.state.stats.money = 5000;
    L.social.tune({ first: 1e6, invite: 120 });
    L.commands.push({ type: "teleport", x: door[0] - Math.sin(yaw) * 1.5, z: door[1] - Math.cos(yaw) * 1.5 });
  }, cab);
const rowIds = (P) => P.evaluate((id) => window.__levi.cabins.doorRows(id).map((r) => r.id), cab.id);
const inside = (P) => P.evaluate(() => window.__levi.state.interior?.id ?? "");

await Promise.all([toDoor(A), toDoor(B)]);
await pick(A, `cabin:rent:${cab.id}`);
const roomA = await A.evaluate((id) => window.__levi.cabins.room(id), cab.id);
const roomB = await B.evaluate((id) => window.__levi.cabins.room(id), cab.id);
check(roomA.startsWith(`${cab.id}:`) && roomB.startsWith(`${cab.id}:`) && roomA !== roomB, `two characters get rooms of their own (${roomA}, ${roomB})`);

await pick(A, "cabin:decor:bear");
await pick(A, `cabin:enter:${cab.id}`);
check(
  !!(await until(A, (r) => window.__levi.state.interior?.id === r && window.__levi.state.player.mode === "inside", roomA, 15000)),
  "the host goes into their own room",
);

const before = await rowIds(B);
check(
  !before.some((r) => r.startsWith("cabin:visit:") || r.startsWith("cabin:enter:")),
  `without an invitation the door only offers a rent or a sale (${before.join(",")})`,
);

const door = await B.evaluate((r) => ({ built: window.__levi.interiors.layout(r) !== null, door: window.__levi.interiors.interiorWorld(r)?.door }), roomA);
check(!door.built && !!door.door, "an uninvited player does not build the host's room but still knows its door");

const offer = await A.evaluate(() => {
  const L = window.__levi;
  const m = L.social.myOffer(L.state);
  return { m, sent: L.social.offer(m.act, m.x, m.z, m.interior, { label: m.label, need: m.need }) };
});
check(offer.m.act === "cabin" && offer.m.interior === roomA && offer.sent, `the host invites the others to their room (${JSON.stringify(offer.m)})`);

const pass = await until(B, (r) => window.__levi.cabins.passes().find((p) => p.room === r), roomA, 10000);
check(!!pass, "the invitation reaches the guest as a pass");
const rows = await rowIds(B);
check(rows.includes(`cabin:visit:${cab.id}`), `the guest's door offers the host's room (${rows.join(",")})`);
const furnished = await until(B, (r) => window.__levi.interiors.layout(r)?.props.some((p) => p.t === "bear"), roomA, 10000);
check(!!furnished, "the guest's copy of the host's room has the host's bear before going in");

// one E tap as a single key event pair (a slow software frame can turn a held press into Hold E): one is enough
await B.evaluate(() => {
  for (const type of ["keydown", "keyup"]) window.dispatchEvent(new KeyboardEvent(type, { code: "KeyE", key: "e", bubbles: true }));
});
check(
  !!(await until(B, (r) => window.__levi.state.interior?.id === r && window.__levi.state.player.mode === "inside", roomA, 15000)),
  "the guest goes into the host's room",
);
const seen = await until(B, ({ id, r }) => window.__leviNet.remotes.map.get(id)?.cur?.interior === r, { id: idA, r: roomA }, 10000);
check(!!seen, "the guest is in the same room as the host");

await A.evaluate(() => {
  const it = window.__levi.state.interior;
  it.x = 0.5;
  it.z = -1.0;
});
await pick(A, "cabin:decor:plant");
const plant = await until(B, (r) => window.__levi.interiors.layout(r)?.props.some((p) => p.t === "plant"), roomA, 10000);
check(!!plant, "a decoration the host buys appears for the guest");
const own = await B.evaluate((id) => window.__levi.state.cabins.decor.length, cab.id);
check(own === 0, "the guest's own catalogue is untouched");

await B.evaluate(() => {
  const it = window.__levi.state.interior;
  it.x = -2.5;
  it.z = 2.0;
  it.yaw = 0.3;
  window.__levi.rig.yaw = 0.3;
});
await B.waitForTimeout(800);
await shot(B, "guest-inside");
check((await inside(A)) === roomA, "the host is still at home");

checkNoErrors("cabinguests A", A);
checkNoErrors("cabinguests B", B);
await finish(browser);
