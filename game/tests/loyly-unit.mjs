import { buildArt } from "./helpers/art.mjs";
import { questNet } from "./helpers/questNet.mjs";

const out = await buildArt({ contents: `export { default as feature } from "./src/interiors/loyly.feature.ts";` });
const { feature } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const state = { interior: { id: "cabin1:abc123" } };
const friend = (interior) => ({ cur: { interior } });
const sent = [];
const net = { ...questNet(), selfId: 1, remotes: { map: new Map() }, sendQuest: (...m) => !!sent.push(m) };
let heard = 0;
const interiors = { loyly: () => heard++, onLoyly: null };
let clock = 10_000;
performance.now = () => clock;
feature.mount({ get: (name) => ({ net, interiors })[name], state: () => state, onDispose: () => {} });

interiors.onLoyly();
ok(sent.length === 0, "löyly thrown alone is not sent");
net.remotes.map.set(2, friend("v12"));
interiors.onLoyly();
ok(sent.length === 0, "nor when the others are elsewhere");
net.remotes.map.set(3, friend("cabin1:abc123"));
interiors.onLoyly();
interiors.onLoyly();
ok(JSON.stringify(sent) === JSON.stringify([["mark", "loyly", []]]), "a friend in the room is told, once for quick presses");
clock += 1500;
interiors.onLoyly();
ok(sent.length === 2, "and again a moment later");

net.hearQuest(2, "Far", "mark", "loyly", []);
net.hearQuest(1, "Me", "mark", "loyly", []);
ok(heard === 0, "löyly in another place, or one's own echo, is not heard");
net.hearQuest(3, "Near", "mark", "loyly", []);
ok(heard === 1, "a friend's in the same room is");

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
