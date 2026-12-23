import assert from "node:assert/strict";
import { installBody } from "./helpers/body.mjs";
import { buildArt } from "./helpers/art.mjs";
import { installNetPage, stopTimers } from "./helpers/netPage.mjs";
import { loadRoom, standRoom } from "./helpers/room.mjs";

const node = installNetPage({ getItem: () => null, setItem() {}, removeItem() {}, key: () => null, length: 0 });
const out = await buildArt({
  contents: `export { installBody } from "./src/npc/body/mesh.ts"; export { Net } from "./src/net/index.ts"; export { grants } from "./src/net/nickAsks.ts"; export { Profiles } from "./src/profiles/index.ts"; export { randomCharLook } from "./src/profiles/look.ts"; export { Scene } from "three";`,
});
const M = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);
installBody(M);
const { Net, grants, Profiles, randomCharLook, Scene } = M;

const COOLDOWN = ["e", "nick", "You just changed your name. Give it a few seconds."];

/** A player called Me in a room, whose character keeps the names in `kept`. */
const player = () => {
  const world = { features: { lifts: [] }, heightAt: () => 0 };
  const net = new Net({ scene: new Scene(), world, hudRoot: node(), bubbles: { say() {} }, controls: {}, toast() {} });
  const sent = [];
  const kept = [];
  net.client.send = (m) => net.client.status === "online" && sent.push(m) > 0;
  net.onOwnNick = (n) => kept.push(n);
  net.id.nick = "Me";
  const get = (...m) => net.client.message(JSON.stringify(m));
  const welcome = (nick) => get("w", { id: 1, nick, room: "sirkka", cap: 40, players: [], chat: [], t: Date.now() });
  welcome("Me");
  const asked = () => sent.filter((m) => m[0] === "n").map((m) => m[1]);
  const last = () =>
    net.chat.log.children
      .at(-1)
      .children.map((c) => c.textContent)
      .join("");
  const lose = (status = "offline") => net.client.setStatus(status, "closed 1006");
  return { net, get, welcome, kept, asked, last, lose, hello: () => net.client.hello()[0] };
};

{
  const p = player();
  p.net.command("/nick Aino");
  assert.ok(!p.kept.length && p.net.id.nick === "Me", "a typed name waits for the server");
  p.get("n", 1, "Aino2");
  assert.deepEqual([p.kept, p.net.id.nick], [["Aino"], "Aino2"], "the character keeps the name as typed, without the number the server added");
  p.net.command("/nick Eero");
  p.get(...COOLDOWN);
  p.net.sendNick("Aino");
  p.get("n", 1, "Aino");
  assert.deepEqual(p.kept, ["Aino"], "a name the server refused is not kept");
  p.lose();
  assert.deepEqual([p.kept, p.net.id.nick], [["Aino"], "Aino"], "nor taken when the connection drops later");
}

{
  const p = player();
  p.net.command("/nick Aino");
  p.net.command("/nick Eero");
  p.get("n", 1, "Aino");
  p.get(...COOLDOWN);
  assert.deepEqual([p.kept, p.net.id.nick], [["Aino"], "Aino"], "of two names in a row the character keeps the one that was accepted");
  assert.match(p.last(), /just changed your name/, "and the player reads why not the second");
}

{
  const p = player();
  p.net.command("/nick Aino");
  p.net.command("/nick Eero");
  p.get("n", 1, "Aino");
  p.get("e", "rate", COOLDOWN[2]);
  assert.deepEqual([p.kept, p.net.id.nick], [["Aino"], "Aino"], "a server from before the nick code: the accepted name is kept");
}

for (const status of ["offline", "connecting"]) {
  const p = player();
  p.net.command("/nick Aino");
  p.net.command("/nick Eero");
  p.lose(status);
  assert.deepEqual([p.kept, p.hello()], [["Eero"], "Eero"], `${status}: a name without an answer is taken, and the next hello carries it`);
  assert.match(p.last(), /Nickname set to Eero/);
  p.welcome("Eero2");
  assert.deepEqual([p.asked(), p.net.id.nick], [["Aino", "Eero"], "Eero2"], "the room gave it with a number, so it is not asked for again");
}

