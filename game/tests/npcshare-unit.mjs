import { build } from "./helpers/build.mjs";
import { flatSource } from "./flat-source.mjs";

const out = await build({
  stdin: {
    contents: `export * from "./src/npcshare/wire.ts"; export { validNpcEntries, npcInRange, NPC_KINDS, NPC_ENTRIES, NPC_ENTRIES_MAX, NPC_MSG_MAX, NPC_KIND, NPC_LOOK_LEN, NPC_HEAD_LEN, MAX_MSG_BYTES, F, FLAGS_MAX, FX_BEARS, FX_CROWD, FX_SKIERS, FX_ANIMALS, FX_HUNTERS, FX_TALK, npcKindOk, helloFx } from "./src/net/protocol.ts"; export { moveCode, MOVE_BY_CODE } from "./src/combat/moves.ts"; export { Color } from "three";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "neutral",
  write: false,
  logLevel: "silent",
});
const m = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`).catch((e) => {
  console.log(`FAIL load: ${String(e).slice(0, 300)}`);
  process.exit(1);
});
let failures = 0;
const check = (c, name) => {
  console.log(`${c ? "PASS" : "FAIL"} ${name}`);
  if (!c) failures++;
};

const near = () => true;
const head = (slot = 1) => [slot, 0, 1000, 200, -3000, 100, 150, 0];

check(m.validNpcEntries(["l"], 1, near)?.length === 0, "an empty message is a heartbeat");
check(m.validNpcEntries(["l", head()], 1, near)?.length === 1, "a bare entry passes");
check(m.npcInRange(m.NPC_KIND.walker, 15_000) && !m.npcInRange(m.NPC_KIND.walker, 15_001), "a walker is relayed within 150 m of its sender");
check(m.npcInRange(m.NPC_KIND.skier, 40_000) && !m.npcInRange(m.NPC_KIND.skier, 40_001), "a skier is relayed within 400 m of its sender");
check(
  m.npcInRange(m.NPC_KIND.hunter, 40_000) && m.npcInRange(m.NPC_KIND.animal, 40_000),
  "a lost skier, a hunter and the party's dog are relayed as far as a skier",
);
check(!m.npcInRange(m.NPC_KIND.hunter, 40_001) && !m.npcInRange(m.NPC_KIND.person, 15_001), "nothing is relayed without a limit");
const room = flatSource(new URL("../worker/room.ts", import.meta.url));
check(room.includes("npcInRange(kind,Math.hypot(a[0]-x,a[2]-z))"), "the room checks the distance by kind");
check(
  m.validNpcEntries(["l", ...Array.from({ length: m.NPC_ENTRIES_MAX }, (_, i) => head(i))], 1, near)?.length === m.NPC_ENTRIES_MAX,
  "NPC_ENTRIES_MAX entries pass (a server with FX_CROWD)",
);
check(
  m.validNpcEntries(["l", ...Array.from({ length: m.NPC_ENTRIES_MAX + 1 }, (_, i) => head(i))], 1, near) === null,
  "more than NPC_ENTRIES_MAX entries are refused",
);
for (const k of ["van", "walker", "take", "bear"])
  check(m.validNpcEntries(["l", [1, m.NPC_KIND[k], 0, 0, 0, 0, 0, 0]], 1, near)?.[0][1] === m.NPC_KIND[k], `a ${k} entry keeps its kind`);
check(m.NPC_KIND.bear > m.NPC_KIND.take, "the bear kind is appended after the older kinds");
check((m.helloFx(m.FX_BEARS | m.FX_CROWD) & m.FX_BEARS) !== 0, "the server keeps a client's FX_BEARS bit");
check(m.NPC_KIND.skier > m.NPC_KIND.bear, "the skier kind is appended after the older kinds");
check((m.helloFx(m.FX_SKIERS | m.FX_CROWD) & m.FX_SKIERS) !== 0, "the server keeps a client's FX_SKIERS bit");
const SK = m.FX_CROWD | m.FX_SKIERS;
check(
  m.npcKindOk(SK, m.NPC_KIND.skier) && m.npcKindOk(m.FX_CROWD, m.NPC_KIND.walker) && !m.npcKindOk(m.FX_CROWD, m.NPC_KIND.skier),
  "skiers go only to a client with FX_CROWD and FX_SKIERS",
);
check(!m.npcKindOk(m.FX_SKIERS, m.NPC_KIND.skier), "FX_SKIERS alone is not enough");
check(!m.npcKindOk(SK, m.NPC_KIND.bear) && m.npcKindOk(SK | m.FX_BEARS, m.NPC_KIND.bear), "bears need FX_BEARS");
check(m.NPC_KIND.animal > m.NPC_KIND.skier, "the animal kind is appended after the older kinds");
check((m.helloFx(m.FX_ANIMALS | m.FX_CROWD) & m.FX_ANIMALS) !== 0, "the server keeps a client's FX_ANIMALS bit");
const AN = m.FX_CROWD | m.FX_ANIMALS;
check(
  m.npcKindOk(AN, m.NPC_KIND.animal) && !m.npcKindOk(m.FX_CROWD | m.FX_SKIERS, m.NPC_KIND.animal) && !m.npcKindOk(m.FX_ANIMALS, m.NPC_KIND.animal),
  "animals need FX_CROWD and FX_ANIMALS",
);
check(m.validNpcEntries(["l", [1, m.NPC_KIND.animal, 0, 0, 0, 0, 0, 0xffffff]], 1, near)?.[0][7] === 0xffffff, "an animal entry keeps its packed flags");
check(
  m.NPC_KIND.hunter > m.NPC_KIND.animal && m.NPC_KIND.say === m.NPC_KIND.hunter + 1 && m.NPC_KINDS === m.NPC_KIND.say + 1,
  "the hunter kind is appended after the older kinds",
);
check((m.helloFx(m.FX_HUNTERS | m.FX_CROWD) & m.FX_HUNTERS) !== 0, "the server keeps a client's FX_HUNTERS bit");
check(
  m.npcKindOk(m.FX_CROWD | m.FX_HUNTERS, m.NPC_KIND.hunter) &&
    !m.npcKindOk(m.FX_CROWD | m.FX_ANIMALS, m.NPC_KIND.hunter) &&
    !m.npcKindOk(m.FX_HUNTERS, m.NPC_KIND.hunter),
  "hunters need FX_CROWD and FX_HUNTERS",
);
check(m.helloFx(m.FX_TALK | m.FX_CROWD) & m.FX_TALK, "the server keeps a client's FX_TALK bit");
check(
  m.npcKindOk(m.FX_CROWD | m.FX_TALK, m.NPC_KIND.say) && !m.npcKindOk(m.FX_CROWD | m.FX_HUNTERS, m.NPC_KIND.say) && !m.npcKindOk(m.FX_TALK, m.NPC_KIND.say),
  "say lines need FX_CROWD and FX_TALK",
);
check(m.validNpcEntries(["l", [2, m.NPC_KIND.say, 0, 0, 0, 0, 0, 41001]], 1, near)?.[0][7] === 41001, "a say entry keeps its line code");
check(m.validNpcEntries(["l", [2, m.NPC_KIND.hunter, 0, 0, 0, 0, 0, 0]], 1, near)?.[0][1] === m.NPC_KIND.hunter, "a hunter entry keeps its kind");
check(
  m.validNpcEntries(["l", [4, m.NPC_KIND.take, 1000, 200, -3000, 100, 255, 7]], 1, near)?.[0][6] === 255,
  "a take of an animal names slot 255 and keeps its owner",
);
check(
  m.npcKindOk(0, m.NPC_KIND.moose) && !m.npcKindOk(0, m.NPC_KIND.van) && !m.npcKindOk(0, m.NPC_KIND.walker),
  "an old client keeps people, officers and moose only",
);
const take = m.validNpcEntries(["l", [7, m.NPC_KIND.take, 100, 0, 100, 10, 200, 123456]], 1, near)[0];
check(take[6] === 200 && take[7] === 123456, "a take entry keeps the new slot and the owner id");
check(m.validNpcEntries(["l", [1, 0, 1, 2, 3]], 1, near) === null, "a short entry is refused");
check(m.validNpcEntries(["l", [...head(), 1, 2]], 1, near) === null, "a look of the wrong length is refused");
check(m.validNpcEntries(["l", [...head().slice(0, 7), "x"]], 1, near) === null, "a string is refused");
check(m.validNpcEntries(["l", [...head().slice(0, 7), Infinity]], 1, near) === null, "a non-finite number is refused");
check(m.validNpcEntries(["l", "nope"], 1, near) === null, "a non-array entry is refused");
const cl = m.validNpcEntries(["l", [999, 99, 1e9, 0, 0, 5000, 99999, -5]], 1, near)[0];
check(
  cl[0] === 255 && cl[1] === m.NPC_KINDS - 1 && cl[2] === 1e7 && cl[5] === 4095 && cl[6] === 3000 && cl[7] === 0,
  "head fields are clamped to their ranges",
);
const far = m.validNpcEntries(["l", head(1), [2, 0, 900000, 0, 0, 0, 0, 0]], 1, (x) => x < 100000);
check(far.length === 1 && far[0][0] === 1, "entries away from the sender are dropped");

let seed = 7;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const color = () => new m.Color(Math.floor(rnd() * 0xffffff));
const makeLook = (kid) => ({
  jacket: color(),
  pants: color(),
  hat: color(),
  glove: color(),
  boot: color(),
  scarf: color(),
  skin: color(),
  gear: color(),
  accent: rnd() < 0.5 ? color() : undefined,
  hair: rnd() < 0.5 ? color() : undefined,
  hatType: Math.floor(rnd() * 3),
  scale: kid ? 0.55 + rnd() * 0.17 : 0.88 + rnd() * 0.22,
  bulk: 0.95 + rnd() * 0.25,
  feat: Math.floor(rnd() * 0x1ffffff),
  mouth: 64,
  stoop: rnd() < 0.2 ? rnd() * 0.2 : 0,
  limb: 0.9 + rnd() * 0.2,
  seed: rnd(),
  hatless: rnd() < 0.2,
  knit: rnd() < 0.2,
});
let lookOk = true;
let longest = 0;
for (const outfit of [false, true]) {
  for (let i = 0; i < 20; i++) {
    const l = makeLook(outfit);
    const e = head();
    m.lookToWire(l, e);
    if (e.length !== m.NPC_HEAD_LEN + m.NPC_LOOK_LEN) lookOk = false;
    const v = m.validNpcEntries(["l", e], 1, near);
    if (!v) lookOk = false;
    const b = m.lookFromWire(v[0], m.NPC_HEAD_LEN);
    const same = (a, c) => (a ? a.getHex() : -1) === (c ? c.getHex() : -1);
    if (
      !same(l.jacket, b.jacket) ||
      !same(l.pants, b.pants) ||
      !same(l.hat, b.hat) ||
      !same(l.skin, b.skin) ||
      !same(l.hair, b.hair) ||
      !same(l.accent, b.accent)
    )
      lookOk = false;
    if (l.hatType !== b.hatType || Math.abs(l.scale - b.scale) > 0.002 || Math.abs(l.bulk - b.bulk) > 0.002 || ((l.feat ?? 0) & 0xffffff) !== b.feat)
      lookOk = false;
    if (!!l.hatless !== !!b.hatless || !!l.knit !== !!b.knit || Math.abs((l.stoop ?? 0) - b.stoop) > 0.002) lookOk = false;
    longest = Math.max(longest, JSON.stringify(e).length);
  }
}
check(lookOk, "a villager's look comes back the same (colours, hat, size, features)");
check(m.lookFromWire(head(), m.NPC_HEAD_LEN) === null, "an entry without a look gives none");
// the client puts at most two looks in a message of four entries; the worst case must fit the room's limit
const worst = JSON.stringify([
  "l",
  Array(m.NPC_HEAD_LEN + m.NPC_LOOK_LEN).fill(-16777215),
  Array(m.NPC_HEAD_LEN + m.NPC_LOOK_LEN).fill(16777215),
  Array(m.NPC_HEAD_LEN).fill(-10000000),
  Array(m.NPC_HEAD_LEN).fill(-10000000),
]);
check(worst.length <= m.MAX_MSG_BYTES, `a full message fits MAX_MSG_BYTES (${worst.length} <= ${m.MAX_MSG_BYTES}); real looks ~${longest} chars`);
const crowd = JSON.stringify([
  "l",
  ...Array.from({ length: 6 }, () => [...Array(m.NPC_HEAD_LEN).fill(-10000000), ...Array(m.NPC_LOOK_LEN).fill(16777215)]),
  ...Array.from({ length: m.NPC_ENTRIES_MAX - 6 }, () => Array(m.NPC_HEAD_LEN).fill(-10000000)),
]);
check(crowd.length <= m.NPC_MSG_MAX, `a full crowd message fits NPC_MSG_MAX (${crowd.length} <= ${m.NPC_MSG_MAX})`);

check(m.fightFlags(null) === 0, "no fight, no flags");
check(m.fightFlags({ mode: "down" }) === m.F.down, "knocked down sends the down bit");
const hook = m.fightFlags({ mode: "angry", nmove: "hook", mt: 0.1 });
check(
  (hook & m.F.swingA) !== 0 && (hook & m.F.swingB) === 0 && m.MOVE_BY_CODE[m.moveCode(hook, false)] === "hook",
  "a hook is a punch swing with its move code",
);
check(m.moveCode(m.fightFlags({ mode: "stagger" }), false) === 3, "a stagger shows groggy");
check(m.moveCode(m.fightFlags({ mode: "angry", guard: 0.5 }), false) === 1, "guard up shows the guard stance");

if (failures) {
  console.log(`${failures} failure(s)`);
  process.exit(1);
}
console.log("npcshare: all passed");
