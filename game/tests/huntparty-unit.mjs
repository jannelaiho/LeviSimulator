import { readFileSync } from "node:fs";
import { installBody } from "./helpers/body.mjs";
import { build } from "./helpers/build.mjs";
import { installBeasts } from "./helpers/beasts.mjs";
import { installBrowserStubs, noop } from "./helpers/browser.mjs";
import { friendState } from "./helpers/friend.mjs";
import { questNet } from "./helpers/questNet.mjs";

const out = await build({
  stdin: {
    contents: `
export { installBody } from "./src/npc/body/mesh.ts";
export { default as huntFeature } from "./src/player/hunting.feature.ts";
export { PARTY_QID, validParty, partyAllowed } from "./src/player/huntPartyWire.ts";
export { NpcShare } from "./src/npcshare/share.ts";
export { ForestLife } from "./src/npc/forestLife.ts";
export { MooseHerd } from "./src/npc/moose.ts";
export { Bears } from "./src/npc/bear.ts";
export { NpcSystem } from "./src/npc/index.ts";
export { NPC_KIND, validQuest, validNpcEntries, npcInRange, FX_NPCS, FX_CROWD, FX_BEARS, FX_ANIMALS, FX_HUNTERS } from "./src/net/protocol.ts";
export { weaponFromBits } from "./src/combat/weapons.ts";
export { BEASTS } from "./src/npc/beast/list.ts";
export { installBeast } from "./src/npc/beast/data.ts";
export { PerspectiveCamera } from "three";`,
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
document.head = { append: noop };
const m = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`).catch((e) => {
  console.log(`FAIL load: ${String(e).slice(0, 300)}`);
  process.exit(1);
});
installBody(m);
installBeasts(m);

let failures = 0;
const check = (c, name) => {
  console.log(`${c ? "PASS" : "FAIL"} ${name}`);
  if (!c) failures++;
};

const DT = 0.1;
const DAY = 3;
const SERVER_FX = m.FX_NPCS | m.FX_CROWD | m.FX_BEARS | m.FX_ANIMALS | m.FX_HUNTERS;
const world = {
  heightAt: () => 0,
  collide: () => false,
  isOnRoad: () => false,
  pisteAt: () => null,
  venueNear: () => null,
  features: { buildings: [], roads: [], venues: [], pistes: [], lifts: [] },
};
/** far from the village, where moose and bears are at home */
const X = 3000,
  Z = 3000;

/** Players in one room, each with their own forest, herds and hunting rules, behind the real server checks. */
class Room {
  players = [];
  /** quest messages the room let through */
  relayed = [];
  /** a server from before the party has no check for it and relays whatever is well formed */
  oldServer = false;
  /** how many times a player's quest message is refused before it goes out */
  busy = 0;

  join(id, { permit = true, card = true, x = X, z = Z, old = false, nick = `P${id}` } = {}) {
    const quests = questNet();
    const p = { id, nick, old, online: true, toasts: [], heat: 0, quests };
    p.state = {
      time: DAY * 1440 + 600,
      interior: null,
      stats: { fun: 0, money: 0, warmth: 50 },
      player: { x, y: 0, z, vx: 0, vz: 0, yaw: 0, mode: "walk" },
      hunt: { card, permitDay: card ? DAY : -1, mooseDay: permit ? DAY : -1, meat: 0, pelts: 0, kills: {} },
    };
    const forest = new m.ForestLife(world, id);
    forest.lastCtx = { pyaw: 0, px: x, pz: z, dt: DT, cam: { x, y: 0, z }, bodies: [], hour: 10, frustum: null, say: (t) => p.said.push(t) };
    p.said = [];
    const npcs = {
      forest,
      moose: new m.MooseHerd(world, id),
      bears: new m.Bears(world, id),
      walkers: { list: [], shareable: noop },
      pisteSkiers: { list: [], shareable: noop },
      police: { shared: noop },
      collisionBodies: [],
      extras: [],
      batch: { resume: () => false },
      bubbles: { say: (t) => p.said.push(t) },
    };
    npcs.moose.panic = npcs.bears.panic = noop;
    p.npcs = npcs;
    const remotes = new Map();
    p.remotes = remotes;
    for (const o of this.players) this.meet(p, o), this.meet(o, p);
    const net = {
      ...quests,
      get selfId() {
        return p.id;
      },
      client: {
        watch: false,
        get isOnline() {
          return p.online;
        },
      },
      serverFx: SERVER_FX,
      remotes: { map: remotes, list: [], serverNow: () => 0 },
      sendQuest: (op, qid, data) => this.quest(p, op, qid, data),
    };
    p.share = new m.NpcShare({
      npcs,
      net,
      world,
      scene: { add: noop },
      camera: new m.PerspectiveCamera(),
      getState: () => p.state,
      send: (msg) => this.poses(p, msg),
      openText: () => null,
    });
    const handles = {
      crime: { guns: { drawn: () => null }, blood: { splat: noop } },
      phone: { camera: { lastShot: null } },
      profiles: { save: () => true },
      npcShare: p.share,
      net,
    };
    p.hunt = m.huntFeature.mount({
      npcs,
      world,
      commands: { push: (c) => (p.heat += c.cmd.amount) },
      state: () => p.state,
      toast: (t) => p.toasts.push(t),
      hud: { root: { append: noop } },
      get: (name) => handles[name],
      playing: () => true,
      onDispose: noop,
      onFrame: (_, fn) => (p.frame = fn),
      debug: noop,
    });
    this.players.push(p);
    return p;
  }

  meet(p, o) {
    p.remotes.set(o.id, {
      nick: o.nick,
      get cur() {
        const s = o.state.player;
        return { x: s.x, y: 0, z: s.z, yaw: 0, mode: s.mode, interior: o.state.interior ? "v1" : "", flags: 0 };
      },
    });
  }

  drop(o) {
    for (const p of this.players) p.remotes.delete(o.id);
    this.players = this.players.filter((p) => p !== o);
  }

  wire(p) {
    const s = p.state.player;
    return friendState({ mode: s.mode, x: s.x, z: s.z, interior: p.state.interior ? "v1" : "" });
  }

  quest(p, op, qid, data) {
    if (!p.online || this.busy-- > 0) return false;
    this.busy = 0;
    const q = m.validQuest(op, qid, data);
    if (!q) throw new Error(`malformed ${op} ${data}`);
    if (qid !== m.PARTY_QID || (!this.oldServer && !m.partyAllowed(op, q.data, p.id, this.wire(p)))) return true;
    this.relayed.push([p.id, op, ...q.data]);
    for (const o of this.players) if (!o.old && o.online) o.quests.hearQuest(p.id, p.nick, op, qid, q.data);
    return true;
  }

  poses(p, msg) {
    if (!p.online) return false;
    const { x, z } = p.state.player;
    const list = m.validNpcEntries(msg, 1, (ex, ez, kind) => m.npcInRange(kind, Math.hypot(ex - x * 100, ez - z * 100)));
    for (const o of this.players) if (o !== p && o.online) o.share.onWire(["L", p.id, 0, ...list]);
    return true;
  }

  run(seconds) {
    for (let t = 0; t < seconds; t += DT)
      for (const p of this.players) {
        p.frame({ state: p.state, dt: DT });
        p.share.frame(DT, true, !!p.state.interior);
        // the copies are placed by the remote players' own clock, which stands still here
        for (const c of p.share.copies.values()) c.r.cur ??= c.r.samples?.at(-1) ?? null;
      }
  }
}

const hunters = (p) => {
  const bodies = [];
  p.share.pushProxies({ bodies });
  return bodies.filter((b) => b.role === "hunter");
};
/** p talks to the hunters it sees, its own or a friend's */
const talk = (p) => {
  const mine = p.npcs.forest.people.find((q) => q.active && q.body.role === "hunter");
  const b = mine?.body ?? hunters(p)[0];
  b?.onTalk?.(p.state.player.x, p.state.player.z);
  return !!b;
};
const startParty = (p) => {
  const f = p.npcs.forest;
  if (!f.startScene(f.lastCtx, "hunters", true)) throw new Error("no hunters");
  talk(p);
  if (!f.joinedHunt()) throw new Error("not joined");
};
const together = (opts = {}, friendOpts = {}) => {
  const room = new Room();
  const lead = room.join(1, opts);
  const friend = room.join(2, { x: X + 6, ...friendOpts });
  startParty(lead);
  room.run(1.5);
  return { room, lead, friend };
};
const bull = (p, dx = 40) => {
  const a = p.npcs.moose.spawnAt(p.state.player.x + dx, p.state.player.z, X, Z, "bull", "stand");
  a.crowd = true;
  return a;
};
/** the hunters' dog finds something now */
const drive = (p) => {
  const f = p.npcs.forest,
    s = f.joinedHunt();
  f.moose = p.npcs.moose;
  s.findT = 0;
  f.stepJoined({ ...f.lastCtx, pmode: "walk", frustum: { intersectsSphere: () => false } }, s);
};
const shoot = (p, kind, dmg = 6) => {
  const list = [];
  p.npcs[kind].copies(list);
  list[0]?.react.strike(dmg, 1, 0, true);
  return list.length;
};

{
  const { room, lead, friend } = together();
  check(hunters(friend).length >= 2, "a friend can talk to the hunters another player walks with");
  check(
    hunters(friend).every((b) => b.gait && b.look && b.gaitUnit === 1),
    "people from another player's game bring the gait their footprints follow",
  );
  check(hunters(lead).length === 0, "the leader has no copies of their own hunters");
  const copies = [...friend.share.copies.values()].filter((c) => c.kind === m.NPC_KIND.hunter);
  const guns = copies.map((c) => m.weaponFromBits(c.r.cur.flags)).filter((w) => w.id === "rifle");
  check(
    guns.length > 0 && guns.every((w) => !w.aiming) && copies.every((c) => c.locked),
    "a joined party cannot be taken, and its hunters keep their rifles low",
  );
  talk(friend);
  room.run(1);
  check(friend.hunt.party.leader === 1 && lead.hunt.party.size === 1, "talking to them joins the friend's party");
  check(
    friend.toasts.some((t) => /You join P1's hunting party/.test(t)),
    "the friend is told whose party it is",
  );
  check(
    lead.said.some((t) => /P2\? Good/.test(t)),
    "a hunter tells the leader who has come",
  );

  bull(lead);
  room.run(1);
  check(shoot(friend, "moose") === 1, "a shot finds the copy of the leader's moose");
  room.run(0.5);
  check(lead.npcs.moose.list[0].wound === 6 && lead.npcs.moose.list[0].state !== "killed", "it wounds the moose in the leader's game");
  shoot(friend, "moose");
  room.run(1);
  check(lead.npcs.moose.list[0].state === "killed", "the second shot kills it");
  check(friend.state.hunt.meat === 25 && friend.state.hunt.kills.moose === 1 && !friend.heat, "the friend who shot it has a legal kill and a share");
  check(lead.state.hunt.meat === 25 && !lead.state.hunt.kills.moose && !lead.heat, "the leader has a share, and no kill");
  shoot(friend, "moose");
  room.run(3);
  check(friend.state.hunt.meat === 25 && lead.state.hunt.meat === 25, "a dead moose is shared once");

  bull(lead);
  room.run(1);
  lead.npcs.moose.list.find((q) => q.active && q.state !== "killed").react.strike(12, 1, 0, true);
  room.run(1);
  check(lead.state.hunt.meat === 50 && friend.state.hunt.meat === 50, "a moose the leader shoots is shared too");
  check(friend.state.hunt.kills.moose === 1 && lead.state.hunt.kills.moose === 1, "the kill is the leader's");
}

{
  const { room, lead, friend } = together({}, { permit: false });
  const third = room.join(3, { x: X - 6 });
  // looks go out again every three seconds, and a copy needs one
  room.run(4);
  talk(friend);
  talk(third);
  room.run(1);
  check(lead.hunt.party.size === 2, "two friends can walk with one party");
  bull(lead);
  room.run(1);
  shoot(third, "moose", 12);
  room.run(1);
  check(third.state.hunt.meat === 25 && lead.state.hunt.meat === 25, "everybody with a permit shares a friend's moose");
  check(friend.state.hunt.meat === 0 && !friend.heat, "a member without a moose permit gets no meat");
  bull(lead);
  room.run(1);
  shoot(friend, "moose", 12);
  room.run(1);
  check(friend.heat > 0 && friend.state.hunt.meat === 0, "a member without a permit who shoots the moose has poached it");
  check(!lead.heat && lead.state.hunt.meat === 25 && third.state.hunt.meat === 25, "nobody else is blamed for it, or fed by it");
}

{
  const { room, lead, friend } = together({ permit: false });
  const s = lead.npcs.forest.joinedHunt();
  check(!s.moose, "a leader without a moose permit has no moose drive");
  talk(friend);
  room.run(1);
  check(s.moose && friend.toasts.some((t) => /Moose drive/.test(t)), "a friend's permit brings one");
  const third = room.join(3, { x: X - 6 });
  drive(lead);
  const first = s.bull;
  check(first?.active && first.crowd && !s.moose, "the drive brings a bull, which knows it is hunted");
  // looks go out again every three seconds, and a copy needs one
  room.run(4);
  talk(third);
  room.run(1);
  check(third.hunt.party.leader === 1 && third.toasts.some((t) => /Moose drive/.test(t)), "whoever joins while it is about is not told it is over");
  for (let i = 0; i < 4; i++) drive(lead);
  check(!s.moose && s.bull === first && lead.npcs.moose.list.filter((q) => q.active).length === 1, "one party has one bull, however many permits");
  first.react.strike(12, 1, 0, true);
  room.run(1);
  const fourth = room.join(4, { x: X - 8 });
  room.run(4);
  talk(fourth);
  room.run(1);
  check(!s.moose && fourth.toasts.some((t) => /Only hares left today/.test(t)), "and whoever joins when it is down is told so");
  lead.npcs.forest.onEvent("huntMoose", X + 60, Z);
  room.run(0.5);
  check(
    [friend, third].every((p) => p.toasts.some((t) => /A bull is coming across/.test(t))) && lead.toasts.some((t) => /no moose permit: leave/.test(t)),
    "everybody hears that the dog has a moose, and who may not shoot it",
  );
}

{
  const { room, friend } = together({}, { card: false, permit: false });
  talk(friend);
  room.run(1);
  check(
    !friend.hunt.party.in && friend.toasts.some((t) => /You need a metsästyskortti \(hunting licence\)/.test(t)),
    "without a hunting card there is no joining",
  );
}

{
  const { room, lead, friend } = together();
  bull(lead);
  room.run(1);
  shoot(friend, "moose", 12);
  room.run(1);
  check(friend.heat > 0 && !friend.state.hunt.meat && !lead.state.hunt.meat, "a moose shot by a friend who has not joined is poached");
}

{
  const { room, lead, friend } = together();
  talk(friend);
  room.run(1);
  friend.state.player.x = X + 170;
  room.run(0.5);
  check(!friend.hunt.party.in && lead.hunt.party.size === 0, "a friend who wanders off is out");
  friend.state.player.x = X + 6;
  room.run(2);
  talk(friend);
  room.run(1);
  check(friend.hunt.party.in, "and may come back");
  friend.state.player.mode = "drive";
  room.run(0.5);
  check(!friend.hunt.party.in && lead.hunt.party.size === 0, "driving off ends it as well");
  friend.state.player.mode = "walk";
  room.run(2);
  talk(friend);
  room.run(1);
  lead.npcs.forest.joinHunt(X, Z, false);
  room.run(1);
  check(!friend.hunt.party.in && friend.toasts.some((t) => /has left the hunt/.test(t)), "the leader leaving ends the party");
}

{
  const { room, lead, friend } = together();
  talk(friend);
  room.run(1);
  room.drop(lead);
  room.run(5);
  check(friend.hunt.party.in, "a leader who drops out for a moment is waited for");
  room.run(8);
  check(!friend.hunt.party.in, "a leader who stays away is not");
}

{
  const { room, lead, friend } = together();
  talk(friend);
  room.run(1);
  lead.remotes.delete(friend.id);
  friend.id = 9;
  room.meet(lead, friend);
  room.run(1);
  bull(lead);
  room.run(1);
  lead.npcs.moose.list[0].react.strike(12, 1, 0, true);
  room.run(1);
  check(friend.hunt.party.leader === 1 && friend.state.hunt.meat === 25, "a friend who reconnects under a new id is still in the party");
  friend.remotes.delete(lead.id);
  lead.id = 12;
  room.meet(friend, lead);
  room.run(1);
  check(friend.hunt.party.leader === 12, "and so is a friend whose leader does");
}

{
  const { room, lead, friend } = together({ old: true });
  talk(friend);
  room.run(5);
  check(!friend.hunt.party.in && friend.toasts.some((t) => /hasn't noticed you/.test(t)), "an older game never answers, and the friend is told to ask again");
  bull(lead);
  room.run(1);
  shoot(friend, "moose", 12);
  room.run(1);
  check(lead.npcs.moose.list[0].wound === 0 && !friend.heat, "a shot at its moose does nothing, as before");
}

{
  const { room, lead, friend } = together();
  talk(friend);
  room.run(1);
  bull(lead);
  room.run(1);
  const before = room.relayed.length;
  room.busy = 3;
  for (let i = 0; i < 3; i++) shoot(friend, "moose", 1);
  room.run(1);
  const hits = room.relayed.slice(before).filter((r) => r[1] === "pass");
  check(hits.length === 1 && hits[0][5] === 300, "shots that have to wait go out as one with all their force");
}

{
  const { room, lead, friend } = together();
  const b = lead.npcs.bears.spawnAt(X + 30, Z, X, Z);
  room.run(1);
  check(shoot(friend, "bears", 6) === 1, "a shot finds the copy of a friend's bear");
  room.run(0.5);
  check(b.wound === 6 && lead.toasts.some((t) => /P2 wounded the bear/.test(t)), "the friend it now chases is told who shot it");
  shoot(friend, "bears", 8);
  room.run(1);
  check(b.state === "killed" && friend.heat > 200 && !lead.heat, "a poached bear is on whoever shot it");

  const c = lead.npcs.bears.spawnAt(X + 30, Z, X, Z);
  c.active = b.active = true;
  b.active = false;
  friend.heat = 0;
  lead.npcs.bears.onEvent("chase", c);
  room.run(1);
  shoot(friend, "bears", 14);
  room.run(1);
  check(c.state === "killed" && friend.heat > 0 && friend.heat < 50, "a bear that was charging a friend is shot in defence");
}

{
  const { room, lead, friend } = together();
  bull(lead, 40);
  room.run(1);
  friend.state.player.x = X + 390;
  shoot(friend, "moose", 12);
  room.run(1);
  check(lead.npcs.moose.list[0].wound === 0, "a hit from much too far off is not believed");
  lead.remotes.set(2, { nick: "P2", cur: { x: X + 390, z: Z, interior: "" }, samples: [{ x: X + 6, z: Z, interior: "" }] });
  shoot(friend, "moose", 1);
  room.run(1);
  check(lead.npcs.moose.list[0].wound > 0, "one from a friend who came while my page stood still is, though they are still drawn far off");
  lead.npcs.moose.list[0].wound = 0;
  room.meet(lead, friend);
  friend.state.player.x = X + 6;
  room.run(0.5);
  lead.quests.hearQuest(2, "P2", "pass", m.PARTY_QID, [1, 200, 0, 5000, 100, 0, 0]);
  const shown = [...Array(64).keys()].find((n) => lead.share.shownAs(n, m.NPC_KIND.moose));
  lead.quests.hearQuest(2, "P2", "pass", m.PARTY_QID, [1, shown, 1, 5000, 100, 0, 0]);
  lead.quests.hearQuest(2, "P2", "pass", m.PARTY_QID, ["x"]);
  check(shown !== undefined && lead.npcs.moose.list[0].wound === 0, "a hit on something that is not shown under that slot does nothing");
}

{
  const { room, lead, friend } = together();
  const list = [];
  const h = hunters(friend)[0];
  h.react.strike(9, 1, 0, true);
  check(!h.react.launch(5, 1, 0) && h.fight === null, "a friend's hunters cannot be knocked over");
  lead.npcs.forest.shareableHunters(noop, (a) => list.push(a.kind));
  const hare = lead.npcs.forest.newAnimal("hare", X + 30, Z, "sit");
  hare.amb = true;
  lead.npcs.forest.joinedHunt().found = hare;
  const found = [];
  lead.npcs.forest.shareableHunters(noop, (a) => found.push(a.kind));
  check(list.join() === "dog" && found.join() === "dog,hare", "what the dog finds is shown to those who walk along");
  room.run(1);
}

const joined = (opts, friendOpts) => {
  const r = together(opts, friendOpts);
  talk(r.friend);
  r.room.run(1);
  return r;
};

{
  const { room, lead, friend } = joined();
  const third = room.join(3, { x: X - 6 });
  room.run(4);
  talk(third);
  room.run(1);
  third.state.player.mode = "drive";
  room.run(0.5);
  check(friend.hunt.party.leader === 1 && lead.hunt.party.size === 1, "one friend leaving does not end it for the other");
  third.state.player.mode = "walk";
  room.run(4);
  talk(third);
  room.run(2);
  bull(friend, 30);
  room.run(1);
  shoot(third, "moose", 12);
  room.run(1);
  check(
    [lead, friend, third].every((p) => p.state.hunt.meat === 25) && third.state.hunt.kills.moose === 1,
    "a moose that another guest's game runs is shared as well",
  );
}

{
  const { room, lead, friend } = joined();
  const forged = (from, data) => friend.quests.hearQuest(from, `P${from}`, "done", m.PARTY_QID, data);
  const at = [X * 100, Z * 100, 4000];
  forged(3, [2, 0, 1, ...at, 0]);
  forged(1, [2, 0, 0, ...at, 0]);
  check(!friend.heat && !friend.state.hunt.kills.moose, "a kill I never shot for is not mine, whoever says so");
  forged(3, [3, 1, 0, ...at, 0]);
  check(!friend.state.hunt.meat, "a stranger cannot hand out the party's moose");
  bull(lead);
  room.run(1);
  shoot(friend, "moose", 1);
  room.run(16);
  forged(1, [2, 1, 0, ...at, 0]);
  check(!friend.state.hunt.kills.moose, "nor is one long after my shot");
  friend.quests.hearQuest(3, "Mallory", "roster", m.PARTY_QID, [2, 1]);
  check(friend.hunt.party.leader === 1, "nobody else can say that I walk with them");
  for (const data of [
    [2, 1, 0],
    [2, 1, 0, ...at, 99],
    [2, 1.5, 0, ...at, 0],
  ])
    forged(1, data);
  friend.quests.hearQuest(1, "P1", "roster", m.PARTY_QID, [2]);
  check(friend.hunt.party.leader === 1 && !friend.state.hunt.meat, "a message of the wrong shape is ignored");
}

{
  const { room, lead, friend } = joined();
  lead.online = false;
  room.run(3);
  lead.npcs.forest.joinHunt(X, Z, false);
  room.run(1);
  lead.online = true;
  room.run(22);
  check(!friend.hunt.party.in, "a party that ended while its leader was offline ends for the guest too");
}

{
  const { room, lead, friend } = joined();
  friend.online = false;
  room.run(5);
  check(lead.hunt.party.size === 1, "a guest who is offline for a moment keeps the place");
  room.run(50);
  check(lead.hunt.party.size === 0, "one who stays away does not");
  friend.online = true;
  room.run(4);
  check(!friend.hunt.party.in, "and on returning both agree");
  talk(friend);
  room.run(1);
  check(friend.hunt.party.leader === 1 && lead.hunt.party.size === 1, "until they ask again");
  check(lead.said.filter((t) => /P2\? Good/.test(t)).length <= 2, "the hunters do not greet the same friend all day");
}

{
  const { room, lead, friend } = joined();
  const said = lead.said.length;
  room.run(120);
  check(friend.hunt.party.leader === 1 && lead.hunt.party.size === 1 && lead.said.length === said, "two quiet minutes change nothing");
  friend.state = { ...friend.state };
  room.run(1);
  check(!friend.hunt.party.in && lead.hunt.party.size === 0, "another character is not in the party");
}

{
  const { room, lead, friend } = joined();
  friend.state.interior = { id: "v1" };
  friend.state.player.mode = "inside";
  room.run(0.5);
  check(!friend.hunt.party.in && lead.hunt.party.size === 0, "going indoors ends it");
}

{
  const room = new Room();
  room.oldServer = true;
  const lead = room.join(1);
  const friend = room.join(2, { x: X + 6 });
  startParty(lead);
  room.run(1.5);
  talk(friend);
  bull(lead);
  room.run(1);
  shoot(friend, "moose", 12);
  room.run(1);
  check(friend.state.hunt.meat === 25 && lead.state.hunt.meat === 25, "it works through a server that does not know the messages");
}

{
  const { room, lead } = together({}, { old: true });
  bull(lead);
  room.run(1);
  lead.npcs.moose.list[0].react.strike(12, 1, 0, true);
  room.run(1);
  check(lead.hunt.party.size === 0 && lead.state.hunt.meat === 25, "beside an older game the leader hunts as before");
}

{
  const room = new Room();
  const solo = room.join(1);
  solo.online = false;
  startParty(solo);
  bull(solo);
  room.run(1);
  solo.npcs.moose.list[0].react.strike(12, 1, 0, true);
  room.run(1);
  check(solo.state.hunt.meat === 25 && solo.state.hunt.kills.moose === 1 && !solo.heat, "offline, a party's moose is legal");
  solo.npcs.forest.joinHunt(X, Z, false);
  const lone = bull(solo, 30);
  lone.react.strike(12, 1, 0, true);
  room.run(1);
  check(solo.heat > 0 && solo.state.hunt.meat === 25, "and one shot alone is poached");
}

{
  const { room, lead, friend } = joined();
  const b = lead.npcs.bears.spawnAt(X + 30, Z, X, Z);
  room.run(1);
  shoot(friend, "bears", 6);
  room.run(0.5);
  b.react.strike(12, 1, 0, true);
  room.run(1);
  check(b.state === "killed" && lead.heat > 0 && lead.heat < 50 && !friend.heat, "shooting the bear that a friend wounded is defence");
}

{
  const { room, lead, friend } = joined();
  bull(lead);
  lead.npcs.bears.spawnAt(X + 30, Z, X, Z);
  room.run(1);
  const before = room.relayed.length;
  room.busy = 1;
  shoot(friend, "moose", 1);
  shoot(friend, "bears", 1);
  room.run(1);
  const hits = room.relayed.slice(before).filter((r) => r[1] === "pass");
  check(hits.length === 2 && hits[0][4] !== hits[1][4], "waiting shots at two animals stay two");
}

{
  const { room, lead, friend } = joined();
  const hare = lead.npcs.forest.newAnimal("hare", X + 40, Z, "sit");
  hare.amb = true;
  lead.npcs.forest.joinedHunt().found = hare;
  const heard = friend.said.length;
  lead.npcs.forest.onEvent("dogFound", X + 40, Z);
  room.run(4);
  check(friend.said.length === heard + 1 && friend.npcs.forest.mirrors.some((q) => q.active && q.kind === "hare"), "a guest hears the dog's find and sees it");
  const said = friend.said.length;
  talk(friend);
  check(friend.said.length === said + 1 && friend.hunt.party.leader === 1, "talking to the hunters again gets a word, not a second joining");
}

{
  const { room, lead, friend } = together();
  bull(lead);
  room.run(1);
  const like = { enabled: true, moose: friend.npcs.moose, bears: friend.npcs.bears, hittables: (out) => out.splice(0) };
  const list = m.NpcSystem.prototype.shootable.call(like, []);
  check(
    list.length === 1 && m.NpcSystem.prototype.shootable.call({ ...like, enabled: false }, []).length === 0,
    "what a bullet can hit includes a friend's moose",
  );
  const guns = readFileSync(new URL("../src/player/guns.ts", import.meta.url), "utf8");
  check(/npcs\.shootable\(/.test(guns) && !/npcs\.hittables\(/.test(guns), "and every gun asks for that list");
}

{
  const { room, lead, friend } = joined();
  lead.online = false;
  room.run(2);
  const m1 = bull(lead);
  m1.react.strike(12, 1, 0, true);
  room.run(12);
  lead.online = true;
  room.run(1);
  check(lead.state.hunt.meat === 25 && friend.state.hunt.meat === 25, "a moose shot while the connection was down is shared when it is back");
}

{
  const { room, lead, friend } = joined();
  const two = [bull(lead, 40), bull(lead, 45)];
  room.run(1);
  const list = [];
  friend.npcs.moose.copies(list);
  for (const c of list) c.react.strike(12, 1, 0, true);
  room.run(1);
  check(two.every((q) => q.state === "killed") && friend.state.hunt.kills.moose === 2 && friend.state.hunt.meat === 50, "two moose shot at once are two kills");
}

{
  const { room, lead, friend } = joined();
  const outsider = room.join(3, { x: X + 10 });
  room.run(4);
  bull(outsider, 30);
  room.run(1);
  shoot(friend, "moose", 12);
  room.run(1);
  check(
    [lead, friend].every((p) => p.state.hunt.meat === 25) && !outsider.state.hunt.meat && !friend.heat,
    "a moose that somebody outside the party runs is shared in the party, once",
  );
}

{
  const { room, lead, friend } = joined();
  bull(lead);
  room.run(1);
  shoot(friend, "moose", 1);
  room.run(0.5);
  friend.quests.hearQuest(1, "P1", "done", m.PARTY_QID, [2, 0, 0, X * 100, Z * 100, 4000, 0]);
  check(!friend.heat && friend.state.hunt.meat === 25, "whether a kill was legal goes by my shot, not by what its owner says");
  room.run(1);
  friend.quests.hearQuest(1, "P1", "done", m.PARTY_QID, [2, 1, 0, X * 100, Z * 100, 4000, 0]);
  check(friend.state.hunt.meat === 25 && friend.state.hunt.kills.moose === 1, "one animal is one kill, however often it is told");
}

{
  const { room, lead, friend } = together();
  bull(lead);
  room.run(1);
  friend.online = false;
  friend.hunt.party.shoot(1, { slot: 0, kind: "moose", dmg: 12, fx: 0, fz: 0, party: 0 });
  room.run(12);
  friend.online = true;
  const before = room.relayed.length;
  room.run(1);
  check(!room.relayed.slice(before).some((r) => r[1] === "pass"), "a shot that could not be sent for ten seconds is dropped");
}

{
  const { room, lead, friend } = joined();
  lead.old = true;
  room.run(75);
  check(!friend.hunt.party.in && friend.toasts.some((t) => /has left the hunt/.test(t)), "a leader who is there but never answers ends it");
}

{
  const { room, friend } = joined();
  friend.online = false;
  room.run(55);
  check(!friend.hunt.party.in, "a guest who stays offline hunts alone, and is told");
}

{
  const { room, lead, friend } = joined();
  startParty(friend);
  room.run(1);
  check(lead.hunt.party.size === 0 && friend.hunt.party.leader === 0 && friend.hunt.party.in, "joining my own hunters leaves the friend's party");
  lead.quests.hearQuest(3, "P3", "leave", m.PARTY_QID, [7]);
  const before = room.relayed.length;
  lead.quests.hearQuest(2, "P2", "roster", m.PARTY_QID, [1, 1]);
  room.run(0.5);
  check(
    room.relayed.slice(before).some((r) => r[0] === 1 && r[1] === "leave" && r[2] === 2) && !lead.hunt.party.leader,
    "a welcome I did not ask for is turned down",
  );
}

{
  const { room, lead, friend } = joined();
  friend.remotes.delete(1);
  lead.id = 12;
  room.meet(friend, lead);
  const stranger = room.join(1, { x: X + 20, nick: "Stranger" });
  room.run(2);
  check(friend.hunt.party.leader === 12 && !stranger.hunt.party.in, "a stranger who gets the leader's old id is not taken for the leader");
}

const three = () => {
  const { room, lead, friend } = together();
  const third = room.join(3, { x: X - 6 });
  room.run(4);
  talk(friend);
  talk(third);
  room.run(1);
  return { room, lead, friend, third };
};

{
  const { room, lead, friend, third } = three();
  friend.hunt.party.mates.delete(3);
  bull(third);
  room.run(1);
  shoot(friend, "moose", 12);
  room.run(1);
  check(room.relayed.filter((r) => r[1] === "done").length === 2, "the shooter tells of a kill whose owner they do not know to be in the party");
  check(
    [lead, friend, third].every((p) => p.state.hunt.meat === 25),
    "a moose that two players tell of is shared once",
  );
  room.run(1);
  bull(lead);
  room.run(1);
  shoot(friend, "moose", 12);
  room.run(1);
  check(
    [lead, friend, third].every((p) => p.state.hunt.meat === 50),
    "the next moose is shared again",
  );
}

for (const leads of [false, true]) {
  const { room, lead, friend, third } = three();
  const p = leads ? lead : friend;
  bull(p);
  room.run(1);
  p.online = false;
  const { id } = p;
  p.id = 0;
  p.npcs.moose.list[0].react.strike(12, 1, 0, true);
  room.run(2);
  p.id = 9;
  p.online = true;
  for (const o of room.players) if (o !== p) o.remotes.delete(id), room.meet(o, p);
  room.run(4);
  check(
    [lead, friend, third].every((q) => q.state.hunt.meat === 25),
    `a moose the ${leads ? "leader" : "guest"} shot while offline is shared after they return under a new id`,
  );
}

const returns = (room, p, id) => {
  const old = p.id;
  p.id = id;
  p.online = true;
  for (const o of room.players) if (o !== p) o.remotes.delete(old), room.meet(o, p);
};
const goes = (p) => {
  p.online = false;
};

{
  const { room, lead, friend, third } = three();
  goes(lead);
  room.run(1);
  returns(room, lead, 9);
  bull(lead);
  room.run(0.5);
  lead.npcs.moose.list[0].react.strike(12, 1, 0, true);
  room.run(0.5);
  goes(lead);
  room.run(1);
  returns(room, lead, 10);
  room.run(4);
  check(
    [lead, friend, third].every((q) => q.state.hunt.meat === 25),
    "a leader's kill just before a second lost connection is still shared",
  );
}

{
  const { room, lead, friend, third } = three();
  bull(lead);
  room.run(1);
  room.busy = 1e6;
  lead.npcs.moose.list[0].react.strike(12, 1, 0, true);
  room.run(0.5);
  goes(lead);
  room.busy = 0;
  room.run(1);
  returns(room, lead, 9);
  room.run(4);
  check(
    [lead, friend, third].every((q) => q.state.hunt.meat === 25),
    "a kill the server had no room for goes out under the new id",
  );
}

{
  const { room, lead, friend, third } = three();
  bull(friend);
  bull(lead);
  room.run(1);
  goes(friend);
  friend.npcs.moose.list[0].react.strike(12, 1, 0, true);
  room.run(29);
  returns(room, friend, 9);
  room.run(0.5);
  shoot(friend, "moose", 12);
  room.run(0.5);
  check(lead.npcs.moose.list[0].wound === 12 || lead.npcs.moose.list[0].state === "killed", "a shot does not wait behind the news of a kill");
  room.run(3);
  check(third.state.hunt.meat >= 25, "news of a kill does not grow too old while it waits for the new id to be known");
}

process.exit(failures ? 1 : 0);
