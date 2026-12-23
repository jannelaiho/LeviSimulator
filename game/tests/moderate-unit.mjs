import { clock, loadWorker, surroundings } from "./helpers/worker.mjs";

const W = await loadWorker(
  `export { Feed } from "./worker/feed.ts"; export { default as worker } from "./worker/index.ts"; export { MOD_PAGE } from "./worker/feedMod.ts";`,
);
crypto.subtle.timingSafeEqual ??= (a, b) => Buffer.from(a).equals(Buffer.from(b));

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};
const time = clock(Date.UTC(2026, 11, 28, 9));
const JPEG = (() => {
  const b = Buffer.alloc(200);
  Buffer.from([0xff, 0xd8, 0xff, 0xc0, 0, 17, 8, 1, 0, 1, 0]).copy(b);
  return b.toString("base64");
})();
const KEY = "the-owner's-own-key";
const at = surroundings();
const feed = new W.Feed(at.ctx, at.env);
const env = (key) => ({ ...at.env, MODERATION_KEY: key, FEED: { idFromName: (n) => n, get: () => feed } });

let nets = 0;
const play = async (method, path, k, body) => {
  time.pass(31_000);
  const headers = { "x-feed-key": `k${String(k).padStart(31, "0")}`, "cf-connecting-ip": `198.51.${100 + (nets >> 8)}.${nets++ & 255}` };
  const res = await W.worker.fetch(new Request(`https://game.test/api/feed${path}`, { method, headers, body: body && JSON.stringify(body) }), env(KEY), {});
  return { status: res.status, ...(res.headers.get("content-type") === "application/json" ? await res.json() : {}) };
};
const own = async (method, path = "", { key = KEY, set = KEY, body, ip = "192.0.2.1", headers = {} } = {}) => {
  const req = new Request(`https://game.test/api/moderate${path}`, {
    method,
    headers: { ...(key ? { authorization: `Bearer ${key}` } : {}), "cf-connecting-ip": ip, ...headers },
    body: body && JSON.stringify(body),
  });
  return W.worker.fetch(req, env(set), {});
};
const page = async (q = "") => (await own("GET", q)).json();
const photo = async (k) => (await play("POST", "", k, { img: JPEG, nick: `Aino${k}`, cap: `cap ${k}`, filter: "Raw" })).post.id;
const report = (path, k) => play("POST", `${path}/flag`, k, { kind: "report" });
const listed = async (id) => (await play("GET", "", 90)).posts.some((p) => p.id === id);

const first = await photo(1);
const second = await photo(2);

ok(
  (await own("GET", "", { set: "" })).status === 404 && (await own("POST", `/${first}`, { set: "", body: { hide: true } })).status === 404,
  "without the secret there is nothing here",
);
ok(
  (await own("GET", "", { key: "" })).status === 401 && (await own("POST", `/${first}`, { key: "wrong", body: { hide: true } })).status === 401,
  "no key or a wrong one is refused",
);
ok((await own("GET", `/${first}.jpg`, { key: "wrong" })).status === 401, "also for a picture");
ok(await listed(first), "and hides nothing");
{
  const codes = [];
  for (let i = 0; i < 14; i++) codes.push((await own("GET", "", { key: `guess${i}`, ip: "192.0.2.66" })).status);
  ok(codes.filter((c) => c === 401).length === 10 && (await own("GET", "", { ip: "192.0.2.66" })).status === 429, "guessing stops after ten tries");
}
{
  const all = await Promise.all(Array.from({ length: 40 }, (_, i) => own("GET", "", { key: i === 30 ? KEY : `guess${i}`, ip: "192.0.2.67" })));
  ok(all.filter((r) => r.status === 401).length === 10 && all[30].status === 429, "also when the guesses are sent all at once");
  const pictures = await Promise.all(Array.from({ length: 40 }, () => own("GET", `/${first}.jpg`, { ip: "192.0.2.68" })));
  ok(
    pictures.every((r) => r.status === 200),
    "the owner's page may ask for many pictures at once",
  );
}
for (const path of ["/moderate", "/modPage", `/modSet/${first}`, `/${first}/hide`, "/../moderate"])
  ok((await play("POST", path, 91, { hide: true })).status >= 400, `a player's request to the feed can't reach it (${path})`);
ok(await listed(first), "the photo is still there");

