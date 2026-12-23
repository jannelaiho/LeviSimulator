import { installStorageStub } from "./helpers/browser.mjs";
import { build } from "./helpers/build.mjs";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const root = new URL("..", import.meta.url).pathname;
const dir = mkdtempSync(join(tmpdir(), "levi-cabins-"));
const outfile = join(dir, "bundle.mjs");
await build({
  stdin: {
    contents: [
      `import "./src/render/flagSim.ts";`,
      `export * from "./src/cabins/catalogue.ts";`,
      `export * from "./src/cabins/guests.ts";`,
      `export * from "./src/cabins/checkout.ts";`,
      `export { cabinLayout, CATALOGUE_AT } from "./src/cabins/layout.ts";`,
      `export { makeCollider } from "./src/interiors/layout.ts";`,
      `export { newState, serialize, deserialize, day } from "./src/sim/state.ts";`,
    ].join("\n"),
    resolveDir: root,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  outfile,
  write: true,
  logLevel: "silent",
});
installStorageStub();
const g = await import(pathToFileURL(outfile).href);
rmSync(dir, { recursive: true, force: true });

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};
const fresh = (money = 5000) => {
  const s = g.newState();
  s.stats.money = money;
  return s;
};

{
  const s = fresh();
  ok(g.checkOut(s) === null && !("cabins" in s), "checking for a check-out leaves a save that never touched a cabin alone");
  ok(!g.hasKey(s, "cabin1") && !g.hasAnyKey(s), "a new character holds no cabin key");
  const r = g.rentCabin(s, "cabin1");
  ok(r.ok && s.stats.money === 5000 - g.RENT_PRICE, "renting takes the rent once");
  ok(g.hasKey(s, "cabin1") && g.rents(s, "cabin1") && !g.owns(s, "cabin1"), "a rented cabin opens but is not owned");
  ok(!g.rentCabin(s, "cabin1").ok && s.stats.money === 5000 - g.RENT_PRICE, "renting it again takes nothing");
  const until = s.cabins.rent.until;
  ok(until === (g.day(s) - 1 + g.RENT_NIGHTS) * 1440 + 12 * 60, "the rent ends at noon after the last night");
  s.time = until - 1;
  ok(g.checkOut(s) === null && g.hasKey(s, "cabin1"), "the key is kept until check-out");
  s.time = until;
  ok(!g.hasKey(s, "cabin1"), "the key no longer opens the door at check-out time");
  ok(g.checkOut(s) === "Kelo cabin" && !s.cabins.rent, "check-out hands the key back once, by name");
  ok(
    s.events.some((e) => /Check-out/.test(e.text)),
    "the player is told about the check-out",
  );
}
{
  const s = fresh();
  g.rentCabin(s, "cabin1");
  g.rentCabin(s, "cabin2");
  ok(!g.hasKey(s, "cabin1") && g.hasKey(s, "cabin2"), "a new rent replaces the old key");
}
{
  const s = fresh();
  g.rentCabin(s, "cabin1");
  const until = s.cabins.rent.until;
  const paid = s.stats.money;
  ok(!g.stayOn(s, "cabin1").ok && s.stats.money === paid, "more nights are not sold days ahead");
  s.time = until - 1441;
  ok(!g.canStayOn(s, "cabin1"), "nor a minute before the last day");
  s.time = until - 1440;
  ok(g.canStayOn(s, "cabin1"), "they are offered through the last day");
  s.time = until - 20;
  ok(g.minutesToCheckOut(s, "cabin1") === 20 && g.minutesToCheckOut(s, "cabin2") === null, "the minutes to check-out are known for the rented cabin only");
  ok(!g.stayOn(s, "cabin2").ok, "nor for a cabin that is not rented");
  s.stats.money = g.RENT_PRICE - 1;
  ok(g.stayOn(s, "cabin1").why === "money" && s.cabins.rent.until === until, "a short wallet gets no more nights");
  s.stats.money = g.RENT_PRICE;
  ok(g.stayOn(s, "cabin1").ok && s.stats.money === 0 && s.cabins.rent.until === until + g.RENT_NIGHTS * 1440, "on the last day more nights cost the rent once");
  s.stats.money = 5000;
  ok(!g.stayOn(s, "cabin1").ok && s.stats.money === 5000, "a second press pays nothing");
  s.time = until;
  ok(g.checkOut(s) === null && g.hasKey(s, "cabin1"), "the key stays past the old check-out");
}
{
  const s = fresh(90);
  ok(g.rentCabin(s, "cabin1").why === "money" && s.stats.money === 90, "a short wallet rents nothing");
  ok(g.buyCabin(s, "cabin1").why === "money" && s.stats.money === 90, "a short wallet buys nothing");
  ok(g.rentCabin(s, "nope").why === "unknown", "an unknown cabin is refused");
}
{
  const s = fresh();
  g.rentCabin(s, "cabin3");
  const r = g.buyCabin(s, "cabin3");
  ok(r.ok && g.owns(s, "cabin3") && !s.cabins.rent, "buying a rented cabin ends the rent");
  ok(s.stats.money === 5000 - g.RENT_PRICE - g.BUY_PRICE, "buying takes the price once");
  s.time += 30 * 1440;
  ok(g.hasKey(s, "cabin3"), "an owned cabin stays yours");
  ok(g.buyCabin(s, "cabin3").why === "owned", "it cannot be bought twice");
}
{
  const s = fresh(1000);
  const first = g.DECOR[0];
  ok(g.buyDecor(s, first.id).ok && s.stats.money === 1000 - first.price, "a decoration costs its price once");
  ok(g.buyDecor(s, first.id).why === "owned" && s.stats.money === 1000 - first.price, "a decoration is not sold twice");
  ok(g.shownDecor(s).includes(first.id), "a bought decoration is out");
  ok(g.toggleDecor(s, first.id) && !g.shownDecor(s).includes(first.id), "it can be put away");
  ok(g.toggleDecor(s, first.id) && g.shownDecor(s).includes(first.id), "and put back out");
  ok(!g.toggleDecor(s, "bear"), "a decoration not bought cannot be put out");
  g.buyCabin(s, "cabin2");
  const back = g.deserialize(g.serialize(s));
  ok(back && g.owns(back, "cabin2") === g.owns(s, "cabin2") && g.cabinOf(back).decor.join() === s.cabins.decor.join(), "cabins and decorations survive a save");
}
{
  const s = fresh();
  s.cabins = { v: 1, owned: ["cabin1", "x", 3], decor: ["rug", "sofa"], away: "rug", rent: { id: "cabin9", until: 5 } };
  const c = g.cleanCabins(s);
  ok(c.owned.join() === "cabin1" && c.decor.join() === "rug" && c.away.length === 0 && !c.rent, "a bad save is cleaned to what it can mean");
  s.cabins = { v: 1, owned: [], decor: "rug", away: [] };
  ok(Array.isArray(g.cabinOf(s).decor) && g.shownDecor(s).length === 0, "a save whose decorations are not a list lays out a bare room");
  s.cabins = "junk";
  ok(g.cabinOf(s).owned.length === 0, "a save with no usable cabin state starts empty");
}
{
  const ids = new Set(g.CABINS.map((c) => c.id));
  ok(ids.size === g.CABINS.length, "cabin ids are unique");
  ok(
    JSON.stringify(g.CABINS.map((c) => [c.id, c.building])) ===
      JSON.stringify([
        ["cabin1", "b392940310"],
        ["cabin2", "b392940309"],
        ["cabin3", "b392940306"],
        ["cabin4", "b392980090"],
      ]),
    "saved cabin ids still map to the same buildings",
  );
  const world = JSON.parse(readFileSync(join(root, "public/world/features.json"), "utf8"));
  const cabins = new Set(world.buildings.filter((b) => b.kind === "cabin" && !b.venueId).map((b) => b.id));
  ok(
    g.CABINS.every((c) => cabins.has(c.building)),
    "every cabin is an existing cabin building that is not a venue",
  );
  ok(
    g.DECOR.every((d, i) => i === 0 || g.DECOR[i - 1].price <= d.price),
    "the catalogue reads from cheap to dear",
  );
}
{
  const all = g.DECOR.map((d) => d.id);
  const bare = g.cabinLayout("cabin1", "Kelo cabin", []);
  const full = g.cabinLayout("cabin1", "Kelo cabin", all);
  ok(JSON.stringify(g.cabinLayout("cabin1", "Kelo cabin", all)) === JSON.stringify(full), "the same id and decorations lay out the same room");
  ok(full.props.length >= bare.props.length + all.length, "every decoration adds to the room");
  ok(
    ["bed", "kiuas", "exit"].every((k) => bare.points.some((p) => p.kind === k)),
    "the room has a bed, a sauna stove and a way out",
  );
  ok(
    bare.seats.some((q) => q.type === "bed"),
    "the bed can be lain in",
  );
  const benches = bare.seats.map((q, i) => ({ ...q, i })).filter((q) => q.type === "bench");
  ok(
    benches.length === 5 && benches.every((q, i) => i === 0 || benches.slice(0, i).every((r) => Math.hypot(q.x - r.x, q.z - r.z) >= 0.7)),
    "five friends fit on the two benches of the sauna",
  );
  ok(
    benches.every((q) => full.seats[q.i].x === q.x && full.seats[q.i].type === "bench"),
    "a delivered armchair moves nobody to another seat",
  );
  ok(
    /^Your friend's cabin/.test(g.cabinLayout("cabin1", "Kelo cabin", [], [], true).greeting) && /^Your cabin/.test(bare.greeting),
    "a guest is not told the cabin is theirs",
  );
  const col = g.makeCollider(full);
  const free = (x, z) => !col.collide({ x, z }, 0.3);
  ok(free(full.spawn.x, full.spawn.z), "the player arrives clear of the furniture with everything out");
  ok(free(g.CATALOGUE_AT.x, g.CATALOGUE_AT.z + 0.3), "the catalogue can be reached with everything out");
  for (const p of full.points) if (p.kind !== "exit") ok(free(p.x, p.z), `the ${p.kind} spot is reachable with everything out`);
}
{
  const s = fresh();
  const t = g.roomToken(s);
  ok(g.ROOM_TOKEN.test(t) && g.roomToken(s) === t, "a character's room token is made once and kept");
  ok(g.ownRooms(s).length === 0, "a character without a key has no room to invite to");
  s.stats.money = 5000;
  g.rentCabin(s, "cabin2");
  g.buyCabin(s, "cabin1");
  ok(g.ownRooms(s).join() === `cabin1:${t},cabin2:${t}`, "both keys open a room");
  s.time = g.cabinOf(s).rent.until;
  ok(g.ownRooms(s).join() === `cabin1:${t}`, "check-out closes the rented one");
  const back = g.deserialize(g.serialize(s));
  ok(g.cleanCabins(back).room === t, "the room token survives a save");
  ok(g.roomToken(fresh()) !== t, "another character gets another room");
  const bad1 = fresh();
  bad1.cabins = { v: 1, owned: [], decor: [], away: [], room: "x:y/../" };
  ok(g.cleanCabins(bad1).room === undefined, "a broken room token is dropped from a save");
  const id = g.roomId("cabin2", t);
  ok(id.length <= 32 && /^[\w:.-]+$/.test(id), "a room id fits the wire's interior id and quest string rules");
  ok(g.cabinOfRoom(id) === "cabin2" && g.cabinOfRoom("cabin2") === "cabin2", "a room id names its cabin");
  ok(g.cabinOfRoom("cabin20:abcdef") === null && g.cabinOfRoom("hotel:cabin1") === null, "other ids name no cabin");
  ok(JSON.stringify(g.parseRoom(id)) === JSON.stringify({ cabin: "cabin2", token: t }), "a room id splits into cabin and token");
  ok(
    [null, 5, "cabin2", "cabin9:abcdef", "cabin2:ABCDEF", "cabin2:abc", "cabin2:abcdef:x"].every((v) => g.parseRoom(v) === null),
    "anything else is not a host room",
  );
}
{
  const all = g.DECOR.map((d) => d.id);
  ok(JSON.stringify(g.decorFromMask(g.decorMask(all))) === JSON.stringify(all), "every decoration survives the wire mask");
  ok(g.decorFromMask(g.decorMask(["bear", "plant"])).join() === "plant,bear", "a mask carries just the decorations out");
  ok(g.decorMask([]) === 0 && g.decorFromMask(0).length === 0, "an empty room is mask 0");
}
{
  const G = new g.Guests();
  const up = new Set([7, 8]);
  const online = (id) => up.has(id);
  const room = g.roomId("cabin1", "abc123");
  ok(!G.invited(7, "Anna", "cabin1") && !G.invited(7, "Anna", "hotel:3"), "an invitation to a shared or other room is no pass");
  ok(G.passFor("cabin1", online) === null, "an uninvited player has no way into someone's cabin");
  ok(G.invited(7, "Anna", room) && G.passFor("cabin1", online)?.nick === "Anna", "an invitation lets the guest into that cabin");
  ok(G.passFor("cabin2", online) === null, "but not into another cabin");
  G.invited(7, "Anna", g.roomId("cabin3", "abc123"));
  ok(G.passes.length === 1 && G.passFor("cabin3", online) && !G.passFor("cabin1", online), "a host's newer invitation replaces the older one");
  ok(JSON.stringify(G.decorOf(room)) === "[]", "a room is bare until its host says otherwise");
  const room3 = g.roomId("cabin3", "abc123");
  ok(!G.decorFrom(8, room3, 1, false), "a stranger cannot furnish someone else's room");
  ok(G.decorFrom(7, room3, g.decorMask(["bear"]), false), "the host furnishes their room");
  ok(G.decorOf(room3).join() === "bear", "the guest lays the room out with the host's decorations");
  ok(!G.decorFrom(7, room3, g.decorMask(["bear"]), false), "the same decorations again change nothing");
  ok(G.decorFrom(8, room, 2, true), "someone standing in the room may furnish it (a guest who reloaded inside has no pass)");
  ok(
    [-1, 1.5, 1 << g.DECOR.length, "3", null].every((m) => !G.decorFrom(7, room3, m, true)) && !G.decorFrom(7, "cabin3", 1, true),
    "a broken mask or a shared room is ignored",
  );
  ok(!G.decorFrom(8, room3, 3, true), "a player in a room a pass leads to cannot furnish it over the host");
  const dropped = [];
  G.onDrop = (r) => dropped.push(r);
  G.invited(8, "Pekka", room);
  G.withdrawn(8);
  ok(!G.passFor("cabin1", online) && dropped.join() === room, "a withdrawn invitation ends the pass and lets its room go");
  G.invited(8, "Pekka", room);
  G.ended(7, room);
  G.ended(8, room3);
  ok(G.passFor("cabin1", online)?.host === 8 && G.passFor("cabin3", online)?.host === 7, "a host can only end the invitations to their own room");
  ok(G.ended(8, room) && !G.ended(8, room), "ending an invitation says whether there was one");
  ok(!G.passFor("cabin1", online), "a host whose key went back ends the invitation");
  up.delete(7);
  ok(G.passFor("cabin3", online) === null, "a pass ends when its host leaves");
  G.prune(online);
  ok(G.passes.length === 0 && dropped.includes(room3), "and is dropped with its room");
  ok(!G.answered(9, "Pekka", room3) && !G.answered(9, "Anna", room), "nobody else can answer for a host who went away");
  ok(G.answered(9, "Anna", room3) && G.passFor("cabin3", () => true)?.host === 9, "a host who comes back, even under a new number, still has their guest");
}
{
  const room = g.roomId("cabin1", "abc123");
  let kept = null;
  const page = () => {
    const G = new g.Guests();
    G.restore(kept);
    G.onKeep = (k) => (kept = k);
    return G;
  };
  page().invited(7, "Anna", room);
  const G = page();
  ok(G.passes.length === 0, "after a reload an invitation waits for its host");
  const asked = [];
  const ask = (t, here = true) =>
    G.askAgain(
      t,
      () => here,
      (r) => !!asked.push(r),
    );
  ask(0, false);
  ok(asked.length === 0, "nobody is asked while the host is away");
  let refused = 0;
  G.askAgain(
    0,
    () => true,
    () => ++refused < 0,
  );
  G.askAgain(
    0,
    () => true,
    () => ++refused < 0,
  );
  ok(refused === 2, "a question that could not be sent is sent again at once");
  for (let t = 1; t <= 3600; t++) ask(t);
  ok(asked[0] === room && asked.length > 12 && asked.length < 20, `a silent host is asked ever more rarely (${asked.length} times in an hour)`);
  ok(G.answered(7, "Anna", room) && G.passFor("cabin1", () => true)?.nick === "Anna", "and the invitation holds again when the host answers");
  ok(page().answered(7, "Anna", room), "a second reload keeps it too");
  const H = page();
  H.onKeep = (k) => (kept = k);
  ok(H.ended(7, room, "Anna") && !page().answered(7, "Anna", room), "a key that went back during the reload ends it for good");
  page().invited(7, "Anna", room);
  page().withdrawn(7, "Anna");
  ok(!page().answered(7, "Anna", room), "so does an invitation taken back");
  ok(!page().ended(7, g.roomId("cabin2", "abc123"), "Anna"), "a key to another room ends nothing");
  page().invited(7, "Anna", room);
  const two = page();
  const pekka = g.roomId("cabin2", "zzz999");
  two.invited(8, "Pekka", pekka);
  ok(page().answered(7, "Anna", room) && page().answered(8, "Pekka", pekka), "an invitation still waiting and a new one are both kept");
  two.renamed("Pekka", "Pekka II");
  two.renamed("Anna", "Anna II");
  ok(page().answered(7, "Anna II", room) && page().answered(8, "Pekka II", pekka), "and follow a host who takes another name");
  const many = page();
  for (let i = 0; i < 9; i++) {
    many.invited(20 + i, `gone${i}`, room);
    many.prune(() => false);
  }
  many.invited(40, "Last", pekka);
  ok(page().answered(40, "Last", pekka), "the newest invitation is never the one forgotten");
  for (const junk of ["{", "null", "5", '[["Anna","hotel"]]', "[[5,6],null]"]) {
    const J = new g.Guests();
    J.restore(junk);
    J.askAgain(
      1,
      () => true,
      () => ok(false, `${junk} asks for a room`),
    );
  }
}

