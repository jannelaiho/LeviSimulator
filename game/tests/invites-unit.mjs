import { buildArt } from "./helpers/art.mjs";
import { installBrowserStubs } from "./helpers/browser.mjs";

installBrowserStubs();

const out = await buildArt({ contents: `export { SocialSystem } from "./src/social/index.ts"; export { INVITE_MIN_MS } from "./src/net/protocol.ts";` });
const { SocialSystem, INVITE_MIN_MS } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

let clock = 1e6;
performance.now = () => clock;
const element = () => ({ append() {}, className: "", textContent: "" });
Object.assign(globalThis.document, { getElementById: () => null, createElement: element, head: element() });
const sent = [];
const withdrawn = [];
const net = {
  client: { isOnline: true },
  remotes: {
    map: new Map([
      [2, { id: 2, nick: "Anna" }],
      [3, { id: 3, nick: "Pekka" }],
    ]),
  },
  sendInvite: (to, act, _x, _z, interior) => (sent.push(`${to} ${act} ${interior}`), true),
  onMute() {},
  withdrawInvite: (act) => (withdrawn.push(act), true),
};
const social = new SocialSystem({ net, hudRoot: element(), toast() {} });
const invite = (to) => social.offer("cabin", 0, 0, "cabin1:abc123", { label: "Sauna at Kelo cabin", need: 0, to });

ok(invite(2), "a host invites one friend to the cabin");
clock += INVITE_MIN_MS;
ok(invite(3) && sent.join() === "2 cabin cabin1:abc123,3 cabin cabin1:abc123", `and then another (${sent.join()})`);
clock += INVITE_MIN_MS;
ok(invite(0) && sent.length === 3, "and then everyone");
ok(withdrawn.length === 0, "without taking the first invitation back");
social.withdraw("cabin");
ok(withdrawn.join() === "cabin", "an invitation is still taken back when the game asks for it");

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
