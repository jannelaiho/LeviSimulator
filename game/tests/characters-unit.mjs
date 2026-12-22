import { build } from "esbuild";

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
  export { CloudSync } from "./src/cloudsave/sync";
  export { randomCharLook } from "./src/profiles/look";
  export { needsNewPage, takeStart } from "./src/boot/newPage";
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
  disk.set(`levi.voice.mutes.${bertta.id}`, "[]");
  one.remove(bertta.id);
  two.setActive(aino.id);
  ok(names(new M.CharStore()) === "Aino2", "a character deleted in one tab does not come back from the other");
  ok(![...disk.keys()].some((k) => k.includes(bertta.id)), "nothing of a deleted character is left in the browser");

  two.remove(aino.id);
  one.writeSave(aino.id, `{"a":2}`);
  one.update(aino.id, { played: 9 });
  ok(names(new M.CharStore()) === "Aino2", "a character still being played outlives a delete in another tab");

  full = true;
  one.update(aino.id, { name: "Aino3" });
  full = false;
  one.setActive(aino.id);
  ok(new M.CharStore().list[0].name === "Aino3", "a change that did not fit is written later, not lost to the older copy");

  for (const n of ["B", "C", "D"]) two.create(n, look);
  ok(one.create("E", look) === null && one.list.length === 4, "slots filled in another tab count");
}

{
  const run = (left) => ({ left });
  ok(!M.needsNewPage(run(null), "{}", "play") && !M.needsNewPage(run(null), null, "fresh"), "the first trip on a page starts at once");
  ok(!M.needsNewPage(run("{a}"), "{a}", "play") && !M.needsNewPage(run("{a}"), "{a}", "hotel"), "the trip just left goes on at once");
  ok(M.needsNewPage(run("{a}"), "{b}", "play"), "another character needs a new page");
  ok(M.needsNewPage(run("{a}"), null, "play"), "a new character needs a new page");
  ok(M.needsNewPage(run("{a}"), "{a}", "fresh"), "a new trip needs a new page");
  tab.set("levisim.start", "hotel");
  ok(M.takeStart() === "hotel" && M.takeStart() === null, "the new page starts the trip once");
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
  answer();
  ok(await until(() => puts.length === 2), "leaving during a backup sends the newer trip after it");
  answer();
  await until(() => c.cloud?.rev === 2);
  ok(c.cloud?.rev === 2 && puts[1].keepalive === true && JSON.parse(puts[1].body).base === 1, "on top of the first, and it outlives the page");
  cloud.saved(c, false);
  cloud.leave(c);
  await new Promise((r) => setTimeout(r, 50));
  ok(puts.length === 2, "nothing is sent when nothing changed");

  globalThis.fetch = async () => new Response(JSON.stringify({ rev: 9, at: 9, sum: "other", stale: true }));
  store.writeSave(c.id, `{"money":3}`);
  cloud.leave(c);
  await until(() => told > 0);
  ok(told > 0 && /another device/.test(cloud.note), "the title hears at once that another device played on");
}

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
