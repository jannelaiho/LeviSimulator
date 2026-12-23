import { buildArt } from "./helpers/art.mjs";
import { installBrowserStubs } from "./helpers/browser.mjs";

const disk = new Map();
installBrowserStubs({
  storage: {
    getItem: (k) => disk.get(k) ?? null,
    setItem: (k, v) => void disk.set(k, String(v)),
    removeItem: (k) => void disk.delete(k),
    key: (i) => [...disk.keys()][i] ?? null,
    get length() {
      return disk.size;
    },
  },
});
const node = () => {
  const el = {
    children: [],
    dataset: {},
    style: {},
    className: "",
    textContent: "",
    classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
    append(...n) {
      for (const c of n) if (typeof c === "object") (c.parent = el), el.children.push(c);
    },
    remove() {
      el.parent?.children.splice(el.parent.children.indexOf(el), 1);
    },
    addEventListener() {},
  };
  return el;
};
const canvas = document.createElement;
Object.assign(document, {
  getElementById: () => null,
  createElement: (n) => (n === "canvas" ? canvas(n) : node()),
  createTextNode: (textContent) => ({ textContent }),
  head: node(),
});

const out = await buildArt({
  contents: `export { Net } from "./src/net/index.ts"; export { Mutes } from "./src/net/mutes.ts"; export { FX_INVITE_EXCEPT } from "./src/net/protocol.ts";`,
});
const { Net, Mutes, FX_INVITE_EXCEPT } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

disk.set("levi.voice.mutes.a", '["Pekka"]');
disk.set("levi.voice.mutes.b", '["ville", 4]');
disk.set("levi.voice.dnd.a", "1");
ok(new Mutes().names.join() === "pekka,ville", "the old voice mutes of every character are kept");
ok(!disk.has("levi.voice.mutes.a") && disk.has("levi.voice.dnd.a") && new Mutes().hasName("PEKKA"), "they move to one list for the device");
disk.set("levi.mutes", "{broken");
ok(new Mutes().names.length === 0, "a broken list counts as empty");
{
  const m = new Mutes();
  for (let i = 0; i < 230; i++) m.set(`rude${i}`, true);
  ok(m.names.length === 200 && m.hasName("rude229") && !m.hasName("rude0"), "the list has an end: the oldest go first");
}
disk.delete("levi.mutes");

const LOOK = [1, 2, 3, 4, 5, 0, 0];
const toasts = [];
const world = { features: { lifts: [] }, heightAt: () => 0 };
const { Scene } = await import("three");
const net = new Net({ scene: new Scene(), world, hudRoot: node(), bubbles: { say() {} }, controls: {}, toast: (t) => toasts.push(t.text) });
{
  const told = [];
  net.onParkedAfresh = (mine) => told.push(`mine ${mine}`);
  net.onParked = (_id, p) => told.push(`car ${p[0]}`);
  net.client.h.welcome({ id: 1, nick: "Me", room: "levi", cap: 40, players: [], chat: [], parked: [[7, 0, 0, 0, 0, 0, 0, 0, 0]], pk: [7] });
  ok(told.slice(-2).join() === "mine 7,car 7", `a welcome forgets who drove what before it tells of the parked cars (${told})`);
}
const sent = [];
net.client.send = (m) => (sent.push(m), true);
net.client.status = "online";
const heard = [];
for (const k of ["onPing", "onInvite", "onInviteAnswer", "onHitByPlayer", "onImpactByPlayer", "onRobbed", "onShot", "onThrown"]) net[k] = () => heard.push(k);
net.listenQuest("give", (_id, _nick, op) => heard.push(`give:${op}`));
net.listenQuest("npcs", () => heard.push("npcs"));
const get = (...m) => net.client.message(JSON.stringify(m));
const lines = () => net.chat.log.children.map((l) => l.children.map((c) => c.textContent).join(""));
const welcome = (players, chat = [], room = "sirkka") => get("w", { id: 1, nick: "Me", room, cap: 40, players, chat, t: Date.now() });
const player = (id, nick) => ({ id, nick, look: LOOK, s: null });
const bother = (id, nick) => {
  heard.length = sent.length = 0;
  const before = lines().length;
  get("c", id, nick, "buy my hat", Date.now());
  get("P", id, nick, 100, 100, "here");
  get("V", id, nick, "meet", 100, 100, "", "Meet", 0);
  get("Y", id, nick, 1);
  get("X", id, 1, 0, 0, 0);
  get("X", id, 1, 4, 0, 0, 60);
  get("R", id, nick);
  get("B", id, 12, 0, 0, 0, 0);
  get("T", id, 1, 0, 0, 0, 0, 0, 0);
  get("Q", id, nick, "open", "give", [1, 5]);
  return { events: heard.join(), lines: lines().length - before };
};

welcome([player(2, "Rude"), player(3, "Kind")]);
const free = bother(2, "Rude");
ok(free.lines === 1, "a player who is not muted is heard in the chat");
ok(
  ["onPing", "onInvite", "onInviteAnswer", "onHitByPlayer", "onImpactByPlayer", "onRobbed", "onShot", "onThrown", "give:open"].every((k) =>
    free.events.split(",").includes(k),
  ),
  `and everything else they send arrives (${free.events})`,
);