{
  const p = player();
  p.lose("connecting");
  p.hello();
  p.net.command("/nick Aino");
  assert.deepEqual(p.kept, ["Aino"]);
  p.welcome("Me");
  assert.deepEqual(p.asked(), ["Aino"], "a hello sent just before the new name: the room is told after it");
  p.get("n", 1, "Aino");
  assert.equal(p.net.id.nick, "Aino");
}

{
  const p = player();
  p.get("n", 1, "Aino2");
  p.lose("connecting");
  p.hello();
  p.net.command("/nick Aino");
  p.welcome("Aino2");
  assert.deepEqual(p.asked(), ["Aino"], "the number of the old name is not taken for an answer to the new one");
}

{
  const p = player();
  p.net.command("/nick Aino");
  const send = p.net.client.send;
  p.net.client.send = () => false;
  p.net.command("/nick Eero");
  p.net.client.send = send;
  p.lose();
  assert.deepEqual([p.kept, p.hello()], [["Eero"], "Eero"], "a name typed on a closing connection is not undone by the one before it");
}

for (const closing of [false, true]) {
  const p = player();
  p.net.command("/nick Aino");
  if (closing) p.net.client.send = () => false;
  p.net.sendNick("Other");
  p.lose();
  assert.deepEqual([p.kept, p.hello()], [[], "Other"], "another character does not get the name typed for the one before");
}

{
  const p = player();
  p.lose();
  p.net.command("/nick Aino");
  p.net.sendNick("Other");
  p.hello();
  p.welcome("Other");
  assert.deepEqual([p.asked(), p.kept], [[], ["Aino"]], "nor one typed offline");
}

{
  const p = player();
  p.net.command("/nick Aino");
  p.net.sendNick("Other");
  p.lose();
  assert.deepEqual([p.kept, p.hello()], [[], "Other"], "another character does not get the name typed for the one before");
}

{
  const p = player();
  p.net.client.watch = true;
  p.net.command("/nick Aino");
  assert.match(p.last(), /webcam/, "a webcam watcher reads why the name stays");
  assert.deepEqual([p.asked(), p.kept, p.net.id.nick], [[], [], "Me"]);
}

{
  const p = player();
  const chars = [
    { id: "a", name: "Aino", look: randomCharLook() },
    { id: "b", name: "Aino2", look: randomCharLook() },
  ];
  const store = {
    update: (id, change) =>
      Object.assign(
        chars.find((c) => c.id === id),
        change,
      ),
  };
  const profiles = Object.assign(Object.create(Profiles.prototype), { o: { net: p.net, avatar: {} }, store, named: "" });
  p.net.onOwnNick = (n) => profiles.ownNick(n);
  const play = (c) => ((profiles.playing = c), profiles.dress(null));
  play(chars[0]);
  p.get("n", 1, "Aino2");
  p.net.command("/nick Eero");
  profiles.dress(null);
  p.get("n", 1, "Eero2");
  profiles.dress(null);
  assert.deepEqual([p.asked(), chars[0].name], [["Aino", "Eero"], "Eero"], "dressing neither asks again for a name with a number nor undoes one just typed");
  play(chars[1]);
  p.get("n", 1, "Aino2");
  chars[0].name = "Aino";
  play(chars[0]);
  assert.deepEqual(p.asked().slice(2), ["Aino2", "Aino"], "another character always asks for its own name");
}

{
  const p = player();
  const aino = { id: "a", name: "Aino", look: randomCharLook() };
  const store = { update: (_id, change) => Object.assign(aino, change) };
  const still = { preview: { restore() {} }, render() {} };
  const profiles = Object.assign(Object.create(Profiles.prototype), { o: { net: p.net, avatar: {} }, store, named: "", ...still });
  const trip = () => ((profiles.playing = aino), profiles.dress(null));
  trip();
  p.get("n", 1, "Aino2");
  profiles.dress(null);
  assert.deepEqual(p.asked(), ["Aino"], "changing clothes does not ask again for a name with a number");
  profiles.toTitle();
  trip();
  profiles.dress(null);
  assert.deepEqual(p.asked(), ["Aino", "Aino"], "a new trip asks once more for the plain name");
  p.get("n", 1, "Aino");
  profiles.toTitle();
  trip();
  assert.deepEqual(p.asked(), ["Aino", "Aino"], "and not again once it has it");
}

