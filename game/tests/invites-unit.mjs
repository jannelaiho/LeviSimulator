import { buildArt } from "./helpers/art.mjs";
import { installBrowserStubs } from "./helpers/browser.mjs";

installBrowserStubs();

const out = await buildArt({
  contents: `export { SocialSystem } from "./src/social/index.ts"; export { INVITE_ALL_MS, INVITE_MIN_MS, INVITE_PAIR_MS } from "./src/net/protocol.ts";`,
});
const { SocialSystem, INVITE_ALL_MS, INVITE_MIN_MS, INVITE_PAIR_MS } = await import(
  `data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`
);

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
    get list() {
      return [...this.map.values()];
    },
  },
  sendInvite: (to, act, _x, _z, interior) => (sent.push(`${to} ${act} ${interior}`), true),
  onMute() {},
  withdrawInvite: (act) => net.client.isOnline && (withdrawn.push(act), true),
};
const said = [];
const social = new SocialSystem({ net, events: {}, hudRoot: element(), toast: (text) => said.push(text) });
const invite = (to) => social.offer("cabin", 0, 0, "cabin1:abc123", { label: "Sauna at Kelo cabin", need: 0, to });

ok(invite(2), "a host invites one friend to the cabin");
clock += INVITE_MIN_MS;
ok(invite(3) && sent.join() === "2 cabin cabin1:abc123,3 cabin cabin1:abc123", `and then another (${sent.join()})`);
clock += INVITE_MIN_MS;
ok(invite(0) && sent.length === 3, "and then everyone");
ok(withdrawn.length === 0, "without taking the first invitation back");
social.withdraw("cabin");
ok(withdrawn.join() === "cabin", "an invitation is still taken back when the game asks for it");

const heard = (id, yes = true) => {
  said.length = 0;
  net.onInviteAnswer(id, net.remotes.map.get(id).nick, yes);
  return said.join();
};
const ask = (act, to) => social.offer(act, 0, 0, "", { label: act, to });
clock += INVITE_ALL_MS;
sent.length = 0;
ask("race", 2);
clock += INVITE_MIN_MS;
said.length = 0;
ok(!ask("darts", 2) && sent.length === 1 && said.join() === "Invite again in 23 s.", `the same friend is not invited again at once (${said.join()})`);
ok(ask("darts", 0) && sent.length === 2, "everyone is");
ok(heard(2) === "Anna is on the way: race.", "who had just been invited to a race said yes to the race");
ok(heard(2) === "", "which is told once, also when the server sends the answer again");
ok(heard(3) === "Pekka is on the way: darts.", "and the other one to darts");
clock += INVITE_PAIR_MS - INVITE_MIN_MS;
ok(!ask("sauna", 2), "nor right at the half minute, which the server may count a little later");
clock += 1000;
ok(ask("sauna", 2) && heard(2) === "Anna is on the way: sauna.", "a moment later the friend can be invited to something else");
clock += INVITE_ALL_MS;
net.remotes.map.get(2).muted = true;
ask("race", 0);
clock += INVITE_MIN_MS;
net.remotes.map.get(2).muted = false;
ok(ask("darts", 2) && heard(2) === "Anna is on the way: darts.", "a friend who was muted then can be invited at once");
clock += INVITE_MIN_MS;
net.client.isOnline = false;
const frame = () => social.update(0, { player: {} }, false, false);
withdrawn.length = 0;
social.withdraw("darts");
frame();
net.client.isOnline = true;
ok(ask("race", 2) && heard(2) === "Anna is on the way: race.", "and so can anyone after a lost connection");

frame();
frame();
ok(withdrawn.join() === "darts", `an activity that ended while the connection was away is taken back once it returns (${withdrawn.join()})`);

clock += INVITE_ALL_MS;
ask("race", 2);
clock += INVITE_PAIR_MS + 500;
ok(ask("darts", 0) && heard(2) === "Anna is on the way: darts.", "an invitation to everyone reaches who was invited half a minute ago");

const others = [...net.remotes.map.values()];
clock += INVITE_ALL_MS;
ask("sauna", 2);
for (const r of others) r.muted = true;
frame();
for (const r of others) r.muted = false;
clock += INVITE_MIN_MS;
ok(!ask("darts", 2), "muting everyone for a moment does not let the same friend be invited again");

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
