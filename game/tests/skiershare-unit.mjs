import { installBody } from "./helpers/body.mjs";
import { build } from "./helpers/build.mjs";
import { installBeasts } from "./helpers/beasts.mjs";
import { installBrowserStubs, noop } from "./helpers/browser.mjs";

const out = await build({
  stdin: {
    contents: `export { installBody } from "./src/npc/body/mesh.ts"; export { Skiers, victimLook } from "./src/npc/skiers.ts"; export { seatLook } from "./src/npc/riders.ts"; export { makeLook } from "./src/npc/look.ts"; export { Rng } from "./src/npc/rng.ts"; export { lookToWire, lookFromWire } from "./src/npcshare/wire.ts"; export { validNpcEntries, npcInRange, F, SKI_PATROL, SKI_AKJA, SKI_PUPIL, SKI_LIFT, SKI_CARRIED, KNOWS_SLOT, KNOWS_LIFT, FX_TALK } from "./src/net/protocol.ts"; export { NpcShare } from "./src/npcshare/share.ts"; export { NPC_KIND, NPC_HEAD_LEN, FX_NPCS, FX_CROWD, FX_SKIERS } from "./src/net/protocol.ts"; export { PerspectiveCamera, Scene } from "three"; export { weaponFromBits } from "./src/combat/weapons.ts"; export { NpcSystem } from "./src/npc/index.ts"; export { installBeast } from "./src/npc/beast/data.ts"; export { BEASTS } from "./src/npc/beast/list.ts";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
});
installBrowserStubs();
document.documentElement = { classList: { add: noop } };

const m = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`).catch((e) => {
  console.log(`FAIL load: ${String(e).slice(0, 300)}`);
  process.exit(1);
});
installBody(m);

let failures = 0;
const check = (c, name) => {
  console.log(`${c ? "PASS" : "FAIL"} ${name}`);
  if (!c) failures++;
};

const world = { heightAt: () => 0, features: { pistes: [], lifts: [], spawns: [] } };
const ski = new m.Skiers(world, 7);
const [instructor, kid, patrol, rester, cruiser, fighter, walker] = ski.skiers;
for (const s of [instructor, kid, patrol, rester, cruiser, fighter, walker]) s.active = true;
fighter.patrol = true;
fighter.fight = { mode: "angry" };
walker.role = "instructor";
walker.out = 3;
instructor.role = "instructor";
instructor.v = 0;
kid.leader = instructor;
kid.role = "kid";
kid.v = 0.2;
patrol.patrol = true;
patrol.akja = true;
patrol.v = 0;
rester.v = 0.2;
cruiser.v = 5;
const sent = new Set();
ski.shareable((s) => sent.add(s));
check(sent.has(instructor) && sent.has(kid), "a ski class is shared, instructor and kids, even while it stands");
check(sent.has(patrol), "a ski patroller with a rescue sled is shared");
check(sent.has(cruiser) && sent.has(rester), "an ordinary skier is shared, also while they stand and rest");
check(!sent.has(fighter), "a patroller in a fight is not sent as a skier");
check(sent.has(walker) && ski.carries(walker), "an instructor who walks off the piste is, with the skis carried");
const racer = Object.assign(ski.skiers[8], { active: true, racer: {}, out: 3 });
ski.shareable((s) => sent.add(s));
check(sent.has(racer) && ski.carries(racer), "so is a racer on the way to the start");
Object.assign(racer, { active: false, racer: null, out: 0 });
check(!ski.carries(Object.assign(ski.skiers[7], { out: 4, akja: true })), "a patroller waiting with a sled keeps the skis on");

const look = m.makeLook(new m.Rng(42), "ski");
const wire = [];
m.lookToWire(look, wire);
const back = m.lookFromWire([0, 7, 0, 0, 0, 0, 0, 0, ...wire], 8);
const a = m.victimLook(look),
  b = m.victimLook(back);
check(
  a.jacket.getHex() === b.jacket.getHex() && a.pants.getHex() === b.pants.getHex() && a.hat.getHex() === b.hat.getHex() && a.scale === b.scale,
  "the hurt skier on the sled looks the same on the keeper and on a copy made from the wire look",
);
const other = m.victimLook(m.makeLook(new m.Rng(43), "ski"));
check(other.jacket.getHex() !== a.jacket.getHex() || other.pants.getHex() !== a.pants.getHex(), "different patrollers carry different hurt skiers");

const bits = m.F.grounded | m.F.hasSkis | m.SKI_PATROL | m.SKI_AKJA;
check(m.validNpcEntries(["l", [1, 7, 0, 0, 0, 0, 0, bits]], 1, () => true)?.[0][7] === bits, "the patrol and sled bits pass the room's entry check");
check(m.weaponFromBits(bits).id === null, "an older client reads no weapon from a patroller's bits");
check(m.weaponFromBits(m.F.grounded | m.F.hasSkis | m.F.plough | m.SKI_PUPIL).id === null, "an older client reads no weapon from a pupil's bits");
const liftBits = m.F.grounded | m.F.hasSkis | m.F.plough | m.SKI_LIFT;
check(m.weaponFromBits(liftBits).id === null, "nor from those of somebody who came off a lift");
check(m.validNpcEntries(["l", [1, 7, 0, 0, 0, 0, 0, liftBits]], 1, () => true)?.[0][7] === liftBits, "which pass the room's entry check");
const footBits = m.F.grounded | m.F.board | m.SKI_CARRIED;
check(m.validNpcEntries(["l", [1, 7, 0, 0, 0, 0, 0, footBits]], 1, () => true)?.[0][7] === footBits, "as do those of somebody who carries a board");
check(m.weaponFromBits(footBits).id === null, "in whose hands an older client reads no weapon");
for (const [k, v] of Object.entries(m.F))
  check((v & (m.SKI_PATROL | m.SKI_AKJA | m.SKI_PUPIL | m.SKI_LIFT)) === 0, `the patrol, pupil and lift bits do not overlap F.${k}`);

{
  const pool = Array.from({ length: 14 }, (_, i) => {
    const k = ski.skiers[20 + i];
    Object.assign(k, { active: true, x: i * 3, y: 0, z: 10, v: 4, fallT: 0, out: 0, fight: null, leader: null, patrol: false, role: "skier" });
    return k;
  });
  for (const k of ski.skiers) if (!pool.includes(k)) k.active = false;
  const none = { list: [], eachMirror: noop, shareable: noop };
  const out = [];
  const raw = [];
  const me = { inside: null };
  const net = {
    client: { isOnline: true, watch: false },
    serverFx: m.FX_NPCS | m.FX_CROWD | m.FX_SKIERS | m.FX_TALK,
    selfId: 3,
    remotes: null,
  };
  const watcher = { x: 20, y: 0, z: 0, interior: "", mode: "walk" };
  const players = new Map([[5, { cur: watcher }]]);
  const share = new m.NpcShare({
    npcs: {
      moose: { ...none },
      bears: { ...none },
      walkers: { ...none },
      pisteSkiers: ski,
      riders: { glides: () => false },
      forest: { ...none, clearMirrors: noop, shareableHunters: noop, shareableScenes: noop },
      police: { shared: noop },
      collisionBodies: [],
      extras: [],
      batch: { resume: () => false },
    },
    net: Object.assign(net, { remotes: { map: players, serverNow: () => 0 } }),
    world,
    scene: { add: noop },
    camera: new m.PerspectiveCamera(),
    getState: () => ({ interior: me.inside, player: { x: 0, y: 0, z: 0, yaw: 0, mode: "walk" } }),
    send: (msg) => {
      messages++;
      raw.push(msg);
      return out.push(...m.validNpcEntries(msg, 1, (x, z, kind) => m.npcInRange(kind, Math.hypot(x, z))));
    },
    openText: () => null,
  });
  let messages = 0;
  share.frame(0.1, false, false);
  const knows = [m.KNOWS_SLOT, m.NPC_KIND.say, 0, 0, 0, 0, 0, m.KNOWS_LIFT];
  share.onWire(["L", 5, 0, knows]);
  const run = (seconds) => {
    out.length = raw.length = 0;
    messages = 0;
    for (let i = 0; i < seconds * 10; i++) share.frame(0.1, true, false);
    return out.filter((e) => e[1] === m.NPC_KIND.skier);
  };
  const first = run(2);
  const looks = first.filter((e) => e.length > m.NPC_HEAD_LEN);
  check(new Set(looks.map((e) => e[0])).size === pool.length, "every skier of a crowded slope is sent with its look within two seconds");
  check(looks.length === pool.length, "a look is not sent again with every pose");
  const friend = players.get(5);
  check(ski.shown(pool[0]) && !ski.shown(ski.skiers[40]), "a skier a friend is being shown is known as such, another is not");
  Object.assign(watcher, { x: 0, z: 100, yaw: 0 });
  check(ski.friendSees(0, 30), "a skier put before a friend's eyes would be seen to appear");
  check(ski.friendSees(0, -140), "also one a little outside my area, who skis into it at once");
  check(ski.friendSees(0, -200), "and one farther ahead on the open slope, who is sent at once");
  watcher.z = 150;
  check(!ski.friendSees(0, -200), "one farther than that from the friend too is too small to notice");
  watcher.z = -100;
  check(!ski.friendSees(0, -405), "one farther off from me is not sent yet, so nobody sees them");
  watcher.z = 100;
  world.heightAt = (_x, z) => (z > -80 && z < -60 ? 30 : 0);
  check(!ski.friendSees(0, -200), "nor does a friend see one put behind a ridge");
  check(ski.friendSees(0, -140), "but near my area a ridge does not count, since they soon ski out from behind it");
  watcher.y = 300;
  world.heightAt = (_x, z) => (z > -80 && z < -60 ? 330 : 300);
  check(!ski.friendSees(0, -200), "high on the fell a ridge hides them too");
  world.heightAt = () => 300;
  check(ski.friendSees(0, -200), "and the open slope does not");
  watcher.y = 0;
  world.heightAt = () => 0;
  watcher.yaw = Math.PI;
  check(!ski.friendSees(0, 30), "behind their back nobody notices");
  check(ski.friendSees(0, 80), "but close to them they might turn");
  friend.cur = { ...watcher, yaw: 0, interior: "v1" };
  check(!ski.friendSees(0, 30), "a friend indoors sees nobody out here");
  friend.cur = Object.assign(watcher, { x: 20, z: 0, yaw: 0 });
  share.copies.set(1, { kind: m.NPC_KIND.skier, flags: m.F.hasSkis, r: { cur: { x: 30, z: 0 } } });
  share.copies.set(2, { kind: m.NPC_KIND.skier, flags: m.F.hasSkis, r: { cur: { x: 300, z: 0 } } });
  share.copies.set(4, { kind: m.NPC_KIND.skier, flags: 0, r: { cur: { x: 30, z: 0 } } });
  share.copies.set(3, { kind: m.NPC_KIND.walker, r: { cur: { x: 5, z: 0 } } });
  check(ski.friendsSkiers(0, 0, 200) === 1, "a friend's skiers near a place are counted, not those far off nor walkers");
  share.copies.clear();
  const late = pool.slice(0, 7);
  for (const k of late) k.active = false;
  run(2.2);
  for (const k of late) k.active = true;
  const steady = run(6);
  check(messages <= 16, `the skiers' poses share a message instead of taking turns (${messages} messages in 6 s)`);
  check(
    pool.every((_, i) => steady.filter((e) => e[2] === i * 300).length >= messages - 2),
    "and every skier is in each of them",
  );
  players.clear();
  run(10);
  check(messages === 0, "nothing is sent while nobody else is in the room");
  check(!ski.shown(pool[0]), "and no skier is held for a friend who left");
  players.set(5, { cur: null });
  run(2);
  check(messages === 0, "nor to someone whose position the room does not know yet");
  players.set(5, { cur: { ...watcher, x: 700, z: 0 } });
  run(10);
  check(messages === 0, "nor to someone further away than the room passes villagers on");
  players.set(5, { cur: watcher });
  share.onWire(["L", 5, 0, knows]);
  run(0.4);
  check(messages > 0 && out.length > 0, "someone coming is told at once");
  const word = (e) => e[1] === m.NPC_KIND.say && e[0] === m.KNOWS_SLOT && (e[7] & m.KNOWS_LIFT) !== 0;
  check(out.some(word), "and that I know lift skiers with it");
  run(1.5);
  check(out.filter(word).length === 1, "which I say once more a second later, in case the room did not have my place yet");
  const extra = ski.skiers.slice(50, 60);
  extra.forEach((k, i) =>
    Object.assign(k, { active: true, x: i * 3, y: 0, z: 14, v: 4, fallT: 0, out: 0, fight: null, leader: null, patrol: false, role: "skier" }),
  );
  run(2);
  const at = new Map();
  let widest = 0;
  for (let i = 0; i < 60; i++) {
    out.length = 0;
    share.frame(0.1, true, false);
    for (const e of out) {
      if (e[1] !== m.NPC_KIND.skier) continue;
      widest = Math.max(widest, i - (at.get(e[0]) ?? i));
      at.set(e[0], i);
    }
  }
  check(at.size >= 24 && widest <= 5, `more skiers than one message holds each still get a pose every 0.4 s (${at.size} skiers, widest gap ${widest / 10} s)`);
  for (const k of extra) k.active = false;
  const swapped = first.find((e) => e[2] === 1500)[0];
  pool[5].look = m.makeLook(new m.Rng(99), "ski");
  check(
    run(1).some((e) => e[0] === swapped && e.length > m.NPC_HEAD_LEN),
    "a pooled skier that became someone else sends the new look at once",
  );
  pool[0].v = 0;
  pool[1].v = 0;
  const slot = first.find((e) => e[2] === 0)[0];
  check(run(6).filter((e) => e[0] === slot).length > 10, "a skier that stops for a rest goes on being sent, so it does not vanish from the other screens");
  const stranger = ski.skiers[40];
  Object.assign(stranger, { active: true, x: -30, y: 0, z: 10, v: 0, fallT: 0, out: 0, fight: null, leader: null, patrol: false, role: "skier" });
  check(
    run(2).some((e) => e[2] === -3000),
    "a skier who rests is sent before they set off, so nobody sees them appear",
  );

  stranger.active = false;
  watcher.x = 60;
  const offLift = ski.skiers.slice(70, 110);
  offLift.forEach((k, i) =>
    Object.assign(k, {
      active: true,
      offLift: true,
      x: 80 - 2 * i,
      y: 0,
      z: 30,
      v: 4,
      fallT: 0,
      out: 0,
      fight: null,
      leader: null,
      patrol: false,
      role: "skier",
    }),
  );
  const fromLift = () => new Set(run(2).flatMap((e) => (e[4] === 3000 ? [e[2] / 100] : [])));
  const shown = fromLift();
  check(
    shown.size === 16 && [...shown].every((x) => Math.abs(x - 60) <= 16) && messages <= 10,
    `of the people who came off a busy lift the nearest to a friend are sent (${shown.size}, ${messages} messages in 2 s)`,
  );
  watcher.x = 65;
  check(
    [...fromLift()].every((x) => shown.has(x)),
    "and the same ones as the friend moves a little",
  );
  watcher.x = 20;
  check(
    [...fromLift()].some((x) => x < 30),
    "but those near where the friend went take their place",
  );
  run(8);
  const said = out.filter((e) => e[1] === m.NPC_KIND.say);
  check(
    said.length >= 1 && said.length <= 3 && said.every((e) => word(e) && e.length === m.NPC_HEAD_LEN),
    `every few seconds I say that I know lift skiers, in an entry the room lets through (${said.length} in 8 s)`,
  );
  players.set(6, { cur: { x: 30, z: 0, interior: "", mode: "walk" } });
  run(1);
  const held = run(2);
  check(
    !held.some((e) => e[4] === 3000) && held.some((e) => e[4] === 1000),
    "near a friend whose older version never says so, nobody from the lift is sent: they have their own. The other skiers are",
  );
  players.get(6).cur.interior = "v1";
  run(1);
  check(fromLift().size === 0, "also while that friend is indoors, where the room still passes mine on to them");
  players.get(6).cur.interior = "";
  players.get(6).cur.x = 600;
  run(1);
  check(fromLift().size === 16, "an older friend further off than my skiers reach holds nothing back");
  players.get(6).cur.x = 30;
  run(1);
  share.onWire(["L", 6, 0, [m.KNOWS_SLOT, m.NPC_KIND.say, 3000, 0, 0, 0, 0, 0]]);
  check(fromLift().size === 0, "back near me, what they say they know has to be lift skiers");
  share.onWire(["L", 6, 0, knows]);
  run(1);
  check(fromLift().size === 16, "and once they have reloaded and say so, all are sent again");
  players.set(6, { cur: { x: 30, z: 0, interior: "", mode: "walk" } });
  run(1);
  check(fromLift().size === 0, "somebody who gets the number of a friend who left is not believed in their place, also when I drew nothing in between");
  players.get(6).cur.x = 600;
  players.get(6).samples = [{ x: 30, z: 0, interior: "" }];
  run(1);
  check(fromLift().size === 0, "nor is an older friend left out who is drawn far off but was last heard near");
  players.delete(6);
  players.set(2, { cur: { x: 30, z: 0, interior: "", mode: "walk" } });
  run(1);
  check(fromLift().size === 0, "an older friend with a lower number than mine counts the same");
  players.delete(2);
  run(1);
  const crowd = ski.skiers.slice(115, 129);
  crowd.forEach((k, i) =>
    Object.assign(k, { active: true, x: i * 2, y: 0, z: -40, v: 4, fallT: 0, out: 0, fight: null, leader: null, patrol: false, role: "skier" }),
  );
  run(2);
  const packed = run(6);
  const least = Math.min(...crowd.map((k) => packed.filter((e) => e[2] === k.x * 100 && e[4] === -4000).length));
  check(least >= 12, `the other skiers of a crowded slope keep their pace beside them (${least} poses in 6 s)`);
  const beside = Map.groupBy(
    packed.filter((e) => e[4] === 3000),
    (e) => e[2],
  );
  check(
    beside.size > 0 && beside.size <= 6 && [...beside.values()].every((l) => l.length >= 12),
    `and only as many from the lift as there is room for (${beside.size})`,
  );
  run(12);
  check(
    raw.every((g) => g.length - 1 === 16) && out.filter(word).length >= 2,
    `what I know still goes out when every message is full (${out.filter(word).length} in 12 s)`,
  );
  for (const k of crowd) k.active = false;
  for (const k of offLift) Object.assign(k, { active: false, offLift: false });

  watcher.x = 160;
  const poses = (k) => run(1).filter((e) => e[2] === k.x * 100 && e[4] === k.z * 100).length;
  const leaver = pool[6];
  leaver.x = 110;
  check(poses(leaver) >= 2, "a skier near the edge of my area is sent");
  let kept = true;
  for (let x = 115; x <= 220; x += 5) {
    leaver.x = x;
    kept &&= poses(leaver) >= 2;
  }
  check(kept, "a skier that skis out of my area goes on being sent past a watching player");
  leaver.v = 0;
  check(poses(leaver) >= 2, "it is still sent when it rests out there");
  leaver.v = 4;
  watcher.x = 90;
  const outsider = ski.skiers[41];
  Object.assign(outsider, { active: true, x: 150, y: 0, z: 130, v: 4, fallT: 0, out: 0, fight: null, leader: null, patrol: false, role: "skier" });
  check(poses(outsider) === 0, "a skier well behind the watcher, never in my area, is not sent");
  outsider.z = 100;
  check(poses(outsider) >= 2, "but one coming up from behind is, before they pass and seem to come from nothing");
  outsider.active = false;
  run(6);
  Object.assign(outsider, { active: true, z: 130 });
  watcher.yaw = Math.PI;
  check(poses(outsider) >= 2, "but one ahead of the watcher is sent from there, so they do not see them appear at the edge of my area");
  watcher.yaw = 0;
  run(1);
  check(poses(outsider) >= 2, "and goes on being sent when the watcher turns away");
  run(11);
  check(poses(outsider) >= 2, "for as long as they are no farther off than where the watcher would see them appear");
  outsider.z = 230;
  check(poses(outsider) === 0, "but not when they are farther off and have been behind everybody for a while");
  outsider.active = false;
  const ahead = ski.skiers.slice(50, 70);
  const slots = () => new Set(ahead.filter((k) => run.last.some((e) => e[2] === k.x * 100 && e[4] === k.z * 100)));
  ahead.forEach((k, i) =>
    Object.assign(k, { active: true, x: 150 + i, y: 0, z: 263 - 2 * i, v: 4, fallT: 0, out: 0, fight: null, leader: null, patrol: false, role: "skier" }),
  );
  watcher.yaw = Math.PI;
  run.last = run(2);
  check(slots().size === 8 && ahead.slice(-8).every((k) => slots().has(k)), `at most eight of those far ahead are sent, the nearest (${slots().size})`);
  const nearer = ahead.slice(0, 14);
  for (const k of ahead) k.active = nearer.includes(k);
  nearer.forEach((k, i) => (k.z = 150 + 2 * i));
  run(1);
  run.last = run(2);
  check(slots().size === nearer.length, `but all who come nearer, before they are in my area (${slots().size})`);
  for (const k of ahead) k.active = false;
  const many = ski.skiers.slice(50, 90);
  many.forEach((k, i) =>
    Object.assign(k, { active: true, x: 150 + (i % 20), y: 0, z: 150 + i, v: 4, fallT: 0, out: 0, fight: null, leader: null, patrol: false, role: "skier" }),
  );
  const inArea = pool.filter((k) => k.active && Math.hypot(k.x, k.z) < 120);
  for (const k of inArea) k.active = false;
  run(9);
  for (const k of inArea) k.active = true;
  run(1);
  const crammed = run(4);
  const fewest = Math.min(...inArea.map((k) => crammed.filter((e) => e[2] === k.x * 100 && e[4] === k.z * 100).length));
  check(inArea.length > 10 && fewest >= 8, `on a crowded slope those in my area keep their pace, whoever comes from ahead (${fewest} poses in 4 s)`);
  for (const k of many) k.active = false;
  watcher.yaw = 0;
  const second = { cur: { x: 90, y: 0, z: 0, yaw: Math.PI, interior: "", mode: "ski" } };
  players.set(7, second);
  share.onWire(["L", 7, 0, knows]);
  run(1);
  Object.assign(ahead[1], { active: true, x: 150, z: 200, look: m.makeLook(new m.Rng(301), "ski") });
  check(poses(ahead[1]) >= 2, "one ahead of a second friend is sent while the first looks elsewhere");
  second.cur.z = 100;
  run(1);
  Object.assign(ahead[1], { x: 100, z: 360, look: m.makeLook(new m.Rng(302), "ski") });
  check(poses(ahead[1]) === 0, "one farther than 370 m from me is not, not even ahead of them");
  second.cur.z = watcher.z = -160;
  run(1);
  Object.assign(ahead[1], { x: 0, z: 200, look: m.makeLook(new m.Rng(303), "ski") });
  check(poses(ahead[1]) === 0, "nor one farther than 300 m from every friend");
  second.cur.z = 200;
  watcher.z = 0;
  run(1);
  Object.assign(ahead[1], { x: 90, z: 350, look: m.makeLook(new m.Rng(304), "ski") });
  check(poses(ahead[1]) === 0, "nor one who comes into my reach close before the eyes of a friend far down the slope");
  second.cur.z = 0;
  run(1);
  ahead[1].z = 180;
  check(poses(ahead[1]) === 0, "nor when I have caught up with that friend, who would see all of those held back come at once");
  ahead[1].z = 350;
  second.cur.z = 200;
  run(1);
  world.heightAt = (_x, z) => (z > 260 && z < 290 ? 30 : 0);
  check(poses(ahead[1]) >= 2, "until a ridge hides them from that friend");
  world.heightAt = () => 0;
  ahead[1].look = m.makeLook(new m.Rng(305), "ski");
  second.cur.yaw = 0;
  run(1);
  check(poses(ahead[1]) === 0, "one behind that friend is not sent from so far");
  ahead[1].z = 310;
  check(poses(ahead[1]) >= 2, "but one close behind them is, though they may soon pass");
  second.cur.z = 0;
  ahead[1].active = false;
  players.delete(7);
  watcher.yaw = Math.PI;
  run(1);
  const old = { cur: { x: 90, y: 0, z: 0, yaw: Math.PI, interior: "", mode: "ski" } };
  Object.assign(ahead[0], { active: true, offLift: true, x: 150, z: 200 });
  run(9);
  check(poses(ahead[0]) >= 2, "one who came off a lift is sent from ahead too");
  players.set(6, old);
  run(1);
  ahead[0].look = m.makeLook(new m.Rng(300), "ski");
  check(poses(ahead[0]) === 0, "but not while an older version is near");
  players.delete(6);
  Object.assign(ahead[0], { active: false, offLift: false });
  const [lead, ...kids] = ahead.slice(0, 6);
  Object.assign(lead, { active: true, x: 160, z: 245, look: m.makeLook(new m.Rng(200), "ski"), role: "instructor" });
  kids.forEach((k, i) => Object.assign(k, { active: true, leader: lead, role: "kid", x: 160, z: 242 - 3 * i, look: m.makeLook(new m.Rng(201 + i), "kid") }));
  ahead.slice(6, 12).forEach((k, i) => Object.assign(k, { active: true, x: 160 + i, z: 225, look: m.makeLook(new m.Rng(220 + i), "ski") }));
  run.last = run(2);
  check(
    [lead, ...kids].every((k) => slots().has(k)),
    "a ski class ahead comes whole, not cut off at the eighth",
  );
  for (const k of ahead) Object.assign(k, { active: false, leader: null, role: "skier" });
  watcher.yaw = 0;
  watcher.x = 160;
  run(1);
  Object.assign(outsider, { active: true, z: 20 });
  leaver.z = 130;
  leaver.look = m.makeLook(new m.Rng(100), "ski");
  check(poses(leaver) === 0, "a pooled skier that respawns out there as someone new is not sent");
  const far = pool[7];
  far.x = 118;
  run(1);
  far.x = -119;
  far.z = 0;
  run(1);
  far.x = -125;
  far.z = 90;
  run(11);
  check(poses(far) === 0, "a skier out of my area and far from every player stops being sent");
  watcher.x = 420;
  const follower = pool[8];
  follower.x = -100;
  check(poses(follower) >= 2, "a watcher far off is sent the far side of my area too, since it keeps no skiers there itself");
  follower.x = 119;
  run(1);
  follower.x = 375;
  check(poses(follower) >= 2, "a skier is still sent far from me beside a watcher");
  follower.x = 395;
  check(poses(follower) === 0, "a skier near the room's limit stops being sent");
  follower.x = 119;
  run(1);
  watcher.x = 460;
  run(5);
  follower.x = 200;
  follower.z = 130;
  watcher.x = 160;
  check(poses(follower) === 0, "a skier nobody was shown for a while is not sent again from outside my area");
  follower.z = 10;

  follower.x = 100;
  run(1);
  players.set(1, { cur: { x: 230, z: 0, interior: "", mode: "ski" } });
  share.onWire(["L", 1, 0]);
  share.skiSenders.set(1, performance.now());
  follower.x = 125;
  outsider.x = 115;
  outsider.look = m.makeLook(new m.Rng(310), "ski");
  const crossing = run(1);
  check(crossing.filter((e) => e[2] === 12500).length >= 2, "a skier that enters another keeper's area goes on being sent");
  check(!crossing.some((e) => e[2] === 11500), "a skier first met inside another keeper's area is not sent");
  watcher.yaw = -Math.PI / 2;
  outsider.x = 200;
  run(9);
  check(share.seenAhead(200, 20) && poses(outsider) === 0, "nor when it is ahead of a watcher, since that keeper sends its own there");
  watcher.yaw = 0;
  check(share.skiCeded(230, 0), "a keeper within reach keeps the skiers around it");
  players.get(1).cur.x = 460;
  run(1);
  check(!share.skiCeded(460, 0), "a keeper too far off to send me its skiers does not empty its slope on my screen");

  share.copies.clear();
  const shown64 = Array.from({ length: 64 }, (_, i) => {
    const e = [i, m.NPC_KIND.skier, 20000 + i * 100, 0, 20000, 0, 0, m.F.grounded | m.F.hasSkis];
    m.lookToWire(m.makeLook(new m.Rng(400 + i), "ski"), e);
    return e;
  });
  share.onWire(["L", 5, 0, ...shown64]);
  const distant = share.copies.size;
  for (const e of shown64.slice(50)) (e[2] = 9000), (e[4] = 0);
  share.onWire(["L", 5, 0, ...shown64.slice(50)]);
  check(distant === 48 && share.copies.size === 62, `skiers far off leave places for those near me (${distant}, then ${share.copies.size})`);
  for (const c of share.copies.values()) c.r.dispose();
  share.copies.clear();

  players.delete(1);
  for (const k of ski.skiers) k.active = false;
  run(14);
  run(9);
  const alone = raw.filter((g) => g.length === 2 && word(g[1])).length;
  check(
    alone >= 2 && raw.some((g) => g.length === 1) && raw.every((g) => g.length <= 2),
    `with nobody to send, what I know goes in a message of its own beside the empty one that every version is passed (${alone} in 9 s)`,
  );
  me.inside = { id: "v1" };
  run(1);
  run(9);
  check(messages > 0 && !out.some(word), "indoors, where the room passes no entry on, I do not say it");
  me.inside = null;
  run(3.9);
  check(out.filter(word).length === 2, "and say it twice on the way out, in case the room still has me indoors");
  net.serverFx &= ~m.FX_TALK;
  run(9);
  check(messages > 0 && raw.every((g) => g.length === 1), "a room from before say entries is never sent one");
  net.serverFx |= m.FX_TALK;
  run(3);
  share.frame(0.1, false, false);
  run(1.3);
  check(out.some(word), "back from a pause I say it without waiting for its turn");
  run(3);
  players.set(9, { cur: { x: 480, z: 0, interior: "", mode: "ski" } });
  share.onWire(["L", 9, 0]);
  run(1.3);
  check(out.some(word), "and to somebody I hear for the first time, before they are near");
  players.delete(9);
  run(3);
  net.selfId = 4;
  run(1.3);
  check(out.some(word), "and after a new connection");
  watcher.x = 60;
  ski.skiers.slice(70, 80).forEach((k, i) => Object.assign(k, { active: true, offLift: true, x: 60 + i, y: 0, z: 30, v: 4, fallT: 0, out: 0, fight: null }));
  share.onWire(["L", 5, 0]);
  run(1);
  check(!run(2).length, "when nobody is believed from before it");
  share.onWire(["L", 5, 0, knows]);
  run(1);
  check(run(2).length > 0, "until they say it again");
}

const slope = {
  heightAt: (x, z) => 200 + z * 0.2,
  collide: () => false,
  liftNear: () => null,
  venueNear: () => null,
  features: {
    pistes: [
      {
        type: "downhill",
        difficulty: "easy",
        points: [
          [0, 0],
          [0, -600],
        ],
      },
      {
        type: "downhill",
        difficulty: "easy",
        points: [
          [14, -600],
          [14, 0],
        ],
      },
      {
        type: "downhill",
        difficulty: "easy",
        points: [
          [-200, -100],
          [200, -140],
        ],
      },
    ],
    lifts: [],
    spawns: [],
  },
};
const copyOf = (o = {}) => ({
  x: 3,
  z: -100,
  yaw: 0,
  v: 6,
  look: m.makeLook(new m.Rng(5), "ski"),
  board: false,
  plough: false,
  patrol: false,
  akja: false,
  down: false,
  offLift: false,
  ...o,
});
{
  const own = new m.Skiers(slope, 3);
  const k = copyOf();
  const b = own.adopt(k);
  check(
    b?.active && b.run === 0 && Math.abs(b.s - 100) < 1 && b.look === k.look && b.v === 6,
    "a skier taken over is on the nearest run, at its place and speed",
  );
  check(b.x === 3 && b.z === -100, "it does not jump sideways when it is taken over");
  check(own.adopt(copyOf({ x: 120, z: -400 })) === null, "a skier far from every run is not taken over");
  const down = own.adopt(copyOf({ x: 1, z: -200, down: true }));
  check(down.fallT > 0 && down.v === 0, "a fallen skier is taken over lying down");
  const sled = own.adopt(copyOf({ patrol: true, akja: true }));
  check(sled.patrol && sled.akja && sled.victim && sled.role === "patrol", "a ski patroller keeps the rescue sled");
  own.release(b);
  check(!b.active, "a skier given back is gone");
  for (const q of own.skiers) q.active = true;
  check(own.adopt(copyOf()) === null, "no skier is taken over when all are in use");
}
let clock = 1000;
const watching = () => {
  const own = new m.Skiers(slope, 4);
  const none = { list: [], eachMirror: noop, shareable: noop };
  const owner = { x: 0, z: 0, interior: "", mode: "ski" };
  performance.now = () => clock;
  const camera = new m.PerspectiveCamera(60, 1.6, 0.1, 2000);
  camera.position.set(0, 185, 20);
  camera.updateMatrixWorld();
  const remotes = { map: new Map([[1, { cur: owner }]]), serverNow: () => clock };
  const riders = { gliding: [], glides: (is) => riders.gliding.some((g) => is(g, 0, -100)) };
  const share = new m.NpcShare({
    npcs: {
      moose: { ...none },
      bears: { ...none },
      walkers: { ...none },
      pisteSkiers: own,
      riders,
      forest: { ...none, clearMirrors: noop, shareableHunters: noop, shareableScenes: noop },
      police: { shared: noop },
      collisionBodies: [],
      extras: [],
      batch: { resume: () => false },
    },
    net: { client: { isOnline: true, watch: false }, serverFx: m.FX_NPCS | m.FX_CROWD | m.FX_SKIERS, selfId: 5, remotes },
    world: slope,
    scene: { add: noop },
    camera,
    getState: () => ({ interior: null, player: { x: 0, y: 0, z: 20, yaw: 0, mode: "walk" } }),
    send: () => true,
    openText: () => null,
  });
  share.frame(0.1, false, false);
  const entry = (slot, z, look, flags = 0, x = 0) => {
    const e = [slot, m.NPC_KIND.skier, x * 100, Math.round(slope.heightAt(x, z) * 100), z * 100, 0, 400, m.F.grounded | m.F.hasSkis | flags];
    m.lookToWire(look, e);
    return e;
  };
  const tick = (seconds) => {
    for (let i = 0; i < Math.round(seconds * 10); i++) {
      clock += 100;
      share.frame(0.1, true, false);
    }
  };
  const mine = () => own.skiers.filter((k) => k.active);
  return { own, share, owner, remotes, camera, entry, tick, mine, riders };
};
const red = m.makeLook(new m.Rng(11), "ski");
red.jacket = red.jacket.clone().setHex(0xd2232a);
red.hatType = 1;
const kids = [21, 22, 23].map((n) => m.makeLook(new m.Rng(n), "kid"));
const plain = m.makeLook(new m.Rng(31), "ski");
{
  const { share, owner, remotes, entry, tick, mine } = watching();
  const poses = () => [entry(1, -100, red), ...kids.map((k, i) => entry(2 + i, -97 + i * 3, k, m.F.plough)), entry(9, -110, plain)];
  for (let i = 0; i < 5; i++) {
    share.onWire(["L", 1, clock, ...poses()]);
    tick(0.4);
  }
  check(share.copies.size === 5 && mine().length === 0, "another player's skiers are copies while their poses come");
  for (let i = 0; i < 5; i++) {
    share.onWire(["L", 1, clock]);
    tick(0.4);
  }
  check(mine().length === 0, "a skier its owner stops sending beside the owner is not taken over");
  share.onWire(["L", 1, clock, ...poses()]);
  tick(0.4);
  owner.mode = "lift";
  tick(1.8);
  check(share.copies.size === 0 && mine().length === 5, "when the owner boards a lift, the skiers in view ski on as mine");
  const boss = mine().find((k) => k.role === "instructor");
  check(boss && mine().filter((k) => k.leader === boss).length === 3, "a ski class is taken over whole, the kids behind their instructor");
  check(mine().filter((k) => k.leader === null).length === 2, "an ordinary skier beside the class follows nobody");
  share.onWire(["L", 1, clock, ...poses()]);
  check(share.copies.size === 0, "a late pose of a skier I took over does not double it");
  remotes.map.set(3, { cur: { x: 0, z: -100, interior: "", mode: "ski" } });
  share.onWire(["L", 3, clock, entry(40, -112, plain)]);
  check(share.copies.size === 1 && mine().length === 4, "when a lower-id player took the same skier over, theirs replaces mine");
  share.onWire(["L", 8, clock, entry(41, -101, red)]);
  check(share.copies.size === 1 && mine().length === 4, "a higher-id player's version of a skier I run is ignored");
}
{
  const { own, share, camera, entry, tick, mine } = watching();
  const at = (z) => ["L", 1, clock, entry(9, z, plain)];
  for (let i = 0; i < 5; i++) {
    share.onWire(at(-110));
    tick(0.4);
  }
  tick(2.6);
  check(share.copies.size === 1 && mine().length === 0, "a short stall beside the owner takes nothing over");
  share.onWire(at(-115));
  tick(4.9);
  check(share.copies.size === 0 && mine().length === 1, "after a long silence the skier in view skis on as mine");
  share.onWire(at(-250));
  check(share.copies.size === 0 && mine().length === 1, "when its owner is back with it far off, the one in view is not doubled");
  share.onWire(["L", 8, clock, entry(3, -300, plain)]);
  check(share.copies.size === 0, "nor by a third player's version of it");
  share.frame(0.1, false, false);
  share.reset();
  share.onWire(at(-250));
  check(share.copies.size === 0 && mine().length === 1, "nor after a reconnect");
  camera.rotation.y = Math.PI;
  camera.updateMatrixWorld();
  tick(0.1);
  share.onWire(at(-250));
  check(share.copies.size === 1 && mine().length === 0, "once nobody sees it, the owner's own version is back");
  check(own.byLook(plain, (a, b) => a === b) === null, "and mine is gone");
}
{
  const { share, owner, entry, tick, mine } = watching();
  const fast = (e) => e.with(6, 600);
  const kidPoses = () => kids.map((k, i) => entry(2 + i, -97 + i * 3, k, m.F.plough));
  for (let i = 0; i < 5; i++) {
    share.onWire(["L", 1, clock, fast(entry(1, -100, red)), ...kidPoses()]);
    tick(0.4);
  }
  owner.z = 300;
  for (let i = 0; i < 9; i++) {
    share.onWire(["L", 1, clock, ...kidPoses()]);
    tick(0.2);
  }
  const boss = mine().find((k) => k.role === "instructor");
  check(boss && share.copies.size === 3, "an instructor whose owner is too far off is taken over while its kids are still sent");
  check(boss.v === 6 && boss.vTarget <= 4, "and slows to a class's pace");
  tick(1.8);
  check(mine().filter((k) => k.leader === boss).length === 3, "the kids that stop later follow the instructor taken over before them");
}
{
  const { own, share, entry } = watching();
  const b = own.adopt(copyOf({ look: plain }));
  share.onWire(["L", 8, clock, entry(3, -300, plain)]);
  check(share.copies.size === 0 && b.active, "a skier I run myself is not doubled when another player who took it over sends it");
  const kid = own.adopt(copyOf({ z: -96, plough: true, look: kids[0] }), b);
  own.release(b);
  check(kid.active && kid.leader === null, "nobody follows a skier that was given back");
}
{
  const { share, entry } = watching();
  share.onWire(["L", 1, clock, entry(1, -100, red), [m.KNOWS_SLOT, m.NPC_KIND.say, 0, 0, -10000, 0, 0, m.KNOWS_LIFT]]);
  check(share.copies.size === 1 && share.stats.heard === 1, "a friend's word that they know lift skiers comes with their skiers and shows nobody");
}
{
  const { own, share, camera, entry, tick, riders } = watching();
  const seat = m.seatLook(plain, 7, 2);
  const theirs = (z) => share.onWire(["L", 1, clock, entry(9, z, m.seatLook(plain, 7, 2), m.SKI_LIFT)]);
  riders.gliding.push(seat);
  theirs(-100);
  check(share.copies.size === 0, "somebody I see getting off a lift is not doubled by a friend's version");
  riders.gliding.length = 0;
  const b = own.adopt(copyOf({ look: seat }));
  b.offLift = true;
  theirs(-104);
  check(b.active && share.copies.size === 0, "nor when they ski on in my view, and they do not hop to where the friend has them");
  share.onWire(["L", 1, clock, entry(10, -300, m.seatLook(plain, 7, 3), m.SKI_LIFT)]);
  check(b.active && share.copies.size === 1, "somebody dressed alike from another seat is somebody else");
  share.onWire(["L", 1, clock, entry(11, -104, m.seatLook(red, 7, 2), m.SKI_LIFT)]);
  check(b.active && share.copies.size === 1, "nor is there somebody else from the queue on the same seat");
  camera.rotation.y = Math.PI;
  camera.updateMatrixWorld();
  tick(0.1);
  theirs(-104);
  check(!b.active && share.copies.size === 2, "once nobody looks, the friend's version takes over");
}
{
  const { share, entry, tick, mine, riders } = watching();
  const theirs = (seat, z = -100) => entry(seat, z, m.seatLook(plain, 9, seat), m.SKI_LIFT);
  for (let i = 0; i < 4; i++) {
    share.onWire(["L", 1, clock, theirs(1), theirs(2)]);
    tick(0.4);
  }
  check(share.copies.size === 2, "two from the seats of one chair are both shown");
  for (let i = 0; i < 6; i++) {
    share.onWire(["L", 1, clock, theirs(1)]);
    tick(0.4);
  }
  check(share.copies.size === 1 && mine().length === 1 && mine()[0].v > 0, "one of a crowd whom its owner leaves out skis on here instead of vanishing");
  riders.gliding.push(m.seatLook(plain, 9, 1));
  share.onWire(["L", 1, clock, theirs(1)]);
  check(share.copies.size === 0, "a friend's version that came before the rider got off here makes room for that one");
}
{
  const own = new m.Skiers(slope, 3);
  const k = { x: -45, z: -300, offLift: true, v: 4 };
  check(own.adopt(copyOf({ ...k, offLift: false })) === null, "an ordinary skier so far from every run is not taken over");
  const b = own.adopt(copyOf(k));
  check(b?.x === -45 && b.offLift, "somebody on the way from a lift to its run is");
  const ploughing = Array.from({ length: 12 }, () => own.adopt(copyOf({ offLift: true, plough: true, look: kids[0] })));
  check(
    ploughing.every((p) => p.amp <= 2.5 && p.swing === p.amp),
    "a child who snow-ploughs off a lift keeps to small turns",
  );
  for (const p of ploughing) own.release(p);
  own.targetCount = () => 0;
  own.updateQueues = noop;
  const stepCtx = {
    world: slope,
    hour: 12,
    time: 0,
    dt: 0.05,
    budget: 1,
    px: 60,
    pz: -300,
    pmode: "inside",
    cam: { x: 60, y: 160, z: -300 },
    bodies: [],
    say: noop,
  };
  stepCtx.frustum = { intersectsSphere: () => true };
  const sideways = [];
  for (let i = 0; i < 100; i++) {
    const x = b.x;
    stepCtx.time += 0.05;
    own.update(stepCtx);
    sideways.push(Math.abs(b.x - x));
  }
  check(b.x > -45 && Math.max(...sideways) < 0.35, `and skis over to it without a leap (${Math.max(...sideways).toFixed(2)} m in a step)`);
}
{
  const seats = new Set();
  let off = 0;
  for (let carrier = 0; carrier < 1000; carrier++)
    for (let k = 0; k < 4; k++) {
      const l = m.seatLook(plain, carrier, k);
      seats.add(`${l.hat.getHex()} ${l.glove.getHex()}`);
      for (const c of ["hat", "glove"])
        for (const shift of [0, 8, 16]) off = Math.max(off, Math.abs(((l[c].getHex() >> shift) & 255) - ((plain[c].getHex() >> shift) & 255)));
    }
  check(seats.size === 4000 && off <= 3, "every seat of a lift is told apart by colours nobody can tell apart");
}
{
  const { own, share, camera, entry, tick, mine } = watching();
  const boss = own.adopt(copyOf({ look: red }));
  const far = own.adopt(copyOf({ z: -130, plough: true, look: kids[0] }), boss);
  share.skiAdopted.set(1 * 256 + 1, { b: boss, look: red });
  const back = () => share.onWire(["L", 1, clock, entry(1, -300, red)]);
  camera.rotation.y = Math.PI;
  camera.updateMatrixWorld();
  far.z = 60;
  tick(0.1);
  back();
  check(boss.active && share.copies.size === 0, "an instructor out of view stays mine while one of its kids is in view");
  far.z = -130;
  boss.fight = { mode: "angry" };
  back();
  check(boss.active, "a skier I am fighting is not given back");
  boss.fight = null;
  back();
  check(!boss.active && share.copies.size === 1, "an unseen skier goes back to its first owner when that one sends it again");
  check(!mine().includes(boss) && far.leader === null, "and leaves no follower tied to it");
}
{
  const { share, entry, tick } = watching();
  share.onWire(["L", 3, clock, entry(4, -300, plain)]);
  tick(0.2);
  share.onWire(["L", 8, clock, entry(5, -300, plain)]);
  check(share.copies.size === 1 && share.copies.has(3 * 256 + 4), "of two players sending the same skier, the lower id's is shown");
  share.onWire(["L", 1, clock, entry(6, -290, plain)]);
  check(share.copies.size === 1 && share.copies.has(256 + 6), "and gives way to a still lower id's");
  tick(0.2);
  share.onWire(["L", 0, clock, entry(7, -200, plain)]);
  check(share.copies.size === 1 && share.copies.has(256 + 6), "but not in view when that one is far from it");
}
{
  const { share, owner, entry, tick, mine } = watching();
  const both = () => share.onWire(["L", 1, clock, entry(1, -100, red), entry(2, -97, kids[0], m.F.plough)]);
  both();
  tick(0.2);
  both();
  owner.z = 300;
  const bossOnly = (n) => {
    for (let i = 0; i < n; i++) {
      share.onWire(["L", 1, clock, entry(1, -100, red)]);
      tick(0.2);
    }
  };
  bossOnly(15);
  check(share.copies.size === 2 && mine().length === 0, "a kid waits for its instructor while that one is still sent");
  bossOnly(10);
  check(share.copies.size === 1 && mine().length === 1, "but skis on as mine before it would vanish");
}
{
  const looksOf = () => {
    const own = new m.Skiers(slope);
    for (const k of own.skiers) own.setup(k, "easy");
    return own.skiers.map((k) => Math.round(k.look.seed * 65535));
  };
  const theirs = new Set(looksOf());
  const same = looksOf().filter((q) => theirs.has(q)).length;
  check(same < 10, `two players' games make different skiers (${same} alike)`);
}
{
  installBeasts(m);
  const world = { ...slope, features: new Proxy(slope.features, { get: (t, k) => t[k] ?? [] }) };
  const seeds = () => new m.NpcSystem(new m.Scene(), world, { append: noop, appendChild: noop }).pisteSkiers.skiers.map((k) => k.look.seed).join();
  const [one, other] = [seeds(), seeds()];
  check(one !== other, "NpcSystem gives a real game's skiers a random seed");
  window.__seed = { skiers: 4 };
  const first = seeds();
  Math.random();
  check(seeds() === first, "a seeded page gets the same skiers, whatever drew from Math.random before them");
  delete window.__seed;

  const npcs = new m.NpcSystem(new m.Scene(), world, { append: noop, appendChild: noop });
  Object.assign(globalThis, { innerWidth: 1280, innerHeight: 720 });
  npcs.bubbles.update = noop;
  npcs.bubbles.say = noop;
  const talker = { x: 900, z: 900, y: 0, r: 0.3, role: "tourist", kind: "ped" };
  npcs.extras.push((c) => {
    c.bodies.length = 0;
    c.bodies.push(talker);
  });
  const found = () => {
    npcs.update(1 / 60, { x: 0, y: 200, z: 0, yaw: 0, hour: 12, mode: "walk" }, new m.PerspectiveCamera());
    return [900, 950].filter((x) => npcs.bodiesNear(x, 900, 5, []).includes(talker)).join();
  };
  check(found() === "900", "somebody is found where they stand");
  talker.x = 950;
  check(found() === "950", "and where they went, in the next frame, though as many people are about");
}

/** I look up the slope, so I see nobody below me; friend 1 keeps the skiers there, and friend 7 is shown mine. */
const lookingAway = () => {
  const own = new m.Skiers(slope, 6);
  own.updateQueues = noop;
  own.spawn = () => false;
  own.targetCount = () => 160;
  const none = { list: [], eachMirror: noop, shareable: noop };
  const me = { x: 0, y: 0, z: -90, yaw: Math.PI, mode: "ski" };
  const keeper = { x: 10, y: 0, z: -300, yaw: 0, interior: "", mode: "ski" };
  const third = { x: 14, y: 0, z: -310, yaw: 0, interior: "", mode: "ski" };
  const players = new Map([
    [1, { cur: keeper }],
    [7, { cur: third }],
  ]);
  const sent = [];
  performance.now = () => clock;
  const share = new m.NpcShare({
    npcs: {
      moose: { ...none },
      bears: { ...none },
      walkers: { ...none },
      pisteSkiers: own,
      riders: { glides: () => false },
      forest: { ...none, clearMirrors: noop, shareableHunters: noop, shareableScenes: noop },
      police: { shared: noop },
      collisionBodies: [],
      extras: [],
      batch: { resume: () => false },
    },
    net: {
      client: { isOnline: true, watch: false },
      serverFx: m.FX_NPCS | m.FX_CROWD | m.FX_SKIERS | m.FX_TALK,
      selfId: 5,
      remotes: { map: players, serverNow: () => clock },
    },
    world: slope,
    scene: { add: noop },
    camera: new m.PerspectiveCamera(),
    getState: () => ({ interior: null, player: me }),
    send: (msg) => sent.push(...msg.slice(1).filter((e) => e[1] === m.NPC_KIND.skier)),
    openText: () => null,
  });
  const ctx = {
    world: slope,
    hour: 12,
    time: 0,
    dt: 0.1,
    budget: 1,
    px: me.x,
    pz: me.z,
    pmode: "inside",
    cam: { x: me.x, y: 190, z: me.z },
    bodies: [],
    say: noop,
    frustum: { intersectsSphere: () => false },
  };
  const tick = (seconds) => {
    for (let i = 0; i < Math.round(seconds * 10); i++) {
      if (i % 20 === 0) for (const id of players.keys()) share.onWire(["L", id, clock, [m.KNOWS_SLOT, m.NPC_KIND.say, 0, 0, 0, 0, 0, m.KNOWS_LIFT]]);
      share.skiSenders.set(1, clock);
      clock += 100;
      ctx.time += 0.1;
      share.frame(0.1, true, false);
      own.update(ctx);
    }
  };
  const put = (z, o = {}) => {
    const k = own.adopt(copyOf({ x: 0, z, v: 5 }));
    return Object.assign(k, { look: m.makeLook(new m.Rng(700 - z), "ski"), vTarget: 5 }, o);
  };
  share.frame(0.1, false, false);
  tick(0.4);
  const away = (seconds) => {
    for (let i = 0; i < seconds * 10; i++) {
      clock += 100;
      share.frame(0, false, false);
    }
    for (const id of players.keys()) share.onWire(["L", id, clock]);
  };
  const poses = (k) => {
    sent.length = 0;
    tick(1);
    const slot = share.owned.get(k)?.slot;
    return sent.filter((e) => e[0] === slot).length;
  };
  return { own, share, players, keeper, third, ctx, tick, put, poses, away };
};
{
  const { own, share, keeper, third, ctx, tick, put, poses } = lookingAway();
  const passer = put(-165);
  const never = put(-250);
  tick(1);
  check(passer.active && !never.active, "one of mine in a friend's area, whom nobody was shown, is still taken away");
  tick(9);
  check(share.skiCeded(passer.x, passer.z) && passer.active, "but one whom my friends are shown skis on into that area though I look away");
  check(poses(passer) >= 2, "and they go on being told where");
  const teacher = put(-168, { role: "instructor" });
  const pupil = put(-150, { role: "kid", leader: teacher, lag: 3 });
  tick(10);
  check(teacher.active && pupil.active && pupil.leader === teacher, "so does a ski class, whole");
  own.kill(teacher, ctx);
  check(pupil.active && pupil.leader === null, "a child whom they are shown skis on alone when its teacher is gone");
  keeper.z = third.z = -900;
  tick(6);
  check(passer.active && !own.shown(passer), "one whom no friend is shown any more is nobody's to keep");
  keeper.z = third.z = passer.z;
  tick(1);
  check(!passer.active, "so back in a friend's area they are taken away");
}
{
  const { own, share, players, third, ctx, tick, put } = lookingAway();
  const passer = put(-165);
  const other = put(-40);
  tick(1);
  check(own.shown(passer) && own.shown(other), "skiers near me are shown to the friends");
  players.delete(1);
  third.z = -330;
  tick(1);
  const below = put(-310);
  tick(1);
  own.targetCount = () => -10;
  tick(4);
  check(below.active && !share.skiCeded(below.x, below.z), "and none of them is taken away because my slope has too many");
  for (const k of own.skiers) if (!k.active) Object.assign(k, { active: true, x: 0, z: 500, fight: null, leader: null });
  const order = own.skiers.indexOf(below);
  own.topNear = () => ({ ways: [0] });
  own.skiers.unshift(...own.skiers.splice(order, 1));
  check(own.offLift(ctx, 0, -20, 0, -1, 3, plain, 0) && below.active && below.look !== plain, "nor to make room for somebody who gets off a lift");
  for (const k of own.skiers) if (k !== below) k.fight = {};
  check(!own.offLift(ctx, 0, -20, 0, -1, 3, plain, 0) && below.active, "not even when nobody else can go");
}
{
  const { own, share, tick, put, away } = lookingAway();
  const passer = put(-165);
  tick(4);
  away(30);
  tick(1);
  check(!passer.active && !own.shown(passer), "after a long pause, when the friends' versions are gone, one in their area is taken away");
  const next = put(-160);
  tick(7);
  away(2);
  tick(1);
  check(share.skiCeded(next.x, next.z) && next.active, "but not after a short one");
}
{
  const { players, share, keeper, put, poses, tick } = lookingAway();
  const passer = put(-140);
  tick(1);
  players.delete(7);
  tick(1);
  const fresh = put(-120);
  check(share.takers.length === 0 && poses(passer) >= 2, "when the friend who was shown mine leaves, the other one still sees those skiers ski on");
  check(poses(fresh) === 0, "but is sent nobody new");
  tick(4);
  check(passer.active && poses(passer) >= 2, "also once they are in that friend's own area");
  keeper.z = -170;
  tick(1);
  const farther = put(-400);
  check(!share.skiCeded(0, -400) && poses(farther) === 0, "nor is somebody new sent from ahead of them");
  const near = put(-60);
  players.set(7, { cur: { x: 0, y: 0, z: -300, yaw: 0, interior: "", mode: "ski" } });
  keeper.z = -360;
  const slow = Object.assign(near, { vTarget: 0, v: 0 });
  tick(1);
  players.delete(7);
  tick(1);
  const still = poses(slow);
  keeper.z = -480;
  tick(1);
  check(still >= 2 && poses(slow) === 0, "and one near me stops being sent when that friend is over 320 m away");
}

{
  const { own, share, players, third, ctx, tick, put } = lookingAway();
  players.delete(1);
  const me = share.d.getState().player;
  me.z = ctx.pz = ctx.cam.z = -590;
  Object.assign(third, { x: 0, z: -640, yaw: Math.PI });
  tick(1);
  const out = [];
  const send = share.d.send;
  share.d.send = (msg) => {
    out.push(...msg.slice(1).filter((e) => e[1] === m.NPC_KIND.skier));
    return send(msg);
  };
  const last = put(-560, { board: true, plough: true });
  const slot = () => share.owned.get(last)?.slot;
  const seen = { 1: [], 2: [], 3: [] };
  let quiet = 0;
  for (let i = 0; i < 400 && last.active && seen[3].length < 10; i++) {
    out.length = 0;
    tick(0.1);
    const e = out.find((q) => q[0] === slot());
    quiet = e ? 0 : quiet + 1;
    if (quiet > 9 && i > 10) break;
    if (e) seen[last.out]?.push(e);
  }
  check(
    seen[1].length > 2 && seen[2].length > 5 && seen[3].length === 10,
    `at the end of a piste a friend is told how a skier brakes, stands and walks off, though I look away (${Object.values(seen).map((l) => l.length)})`,
  );
  check([...seen[1], ...seen[2]].every((e) => e[7] & m.F.hasSkis) && seen[2].at(-1)?.[6] === 0, "on their skis until they have stood a while");
  check(
    seen[3].slice(1).every((e) => !(e[7] & (m.F.hasSkis | m.F.plough)) && e[7] & m.F.board && e[7] & m.SKI_CARRIED),
    "and then on foot with the board",
  );
  Object.assign(last, { out: 4, v: 0, outT: 1e9, dest: 0 });
  tick(1);
  out.length = 0;
  tick(8);
  const waiting = out.filter((e) => e[0] === slot());
  check(
    waiting.length >= 8 && waiting.length <= 11 && waiting.every((e) => e[6] === 0 && e[7] & m.SKI_CARRIED),
    `and that they stand waiting with it, half as often as those who move (${waiting.length} in 8 s)`,
  );
  last.fight = { mode: "angry" };
  share.d.npcs.collisionBodies.push(last);
  me.z = last.z + 20;
  tick(1);
  const fought = share.owned.get(last)?.kind === m.NPC_KIND.person;
  last.fight = null;
  tick(1);
  check(fought && share.owned.get(last)?.kind === m.NPC_KIND.skier, "after a fight they are sent as a skier again, not as a villager without skis");
  me.z = -590;
  share.d.npcs.collisionBodies.length = 0;
  third.z = -700;
  third.yaw = 0;
  tick(1);
  check(!last.active, "when the friend too looks elsewhere they are gone");
  const unseenEnd = put(-585);
  const { look: theirs } = unseenEnd;
  tick(6);
  check(!own.skiers.some((k) => k.active && k.look === theirs), "and nobody gathers at the end of a piste that neither watches");
  own.release(last);
}
for (const offLift of [false, true]) {
  const { own, share, players, third, ctx, put } = lookingAway();
  players.delete(1);
  share.d.getState().player.z = ctx.pz = -560;
  Object.assign(third, { x: 0, z: -600, yaw: Math.PI });
  const poses = new Map();
  let t = 0;
  share.d.send = (msg) => {
    for (const e of msg.slice(1)) if (e[1] === m.NPC_KIND.skier) poses.set(e[0], [...(poses.get(e[0]) ?? []), t]);
    return true;
  };
  const coming = Array.from({ length: offLift ? 12 : 20 }, (_, i) => put(-450 - i * 3, { offLift }));
  for (let i = 0; i < 50; i++) put(-590 - i * 0.2, { out: i % 5 ? 3 : 2, v: i % 5 ? 1.25 : 0, offLift });
  for (; t < 100; t++) {
    clock += 100;
    if (t % 20 === 0) share.onWire(["L", 7, clock, [m.KNOWS_SLOT, m.NPC_KIND.say, 0, 0, 0, 0, 0, m.KNOWS_LIFT]]);
    share.frame(0.1, true, false);
  }
  const widest = Math.max(
    ...coming.map((k) => {
      const at = [0, ...(poses.get(share.owned.get(k)?.slot) ?? []), 100];
      return Math.max(...at.slice(1).map((v, i) => v - at[i]));
    }),
  );
  check(
    widest <= 15,
    `fifty people${offLift ? " off a lift" : ""} at the end of a piste do not crowd out those who still ski down (${widest / 10} s without a pose at most)`,
  );
  for (const k of own.skiers) own.release(k);
}
{
  const { share, own, players, third, ctx, tick, put } = lookingAway();
  players.delete(1);
  share.d.getState().player.z = ctx.pz = ctx.cam.z = -590;
  Object.assign(third, { x: 0, z: -640, yaw: Math.PI });
  tick(1);
  const last = [];
  share.d.send = (msg) => last.push(...msg.slice(1).filter((e) => e[1] === m.NPC_KIND.skier && e[0] === share.owned.get(guest)?.slot));
  const guest = put(-600, { out: 3, dest: 1, gx: 12, gz: -604, wx: 0, wz: -600, outT: 60, v: 0 });
  const { look } = guest;
  for (let i = 0; i < 5; i++) {
    clock += 100;
    share.frame(0.1, true, false);
  }
  for (let i = 0; i < 200 && guest.active && guest.look === look; i++) tick(0.1);
  const [, , x, , z, , v] = last.at(-1) ?? [];
  const there = Math.hypot(x / 100 - 12, z / 100 + 604);
  check(
    !own.byLook(look, (a, b) => a === b) && there < 2.3 && v >= 60,
    `somebody who goes in is last sent walking up to the door (${there.toFixed(1)} m, ${v / 100} m/s)`,
  );
}
{
  const { share, camera, entry, tick, mine } = watching();
  const foot = (slot, z, x = 0, flags = 0) => {
    const e = entry(slot, z, plain, flags, x);
    e[7] = (e[7] & ~m.F.hasSkis) | m.SKI_CARRIED;
    e[6] = 125;
    return e;
  };
  const send = (e) => share.onWire(["L", 1, clock, e]);
  const copy = () => [...share.copies.values()][0];
  const drawn = () => copy()?.r.cur;
  for (let i = 0; i < 10; i++) {
    send(Object.assign(entry(4, -100, plain), { 6: 0 }));
    tick(0.4);
  }
  check(share.copies.size === 1 && drawn().mode === "ski", "a friend's skier who stands at the end of a piste stays");
  let swap = 1;
  for (let i = 0; i < 20; i++) {
    send(foot(4, -100 - i * 0.5));
    tick(0.4);
    swap = Math.min(swap, copy().r.equipmentT);
  }
  check(share.copies.size === 1 && drawn().mode === "walk" && drawn().flags & m.F.hasSkis && drawn().z < -107, "then walks off with the skis carried");
  check(swap === 1, "and has them on the shoulder at once, not sliding along while they come off");
  tick(1.6);
  const z = drawn().z;
  check(drawn().mode === "walk" && z < -109.5, "in a short stall they walk on a little");
  send(foot(4, -111));
  tick(0.8);
  check(share.copies.size === 1 && !copy().stray && drawn().mode === "walk" && Math.abs(drawn().z - z) < 2, "a short stall changes nothing");
  tick(9);
  check(
    share.copies.size === 1 && copy().stray && drawn().mode === "walk" && drawn().flags & m.F.hasSkis && drawn().z < -116,
    "when the poses stop for good they walk on in my view, skis and all",
  );
  check(mine().length === 0, "and are not put back on a piste");
  camera.rotation.y = Math.PI;
  camera.updateMatrixWorld();
  tick(1);
  check(share.copies.size === 0, "until I look away");
  const gone = foot(5, -100);
  gone[7] &= ~m.SKI_CARRIED;
  send(gone);
  check(share.copies.size === 0, "one on foot without skis or a class, as a teacher sends a child who is gone, is not shown");
}
{
  const { share, owner, entry, tick, mine } = watching();
  owner.x = 900;
  const teacher = entry(4, -104, red);
  teacher[7] = (teacher[7] & ~m.F.hasSkis) | m.SKI_CARRIED;
  share.onWire(["L", 1, clock, teacher, entry(5, -100, kids[0], m.F.plough)]);
  for (let i = 0; i < 6; i++) {
    tick(0.4);
    share.onWire(["L", 1, clock, teacher]);
  }
  check(mine().length === 1 && mine()[0].leader === null && share.copies.size === 1, "a child does not wait for an instructor who has taken the skis off");
}
{
  const { share, own, entry, tick } = watching();
  const say = () => share.onWire(["L", 1, clock]);
  const walk = (slot, x, v, kind = plain) => {
    const e = entry(slot, -100, kind, m.F.board, x);
    e[7] = (e[7] & ~m.F.hasSkis) | m.SKI_CARRIED;
    e[6] = v;
    return e;
  };
  slope.venueNear = (x, _z, r) => (Math.abs(x) < r ? { door: [0, -102] } : null);
  for (let i = 0; i < 4; i++) {
    share.onWire(["L", 1, clock, walk(4, 1, 125), Object.assign(walk(8, 1, 125, kids[2]), { 5: 2048 }), walk(5, 9, 125, red), walk(6, 0, 0, kids[0])]);
    tick(0.4);
  }
  share.onWire(["L", 1, clock, entry(7, -100, kids[1], 0, 1)]);
  check(share.copies.size === 5 && share.copies.get(256 + 4).r.cur.flags & m.F.board, "four with boards under their arms walk about, one skis by");
  tick(1.8);
  check(share.copies.size === 5 && share.copies.get(256 + 4).r.cur.flags & m.F.board, "when their owner falls silent nobody at a door is gone, nor the board");
  say();
  tick(0.2);
  slope.venueNear = () => null;
  check(!share.copies.has(256 + 4), "one whose poses stop at a door has gone in");
  check(share.copies.has(256 + 5) && share.copies.has(256 + 6), "one farther from it, or who only stood there, has not");
  check(share.copies.has(256 + 8), "nor one who walks past it the other way");
  check(share.copies.has(256 + 7) || own.byLook(kids[1], (a, b) => a === b), "nor somebody who skied past it");
}
{
  const { share, owner, camera, entry, tick, own } = watching();
  camera.position.set(6, 90, -640);
  camera.rotation.y = 0;
  camera.updateMatrixWorld();
  tick(0.1);
  own.adopt = () => null;
  share.onWire(["L", 1, clock, Object.assign(entry(4, -590, plain), { 6: 0 }), Object.assign(entry(5, -450, m.makeLook(new m.Rng(32), "ski")), { 6: 0 })]);
  camera.rotation.y = Math.PI;
  camera.updateMatrixWorld();
  owner.mode = "lift";
  tick(9);
  const [c] = share.copies.values();
  check(share.copies.size === 1, "somebody who only rests on the piste does not walk down it");
  check(
    c?.r.cur.mode === "walk" && c.r.cur.flags & m.F.hasSkis,
    "one who stands there when the owner boards a lift, and whom no run fits, takes the skis off and walks instead of vanishing",
  );
}

if (failures) {
  console.log(`skiershare-unit: ${failures} failed`);
  process.exit(1);
}
console.log("skiershare-unit: all passed");
