// Frostagram tags and post banners, three players in one room:
//  - A has muted C (the voice mute list); B has the phone open. C posts: A hears nothing, C nothing about its own
//    post, B's plain line waits while the phone is open;
//  - A posts tagging B from the tag row (Tab, then a number key): C gets the plain line and O opens the post; B closes the
//    phone and the line naming A comes first, the waiting plain line is dropped, O opens the post with B's tag on it;
//  - A posts again at once (under a new feed key: one key may post once in 30 s): the same nick is marked quiet, nobody
//    gets a line;
//  - a row inserted without naming the tag column (the debug fill; needs FEED_DEBUG=1 on the dev worker, else a
//    "NOT CHECKED" line) loads with no tag line. A database from before the column: tests/feedtags-unit.mjs.
// The feed is one store for all rooms; its per-network limits (one post per 10 s per IP, banner and tag counts per IP)
// would make this test and feed refuse or silence each other locally, where every player has one address: run the
// worker with --var FEED_DEBUG:1, which lifts them (worker/feedLimits.ts).
// SKIP unless the build has `frostatag` on (VITE_FLAGS=frostatag).
import { chromium } from "playwright";
import { GPU_ARGS, check, exception, finish, until, untilNode, shot, watchErrors, realErrors, boot, skip, skipFlagOff, sleep } from "../lib.mjs";
const browser = await chromium.launch({ args: GPU_ARGS });
try {
  const player = async () => watchErrors(await (await browser.newContext({ viewport: { width: 1100, height: 650 } })).newPage());
  const [A, B, C] = await Promise.all([player(), player(), player()]);
  await Promise.all([A, B, C].map((p) => boot(p, { query: "&lowgfx=1", online: true })));
  if (!(await A.evaluate(() => !!window.__levi.feedTags))) await skipFlagOff(browser, "frostatag");
  // the debug fill answers only on a worker started with FEED_DEBUG=1, the one that lifts the per-network limits
  const testWorker = await A.evaluate(
    async () => (await fetch("/api/feed/debug/fill?n=0", { method: "POST", headers: { "x-feed-key": window.__levi.phone.feed.st.key } })).status,
  );
  if (testWorker !== 200)
    await skip(
      browser,
      `the feed's per-network limits are on (the debug fill answered ${testWorker}): three players posting from one address need the worker started with --var FEED_DEBUG:1`,
    );
  check(
    !!(await untilNode(async () => {
      const n = await Promise.all([A, B, C].map((p) => p.evaluate(() => window.__leviNet.remotes.map.size)));
      return n.every((x) => x >= 2);
    }, 30000)),
    "A, B and C see each other",
  );
  for (const P of [A, B, C])
    await P.evaluate(() => {
      // no arrival taxi and no "do it together" line (it holds banners back) mid-test; snaps are not downloaded
      window.__leviNet.arrivePending = 0;
      window.__levi.social.tune({ first: 1e6 });
      window.__levi.phone.download = false;
    });
  const nick = (P) => P.evaluate(() => window.__leviNet.id.nick);
  const [nA, nB, nC] = [await nick(A), await nick(B), await nick(C)];
  console.log("nicks", nA, nB, nC);
  const banners = (P) => P.evaluate(() => [...window.__leviNotif.log]);
  const decided = (P) => P.evaluate(() => [...window.__levi.feedTags.log]);
  const appOf = (P) => P.evaluate(() => window.__levi.phone.app);
  /** snap in the selfie camera and post; tag = a nick to tag with its number key, or null */
  const post = async (P, tag, label) => {
    await P.evaluate(() => window.__levi.phone.open("selfie"));
    await until(P, () => window.__levi.phone.app === "selfie", null, 8000);
    const before = await P.evaluate(() => window.__levi.phone.feed.st.mine.length);
    await P.keyboard.press("Space");
    check(!!(await until(P, () => window.__levi.phone.feed.sheetOpen, null, 10000)), `${label}: post sheet open`);
    if (tag) {
      const offered = await P.evaluate(() => [...window.__levi.feedTags.offered]);
      const i = offered.indexOf(tag);
      console.log(label, "tag row offers", offered);
      check(i >= 0 && offered.length >= 2, `${label}: the tag row offers the room-mates (${offered.join(", ")})`);
      // the caption has the keys on a desktop: the row shows Tab, which leaves it for the chips and their number keys
      const shown = () =>
        P.evaluate(() => [...document.querySelectorAll(".fg-tagrow kbd")].filter((k) => getComputedStyle(k).display !== "none").map((k) => k.textContent));
      const before = await shown();
      await P.keyboard.press("Tab");
      const after = await shown();
      console.log(label, "keys shown in the caption", before, "after Tab", after);
      check(
        before.join() === "Tab" && after.join() === offered.map((_, k) => String(k + 1)).join(),
        `${label}: the caption shows Tab, Tab leaves it and the chips show their number keys`,
      );
      // Tab walks the chips and Shift+Tab walks back to the caption, then Tab returns to the first chip
      const focusName = () =>
        P.evaluate(() => {
          const e = document.activeElement;
          return e?.tagName === "INPUT" ? "caption" : (e?.dataset?.tag ?? e?.tagName ?? "");
        });
      const walk = [await focusName()];
      for (const key of [...offered.slice(1).map(() => "Tab"), ...offered.map(() => "Shift+Tab"), "Tab"]) {
        await P.keyboard.press(key);
        walk.push(await focusName());
      }
      console.log(label, "focus walk", walk);
      check(
        walk.join() === [...offered, ...[...offered].reverse().slice(1), "caption", offered[0]].join(),
        `${label}: Tab goes chip to chip, Shift+Tab back to the caption`,
      );
      await P.keyboard.press(`Digit${i + 1}`);
      const on = await until(P, (t) => document.querySelector(`.fg-tagrow button[data-tag="${t}"]`)?.classList.contains("on"), tag, 5000);
      await shot(P, `${label}_tag_picker`);
      const typed = await P.evaluate(() => document.querySelector(".fg-sheet input").value);
      check(
        !!on && (await P.evaluate(() => window.__levi.feedTags.picked.join())) === tag && typed === "",
        `${label}: key ${i + 1} tags ${tag}, the caption stays empty`,
      );
    }
    await P.keyboard.press("Enter");
    const ok = await until(P, (n) => window.__levi.phone.feed.st.mine.length > n, before, 20000);
    const id = await P.evaluate(() => window.__levi.phone.feed.st.mine.slice(-1)[0] ?? 0);
    console.log(label, "posted", id, "error", await P.evaluate(() => window.__levi.phone.feed.lastError));
    check(!!ok && id > 0, `${label}: posted #${id}`);
    await P.evaluate(() => window.__levi.phone.close());
    return id;
  };
  const posted = (P, n) => until(P, (n) => window.__levi.feedTags.log.length >= n, n, 15000);

  // ---- C posts while B has the phone open; A has muted C
  await A.evaluate(({ c }) => localStorage.setItem(window.__levi.feedTags.mutesKey(), JSON.stringify([c.toLowerCase()])), { c: nC });
  await B.evaluate(() => window.__levi.phone.open("home"));
  const bLines0 = (await banners(B)).length;
  const c1 = await post(C, null, "C1");
  check(!!(await posted(A, 1)) && !!(await posted(B, 1)), "the post reached A and B");
  check((await decided(A))[0] === "none", `A muted C: no line for C's post (${await decided(A)})`);
  check((await decided(B))[0] === "post", "B: a plain line for C's post");
  // the author's own socket may carry the push before the post's reply: decided as nothing either way
  const own = (P, n) => P.evaluate((n) => window.__levi.feedTags.log.length < n || window.__levi.feedTags.log[n - 1] === "none", n);
  const ownLines = (P, me) => P.evaluate((me) => window.__leviNotif.items.filter((x) => x.text.startsWith(me)).length, me);
  check((await own(C, 1)) && (await ownLines(C, nC)) === 0, "C: nothing about its own post");
  await sleep(3000); // a banner gathers for 1.5 s: past that, an open phone is what holds it
  check((await banners(B)).length === bLines0 && (await appOf(B)) === "home", "B: the line waits while the phone is open");

  // ---- A tags B
  const a1 = await post(A, nB, "A1");
  const keyA1 = await A.evaluate(() => window.__levi.phone.feed.st.key);
  const cLine = await until(C, (n) => window.__leviNotif.log.some((t) => t === `${n} posted a photo`), nA, 15000);
  console.log("C banners", await banners(C));
  check(!!cLine, `C (not tagged): the plain line "${nA} posted a photo"`);
  await shot(C, "C_plain_line");
  // O while the line shows opens the post
  await until(C, () => document.querySelector(".nt-ban.show"), null, 5000);
  await C.keyboard.press("KeyO");
  const cOpen = await until(C, (id) => window.__levi.phone.app === "feed" && !!document.querySelector(`.fg-post.fg-hi[data-id="${id}"]`), a1, 15000);
  check(!!cOpen, "C: O opens the feed at A's post");
  const tagLine = await C.evaluate((id) => document.querySelector(`.fg-post[data-id="${id}"] .fg-tags`)?.textContent ?? "", a1);
  check(tagLine === `with ${nB}`, `the post shows its tag ("${tagLine}")`);
  await C.evaluate(() => window.__levi.phone.close());
  check((await decided(B))[1] === "tag", `B: tagged (${await decided(B)})`);
  check((await own(A, 2)) && (await ownLines(A, nA)) === 0, "A: nothing about its own post");
  // B closes the phone: the tag line first, the waiting plain line dropped
  await B.evaluate(() => window.__levi.phone.close());
  const bLine = await until(B, (n) => window.__leviNotif.log.length > n, bLines0, 15000);
  const bShown = await banners(B);
  console.log("B banners", bShown);
  check(!!bLine && bShown[bLines0] === `${nA} tagged you in a photo`, `B: the first line names A ("${bShown[bLines0]}")`);
  check(!(await B.evaluate(() => window.__leviNotif.queue.has("feed.post"))), "B: the plain line about C's post is dropped, not stacked");
  await until(B, () => document.querySelector(".nt-ban.show"), null, 5000);
  await shot(B, "B_tag_line");
  await B.keyboard.press("KeyO");
  const bOpen = await until(B, (id) => window.__levi.phone.app === "feed" && !!document.querySelector(`.fg-post.fg-hi[data-id="${id}"]`), a1, 15000);
  check(!!bOpen, "B: O opens the feed at the post B is tagged in");
  check(
    (await B.evaluate((id) => document.querySelector(`.fg-post[data-id="${id}"] .fg-tags`)?.textContent ?? "", a1)) === `with ${nB}`,
    "B sees the tag on the post",
  );
  check(!(await B.evaluate((id) => !!document.querySelector(`.fg-post[data-id="${id}"] .fg-tags`), c1)), "an untagged post shows no tag line");
  await shot(B, "B_post_with_tag");

  // ---- A posts again right away: listed, but nobody's banner. One key may post once in 30 s, so A posts under a new
  // key, as a player who clears the browser's storage would: the same nick a moment ago is what keeps it quiet.
  await A.evaluate(() => {
    window.__levi.phone.feed.st.key = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");
  });
  await B.evaluate(() => window.__levi.phone.close());
  const cLines = (await banners(C)).length;
  const [cDec, bDec] = [(await decided(C)).length, (await decided(B)).length];
  const a2 = await post(A, null, "A2");
  check(!!(await posted(C, cDec + 1)) && (await decided(C))[cDec] === "none", `C: A's second post so soon rings nothing (${await decided(C)})`);
  check(!!(await posted(B, bDec + 1)) && (await decided(B))[bDec] === "none", "B: nor for B");
  check((await banners(C)).length === cLines, "C: no new line");
  console.log("A2", a2);

  // ---- an untagged row written the way the code from before tags wrote it (an INSERT that does not name the tag
  // column: the debug fill) loads with no tag line. A database from before the column is covered by feedtags-unit.
  const fill = await B.evaluate(async () => {
    const r = await fetch("/api/feed/debug/fill?n=1", { method: "POST", headers: { "x-feed-key": window.__levi.phone.feed.st.key } });
    return r.status;
  });
  if (fill === 200) {
    await B.evaluate(() => window.__levi.phone.openAt("feed"));
    const old = await until(
      B,
      () => [...document.querySelectorAll(".fg-post")].some((e) => /FillBot/.test(e.textContent) && !e.querySelector(".fg-tags")),
      null,
      15000,
    );
    check(!!old, "a row inserted without naming the tag column (the debug fill) loads, with no tag line");
  } else console.log(`NOT CHECKED: a row inserted without naming the tag column (the debug fill answered ${fill}; start the worker with --var FEED_DEBUG:1)`);

  for (const [n, P] of [
    ["A", A],
    ["B", B],
    ["C", C],
  ]) {
    const errs = realErrors(P);
    check(errs.length === 0, `${n} console errors: ${JSON.stringify(errs.slice(0, 4))}`);
  }
  // keep the shared feed from growing run after run
  for (const [P, id, key] of [
    [C, c1, null],
    [A, a1, keyA1],
    [A, a2, null],
  ])
    await P.evaluate(
      async ({ id, key }) => {
        await fetch(`/api/feed/${id}`, { method: "DELETE", headers: { "x-feed-key": key ?? window.__levi.phone.feed.st.key } });
      },
      { id, key },
    );
} catch (e) {
  await exception(e);
} finally {
  await finish(browser);
}
