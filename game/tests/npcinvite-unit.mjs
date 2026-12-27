import { buildArt } from "./helpers/art.mjs";
import { installBrowserStubs } from "./helpers/browser.mjs";

installBrowserStubs();

const out = await buildArt({
  contents: `export { NpcSocial } from "./src/social/npcs.ts"; export { smallTalk } from "./src/social/rules.ts";`,
  define: { "import.meta.env": "{}" },
});
const { NpcSocial, smallTalk } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const talk = [];
for (const role of ["tourist", "local"])
  for (const hour of [3, 8, 12, 17, 22])
    for (const tempC of [-30, -18, -8, 1])
      for (let roll = 0; roll < 1; roll += 0.1)
        for (let roll2 = 0; roll2 < 1; roll2 += 0.05) talk.push(smallTalk({ role, hour, tempC, wxName: "Snowfall", next: "Darts", roll, roll2 }));
ok(
  talk.some((t) => t.includes("Kemi")) && talk.every((t) => /[^.][.?!]$/.test(t) && !/(?<!\.)\.\.(?!\.)/.test(t)),
  "every line of small talk ends its sentences with one full stop",
);

const said = [];
let claimable = true;
const ped = { x: 0, y: 0, z: 0, h: 1.7, role: "local", drunk: 0, seed: 1 };
const social = new NpcSocial({
  npcs: { pedestrians: { socialClaim: (b) => (claimable ? b : null) }, bubbles: { say: (text) => said.push(text) } },
});
const state = { time: 13 * 60, stats: { intox: 0, fun: 0 }, player: { x: 0, z: 0 }, carry: { hand: { item: "beer", sips: 4, total: 5 } } };
social.force = 0;

claimable = false;
ok(!social.invite(state, ped, "drink") && social.followers.length === 0, `a yes from someone who cannot come adds no follower ("${said.at(-1)}")`);
claimable = true;
const other = { ...ped };
ok(social.invite(state, other, "drink") && social.followers[0]?.p === other, `a forced yes is a yes ("${said.at(-1)}")`);
ok(social.giveDrink(state, other) && !state.carry.hand, `the companion takes the drink ("${said.at(-1)}")`);

const saidOutside = (leavesThem) => {
  const heard = [];
  const friend = { ...ped, active: true, seed: 7 };
  const venue = { id: "r1", kind: "restaurant", name: "Bistro", x: 0, z: 0, door: [0, 0] };
  const npcs = {
    pedestrians: { socialClaim: () => friend, socialVanish() {}, socialRelease: () => (friend.soc = null), socialRevive: () => friend },
    bubbles: { say: (text) => heard.push(text) },
    talkTarget: () => ({ body: friend, role: "local", label: "local" }),
    angryCount: 0,
  };
  const events = { karaoke: { active: false }, rules: { plan: () => [] } };
  const s = {
    ...state,
    player: { x: 0, z: 0, yaw: 0, speed: 0, mode: "walk" },
    stats: { intox: 0, fun: 0, energy: 80, warmth: 80 },
    carry: {},
    interior: null,
  };
  const evening = new NpcSocial({ npcs, events, choice: { close() {} }, world: { features: { venues: [venue], lifts: [] } }, commands: [], getState: () => s });
  evening.sayInside = () => {};
  if (leavesThem) {
    evening.force = 0;
    evening.invite(s, friend, "drink");
    evening.force = null;
  }
  evening.update(0.1, s, false);
  evening.update(0.1, { ...s, interior: { id: "r1" }, player: { ...s.player, mode: "inside" } }, false);
  evening.update(0.1, s, false);
  if (leavesThem) evening.pick("soc:bye", friend);
  for (let i = 0; i < 60; i++) evening.pick("soc:chat", friend);
  return heard.some((t) => t.startsWith("How was Bistro?"));
};
ok(saidOutside(false), "a stranger asks how the restaurant was");
ok(!saidOutside(true), "somebody who was there with you does not, not even after a goodbye");

const calledOutOnThePiste = () => {
  const heard = [];
  const skier = { x: 12, y: 0, z: 0, yaw: 0, r: 0.3, h: 1.8, role: "skier" };
  const npcs = {
    pedestrians: {},
    bubbles: { say: (text, _pos, o) => heard.push({ text, who: o.who, range: o.range }) },
    hittablesNear: (_x, _z, _reach, list) => {
      list.length = 0;
      list.push(skier);
      return list;
    },
    angryCount: 0,
  };
  const events = { karaoke: { active: false }, rules: { plan: () => [] } };
  const s = {
    time: 13 * 60,
    player: { x: 0, z: 0, yaw: 0, speed: 8, mode: "ski" },
    stats: { intox: 0, fun: 0, energy: 80, warmth: 80, hasSkis: true },
    carry: {},
    interior: null,
  };
  const piste = new NpcSocial({ npcs, events, choice: { close() {} }, world: { features: { venues: [], lifts: [] } }, commands: [], getState: () => s });
  const go = (seconds) => {
    for (let i = 0; i < seconds * 10; i++) piste.update(0.1, s, false);
  };
  go(2);
  const before = heard.length;
  s.player.mode = "crashed";
  s.player.fallWearingSkis = true;
  go(0.5);
  const whileFalling = heard.length;
  go(3);
  s.player.mode = "ski";
  go(40);
  return { before, whileFalling, heard };
};
const piste = calledOutOnThePiste();
ok(
  piste.before === 0 && piste.whileFalling === 0 && piste.heard.length === 1 && piste.heard[0].who === "Skier" && piste.heard[0].range > 45,
  `a skier beside a fall calls out once, when the player has landed, and is heard across the piste ("${piste.heard[0]?.text}")`,
);

console.log(bad ? `${bad} FAILED` : "all passed");
process.exit(bad ? 1 : 0);