{
  const H = new g.Hosting();
  const sent = [];
  let up = false;
  const send = (room) => up && !!sent.push(room);
  const one = g.roomId("cabin1", "abc123"),
    two = g.roomId("cabin2", "abc123");
  H.tellEnded([one, two], send);
  H.tellEnded([one], send);
  ok(sent.length === 0, "check-out while offline is not told yet");
  up = true;
  H.tellEnded([one], send);
  H.tellEnded([one], send);
  ok(sent.join() === two, `and is told once when the connection is back (${sent.join()})`);
  H.askedFor(two, "abc123");
  H.askedFor(one, "abc123");
  H.askedFor(g.roomId("cabin3", "zzz999"), "abc123");
  H.tellEnded([one], send);
  ok(sent.join() === `${two},${two}`, "a guest who missed it and asks for that room is told again, and nobody else's room is touched");
  up = false;
  H.tellEnded([], send);
  up = true;
  H.tellEnded([one], send);
  ok(sent.length === 2, "a key that came back before anyone was told ends nothing");

  ok(!H.greet(one, []) && H.greet(one, [4]), "a guest who shows up after the host is shown the decorations");
  ok(!H.greet(one, [4]) && H.greet(one, [4, 5]), "once each");
  ok(!H.greet(one, [5]) && H.greet(one, [4, 5]), "and again after leaving and coming back");
  ok(!H.greet("", []) && H.greet(one, [4, 5]), "a host who lost the connection or stepped out shows everyone again");
}

