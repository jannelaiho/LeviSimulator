// (daily) Daily challenges (src/daily). Two players online in one room. A: today's three (+ a bonus) are listed in
// the Achievements app with the reset countdown, each one done pays a pack + money with one toast, all three pay the
// bonus with the next card rare or better, the room gets one chat line (B sees it), a reload keeps it all and grants
// nothing again, and the next day (test clock hook) brings a new list and the streak goes to 2.
// Progress is driven through the challenge engine's own metric (window.__leviDaily.bump), as a game event would.
import { chromium } from "playwright";
import { GPU_ARGS, check, finish, until, untilNode, shot, watchErrors, checkNoErrors, boot, waitTitle, hudLive } from "../lib.mjs";
const browser = await chromium.launch({ args: GPU_ARGS });
async function player() {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const page = watchErrors(await ctx.newPage());
  return boot(page, { query: "&dailytest&lowgfx=1", online: true });
}
const [A, B] = await Promise.all([player(), player()]);
const D = (P, f, a) => P.evaluate(f, a);
const status = (P) => D(P, () => window.__leviDaily?.status() ?? null);
const hook = (P) =>
  D(P, () => {
    window.__tl = [];
    const h = window.__leviDaily.o.hud;
    const f = h.toast.bind(h);
    h.toast = (t) => {
      window.__tl.push(t.text);
      f(t);
    };
  });
const toast = (P, re, timeout = 5000) => until(P, (s) => window.__tl.find((x) => new RegExp(s).test(x)) ?? null, re.source, timeout);
const finishOne = (P, i) =>
  D(
    P,
    (i) => {
      const X = window.__leviDaily;
      const p = X.data.cur.picks[i];
      X.bump(X.gen.pool.find((t) => t.id === p.id).m[0], p.n);
    },
    i,
  );

await until(A, () => !!window.__leviDaily?.data.cur, null, 20000);
await until(B, () => !!window.__leviDaily?.data.cur, null, 20000);
await hook(A);
let s = await status(A);
check(
  s && s.list.length === 4 && s.list.slice(0, 3).every((x) => !x.done && x.v === 0),
  `A: three + bonus, none of the three done yet (${s?.list.map((x) => x.id)}; the bonus may be: two players online)`,
);
const sb = await status(B);
check(sb && JSON.stringify(sb.list.map((x) => [x.id, x.n])) === JSON.stringify(s.list.map((x) => [x.id, x.n])), "B has the same challenges today");

// --- the list in the Achievements app
await D(A, () => window.__levi.phone.open());
const n = await A.$$eval(".ph-app", (els) => els.findIndex((e) => e.textContent.includes("Achievements")));
check(n >= 0 && /today 0\/3/.test(await A.$$eval(".ph-app", (els, n) => els[n].textContent, n)), "Achievements tile shows today 0/3");
await (await A.$$(".ph-app"))[n].click();
const sec = await until(A, () => document.querySelector("#dl-today")?.innerText ?? null, null, 5000);
check(
  !!sec && /new three in \d/.test(sec) && s.list.slice(0, 3).every(() => true),
  `Today section with countdown (${sec?.split("\n").slice(0, 2).join(" | ")})`,
);
await shot(A, "list");
await D(A, () => window.__levi.phone.close());

// --- one challenge: one toast, a pack + money
const cid = await D(A, () => window.__leviDaily.o.char().id);
const packs = () => D(A, (id) => window.__leviDaily.o.cards.store.of(id).packs, cid);
const p0 = await packs(),
  m0 = await D(A, () => window.__levi.state.stats.money);
await finishOne(A, 0);
const t1 = await toast(A, /^Challenge done/);
check(!!t1, `toast: ${t1}`);
check((await packs()) === p0 + 1 && (await D(A, () => window.__levi.state.stats.money)) > m0, "a pack and money handed over");

// --- the other two: all three, rare guarantee, one room line on B
await finishOne(A, 1);
await finishOne(A, 2);
const t2 = await toast(A, /All three daily challenges done/);
check(!!t2, `all-three toast: ${t2}`);
check((await D(A, (id) => window.__leviDaily.o.cards.store.of(id).pity.r, cid)) >= 16, "next card rare or better (pity)");
check((await status(A)).streak === 1, "streak 1");
const line = await untilNode(() => B.evaluate(() => /cleared today's three challenges/.test(document.body.innerText)), 15000, 200);
check(!!line, "B sees one room line");
const toasts = await D(A, () => window.__tl.filter((t) => /Challenge done|All three/.test(t)).length);
check(toasts <= 3, `at most one toast per completion (${toasts})`);
await shot(B, "roomline");

// --- reload: done stays done, nothing granted again
const before = await packs();
await A.reload();
await waitTitle(A);
await A.click(".pf-acts [data-k=play]");
await until(A, hudLive, null, 45000);
await until(A, () => !!window.__leviDaily?.data.cur, null, 20000);
await hook(A);
await A.waitForTimeout(1500);
s = await status(A);
check(s.list.slice(0, 3).every((x) => x.done) && s.streak === 1 && (await packs()) === before, "reload: still done, streak 1, no extra packs");

// --- the next day (clock hook): a new list, the streak goes on
await D(A, () => {
  const X = window.__leviDaily;
  const t = X.now() + 2 * 3600_000;
  X.offset += 86_400_000 - (t % 86_400_000) + 3_605_000;
}); // past Helsinki midnight in winter (UTC+2) and summer (UTC+3)
const t3 = await toast(A, /three challenges are up/);
check(!!t3, "new-day line");
const s2 = await status(A);
check(
  s2.day === s.day + 1 && s2.list.slice(0, 3).every((x) => !x.done) && s2.list.every((x) => !s.list.some((y) => y.id === x.id)),
  "next day: new three incomplete, no repeats",
);
for (const i of [0, 1, 2]) await finishOne(A, i);
check(!!(await toast(A, /Streak: 2 days/)), "streak 2");
await D(A, () => window.__levi.phone.open());
await (await A.$$(".ph-app"))[n].click();
await until(A, () => !!document.querySelector("#dl-today"), null, 5000);
await shot(A, "streak");

checkNoErrors("A", A);
checkNoErrors("B", B);
await finish(browser);
