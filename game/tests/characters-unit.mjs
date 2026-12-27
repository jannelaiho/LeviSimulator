import { build } from "./helpers/build.mjs";

const disk = new Map();
let full = false;
const tab = new Map();
const storage = (m) => ({
  getItem: (k) => m.get(k) ?? null,
  setItem: (k, v) => {
    if (full) throw new Error("full");
    m.set(k, String(v));
  },
  removeItem: (k) => void m.delete(k),
});
globalThis.localStorage = storage(disk);
globalThis.sessionStorage = storage(tab);
globalThis.requestAnimationFrame = () => 0;
const el = () => ({ textContent: "", classList: { add() {} }, append() {}, querySelector: el });
globalThis.document = { createElement: el, getElementById: () => null, body: el() };
globalThis.location = { search: "", href: "http://localhost/", reload() {} };
globalThis.addEventListener ??= () => {};

const load = async (contents) => {
  const out = await build({
    stdin: { contents, resolveDir: new URL("..", import.meta.url).pathname, loader: "ts" },
    bundle: true,
    format: "esm",
    platform: "neutral",
    mainFields: ["module", "main"],
    define: { "import.meta.env": "{}" },
    loader: { ".css": "empty" },
    write: false,
    logLevel: "silent",
  });
  return import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);
};
const M = await load(`
  export { CharStore, packBody } from "./src/profiles/store";
  export { Profiles } from "./src/profiles";
  export { AchStore } from "./src/achievements/store";
  export { ScoreStore } from "./src/scores/store";
  export { Scores } from "./src/scores";
  export { KeptChars, pageMemory } from "./src/profiles/keptJson";
  export { Achievements } from "./src/achievements";
  export { AchEngine, freshChar } from "./src/achievements/engine";
  export { newState } from "./src/sim/state";
  export { CloudSync } from "./src/cloudsave/sync";
  export { randomCharLook } from "./src/profiles/look";
  export { needsNewPage, openNewPage, playedSave, takeStart } from "./src/boot/newPage";
  export { cleanHunt, cleanBait, huntOf } from "./src/player/huntSave";
  export { takeBrowserWide } from "./src/player/browserWide";
  export { GiveNet, GIVE_QID } from "./src/social/give";
`);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};
const names = (s) => s.list.map((c) => c.name).join();
const look = M.randomCharLook();
const link = (rev) => ({ key: "ABCDEFGHJKMNPQRSTVWX", rev, at: rev, sum: `s${rev}`, sent: [], full: "" });

{
  const one = new M.CharStore();
  const aino = one.create("Aino", look);
  one.writeSave(aino.id, `{"a":1}`);
  const two = new M.CharStore();
  const bertta = two.create("Bertta", look);
  one.update(aino.id, { cloud: link(5) });
  ok(names(new M.CharStore()) === "Aino,Bertta" && names(one) === "Aino,Bertta", "a character made in another tab stays when this one saves");
  two.update(bertta.id, { played: 7 });
  ok(new M.CharStore().list[0].cloud?.rev === 5, "a tab that knows an older backup link does not put it back");
  one.update(aino.id, { cloud: undefined });
  two.update(bertta.id, { played: 8 });
  ok(two.list[0].cloud === undefined, "a link that was taken away in one tab goes in the other too");
  one.update(aino.id, { name: "Aino2" });
  ok(one.active === aino && one.list[0] === aino, "the character being played stays the same object");

  disk.set(`levi.race.results.${bertta.id}`, "[]");
  disk.set(`levi.voice.dnd.${bertta.id}`, "1");
  one.remove(bertta.id);
  two.setActive(aino.id);
  ok(names(new M.CharStore()) === "Aino2", "a character deleted in one tab does not come back from the other");
  ok(![...disk.keys()].some((k) => k.includes(bertta.id)), "nothing of a deleted character is left in the browser");

  one.playing = aino.id;
  two.remove(aino.id);
  const eero = two.create("Eero", look);
  one.writeSave(aino.id, `{"a":2}`);
  one.update(aino.id, { played: 9 });
  ok(
    ["Aino2", "Eero"].every((n) => names(new M.CharStore()).includes(n)),
    "a character still being played outlives a delete in another tab",
  );
  two.update(eero.id, { played: 3 });
  ok(new M.CharStore().list.length === 2, "and the other tab leaves it be");

  two.update(aino.id, { cloud: link(6) });
  one.update(aino.id, { played: 10 });
  ok(new M.CharStore().list.find((c) => c.id === aino.id).cloud?.rev === 6, "a save writes only what it changed, not this tab's older link");

  full = true;
  one.update(aino.id, { name: "Aino3" });
  full = false;
  two.update(eero.id, { name: "Eero2" });
  one.setActive(aino.id);
  ok(
    ["Aino3", "Eero2"].every((n) => names(new M.CharStore()).includes(n)),
    "a change that did not fit is written later, beside what the other tab did meanwhile",
  );

  full = true;
  const lost = one.create("Lost", look);
  ok(!one.isStored(lost.id) && one.isStored(aino.id), "a character that did not fit is known to live in this page only");
  one.remove(lost.id);
  full = false;

  // a tab still running the version before this one writes its whole old list
  const old = JSON.parse(disk.get("levisim.chars.v1"));
  delete old.gone;
  const uusi = two.create("Uusi", look);
  disk.set("levisim.chars.v1", JSON.stringify(old));
  two.update(uusi.id, { played: 4 });
  ok(names(new M.CharStore()).includes("Uusi"), "a new character without a save survives an older tab's write");

  for (const n of ["Cilla"]) two.create(n, look);
  ok(one.create("E", look) === null && one.list.length === 4, "slots filled in another tab count");
  one.playing = uusi.id;
  two.remove(uusi.id);
  two.create("Dora", look);
  one.update(uusi.id, { played: 5 });
  ok(new M.CharStore().list.length === 5 && new M.CharStore().full, "five characters are all read back rather than one cut off");
  full = true;
  let room = "";
  try {
    two.replace(eero.id, { name: "X", look, save: "{}", extra: {} });
  } catch (e) {
    room = e.message;
  }
  full = false;
  ok(/no room/.test(room) && two.list.some((c) => c.name === "Eero2"), "a newer trip that does not fit is refused, and the old one stays whole");
  two.remove(two.list.find((c) => c.name === "Dora").id);
  two.remove(two.list.find((c) => c.name === "Cilla").id);
  two.setActive(two.list[1].id);
  const chosen = two.active;
  const count = two.list.length;
  const put = localStorage.setItem;
  localStorage.setItem = (k, v) => {
    if (k.endsWith(".save")) throw new Error("full");
    put(k, v);
  };
  room = "";
  try {
    two.add({ name: "G", look, save: "{}", extra: {} });
  } catch (e) {
    room = e.message;
  }
  localStorage.setItem = put;
  ok(/no room/.test(room) && two.list.length === count && two.active === chosen, "a restore that does not fit changes neither the list nor the choice");
  two.create("Cilla", look);
  two.create("Dora", look);
  let why = "";
  try {
    one.add({ name: "F", look, save: null, extra: {} });
  } catch (e) {
    why = e.message;
  }
  ok(/slots are taken/.test(why), "a restore with no slot free says so");
}

