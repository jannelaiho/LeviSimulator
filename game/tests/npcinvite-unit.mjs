import { buildArt } from "./helpers/art.mjs";
import { installBrowserStubs } from "./helpers/browser.mjs";

installBrowserStubs();

const out = await buildArt({ contents: `export { NpcSocial } from "./src/social/npcs.ts"; export { smallTalk } from "./src/social/rules.ts";` });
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

console.log(bad ? `${bad} FAILED` : "all passed");
process.exit(bad ? 1 : 0);