{
  const inside = (id, s = fresh()) => Object.assign(s, { interior: { id, x: 0, y: 0, z: 0, yaw: 0, seat: -1 } });
  const s = fresh();
  g.rentCabin(s, "cabin1");
  const mine = g.roomId("cabin1", g.roomToken(s));
  const C = new g.CheckOut();
  inside(mine, s);
  const until = s.cabins.rent.until;
  s.time = until - g.WARN_MIN - 1;
  ok(!C.step(s).say && !C.step(s).out, "a host is left alone until shortly before noon");
  s.time = until - g.WARN_MIN;
  ok(/noon/.test(C.step(s).say) && !C.step(s).say && !C.step(s).out, "then hears of the check-out once");
  s.time = until;
  ok(C.step(s).out && C.step(s).say === "", "and is shown out at noon, with the warning taken back");
  s.interior = null;
  ok(!C.step(s).out, "but only from the cabin");
  ok(C.step(inside("cabin1")).out && !C.step(inside("hotel:3")).out, "a room of a cabin without any key is left too, other rooms are not");

  const friend = g.roomId("cabin2", "abc123"),
    other = g.roomId("cabin3", "zzz999");
  const G = new g.Guests();
  G.invited(7, "Anna", friend);
  G.invited(8, "Pekka", other);
  const guest = inside(friend);
  ok(!C.step(guest).out, "an invited guest stays");
  ok(!C.hear(G, 9, "Troll", friend, true) && !C.step(guest).out, "nobody but the host can end the visit");
  ok(C.hear(G, 7, "Anna", friend, false) && C.hear(G, 8, "Pekka", other, false), "two hosts check out at the same noon");
  const first = C.step(guest);
  ok(first.out && /Anna/.test(first.say) && C.step(guest).out && !C.step(guest).say, "the guest is shown out of the room they are in, and told once");
  C.welcomeAgain(friend);
  ok(!C.step(guest).out, "a new invitation lets them stay");
  const bare = new g.Guests();
  ok(!C.hear(bare, 5, "Olli", friend, false) && !C.step(guest).out, "a stranger elsewhere cannot send out somebody without an invitation");
  C.hear(bare, 5, "Olli", friend, true);
  ok(C.step(guest).out, "a host in the room can");
}

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