{
  const run = (left) => ({ left });
  ok(!M.needsNewPage(run(null), "{}", "play") && !M.needsNewPage(run(null), null, "fresh"), "the first trip on a page starts at once");
  ok(!M.needsNewPage(run("{a}"), "{a}", "play") && !M.needsNewPage(run("{a}"), "{a}", "hotel"), "the trip just left goes on at once");
  ok(M.needsNewPage(run("{a}"), "{b}", "play"), "another character needs a new page");
  ok(M.needsNewPage(run("{a}"), null, "play"), "a new character needs a new page");
  ok(M.needsNewPage(run("{a}"), "{a}", "fresh"), "a new trip needs a new page");
  ok(M.openNewPage("hotel", "aino"), "leaves for a new page");
  const s = M.takeStart();
  ok(s?.how === "hotel" && s.id === "aino" && M.takeStart() === null, "the new page starts the trip once, as the character that was chosen");
  full = true;
  ok(!M.openNewPage("play", "aino"), "stays when the choice cannot be carried over");
  full = false;
  tab.set("levisim.start", "junk");
  ok(M.takeStart() === null, "junk starts nothing");
}

{
  const c = M.cleanHunt({ card: true, permitDay: 3, meat: 4.5, pelts: "<b>", kills: { fox: 2, hare: "x" } });
  ok(c.card && c.permitDay === 3 && c.mooseDay === -1 && c.meat === 4.5 && c.pelts === 0, "a hunter's things are read back, junk is dropped");
  ok(JSON.stringify(c.kills) === `{"fox":2}`, "kills keep only counts");
  ok(M.cleanBait(9, 3) === 3 && M.cleanBait("x", 3) === 0 && M.cleanBait(-2, 3) === 0, "bait stays within what a pack holds");
  const a = {};
  const b = {};
  M.huntOf(a).card = true;
  ok(!M.huntOf(b).card, "one character's card is not the other's");

  disk.set("levisim.hunt", JSON.stringify({ card: true, meat: 2 }));
  let got = null;
  const take = () =>
    M.takeBrowserWide(
      "levisim.hunt",
      (raw) => (got = M.cleanHunt(raw)),
      () => false,
    );
  take();
  ok(got?.card && disk.has("levisim.hunt"), "the browser's card is kept until the character's save has it");
  got = null;
  M.takeBrowserWide(
    "levisim.hunt",
    (raw) => (got = M.cleanHunt(raw)),
    () => true,
  );
  ok(got?.meat === 2 && !disk.has("levisim.hunt"), "the first character takes it");
  got = null;
  take();
  ok(got === null, "the next one does not");
}

{
  disk.clear();
  disk.set("levisim.save.v1", `{"money":42}`);
  disk.set("levisim.net.v1", JSON.stringify({ nick: "Aino" }));
  const store = new M.CharStore();
  ok(
    store.migrated && names(store) === "Aino" && store.readSave(store.active.id) === `{"money":42}`,
    "the save from before there were characters becomes the first one",
  );
}

{
  disk.clear();
  const store = new M.CharStore();
  const aino = store.create("Aino", look);
  store.writeSave(aino.id, `{"money":7}`);
  const code = await store.exportCode(aino.id);
  const back = (await store.importCode(code)).c;
  ok(back.name === "Aino" && store.readSave(back.id) === `{"money":7}`, "a character code brings the character and the save back");
  const i = code.length >> 1;
  const damaged = code.slice(0, i) + (code[i] === "A" ? "B" : "A") + code.slice(i + 1);
  const why = await store.importCode(damaged).then(
    () => "",
    (e) => e.message,
  );
  ok(/damaged/.test(why) && store.list.length === 2, `a code with one letter changed is refused as damaged (${why})`);
  store.remove(back.id);
  ok(store.readSave(back.id) === null && store.readSave(aino.id) === `{"money":7}`, "a deleted character leaves no save behind, and the others keep theirs");
}

