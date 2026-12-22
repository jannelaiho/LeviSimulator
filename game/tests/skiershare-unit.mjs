import { build } from "esbuild";

const out = await build({
  stdin: {
    contents: `export { Skiers, victimLook } from "./src/npc/skiers.ts"; export { makeLook } from "./src/npc/look.ts"; export { Rng } from "./src/npc/rng.ts"; export { lookToWire, lookFromWire } from "./src/npcshare/wire.ts"; export { SharedLesson } from "./src/jobs/lessonShare.ts"; export { SkiClass } from "./src/jobs/lesson.ts"; export { Actors } from "./src/events/actors.ts"; export { validNpcEntries, npcInRange, F, SKI_PATROL, SKI_AKJA, SKI_PUPIL } from "./src/net/protocol.ts"; export { NpcShare } from "./src/npcshare/share.ts"; export { NPC_KIND, NPC_HEAD_LEN, FX_NPCS, FX_CROWD, FX_SKIERS } from "./src/net/protocol.ts"; export { PerspectiveCamera } from "three"; export { weaponFromBits } from "./src/combat/weapons.ts";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
  nodePaths: [new URL("../node_modules", import.meta.url).pathname],
});
const noop = () => {};
const brush = new Proxy({}, { get: (t, k) => t[k] ?? (k === "measureText" ? () => ({ width: 1 }) : noop) });
globalThis.window = globalThis;
globalThis.document = { createElement: () => ({ style: {}, getContext: () => brush }), addEventListener: noop, documentElement: { classList: { add: noop } } };
globalThis.localStorage = { getItem: () => null, setItem: noop };
globalThis.location = { search: "", href: "http://localhost/" };
globalThis.addEventListener = noop;
globalThis.matchMedia = () => ({ matches: false });
Object.defineProperty(globalThis, "navigator", { value: { userAgent: "node", maxTouchPoints: 0 }, configurable: true });
globalThis.screen = { width: 1920, height: 1080 };

const m = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`).catch((e) => {
  console.log(`FAIL load: ${String(e).slice(0, 300)}`);
  process.exit(1);
});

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
const resting = new Set();
ski.shareable((s, rests) => (rests ? resting : sent).add(s));
check(sent.has(instructor) && sent.has(kid), "a ski class is shared, instructor and kids, even while it stands");
check(sent.has(patrol), "a ski patroller with a rescue sled is shared");
check(sent.has(cruiser) && resting.has(rester) && resting.size === 1, "only an ordinary skier standing still is marked as resting");
check(!sent.has(fighter) && !sent.has(walker), "a patroller in a fight and an instructor walking off the piste are not sent");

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
for (const [k, v] of Object.entries(m.F)) check((v & (m.SKI_PATROL | m.SKI_AKJA | m.SKI_PUPIL)) === 0, `the patrol and pupil bits do not overlap F.${k}`);

{
  const pool = Array.from({ length: 14 }, (_, i) => {
    const k = ski.skiers[20 + i];
    Object.assign(k, { active: true, x: i * 3, y: 0, z: 10, v: 4, fallT: 0, out: 0, fight: null, leader: null, patrol: false, role: "skier" });
    return k;
  });
  for (const k of ski.skiers) if (!pool.includes(k)) k.active = false;
  const none = { list: [], eachMirror: noop, shareable: noop };
  const out = [];
  const watcher = { x: 20, z: 0, interior: "", mode: "walk" };
  const players = new Map([[5, { cur: watcher }]]);
  const share = new m.NpcShare({
    npcs: {
      moose: { ...none },
      bears: { ...none },
      walkers: { ...none },
      pisteSkiers: ski,
      forest: { ...none, clearMirrors: noop, shareableHunters: noop, shareableScenes: noop },
      police: { shared: noop },
      collisionBodies: [],
      extras: [],
      batch: { resume: () => false },
    },
    net: {
      client: { isOnline: true, watch: false },
      serverFx: m.FX_NPCS | m.FX_CROWD | m.FX_SKIERS,
      selfId: 3,
      remotes: { map: players, serverNow: () => 0 },
    },
    world,
    scene: { add: noop },
    camera: new m.PerspectiveCamera(),
    getState: () => ({ interior: null, player: { x: 0, y: 0, z: 0, yaw: 0, mode: "walk" } }),
    send: (msg) => out.push(...m.validNpcEntries(msg, 1, (x, z, kind) => m.npcInRange(kind, Math.hypot(x, z)))),
    openText: () => null,
  });
  share.frame(0.1, false, false);
  share.onWire(["L", 5, 0]);
  const run = (seconds) => {
    out.length = 0;
    for (let i = 0; i < seconds * 10; i++) share.frame(0.1, true, false);
    return out.filter((e) => e[1] === m.NPC_KIND.skier);
  };
  const first = run(2);
  const looks = first.filter((e) => e.length > m.NPC_HEAD_LEN);
  check(new Set(looks.map((e) => e[0])).size === pool.length, "every skier of a crowded slope is sent with its look within two seconds");
  check(looks.length === pool.length, "a look is not sent again with every pose");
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
  check(!run(2).some((e) => e[2] === -3000), "a skier never seen moving is not sent while it rests");

  watcher.x = 160;
  stranger.active = false;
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
  const outsider = ski.skiers[41];
  Object.assign(outsider, { active: true, x: 150, y: 0, z: 20, v: 4, fallT: 0, out: 0, fight: null, leader: null, patrol: false, role: "skier" });
  check(poses(outsider) === 0, "a skier that was never in my area is not sent, so it does not double the watcher's own");
  leaver.look = m.makeLook(new m.Rng(100), "ski");
  check(poses(leaver) === 0, "a pooled skier that respawns out there as someone new is not sent");
  const far = pool[7];
  far.x = 118;
  run(1);
  far.x = -119;
  far.z = 0;
  run(1);
  far.x = -125;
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
  watcher.x = 160;
  check(poses(follower) === 0, "a skier nobody was shown for a while is not sent again from outside my area");

  follower.x = 100;
  run(1);
  players.set(1, { cur: { x: 230, z: 0, interior: "", mode: "ski" } });
  share.onWire(["L", 1, 0]);
  share.skiSenders.set(1, performance.now());
  follower.x = 125;
  outsider.x = 115;
  const crossing = run(1);
  check(crossing.filter((e) => e[2] === 12500).length >= 2, "a skier that enters another keeper's area goes on being sent");
  check(!crossing.some((e) => e[2] === 11500), "a skier first met inside another keeper's area is not sent");
  check(share.skiCeded(230, 0), "a keeper within reach keeps the skiers around it");
  players.get(1).cur.x = 460;
  run(1);
  check(!share.skiCeded(460, 0), "a keeper too far off to send me its skiers does not empty its slope on my screen");
}

const slope = {
  heightAt: (x, z) => 200 + z * 0.2,
  collide: () => false,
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
  const share = new m.NpcShare({
    npcs: {
      moose: { ...none },
      bears: { ...none },
      walkers: { ...none },
      pisteSkiers: own,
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
  return { own, share, owner, remotes, camera, entry, tick, mine };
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
  const TEACHER = 7;
  const WATCHER = 3;
  const ground = { ...slope, features: { ...slope.features, pistes: [slope.features.pistes[0]] } };
  const school = { lift: "l", base: [0, -400], liftDir: [0, 1], top: [0, 0], bottom: [0, -400], down: [0, -1], length: 400 };
  let clock = 1000;
  const player = (id, x, z) => ({ id, state: { interior: null, player: { x, y: 0, z, yaw: 0, mode: "ski" } }, map: new Map(), inbox: [] });
  const T = player(TEACHER, 0, -4);
  const W = player(WATCHER, 0, 30);
  const camera = new m.PerspectiveCamera(60, 1.6, 0.1, 2000);
  camera.position.set(0, 206, 30);
  camera.updateMatrixWorld();
  const none = { list: [], eachMirror: noop, shareable: noop };
  const adopted = [];
  const setup = (me, other) => {
    me.skiers = new m.Skiers(ground, me.id);
    me.actors = new m.Actors();
    me.place = { school, cls: new m.SkiClass(school), shown: true, away: 0, given: false };
    me.job = null;
    me.bodies = [];
    me.cleared = 0;
    me.keys = [0, 1, 2].map((k) => `lesson:l:0:${k}`);
    me.lesson = new m.SharedLesson(
      me.actors,
      [me.place],
      () => me.job,
      (p) => {
        me.cleared++;
        p.shown = false;
      },
    );
    me.map.set(other.id, { cur: { x: other.state.player.x, z: other.state.player.z, interior: "", mode: "ski" } });
    me.other = other;
    me.share = new m.NpcShare({
      npcs: {
        moose: { ...none },
        bears: { ...none },
        walkers: {
          ...none,
          handOff: noop,
          adopt: (x, z, yaw, look) => {
            const p = { x, y: 0, z, yaw, look, active: true, fight: null, r: 0.35, h: 1.2 };
            adopted.push(p);
            return p;
          },
        },
        pisteSkiers: me.skiers,
        forest: { ...none, clearMirrors: noop, shareableHunters: noop, shareableScenes: noop },
        police: { shared: noop },
        collisionBodies: me.bodies,
        extras: [],
        batch: { resume: () => false },
      },
      net: {
        client: { isOnline: true, watch: false },
        serverFx: m.FX_NPCS | m.FX_CROWD | m.FX_SKIERS,
        selfId: me.id,
        remotes: { map: me.map, serverNow: () => clock },
      },
      world: ground,
      scene: { add: noop },
      camera,
      getState: () => me.state,
      send: (msg) => {
        const list = m.validNpcEntries(msg, 1, () => true);
        me.sent = list;
        if (!other.deaf) other.inbox.push(["L", me.id, clock, ...list]);
        return true;
      },
      openText: () => null,
    });
    me.share.classes = me.lesson;
    me.share.frame(0.1, false, false);
  };
  setup(T, W);
  setup(W, T);
  const pupilsOf = () => T.place.cls.pupils;
  const draw = () => {
    T.actors.begin();
    if (T.job)
      pupilsOf().forEach((k, i) => {
        const a = T.actors.get(T.keys[i], "kid", "kid");
        T.actors.set(a, k.x, ground.heightAt(k.x, k.z), k.z, Math.atan2(-k.dirX, -k.dirZ), k.down > 0 ? "hurt" : "ski", k.v);
      });
    T.actors.end();
  };
  const tick = (seconds, { speed = 0, paused = false } = {}) => {
    for (let i = 0; i < Math.round(seconds * 10); i++) {
      clock += 100;
      if (!paused) {
        T.state.player.z -= speed * 0.1;
        if (T.job) T.place.cls.step(0.1, 0, T.state.player.z, speed, true, false);
        draw();
      }
      for (const p of [T, W]) {
        p.map.get(p.other.id) && Object.assign(p.map.get(p.other.id).cur, { x: p.other.state.player.x, z: p.other.state.player.z });
        const still = paused && p === T;
        p.lesson.frame(still ? 0 : 0.1);
        for (const msg of p.inbox.splice(0)) p.share.onWire(msg);
        p.share.frame(still ? 0 : 0.1, !still, !!p.state.interior);
      }
    }
  };
  const copies = () => [...W.share.copies.values()];
  T.job = T.place;
  draw();
  tick(5);
  check(copies().length === 0 && W.cleared === 0, "a class that still waits for its teacher is not sent");
  T.place.cls.start(0, -4);
  T.lesson.start(
    T.keys,
    T.keys.map((k) => T.actors.get(k, "kid", "kid")),
    pupilsOf(),
  );
  tick(0.6);
  check(copies().length === 3, "a lower-id friend in view of the top sees the three children set off");
  check(W.cleared === 1 && !W.place.shown && W.place.away > 0, "the class waiting on the friend's screen gives way to them");
  tick(20, { speed: 4 });
  const near = () => copies().every((c) => pupilsOf().some((p) => Math.hypot(p.x - c.r.cur.x, p.z - c.r.cur.z) < 5));
  check(copies().length === 3 && near(), "the friend sees them follow the teacher");
  check(
    T.sent.every((e) => e[1] !== m.NPC_KIND.skier || e[7] & m.SKI_PUPIL),
    "the children carry the pupil bit",
  );
  pupilsOf()[1].down = 14;
  tick(1);
  check(copies().filter((c) => c.flags & m.F.down).length === 1, "a child that falls lies down on the friend's screen");
  T.place.cls.pullUp(1);
  tick(1);
  check(
    copies().every((c) => !(c.flags & m.F.down)),
    "it gets up there when the teacher pulls it up",
  );

  const kept = copies();
  const at = kept.map((c) => c.r.cur.z);
  tick(10, { paused: true });
  check(
    copies().length === 3 && copies().every((c, i) => c === kept[i] && Math.abs(c.r.cur.z - at[i]) < 3) && W.skiers.skiers.every((k) => !k.active),
    "while the teacher reads the map, the children wait in place",
  );
  tick(3, { speed: 4 });
  check(copies().length === 3 && copies().every((c, i) => c === kept[i]) && near(), "and go on with the teacher afterwards");

  const plain = [7, m.NPC_KIND.skier, 0, 20000, 0, 0, 300, m.F.grounded | m.F.hasSkis];
  m.lookToWire(m.makeLook(new m.Rng(77), "ski"), plain);
  W.place.shown = true;
  W.share.onWire(["L", TEACHER, clock, plain]);
  check(W.place.shown, "an ordinary skier passing the top leaves the waiting class there");
  W.place.shown = false;
  if (W.share.copies.has(TEACHER * 256 + 7)) W.share.dropCopy(TEACHER * 256 + 7, W.share.copies.get(TEACHER * 256 + 7));

  T.share.reset();
  T.share.nextSlot = 40;
  tick(6);
  check(copies().length === 3 && copies().every((c) => c.slot >= 40) && near(), "a teacher who reconnected leaves no second set of children behind");

  W.state.interior = "bar";
  T.map.get(WATCHER).cur.interior = "bar";
  tick(35, { speed: 2 });
  check(copies().length === 0, "children nobody sends any more do not wait");
  W.state.interior = null;
  T.map.get(WATCHER).cur.interior = "";
  tick(6);
  check(copies().length === 3 && near(), "a friend who was indoors for a while sees each child once");

  const gone = W.map.get(TEACHER);
  W.deaf = true;
  camera.position.set(0, 200 + T.state.player.z * 0.2 + 12, T.state.player.z + 45);
  camera.updateMatrixWorld();
  W.state.player.z = T.state.player.z + 30;
  tick(8);
  check(copies().length === 3, "the children wait while the room still keeps the place of a teacher who went silent");
  W.map.delete(TEACHER);
  tick(1);
  const mine = () => W.skiers.skiers.filter((k) => k.active);
  check(copies().length === 0 && mine().length === 3, "when the teacher drops out of the game, the children in view ski on");
  W.map.set(TEACHER, gone);
  W.deaf = false;
  tick(4);
  check(copies().length + mine().length === 3, "when the teacher is back, no child is seen twice");
  camera.rotation.y = Math.PI;
  camera.updateMatrixWorld();
  tick(4);
  camera.rotation.y = 0;
  camera.updateMatrixWorld();
  check(copies().length === 3 && mine().length === 0, "once the friend has looked away, they are the teacher's children again");

  const second = 9;
  W.map.set(second, { cur: { x: 0, z: 0, interior: "", mode: "ski" } });
  const e = [1, m.NPC_KIND.skier, 0, 20000, 30000, 0, 300, m.F.grounded | m.F.hasSkis | m.F.plough | m.SKI_PUPIL];
  m.lookToWire(copies()[0].r.look, e);
  W.share.onWire(["L", second, clock, e]);
  check(copies().length === 4, "a second teacher's child is shown, also when it looks like one of the first class");
  W.share.dropCopy(second * 256 + 1, W.share.copies.get(second * 256 + 1));

  T.lesson.end();
  T.job = null;
  tick(5);
  check(copies().length === 3 && copies().every((c) => c.kind === m.NPC_KIND.walker), "children walking home are shown for as long as the teacher has them");
  const hit = T.actors.get(T.keys[2], "kid", "kid");
  hit.fight = { mode: "angry" };
  T.bodies.push(hit);
  tick(1);
  check(copies().length === 3, "a child hit on the way home stays one child");
  hit.fight = null;
  T.bodies.length = 0;
  tick(1);
  W.share.takeOver(copies()[0]);
  tick(2);
  check(T.actors.count === 2 && T.lesson.led.length === 2, "a child the friend walked up to is gone from the teacher's screen");
  adopted.length = 0;
  for (const k of T.keys) T.actors.remove(k);
  tick(1);
  check(
    copies().length === 2 && copies().every((c) => c.kind === m.NPC_KIND.walker),
    "after the lesson the children go on foot, also when they are gone on the teacher's screen",
  );
  tick(4);
  check(copies().length === 0 && adopted.length === 2, "the friend who still sees them has them walk home");
  T.sent = [];
  tick(2);
  check(!T.sent.some((e) => e[1] === m.NPC_KIND.walker), "the teacher stops sending them");

  Object.assign(T.state.player, { x: 0, z: -4 });
  W.state.player.z = 30;
  camera.position.set(0, 206, 30);
  camera.updateMatrixWorld();
  T.keys = T.keys.map((k) => `${k}:next`);
  T.place.cls.gather();
  T.job = T.place;
  W.place.shown = true;
  draw();
  T.place.cls.start(0, -4);
  T.lesson.start(
    T.keys,
    T.keys.map((k) => T.actors.get(k, "kid", "kid")),
    pupilsOf(),
  );
  tick(8, { speed: 3 });
  check(copies().length === 3 && near(), "the next class is shown too");
  T.state.player.z -= 200;
  tick(1);
  T.lesson.end();
  T.job = null;
  for (const k of T.keys) T.actors.remove(k);
  tick(4);
  check(copies().length === 0 && mine().length === 3, "a class its teacher lost far away skis on instead of standing still");
}
{
  const actors = new m.Actors();
  const school = { lift: "l", base: [0, -400], liftDir: [0, 1], top: [0, 0], bottom: [0, -400], down: [0, -1], length: 400 };
  const place = { school, shown: true, away: 0, given: false };
  let job = place;
  const lesson = new m.SharedLesson(
    actors,
    [place],
    () => job,
    (p) => (p.shown = false),
  );
  check(!lesson.giveWay(0, 0) && place.shown, "the class I came to teach does not give way to another player's");
  job = null;
  check(!lesson.giveWay(0, -100) && place.shown, "a class further down the slope leaves mine waiting");
  check(lesson.giveWay(0, -2) && !place.shown && lesson.giveWay(0, -3), "each child of the other class may take its place");
  lesson.frame(21);
  check(place.away === 0 && !lesson.giveWay(0, -2), "later a new class may wait there, and nothing appears in view without one to replace");

  const keys = ["a", "b", "c"];
  const pupils = new m.SkiClass(school).pupils;
  const start = () =>
    lesson.start(
      keys,
      keys.map((k) => actors.get(k, "kid", "kid")),
      pupils,
    );
  const sent = () => {
    const out = [];
    lesson.shareable((b, skiing) => out.push({ b, skiing }));
    return out;
  };
  start();
  lesson.release(sent()[0].b);
  check(sent().length === 3 && sent().every((e) => e.skiing), "a child still in the lesson cannot be taken over");
  lesson.end();
  lesson.release(sent()[0].b);
  check(sent().length === 2 && !actors.has("a") && actors.has("b"), "a child on the way home that a friend took over is gone here");
}

if (failures) {
  console.log(`skiershare-unit: ${failures} failed`);
  process.exit(1);
}
console.log("skiershare-unit: all passed");
