// e2e: cloudsave low
// covers: game/src/cloudsave/
// covers: game/worker/saves.ts
// covers: game/src/profiles/store.ts
// covers: game/src/profiles/ui.ts
// covers: game/src/achievements/store.ts
// covers: game/src/scores/store.ts
// Character backups under the short recovery code (src/cloudsave, worker/saves.ts): a character backed up on one
// device is restored in a fresh browser with its money and carried data; an unchanged device loads newer progress
// before playing; a device with progress of its own keeps it under a new code instead of overwriting; the server
// refuses stale, malformed and oversized writes.
import { chromium } from "playwright";
import {
  BASE,
  GPU_ARGS,
  boot,
  check,
  checkNoErrors,
  debugQuery,
  exception,
  finish,
  hudLive,
  neutralQuery,
  shot,
  until,
  waitTitle,
  watchErrors,
} from "../lib.mjs";

const browser = await chromium.launch({ args: GPU_ARGS });
try {
  const fresh = async () => watchErrors(await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage());
  const A = await boot(await fresh());

  // backs the playing character up now (after any backup already on its way) and answers its link
  const backup = (page) =>
    page.evaluate(async () => {
      const P = window.__leviProfiles;
      const c = P.playing;
      for (let i = 0; i < 100 && P.cloud.busy.size; i++) await new Promise((r) => setTimeout(r, 100));
      P.save(window.__levi.state);
      for (let i = 0; i < 100 && P.cloud.busy.size; i++) await new Promise((r) => setTimeout(r, 100));
      const ok = await P.cloud.push(c);
      return { ok, ...c.cloud, name: c.name };
    });
  const setMoney = (page, m) => page.evaluate((m) => (window.__levi.state.stats.money = m), m);

  await setMoney(A, 4321);
  await A.evaluate(() => window.__leviProfiles.carry("e2e", { read: () => ({ marker: 77 }), write: () => {} }));
  const a1 = await backup(A);
  check(a1.ok && a1.rev >= 1 && /^[0-9A-Z]{20}$/.test(a1.key), `device A backed up under a code (rev ${a1.rev})`);
  const K = a1.key;
  const shown = "LEVI-" + K.match(/.{5}/g).join("-");

  // a fresh browser restores it from the title screen
  const B = await fresh();
  await B.goto(`${BASE}/?debug${debugQuery("")}${neutralQuery("")}`);
  await waitTitle(B);
  await B.evaluate(() => {
    window.__e2eGot = null;
    window.__leviProfiles.carry("e2e", { read: () => undefined, write: (_id, v) => (window.__e2eGot = v) });
  });
  await B.click("[data-k=import]");
  await B.fill(".pf-code textarea", shown.toLowerCase().replace(/-/g, " "));
  await B.click(".pf-code [data-k=ok]");
  check(await until(B, () => !document.querySelector(".pf-code.show"), null, 15000), "the import dialog closes after the restore");
  const got = await B.evaluate(() => {
    const P = window.__leviProfiles;
    const c = P.store.active;
    const s = c && JSON.parse(P.store.readSave(c.id) ?? "null");
    return { n: P.store.list.length, name: c?.name, key: c?.cloud?.key, rev: c?.cloud?.rev, money: s?.stats?.money, carried: window.__e2eGot };
  });
  check(got.n === 1 && got.name === a1.name, `the restored character is ${got.name} in a new slot`);
  check(got.key === K && got.rev === a1.rev, "it stays linked to the same code and revision");
  check(got.money === 4321, `its save has the money earned on device A (${got.money})`);
  check(got.carried?.marker === 77, "data other systems keep outside the save came along");
  const sub = await B.evaluate(() => document.querySelector(".pf-card.on .sub")?.textContent ?? "");
  check(/€4321/.test(sub), `the title card shows the restored trip: ${sub}`);

  await B.click(".pf-more");
  await B.click("[data-k=code]");
  check(await until(B, () => /LEVI-/.test(document.querySelector(".pf-code .pf-key")?.textContent ?? ""), null, 5000), "Save code shows the short code");
  check((await B.evaluate(() => document.querySelector(".pf-code .pf-key").textContent)) === shown, "the same code as device A");
  await until(B, () => /Backed up/.test(document.querySelector(".pf-code .pf-sync")?.textContent ?? ""), null, 10000);
  await shot(B, "code-dialog");
  await B.click(".pf-code [data-k=close]");

  // device A moves on; B has not changed, so Play loads A's newer progress first
  await setMoney(A, 5555);
  const a2 = await backup(A);
  check(a2.ok && a2.rev > a1.rev, `device A backed up again (rev ${a2.rev})`);

  // A's next write reaches the server but its reply is lost (the page closed after a keepalive backup): A must know
  // the write as its own, not move to a new code as if another device had written
  await setMoney(A, 6000);
  const lost = await A.evaluate(async () => {
    const P = window.__leviProfiles;
    for (let i = 0; i < 100 && P.cloud.busy.size; i++) await new Promise((r) => setTimeout(r, 100));
    P.save(window.__levi.state);
    for (let i = 0; i < 100 && P.cloud.busy.size; i++) await new Promise((r) => setTimeout(r, 100));
    const real = window.fetch;
    window.fetch = async (url, init) => {
      const r = await real(url, init);
      if (init?.method !== "PUT") return r;
      window.fetch = real;
      throw new TypeError("reply lost");
    };
    const ok = await P.cloud.push(P.playing);
    // and the retry with newer progress never gets through at all (offline)
    window.__levi.state.stats.money = 6100;
    P.save(window.__levi.state);
    for (let i = 0; i < 100 && P.cloud.busy.size; i++) await new Promise((r) => setTimeout(r, 100));
    window.fetch = async (url, init) => {
      if (init?.method === "PUT") throw new TypeError("offline");
      return real(url, init);
    };
    const ok2 = await P.cloud.push(P.playing);
    window.fetch = real;
    const rev = P.playing.cloud.rev;
    await P.cloud.beforePlay(P.playing);
    return { ok: ok || ok2, revBefore: rev, key: P.playing.cloud.key, rev: P.playing.cloud.rev, note: P.cloud.note };
  });
  check(!lost.ok && lost.revBefore === a2.rev, "the write's reply never arrived, and the retry never got through");
  check(lost.key === K && lost.rev === a2.rev + 1 && !lost.note, `A takes the landed write as its own: same code, rev ${lost.rev}`);
  await B.click(".pf-acts [data-k=play]");
  check(await until(B, () => window.__levi?.state?.player && document.querySelector(".hud-clock")?.offsetParent !== null, null, 60000), "B starts the trip");
  await until(B, hudLive, null, 30000);
  const bm = await B.evaluate(() => ({ money: window.__levi.state.stats.money, rev: window.__leviProfiles.playing.cloud.rev }));
  check(bm.money >= 6000 && bm.money < 6000 + 1000, `B plays on with A's newer money (${bm.money})`);
  check(bm.rev >= lost.rev, `B's link caught up to rev ${bm.rev}`);
  await setMoney(B, 7777);
  const b1 = await backup(B);
  check(b1.ok && b1.key === K && b1.rev > lost.rev, `B backed up under the same code (rev ${b1.rev})`);

  // A has progress of its own that B never saw: it keeps it under a new code instead of overwriting B's
  await setMoney(A, 1111);
  await A.evaluate(() => window.__leviProfiles.save(window.__levi.state));
  const fork = await A.evaluate(async () => {
    const P = window.__leviProfiles;
    for (let i = 0; i < 100 && P.cloud.busy.size; i++) await new Promise((r) => setTimeout(r, 100));
    await P.cloud.beforePlay(P.playing);
    return { key: P.playing.cloud.key, rev: P.playing.cloud.rev, note: P.cloud.note };
  });
  check(fork.key !== K && fork.rev === 0, "A's diverged progress moved to a new code");
  check(/another device/.test(fork.note), `and the title screen will say why: ${fork.note}`);
  const a3 = await backup(A);
  check(a3.ok && a3.key === fork.key && a3.rev === 1, "A backs up under its new code");

  // straight at the server: the old code still holds B's progress, and bad writes are refused
  const api = (key, init = {}) =>
    A.evaluate(
      async ({ key, init }) => {
        const r = await fetch("/api/save" + (init.q ?? ""), {
          method: init.method ?? "GET",
          headers: { "x-save-key": key, "content-type": "application/json" },
          body: init.body,
        });
        return { status: r.status, body: await r.json().catch(() => null) };
      },
      { key, init },
    );
  const head = await api(K, { q: "?head=1" });
  check(head.status === 200 && head.body.rev === b1.rev && !head.body.data, `the old code is still at B's rev ${head.body?.rev}, head only`);
  const sum = "0123456789abcdef0123456789abcdef";
  const stale = await api(K, { method: "PUT", body: JSON.stringify({ base: a2.rev, data: "AAAA", sum }) });
  check(stale.status === 200 && stale.body.stale === true && stale.body.rev === b1.rev, "a write based on an old revision is refused with the current one");
  check(stale.body.sum === b1.sum && stale.body.sum !== sum, "the refusal names the stored write's checksum, so its writer can know it");
  check((await api(K, { method: "PUT", body: JSON.stringify({ base: b1.rev, data: "not base64!", sum }) })).status === 400, "malformed data is refused");
  check((await api(K, { method: "PUT", body: JSON.stringify({ base: b1.rev, data: "AAAA" }) })).status === 400, "a write without a checksum is refused");
  check(
    (await api(K, { method: "PUT", body: JSON.stringify({ base: b1.rev, data: "A".repeat(400_000), sum }) })).status === 413,
    "an oversized save is refused",
  );
  check((await api("short")).status === 400, "a malformed code is refused");
  const none = await api("Z".repeat(20));
  check(none.status === 200 && none.body.rev === 0 && !none.body.data, "an unknown code finds nothing");

  // the offline LEVI1 code still imports, now with the data kept outside the save
  const offline = await A.evaluate(async () => {
    const P = window.__leviProfiles;
    const id = P.playing.id;
    const code = await P.store.exportCode(id, P.extra(id));
    const r = await P.store.importCode(code);
    const s = JSON.parse(P.store.readSave(r.c.id));
    const out = { prefix: code.slice(0, 6), money: s.stats.money, marker: r.extra.e2e?.marker, linked: !!r.c.cloud };
    P.store.remove(r.c.id);
    P.store.setActive(id);
    return out;
  });
  check(
    offline.prefix === "LEVI1." && offline.money === 1111 && offline.marker === 77,
    `an offline code imports with its save and extra data (€${offline.money})`,
  );
  check(!offline.linked, "an offline import starts without a backup code of its own");

  // the refusals asked for above are logged by the browser as failed loads
  checkNoErrors("cloudsave A", A, /Failed to load resource: the server responded with a status of (400|413)/);
  checkNoErrors("cloudsave B", B);
} catch (e) {
  await exception(e);
}
await finish(browser);