{
  const sent = [];
  const s = { stats: { money: 100, fun: 0 }, player: {} };
  let playing = true;
  const g = new M.GiveNet({ send: (op, _q, d) => (sent.push([op, ...d]), true), selfId: () => 1, getState: () => s, toast: () => {}, playing: () => playing });
  ok(g.offer(2, "Bertta", { kind: "eur", n: 10 }), "holds out 10 euros");
  playing = false;
  g.receive(2, "Bertta", "join", M.GIVE_QID, [1, g.log.length ? sent[0][2] : 0]);
  ok(s.stats.money === 100 && sent.at(-1)[0] === "leave" && !sent.some((m) => m[0] === "done"), "nothing is handed over from the title");
}

{
  disk.clear();
  const store = new M.CharStore();
  const c = store.create("Aino", look);
  store.writeSave(c.id, `{"money":1}`);
  const puts = [];
  let answer;
  let told = 0;
  globalThis.fetch = (_url, init) =>
    new Promise((r) => {
      puts.push(init);
      answer = () => r(new Response(JSON.stringify({ rev: puts.length, at: puts.length })));
    });
  const until = async (f) => {
    for (let i = 0; i < 200 && !f(); i++) await new Promise((r) => setTimeout(r, 5));
    return f();
  };
  const cloud = new M.CloudSync({ store, extra: () => ({}), adopt: () => {}, noted: () => told++ });
  cloud.saved(c, false);
  await until(() => puts.length === 1);
  store.writeSave(c.id, `{"money":2}`);
  cloud.leave(c);
  let settled = false;
  void cloud.settled(5000).then(() => (settled = true));
  answer();
  ok(await until(() => puts.length === 2), "leaving during a backup sends the newer trip after it");
  await new Promise((r) => setTimeout(r, 120));
  ok(!settled, "the page waits for both");
  answer();
  await until(() => c.cloud?.rev === 2);
  ok(await until(() => settled), "and may close then");
  ok(c.cloud?.rev === 2 && puts[1].keepalive === true && JSON.parse(puts[1].body).base === 1, "on top of the first, and it outlives the page");
  cloud.saved(c, false);
  cloud.leave(c);
  await new Promise((r) => setTimeout(r, 50));
  ok(puts.length === 2, "nothing is sent when nothing changed");

  const oldKey = c.cloud.key;
  const keyOf = (init) => init.headers["x-save-key"];
  const theirs = () => new Response(JSON.stringify({ rev: 9, at: 9, sum: "other", stale: true }));
  const full = () => new Response(`{"error":"Backups are full right now."}`, { status: 507, headers: { "content-type": "application/json" } });
  const kept = () => new Response(JSON.stringify({ rev: 1, at: 1 }));
  globalThis.fetch = async (_url, init) => (keyOf(init) === oldKey ? theirs() : full());
  store.writeSave(c.id, `{"money":3}`);
  cloud.leave(c);
  await cloud.settled(3000);
  const newKey = c.cloud.key;
  ok(newKey !== oldKey && c.cloud.rev === 0, "progress another device never saw moves to a new code");
  ok(cloud.otherTrips(c).join() === oldKey, "and the old code is remembered");
  ok(told === 0 && cloud.untold().length === 0, "the new code is not told while nothing could be stored under it");

  const later = new M.CharStore();
  const again = later.list[0];
  const next = new M.CloudSync({ store: later, extra: () => ({}), adopt: () => {}, noted: () => told++ });
  globalThis.fetch = async () => kept();
  next.leave(again);
  await next.settled(3000);
  ok(again.cloud.key === newKey && again.cloud.rev === 1, "after a reload the first backup lands under the new code");
  ok(told === 1 && next.untold()[0] === again, "and now the title hears that another device played on");
  later.writeSave(again.id, `{"money":4}`);
  next.leave(again);
  await next.settled(3000);
  const third = new M.CharStore();
  const last = new M.CloudSync({ store: third, extra: () => ({}), adopt: () => {} });
  ok(again.cloud.rev === 1 && last.untold().length === 1, "a page closed before the title was seen does not lose it, nor do later backups");
  last.told(["someone else"]);
  ok(last.untold().length === 1, "only a note that was on screen counts as told");
  let reply;
  globalThis.fetch = () => new Promise((r) => (reply = () => r(new Response(JSON.stringify({ rev: 2, at: 2 })))));
  third.writeSave(third.list[0].id, `{"money":5}`);
  last.leave(third.list[0]);
  await until(() => reply);
  last.told([third.list[0].id]);
  reply();
  await last.settled(3000);
  ok(
    last.untold().length === 0 && new M.CharStore().list[0].cloud?.untold === undefined,
    "once told it is not told again, not even by a backup that was on its way",
  );
  ok(last.otherTrips(third.list[0]).join() === oldKey, "the old code stays in the save code window after the note, through reloads and backups");
  const p = Object.create(M.Profiles.prototype);
  Object.assign(p, { store: third, cloud: last });
  const shown = `LEVI-${oldKey.match(/.{5}/g).join("-")}`;
  ok(
    p.splitNote(third.list[0]).includes(shown) && p.splitNote(third.list[0]).includes(`data-bring="${oldKey}"`),
    "the note shows the old code and offers its trip",
  );
  const data = await M.packBody(JSON.stringify({ v: 1, name: "Aino", look, save: { money: 99 }, extra: {} }));
  globalThis.fetch = async () => new Response(JSON.stringify({ rev: 9, at: 9, sum: "other", data }));
  const fetched = globalThis.fetch;
  const b = { dataset: { bring: oldKey }, focus: () => (b.focused = true) };
  Object.assign(p, { box: { inert: false }, starting: false });
  globalThis.fetch = async () => new Response(JSON.stringify({ rev: 0, at: 0 }));
  const first = p.bringTrip(b);
  ok(p.box.inert && p.starting, "while the other trip is fetched the title waits");
  await first;
  ok(b.focused && !p.box.inert && !p.starting && /any more/.test(b.textContent) && third.list.length === 1, "and a trip that is gone is told on the button");
  globalThis.fetch = fetched;
  const there = await last.restore(shown);
  ok(third.list.length === 2 && there.cloud.key === oldKey && third.readSave(there.id) === `{"money":99}`, "that brings the other trip in beside this one");
  ok(!last.otherTrips(third.list[0]).length && !p.splitNote(third.list[0]).includes("LEVI-"), "and then there is nothing left to bring");
}