{
  const p = player();
  const chars = ["Aino", "Eero"].map((name) => ({ id: name, name, look: randomCharLook() }));
  const still = { preview: { restore() {} }, render() {} };
  const profiles = Object.assign(Object.create(Profiles.prototype), { o: { net: p.net, avatar: {} }, store: {}, named: "", ...still });
  const trip = (c) => (profiles.toTitle(), (profiles.playing = c), profiles.dress(null));
  trip(chars[0]);
  p.get("n", 1, "Aino2");
  trip(chars[0]);
  p.get(...COOLDOWN);
  profiles.dress(null);
  assert.deepEqual(p.asked(), ["Aino", "Aino"], "a name refused for being asked too soon is not asked for by changing clothes");
  trip(chars[0]);
  assert.deepEqual(p.asked().slice(2), ["Aino"], "but on the next trip");
  p.get("n", 1, "Aino");
  trip(chars[0]);
  trip(chars[1]);
  p.get(...COOLDOWN);
  trip(chars[1]);
  assert.deepEqual(p.asked().slice(3), ["Eero", "Eero"], "the same for another character");
  p.get(...COOLDOWN);
  p.lose();
  assert.equal(p.hello(), "Eero", "and a new connection carries it");
  p.welcome("Eero");
  trip(chars[1]);
  assert.equal(p.asked().length, 5, "so nothing is left to ask");
}

{
  const long = "Abcdefghijklmnopqrstuvwxyz".slice(0, 16);
  assert.ok(
    grants("Aino", "Aino") &&
      grants("Aino", "Aino2") &&
      grants("Aino7", "Aino712") &&
      grants(long, `${long.slice(0, 15)}2`) &&
      grants(long, `${long.slice(0, 13)}999`),
  );
  assert.ok(!grants("Aino", "Eero") && !grants("Aino", "Ainoa") && !grants("Aino", "Ain2") && !grants("Eero2", "Eero"));
}
{
  const p = player();
  const { Room } = await loadRoom();
  const ws = { serializeAttachment() {} };
  const c = { a: { id: 1, nick: "Me" }, nickT: 0 };
  const hear = (m) => p.get(...m);
  const room = standRoom(Room, { conns: new Map([[ws, c]]), saveRoster() {}, broadcast: hear, send: (_ws, m) => hear(m) });
  const onTheWay = [];
  p.net.client.send = (m) => onTheWay.push(m) > 0;
  p.net.command("/nick Aino");
  p.net.command("/nick Eero");
  for (const m of onTheWay) room.onNick(ws, c, m, 1e6);
  p.lose();
  assert.deepEqual([p.kept, p.net.id.nick, c.a.nick], [["Aino"], "Aino", "Aino"], "the real room's answers leave nothing open");
}
{
  const { Room } = await loadRoom();
  const [me, other] = [{ serializeAttachment() {} }, {}];
  const c = { a: { id: 1, nick: "Aino2" }, nickT: 0 };
  const conns = new Map([
    [me, c],
    [other, { a: { id: 2, nick: "Aino" } }],
  ]);
  const all = [];
  const mine = [];
  const room = standRoom(Room, { conns, saveRoster() {}, broadcast: (m) => all.push(m), send: (ws, m) => ws === me && mine.push(m) });
  room.onNick(me, c, ["n", "Aino"], 1e6);
  assert.deepEqual([mine, all], [[["n", 1, "Aino2"]], []], "while the name is still taken only the asker hears that the number stays");
  conns.delete(other);
  room.onNick(me, c, ["n", "Aino"], 2e6);
  assert.deepEqual([all, c.a.nick], [[["n", 1, "Aino"]], "Aino"], "once it is free everybody hears the plain name");
}
stopTimers();
console.log("nick-unit: ok");