ok((await own("POST", `/${first}`, { body: { hide: true } })).status === 200, "the owner hides a photo");
ok(!(await listed(first)) && (await listed(second)), "it leaves the feed, the other stays");
ok(
  (await play("GET", `/${first}.jpg`, 90)).status === 404 && (await play("GET", `/${first}/comments`, 90)).status === 404,
  "its picture and comments are gone too",
);
{
  const res = await own("GET", `/${first}.jpg`);
  ok(res.status === 200 && res.headers.get("cache-control") === "no-store" && (await res.arrayBuffer()).byteLength === 200, "the owner still sees the picture");
}
ok((await own("POST", `/${first}`, { body: { hide: false } })).status === 200 && (await listed(first)), "and can show it again");
for (let k = 10; k < 15; k++) await report(`/${first}`, k);
ok(await listed(first), "reports do not hide what the owner kept");
for (let k = 10; k < 13; k++) await report(`/${second}`, k);
ok(!(await listed(second)), "they still hide any other photo");
ok((await own("POST", `/${second}`, { body: { hide: false } })).status === 200 && (await listed(second)), "which the owner can bring back");

const say = async (k, text) => (await play("POST", `/${first}/comments`, k, { nick: `Ville${k}`, text })).comment.id;
const rude = await say(3, "rude words");
const kind = await say(4, "kind words");
const texts = async () => (await play("GET", `/${first}/comments`, 90)).comments.map((c) => c.text).join();
ok(
  (await own("POST", `/${first}/comments/${rude}`, { body: { hide: true } })).status === 200 && (await texts()) === "kind words",
  "one comment is hidden, the other stays",
);
await report(`/${first}/comments/${rude}`, 20);
ok((await texts()) === "kind words", "a report on a hidden comment does not bring it back");
await own("POST", `/${first}/comments/${kind}`, { body: { hide: false } });
for (let k = 20; k < 24; k++) await report(`/${first}/comments/${kind}`, k);
ok((await texts()) === "kind words", "reports do not hide a comment the owner kept");
at.sql.exec("UPDATE comments SET hidden = 0 WHERE id = ?", rude);
ok((await texts()) === "kind words" && (await page()).posts.at(-1).comments[0].hidden, "nor does an older version that counted reports alone");
ok(
  (await own("POST", `/${second}/comments/${rude}`, { body: { hide: false } })).status === 404 && (await texts()) === "kind words",
  "a comment is only found under its own photo",
);

{
  const third = await photo(5);
  const all = await page();
  const some = await page("?reported=1");
  ok(all.posts.map((p) => p.id).join() === [third, second, first].join() && !all.more, "the list has every photo, newest first");
  ok(some.posts.map((p) => p.id).join() === [second, first].join(), "or only those with a report or something hidden");
  const p = all.posts.at(-1);
  ok(
    p.reports === 5 && !p.hidden && p.comments.length === 2 && p.comments[0].hidden && p.comments[0].text === "rude words",
    "with the reports and the comments, hidden ones too",
  );
  ok(!/"who"|"net"|k000/.test(JSON.stringify(all)), "and no player's key or network");
}
for (let k = 100; k < 100 + W.MOD_PAGE; k++) await photo(k);
{
  const a = await page();
  const b = await page(`?before=${a.posts.at(-1).id}`);
  ok(a.posts.length === W.MOD_PAGE && a.more && b.posts.length === 3 && !b.more, "a long list comes in pages");
}

ok((await own("POST", "/999999", { body: { hide: true } })).status === 404 && (await own("GET", "/999999.jpg")).status === 404, "a photo that is gone says so");
ok((await own("POST", `/${first}/comments/0`, { body: { hide: true } })).status === 404, "comment 0 is not the photo");
for (const body of [undefined, {}, { hide: "yes" }, { hide: 1 }])
  ok((await own("POST", `/${first}`, { body })).status === 400, `not a choice: ${JSON.stringify(body) ?? "nothing"}`);
ok((await own("DELETE", `/${first}`)).status === 405 && (await play("GET", `/${first}.jpg`, 90)).status === 200, "nothing can be deleted here");
{
  const other = await own("GET", "", { headers: { origin: "https://evil.test" } });
  ok(!other.headers.get("access-control-allow-origin"), "no other site may read it");
}

time.stop();
console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