{
  disk.clear();
  const store = new M.CharStore();
  const c = store.create("Aino", look);
  store.writeSave(c.id, `{"money":1}`);
  const theirs = { v: 1, name: "Aino", look, save: `{"money":9}`, extra: {} };
  const code = link(5).key;
  store.update(c.id, { cloud: link(5) });
  const data = await M.packBody(JSON.stringify(theirs));
  const puts = [];
  globalThis.fetch = async (_url, init) => {
    if (init.method === "GET") return new Response(JSON.stringify({ rev: 7, at: 7, sum: "other", data }));
    puts.push(init.headers["x-save-key"]);
    return new Response(JSON.stringify({ rev: 1, at: 1 }));
  };
  const cloud = new M.CloudSync({ store, extra: () => ({}), adopt: () => {} });
  const got = await cloud.restore(code);
  await cloud.settled(3000);
  const mine = store.list.find((x) => x.id === c.id).cloud;
  ok(got.id !== c.id && got.cloud.key === code, "a code entered where the trip went its own way gives a second character");
  ok(mine.key !== code && mine.rev === 1 && puts.join() === mine.key, "the one that was here is backed up under its new code at once");
  ok(
    cloud
      .untold()
      .map((x) => x.id)
      .join() === c.id,
    "and its player is told",
  );
}

{
  disk.clear();
  const store = new M.CharStore();
  const c = store.create("Aino", look);
  store.writeSave(c.id, `{"money":1}`);
  store.update(c.id, { cloud: link(5) });
  globalThis.fetch = async (_url, init) =>
    init.headers["x-save-key"] === link(5).key ? new Response(JSON.stringify({ rev: 9, at: 9, sum: "other", stale: true })) : new Response("", { status: 507 });
  const seen = [];
  const p = Object.create(M.Profiles.prototype);
  const cloud = new M.CloudSync({ store, extra: () => ({}), adopt: () => {} });
  const codes = { open: true, show: (_n, _l, at) => seen.push(at.key), status: (at) => seen.push(at) };
  Object.assign(p, { store, cloud, codes, extra: () => ({}) });
  await p.exportCode();
  ok(seen.join() === [link(5).key, c.cloud.key, -1].join(), "a code that changes while it is on screen says so, and that nothing is stored yet");
}