const told = [];
net.onMute((id, on) => told.push(`${id}:${on}`));
net.setMuted(2, true);
ok(net.isMuted(2) && !net.isMuted(3) && told.join() === "2:true", "one player is muted, the other is not");
ok(!lines().some((l) => l.includes("buy my hat")), "what they wrote before goes from the chat");
ok(/Rude is muted/.test(toasts.at(-1)), "the game says what happened");
const quiet = bother(2, "Rude");
ok(quiet.events === "" && quiet.lines === 0, `nothing of theirs arrives (${quiet.events || "silence"})`);
ok(
  sent.some((m) => m[0] === "y" && m[1] === 2 && m[2] === 0),
  "their invitation is turned down, so they cannot beam to it",
);
ok(
  sent.some((m) => m[0] === "g" && m[1] === 2 && m[2] === 0),
  "a robbery finds nothing",
);
get("Q", 2, "Rude", "prog", "npcs", []);
ok(heard.includes("npcs"), "messages that keep the shared village in step still arrive");
sent.length = 0;
const tries = [net.strikeId(2, "punch"), net.throwHit(2, 1), net.shotHit(2, 12), net.rob(2), net.sendImpact(2, 3, 50)];
ok(tries.every((t) => t === false) && !sent.length, "nor can the player hurt the one they muted");
ok(net.strikeId(3, "punch") === true, "others can still be hit");
sent.length = 0;
net.sendInvite(0, "meet", 0, 0, "", "Meet", 0);
net.serverFx = FX_INVITE_EXCEPT;
net.sendInvite(0, "meet", 0, 0, "", "Meet", 0);
net.sendInvite(3, "meet", 0, 0, "", "Meet", 0);
ok(
  sent.map((m) => m.length).join() === "8,9,8" && sent[1][8].join() === "2",
  "an invitation to everyone leaves out the muted player, on a server that knows how",
);
ok(bother(3, "Kind").lines === 1, "others are still heard");

get("n", 2, "Sneaky");
ok(net.isMuted(2) && bother(2, "Sneaky").events === "", "a new name does not end the mute");
ok(!lines().some((l) => l.includes("Sneaky")), "and is not announced");
ok(net.mutes.hasName("Sneaky") && !net.mutes.hasName("Kind"), "photos and comments under the new name are recognised too");
get("j", 2, "Sneaky2", LOOK);
ok(net.isMuted(2) && net.mutes.hasName("Sneaky2") && !net.mutes.hasName("Sneaky"), "also when they load the game again under a third name");
welcome([player(2, "Stranger"), player(3, "Kind")], [], "elsewhere");
ok(!net.isMuted(2) && net.mutes.names.join() === "rude", "a stranger with the same number in another room is not muted, and the list is kept");
welcome([player(2, "Rude"), player(3, "Kind")]);
ok(net.isMuted(2), "back in the first room the muted player still is");
get("l", 2);
get("j", 2, "Newcomer", LOOK);
ok(!net.isMuted(2), "somebody else who gets the same place in the room is not muted");
get("l", 2);
get("j", 5, "rude", LOOK);
ok(net.isMuted(5), "the muted player is still muted when they come back");
welcome([player(5, "Rude2"), player(3, "Kind")]);
ok(net.isMuted(5), "also when they took a new name while the connection was down");
net.setMuted(5, false);
ok(!net.isMuted(5) && !new Mutes().hasName("Rude"), "undoing it forgets the first name too");

net.setMuted(5, true);
get("n", 5, "Rude3");
net.setMutedName("rude2", false);
ok(!net.isMuted(5), "undoing it by the name on the list works after they took another");

net.setMutedName("Watcher", true);
{
  const before = lines().length;
  get("c", 9, "Watcher 📷", "hello", Date.now());
  ok(lines().length === before, "a webcam watcher can be muted by name");
  welcome(
    [],
    [
      ["Watcher", "old words", 5],
      ["Kind", "good evening", 6],
    ],
    "other",
  );
  ok(lines().some((l) => l.includes("good evening")) && !lines().some((l) => l.includes("old words")), "the room's history leaves muted players out");
}
net.command("/mute Kind");
ok(net.mutes.hasName("Kind"), "/mute with a name mutes");
ok(!net.isMuted(77) && net.isMutedAs(77, "Kind") && !net.isMutedAs(77, "Other"), "a muted player who is away is known by name");
net.command("/mute kind");
ok(!net.mutes.hasName("Kind"), "and once more undoes it");
net.command("/mute");
ok(lines().at(-1).includes("Muted: watcher"), "/mute alone lists them");

const named = [];
net.onOwnNick = (n) => named.push(n);
net.command("/nick Aino");
ok(!named.length && net.id.nick === "Me", "a name typed after /nick waits for the server");
get("n", 1, "Aino2");
ok(named.join() === "Aino" && net.id.nick === "Aino2", "once accepted the character keeps the name as typed, without the number the server added");
net.command("/nick Eero");
get("e", "rate", "You just changed your name.");
net.sendNick("Aino");
get("n", 1, "Aino");
ok(named.join() === "Aino", "a name the server refused is not kept");

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