{
  disk.clear();
  const store = new M.CharStore();
  const c = store.create("Aino", look);
  store.writeSave(c.id, `{"money":1}`);
  const cloud = new M.CloudSync({ store, extra: () => ({}), adopt: () => {} });
  const code = "LEVI-ABCDE-FGHJK-MNPQR-STVWX";
  const why = () =>
    cloud.restore(code).then(
      () => "",
      (e) => e.message,
    );
  const answer = (status, type, body) => (globalThis.fetch = async () => new Response(body, { status, headers: { "content-type": type } }));
  answer(429, "text/html", "<html>temporarily rate limited</html>");
  ok(/Couldn't reach/.test(await why()), "a refusal from in front of the server is not blamed on the player's tries");
  answer(429, "application/json", `{"error":"Slow down"}`);
  ok(/Too many tries/.test(await why()), "the server's own limit is");

  const realNow = Date.now;
  let tries = 0;
  globalThis.fetch = async () => (tries++, new Response("", { status: 500 }));
  const start = realNow();
  for (let s = 0; s < 3600; s += 5) {
    Date.now = () => start + s * 1000;
    cloud.saved(c, false);
    await cloud.settled(1000);
  }
  Date.now = realNow;
  ok(tries >= 6 && tries <= 10, `an hour of refusals is under a dozen backup attempts (${tries})`);
}

{
  disk.clear();
  const store = new M.CharStore();
  const aino = store.create("Aino", look);
  const bertta = store.create("Bertta", look);
  store.setActive(aino.id);
  let finish;
  const started = [];
  const p = Object.create(M.Profiles.prototype);
  Object.assign(p, {
    store,
    o: { start: (fresh) => started.push([store.active.name, fresh]) },
    cloud: { told() {}, beforePlay: () => new Promise((r) => (finish = r)) },
    box: { querySelector: () => null },
    preview: { stop() {}, dispose() {} },
    render() {},
  });
  let shown;
  p.cloud.told = (ids) => (shown = ids);
  p.toldCodes = ["a"];
  p.playBehindCover("fresh");
  await new Promise((r) => setTimeout(r, 5));
  ok(shown?.length === 0, "a title behind the loading picture marks nothing as told");
  p.select(bertta.id);
  ok(store.active === aino, "nobody else can be chosen while a trip is about to start");
  store.setActive(bertta.id);
  finish();
  await new Promise((r) => setTimeout(r, 5));
  ok(started.length === 0, "a new trip never starts over another character than the chosen one");
  store.setActive(aino.id);
  p.playActive("fresh");
  await new Promise((r) => setTimeout(r, 5));
  finish();
  await new Promise((r) => setTimeout(r, 5));
  ok(started.join() === "Aino,true", "and starts as the chosen one");
  new M.CharStore().remove(aino.id);
  p.playActive("play");
  await new Promise((r) => setTimeout(r, 5));
  ok(started.length === 1 && !store.list.includes(aino), "a character deleted in another tab is not brought back by playing");
}

{
  disk.clear();
  const s = new M.CharStore();
  const c = s.create("Aino", look);
  s.writeSave(c.id, `{"a":1}`);
  full = true;
  ok(!s.writeSave(c.id, `{"a":2}`) && !s.isKept(c.id), "a save the storage refuses is reported");
  ok(s.readSave(c.id) === `{"a":1}`, "the older save is still there");
  full = false;
  ok(s.writeSave(c.id, `{"a":3}`) && s.isKept(c.id) && new M.CharStore().readSave(c.id) === `{"a":3}`, "with room again the next save is written");
}

{
  disk.clear();
  const store = new M.CharStore();
  const aino = store.create("Aino", look);
  let told = 0;
  const p = Object.create(M.Profiles.prototype);
  Object.assign(p, { store, playing: aino, o: { unsaved: () => told++ }, cloud: null, warned: false });
  const trip = M.newState(0, 0, 1);
  p.save(trip);
  const card = JSON.stringify(aino.sum);
  trip.stats.money += 900;
  full = true;
  ok(!p.save(trip) && !p.save(trip) && told === 1, "a trip that cannot be saved is told once");
  ok(JSON.stringify(aino.sum) === card, "the title card keeps the trip that is on disk");
  full = false;
  ok(p.save(trip) && JSON.stringify(aino.sum) !== card, "and follows when a save fits again");
  full = true;
  p.save(trip);
  ok(told === 2, "a later refusal is told again");
  full = false;
}

{
  disk.clear();
  const store = new M.CharStore();
  const aino = store.create("Aino", look);
  store.writeSave(aino.id, "{aino}");
  store.writeSave(store.create("Bertta", look).id, "{bertta}");
  ok(M.playedSave({ playing: aino, store }) === "{aino}", "a character imported during a trip is not taken for the one that was left");
  ok(M.playedSave({ playing: null, store }) === "", "nobody played, nothing left");
}

const olderHere = async () => {
  disk.clear();
  const store = new M.CharStore();
  const c = store.create("Aino", look);
  store.writeSave(c.id, `{"money":1}`);
  const cloud = new M.CloudSync({ store, extra: () => ({}), adopt: () => {} });
  const { sum, full } = await cloud.payload(c.id);
  store.update(c.id, { cloud: { ...link(1), sum, full } });
  const data = await M.packBody(JSON.stringify({ v: 1, name: "Aino", look, save: { money: 99 }, extra: {} }));
  const puts = [];
  globalThis.fetch = async (_url, init) => {
    if (init.method === "GET") return new Response(JSON.stringify({ rev: 2, at: 2, sum: "other", data }));
    puts.push(init.headers["x-save-key"]);
    return new Response(JSON.stringify({ rev: puts.length, at: 1 }));
  };
  const saves = () =>
    new M.CharStore().list
      .map((x) => JSON.parse(store.readSave(x.id)).money)
      .sort()
      .join();
  return { store, c, cloud, puts, saves };
};
const CODE = "LEVI-ABCDE-FGHJK-MNPQR-STVWX";
const turn = () => new Promise((r) => setTimeout(r, 5));

for (const where of ["nowhere", "here", "in another tab"]) {
  const { store, c, cloud, puts, saves } = await olderHere();
  const other = new M.CharStore();
  if (where === "here") store.playing = c.id;
  if (where === "in another tab") other.playing = c.id;
  await turn();
  const got = await cloud.restore(CODE);
  await cloud.settled(3000);
  if (where === "nowhere") {
    ok(got.id === c.id && saves() === "99", "a newer trip takes the place of the older one that nobody plays");
    continue;
  }
  ok(
    got.id !== c.id && saves() === "1,99" && c.cloud.key !== got.cloud.key,
    `a newer trip is kept beside the one being played ${where}, which would save itself over it`,
  );
  if (where === "in another tab") {
    const theirs = other.list.find((x) => x.id === c.id);
    other.writeSave(c.id, `{"money":2}`);
    other.update(c.id, { played: 1 });
    const there = new M.CloudSync({ store: other, extra: () => ({}), adopt: () => {} });
    there.leave(theirs);
    await there.settled(3000);
    ok(saves() === "2,99" && puts.length === 2 && !puts.includes(got.cloud.key), "and that tab's next save and backup leave the newer trip alone");
  }
  store.playing = other.playing = null;
  await turn();
}

for (const played of [true, false]) {
  const { store, c, cloud, saves } = await olderHere();
  const other = new M.CharStore();
  other.playing = c.id;
  await turn();
  if (!played) other.playing = null;
  await turn();
  await cloud.beforePlay(store.list[0]);
  if (played) {
    cloud.leave(c);
    await cloud.settled(3000);
    ok(cloud.untold().includes(c), "and the title tells of the split");
  }
  if (played) ok(saves() === "1" && c.cloud.key !== link(1).key, "pressing play in a second tab leaves a newer trip under its own code");
  else ok(saves() === "99" && c.cloud.key === link(1).key, "and brings it once the other tab is back at its title");
  other.playing = null;
  await turn();
}

for (const during of [false, true]) {
  const { store, c, cloud, saves } = await olderHere();
  const other = new M.CharStore();
  const { payload } = Object.getPrototypeOf(cloud);
  const backUp = async () => {
    other.writeSave(c.id, `{"money":50}`);
    const { sum, full } = await payload.call({ host: { store: other, extra: () => ({}) } }, c.id);
    other.update(c.id, { cloud: { ...link(during ? 3 : 2), sum, full } });
  };
  if (!during) await backUp();
  const get = globalThis.fetch;
  globalThis.fetch = async (...a) => {
    if (during) await backUp();
    return get(...a);
  };
  const got = await cloud.restore(CODE);
  ok(
    got.id === c.id && saves() === "50" && store.list.length === 1 && got.cloud.rev === (during ? 3 : 2),
    `a backup another tab made ${during ? "while the reply was on its way" : "earlier"} is not taken for another device's`,
  );
}

for (const how of ["beforePlay", "restore"]) {
  const { store, c, cloud, saves } = await olderHere();
  const other = new M.CharStore();
  store.isPlayed = async () => {
    other.writeSave(c.id, `{"money":50}`);
    other.update(c.id, { cloud: { ...link(1), key: "WXYZABCDEFGHJKMNPQRS" } });
    return false;
  };
  const why = await (how === "restore" ? cloud.restore(CODE) : cloud.beforePlay(c)).catch((e) => e.message);
  ok(saves() === "50" && c.cloud.key.startsWith("WXYZ"), `a trip another tab saves and splits at the last moment is not written over (${how})`);
  if (how === "restore") ok(/another tab/.test(why), "and the player is asked to try again");
}

{
  const { store, c, cloud, saves } = await olderHere();
  for (const n of ["B", "C", "D"]) store.writeSave(store.create(n, look).id, `{"money":0}`);
  const other = new M.CharStore();
  other.playing = c.id;
  await turn();
  const why = await cloud.restore(CODE).catch((e) => e.message);
  ok(/another tab/.test(why) && saves() === "0,0,0,1", "with every slot taken the player hears that the other tab is why another slot is needed");
  other.playing = null;
  await turn();
}

{
  const { c, cloud, saves } = await olderHere();
  const locks = navigator.locks;
  Object.defineProperty(navigator, "locks", { value: undefined, configurable: true });
  const other = new M.CharStore();
  other.playing = c.id;
  const got = await cloud.restore(CODE);
  other.playing = null;
  Object.defineProperty(navigator, "locks", { value: locks, configurable: true });
  ok(got.id === c.id && saves() === "99", "a browser that cannot tell its tabs apart still plays and restores");
}

const twoTabs = async () => {
  disk.clear();
  const tabs = [new M.CharStore()];
  const c = tabs[0].create("Aino", look);
  tabs[0].writeSave(c.id, `{"money":1}`);
  tabs.push(new M.CharStore());
  const taken = [];
  tabs.forEach((t, i) => (t.onTaken = () => (taken.push(i), (t.playing = null))));
  return { a: tabs[0], b: tabs[1], id: c.id, taken };
};
const money = (id) => JSON.parse(disk.get(`levisim.char.${id}.save`)).money;

{
  const { a, b, id, taken } = await twoTabs();
  a.onAsked = () => a.writeSave(id, `{"money":60}`);
  a.playing = id;
  await turn();
  ok(!b.playedElsewhere(id), "a trip nobody saved since the page opened needs no new page");
  const from = Date.now();
  await b.askOtherTabs(id);
  ok(
    money(id) === 60 && taken.join() === "0" && Date.now() - from < 1000,
    "the tab that plays saves once more, lets go, and the asking tab need not wait long",
  );
  ok(b.playedElsewhere(id), "and the asking page knows that what it remembers is old");
  b.playing = id;
  b.writeSave(id, `{"money":500}`);
  ok(!a.writeSave(id, `{"money":61}`) && !a.isKept(id) && a.taken && money(id) === 500, "the first tab never saves over the second one");
  ok(!b.taken && b.writeSave(id, `{"money":501}`), "the second one saves on");
  b.playing = null;
}

for (const closed of [false, true]) {
  const { a, b, id, taken } = await twoTabs();
  const Line = globalThis.BroadcastChannel;
  globalThis.BroadcastChannel = undefined;
  a.playing = id;
  globalThis.BroadcastChannel = Line;
  await turn();
  const from = Date.now();
  await b.askOtherTabs(id);
  const waited = Date.now() - from;
  ok(waited > 1500 && waited < 3500, "a tab that does not answer keeps the player waiting two seconds at most");
  b.playing = id;
  b.writeSave(id, `{"money":500}`);
  if (closed) b.playing = null;
  ok(
    !a.writeSave(id, `{"money":2}`) && money(id) === 500,
    `a tab that wakes ${closed ? "after the other one closed" : "beside the other one"} leaves the newer trip alone`,
  );
  await turn();
  ok(taken.join() === "0", "and stops playing, once");
  b.playing = null;
}

{
  const { a, b, id, taken } = await twoTabs();
  const bertta = b.create("Bertta", look);
  a.playing = id;
  b.playing = bertta.id;
  await turn();
  ok(a.writeSave(id, `{"money":3}`) && b.writeSave(bertta.id, `{"money":4}`) && !taken.length, "two characters in two tabs do not disturb each other");
  a.playing = b.playing = null;
  await turn();
  const from = Date.now();
  await b.askOtherTabs(id);
  ok(Date.now() - from < 1000, "with nobody else playing nobody waits");
}

{
  const { a, b, id } = await twoTabs();
  a.playing = id;
  await turn();
  full = true;
  b.playing = id;
  ok(!b.taken, "full storage does not shut the newer tab out");
  full = false;
  ok(b.writeSave(id, `{"money":7}`) && money(id) === 7, "and it saves as soon as there is room");
  a.playing = b.playing = null;
  await turn();
  a.playing = id;
  disk.clear();
  ok(a.writeSave(id, `{"money":8}`) && !a.taken, "storage emptied by hand does not end the trip");
  a.playing = null;
}

{
  const page = (store, o) => {
    const p = Object.create(M.Profiles.prototype);
    Object.assign(p, { store, o, cloud: null, toldCodes: [], cameBack: false });
    p.shareWithTabs();
    return p;
  };
  const { a, b, id } = await twoTabs();
  const seen = [];
  const first = page(a, { lastSave: () => a.writeSave(id, `{"money":60}`), taken: (_id, name, saved) => seen.push(name, saved) });
  a.playing = id;
  await turn();
  const opened = [];
  const second = page(b, { openNewPage: (how, who) => opened.push(how, who) > 0 });
  const stale = new M.KeptChars("notes", { chars: { [id]: "old" } });
  stale.touch(id);
  ok(!b.outdated, "a title page nobody played past keeps its notes");
  ok((await second.beforeStart("play")) && opened.join() === `play,${id}`, "Continue asks the other tab first, then loads the page again");
  await turn();
  ok(seen.join() === "Aino,true" && first.store.taken, "and the other tab says who is played elsewhere");
  stale.flush();
  ok(b.outdated && !disk.has("notes"), "the page that leaves for the new one does not write its old notes over the newer ones");
  second.cameBack = true;
  opened.length = 0;
  ok(!(await second.beforeStart("play")) && !opened.length, "one new page is enough");
  M.pageMemory.old = () => false;
  M.pageMemory.writers.clear();
}

{
  const { a, b, id } = await twoTabs();
  const seen = [];
  a.onAsked = () => false;
  a.onTaken = (_id, saved) => (seen.push(saved), (a.playing = null));
  a.playing = id;
  await turn();
  await b.askOtherTabs(id);
  ok(seen.join() === "false", "a last save that did not fit is told");
}

{
  const { a, b, id } = await twoTabs();
  const seen = [];
  a.onTaken = (_id, saved) => seen.push(saved);
  a.playing = id;
  a.onAsked = () => {
    throw new Error("broken");
  };
  try {
    a.handOver();
  } catch {}
  await turn();
  ok(a.taken && seen.join() === "false", "a last save that breaks still lets the other tab have the character");
  a.playing = null;

  const [ach, pb] = [new M.AchStore(), new M.ScoreStore()];
  const theirs = new M.AchStore();
  theirs.put(id, { v: 1, mine: "theirs" });
  M.pageMemory.old = () => b.outdated;
  new M.CharStore().writeSave(id, `{"money":9}`);
  ok(b.outdated, "a title page another tab played past is old");
  ach.put("bertta", { v: 1, mine: "imported" });
  pb.adoptPb("bertta", { run: { v: 5, d: "", t: 1 } });
  const kept = JSON.parse(disk.get("levisim.achv.v1")).chars;
  ok(kept.bertta?.mine === "imported" && kept[id]?.mine === "theirs", "achievements imported there are kept, beside what the other tab wrote");
  ok(JSON.parse(disk.get("levisim.scores.v1")).chars.bertta.pb.run.v === 5, "and so are the bests");

  const played = Object.create(M.Achievements.prototype);
  const store = new M.AchStore();
  store.put(id, M.freshChar());
  Object.assign(played, { store, engines: new Map(), env: { t: { lifts: 1, venues: 1 } }, o: { char: () => ({ id }) }, playingId: "" });
  played.engine();
  played.adopt("cecilia", {});
  M.pageMemory.old = () => false;
  played.engine().c.pts = 99;
  store.touch(id);
  store.flush();
  ok(JSON.parse(disk.get("levisim.achv.v1")).chars[id].pts === 99, "what the character here earns after such an import is kept too");
  M.pageMemory.old = () => false;
  M.pageMemory.writers.clear();
}

{
  const { a, id } = await twoTabs();
  const p = Object.create(M.Profiles.prototype);
  Object.assign(p, { store: a, o: {}, playing: a.list[0], preview: { restore() {} }, render() {} });
  p.shareWithTabs();
  a.playing = id;
  const other = a.create("Bertta", look);
  new M.CharStore().writeSave(other.id, `{"money":5}`);
  const notes = new M.KeptChars("notes", { chars: { [id]: "mine" } });
  notes.touch(id);
  p.toTitle();
  ok(disk.has("notes"), "what the page remembers of a trip is written when the trip ends, also with another character played elsewhere");
  M.pageMemory.old = () => false;
  M.pageMemory.writers.clear();
}

{
  const { a, b, id, taken } = await twoTabs();
  a.playing = id;
  b.playing = id;
  await new Promise((r) => setTimeout(r, 700));
  ok(taken.join() === "0", "a tab that saves nothing hears of the newer one too");
  b.playing = null;
}

{
  const { store, c, cloud } = await olderHere();
  store.writeSave(c.id, `{"money":2}`);
  const newer = { ...link(4), sum: "theirs" };
  globalThis.fetch = async () => {
    new M.CharStore().update(c.id, { cloud: newer });
    return new Response(JSON.stringify({ rev: 2, at: 2 }));
  };
  await cloud.push(c);
  ok(new M.CharStore().list[0].cloud.rev === 4 && c.cloud.key === newer.key, "a late reply does not put an older backup link over another tab's");
}

{
  const p = Object.create(M.Profiles.prototype);
  Object.assign(p, { store: new M.CharStore(), preview: { restore() {} }, render() {}, flyIn: true });
  p.toTitle();
  ok(p.flyIn === false, "a start that ends back at the title does not leave its flight to the next character");
}

for (const last of ["aino", "bertta"]) {
  disk.clear();
  const tabs = ["aino", "bertta"].map((id) => ({ id, ach: new M.AchStore(), pb: new M.ScoreStore() }));
  ok(tabs[0].pb.key === new M.ScoreStore().key, "the scoreboard key is the same in every tab");
  for (const { id, ach, pb } of [...tabs, ...tabs]) {
    ach.of(id).pts += 10;
    ach.touch(id);
    ach.flush();
    pb.of(id).pb["town.conga"] = { v: 7, d: id, t: 1 };
    pb.touch(id);
    pb.flush();
  }
  for (const t of last === "bertta" ? tabs : tabs.reverse()) {
    t.ach.touch(t.id);
    t.ach.flush();
    t.pb.touch(t.id);
    t.pb.flush();
  }
  const [ach, pb] = [new M.AchStore(), new M.ScoreStore()];
  ok(
    ["aino", "bertta"].every((id) => ach.of(id).pts === 20 && pb.of(id).pb["town.conga"]?.d === id),
    `two characters in two tabs both keep their achievements and bests when ${last}'s tab closes last`,
  );
  ok(tabs[0].ach.peek(tabs[1].id).pts === 20 && tabs[0].pb.peekPb(tabs[1].id), "and a backup made in the other tab has them too");
}

{
  disk.clear();
  disk.set("levisim.scores.v1", JSON.stringify({ v: 1, key: "k".repeat(32), chars: { aino: { pb: { run: { v: 3, d: "", t: 1 } } } } }));
  const old = new M.ScoreStore();
  disk.set("levisim.scores.v1", JSON.stringify({ v: 1, key: "n".repeat(32), chars: {} }));
  old.of("aino");
  old.touch("aino");
  old.flush();
  const kept = JSON.parse(disk.get("levisim.scores.v1"));
  ok(
    kept.key === "n".repeat(32) && old.key === kept.key && kept.chars.aino.pb.run.v === 3,
    "tabs that made different scoreboard keys settle on the stored one",
  );
}

{
  disk.clear();
  const [mine, theirs] = [new M.AchStore(), new M.AchStore()];
  mine.of("aino").pts = 1;
  mine.touch("aino");
  theirs.of("aino").pts = 2;
  theirs.touch("aino");
  theirs.flush();
  ok(mine.peek("aino").pts === 1, "a backup takes what this page has not been able to write yet");
  M.pageMemory.old = () => true;
  mine.put("bertta", M.freshChar());
  M.pageMemory.old = () => false;
  ok(new M.AchStore().of("aino").pts === 2, "an import on an old page leaves that page's own changes out");
}

{
  disk.clear();
  const trip = M.newState(0, 0, 1);
  const char = () => ({ id: "aino", name: "Aino" });
  const net = { listenQuest() {}, client: { isOnline: false }, remotes: { map: new Map(), serverDate: () => Date.now(), serverNow: () => Date.now() } };
  const ach = Object.create(M.Achievements.prototype);
  const store = new M.AchStore();
  store.of("aino").init = true;
  const env = { t: { lifts: 1, venues: 1 }, pistes: new Map(), venues: new Set(), summit: null, coop: new Set(), aurora: 0, remotes: 0 };
  Object.assign(ach, { store, engines: new Map(), env, live: true, t: 0, saveT: 0, pending: [], log: [], toastAt: 0, app: { refresh() {} } });
  Object.assign(ach, { o: { char, net, getState: () => trip, hud: { toast() {} } } });
  ach.update(0.3, trip, true);
  ach.engine().add("crashes", 1);
  ach.update(0.3, trip, true);
  store.flush();
  ok(new M.AchStore().of("aino").m.crashes === 1, "progress towards an achievement is written for the character played");
  const scores = Object.create(M.Scores.prototype);
  Object.assign(scores, { store: new M.ScoreStore(), o: { char, net }, notes: new Map(), log: [], uploads: false });
  scores.onReport({ board: "town.conga", value: 7 });
  scores.store.flush();
  ok(new M.ScoreStore().peekPb("aino")["town.conga"].v === 7, "and so is a personal best");
}

{
  disk.clear();
  const a = new M.CharStore();
  const b = new M.CharStore();
  a.create("Aino", look);
  const id = b.create("Bertta", look).id;
  ok(a.ids().includes(id), "a character another tab has just made is not taken for a deleted one");
}

{
  const engine = new M.AchEngine(M.freshChar(), { lifts: 1, venues: 1 });
  const trip = M.newState(0, 0, 1);
  const owe = () => [{ id: "quests", tier: 0, money: 50, pass: true, look: "gold_suit" }];
  engine.c.owed = owe();
  let room = false;
  let flushed = 0;
  const a = Object.create(M.Achievements.prototype);
  Object.assign(a, {
    engine: () => engine,
    store: { stored: true, touch() {}, flush: () => flushed++ },
    o: { char: () => ({ id: "aino" }), getState: () => trip, save: () => room },
  });
  const money = trip.stats.money;
  const line = a.claim([...engine.c.owed]);
  ok(/waits here/.test(line) && !flushed, "a claim that cannot be saved says that the reward waits");
  ok(
    JSON.stringify(engine.c.owed) === JSON.stringify(owe()) &&
      trip.stats.money === money &&
      !trip.stats.hasLiftPass &&
      !trip.prog.unlocked.includes("gold_suit") &&
      !engine.c.looks.length,
    "and gives and uses up nothing",
  );
  room = true;
  a.claim([...engine.c.owed]);
  ok(!engine.c.owed.length && trip.stats.money === money + 50 && trip.stats.hasLiftPass && flushed === 1, "with room it is claimed once");
}

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
