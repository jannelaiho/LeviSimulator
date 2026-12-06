// Frostagram feed: A snaps + posts, B gets the "new posts" pill, sees / likes / reports the post; the
// 30 s rate limit; own-post menu; reported post hidden for B only; offline feed + private snap; A deletes.
// The feed is ONE global store for all rooms (worker/feed.ts) and a dev server keeps its state between runs,
// so the test follows its own post by id (older posts may be listed too) and deletes it at the end.
// Server limits to keep in mind: one post per 30 s per player (tested here) and one per 10 s per IP.
import { chromium } from "playwright";
import { GPU_ARGS, SLACK, check, finish, until, shot, watchErrors, realErrors, boot } from "../lib.mjs";
const CAPTION = "Kaamos vibes <script>alert(1)</script> at the fell";
const browser = await chromium.launch({ args: GPU_ARGS });
async function player() {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 760 } });
  const page = watchErrors(await ctx.newPage());
  page.dialogs = 0;
  page.on("dialog", (d) => {
    page.dialogs++;
    d.dismiss().catch(() => {});
  });
  await boot(page, { online: true });
  await page.evaluate(() => {
    window.__levi.phone.download = false;
    // every toast the phone / the feed raises, the moment it raises it: the HUD shows toasts one at a time behind
    // its queue of boot hints / ambient lines, which held "Posted", the like, "Kept private" and "Snapped!" back by
    // 7-40 s each
    window.__feedToasts = [];
    for (const o of [window.__levi.phone.o, window.__levi.phone.feed.o]) {
      const raise = o.toast;
      o.toast = (text, ...r) => {
        window.__feedToasts.push(text);
        return raise(text, ...r);
      };
    }
  });
  return page;
}
const toasts = (p) => p.evaluate(() => [...document.querySelectorAll(".toasts .toast")].map((e) => e.textContent));
/** a toast with this text is on screen, or the feed raised it (it waits in the HUD's queue) */
const hasToast = (p, re, ms = 10000) =>
  until(
    p,
    (src) =>
      [...document.querySelectorAll(".toasts .toast")]
        .map((e) => e.textContent)
        .concat(window.__feedToasts ?? [])
        .some((t) => new RegExp(src).test(t)),
    re.source,
    ms,
  );
const app = (p, name, ms = 8000) => until(p, (n) => window.__levi.phone.app === n, name, ms);
/** phone keys: press, then wait for the screen it leads to */
const key = async (p, code, screen) => {
  await p.keyboard.press(code);
  return app(p, screen);
};
/** the feed screen finished loading its first page */
const feedLoaded = (p) =>
  until(
    p,
    () =>
      window.__levi.phone.app === "feed" &&
      !!document.querySelector(".fg-list") &&
      !/Loading/.test(document.querySelector(".fg-end")?.textContent ?? "Loading"),
    null,
    15000,
  );
const openFeed = async (p) => {
  if ((await p.evaluate(() => window.__levi.phone.app)) !== "feed") await key(p, "KeyG", "feed");
  return feedLoaded(p);
}; // (frosta) online, Frostagram opens on the feed
const postIds = (p) => p.evaluate(() => [...document.querySelectorAll(".fg-post")].map((e) => Number(e.dataset.id)));
const sheetOpen = (p) => p.evaluate(() => window.__levi.phone.feed.sheetOpen);

const [A, B] = await Promise.all([player(), player()]);
// B opens the feed first (posts of earlier suite runs may be there)
check((await key(B, "KeyO", "home")) && (await key(B, "Digit3", "feed")) && (await openFeed(B)), "B: phone → Frostagram → feed loaded");
await shot(B, "1_B_feed_empty");
const before = await postIds(B);
console.log("B feed before:", before.length, "older post(s);", await B.evaluate(() => document.querySelector(".fg-end")?.textContent));
// A snaps + posts
check((await key(A, "KeyO", "home")) && (await key(A, "Digit3", "feed")) && (await key(A, "KeyC", "selfie")), "A: phone → Frostagram feed → C: selfie camera"); // (frosta) feed first
await A.keyboard.press("Digit2"); // emote 2 for the photo
await A.waitForTimeout(500);
await A.keyboard.press("Space");
const jpg = await until(A, () => window.__levi.phone.lastFeedShot, null, 10000);
const bytes = jpg ? Math.round(jpg.length * 0.75 - 30) : 0;
console.log("feed jpeg bytes ~", bytes);
check(bytes > 4000 && bytes < 64000, `snap made a feed JPEG (${bytes} bytes)`);
const focused = await until(A, () => window.__levi.phone.feed.sheetOpen && document.activeElement?.tagName === "INPUT", null, 5000);
await shot(A, "2_A_post_sheet");
check(!!focused, "post sheet open, caption input focused");
await A.keyboard.type(CAPTION);
const typed = await A.evaluate(() => document.querySelector(".fg-sheet input").value);
check(
  typed === CAPTION && (await sheetOpen(A)) && (await A.evaluate(() => window.__levi.phone.app)) === "selfie",
  `typing the caption moved nothing else (input: ${JSON.stringify(typed)})`,
);
await A.keyboard.press("Enter");
const posted = await hasToast(A, /Posted to Frostagram/, 20000);
const id = await A.evaluate(() => window.__levi.phone.feed.st.mine.slice(-1)[0] ?? 0);
console.log(
  "A sheet after post:",
  await sheetOpen(A),
  await toasts(A),
  "post id",
  id,
  "last error",
  await A.evaluate(() => window.__levi.phone.feed.lastError),
);
check(!!posted && !(await sheetOpen(A)) && id > 0, `A posted (post #${id}), sheet closed`);
// B: live "new posts" pill, then the post itself
const pill = await until(B, () => document.querySelector(".fg-pill")?.classList.contains("show"), null, 10000);
console.log("B pill shown:", !!pill);
check(!!pill, "B got the 'New posts' pill");
await shot(B, "3_B_new_posts_pill");
await B.click(".fg-pill");
const card = `.fg-post[data-id="${id}"]`;
const shown = await until(
  B,
  (sel) => {
    const img = document.querySelector(sel + " img");
    return !!img && img.complete && img.naturalWidth > 0;
  },
  card,
  15000,
);
const post = await B.evaluate((sel) => {
  const e = document.querySelector(sel);
  return (
    e && {
      nick: e.querySelector(".fg-ph b").textContent,
      cap: e.querySelector(".fg-cap")?.textContent ?? "",
      meta: e.querySelector(".fg-meta").textContent,
      img: e.querySelector("img").naturalWidth,
      tags: e.querySelector(".fg-cap")?.children.length ?? 0,
      first: e === document.querySelector(".fg-post"),
    }
  );
}, card);
console.log("B post:", post, "of", (await postIds(B)).length);
await shot(B, "4_B_feed_post");
check(!!shown && post?.img === 560 && post.first, `B sees A's post on top with its photo (${post?.img} px)`);
check(post?.cap === CAPTION && post.tags === 0 && A.dialogs + B.dialogs === 0, "caption shown as plain text (the <script> is escaped)");
check(/Day \d+ · \d\d:\d\d/.test(post?.meta ?? ""), `place + game time on the post (${post?.meta})`);
// B likes -> A toast
await B.click(`${card} .fg-like`);
const liked = await until(
  B,
  (sel) => {
    const l = document.querySelector(sel + " .fg-like");
    return l?.classList.contains("on") && l.querySelector("span").textContent === "1";
  },
  card,
  8000,
);
console.log(
  "B like:",
  await B.evaluate((sel) => document.querySelector(sel + " .fg-like").className + " " + document.querySelector(sel + " .fg-like span").textContent, card),
);
// (notif) the like is a phone notification now ("<nick> liked your photo"); the old toast only with notifications off
const likeToast = await until(
  A,
  () =>
    (window.__leviNotif?.items ?? []).some((x) => /liked your photo|new likes on your photos/.test(x.text)) ||
    [...document.querySelectorAll(".toasts .toast")]
      .map((e) => e.textContent)
      .concat(window.__feedToasts ?? [])
      .some((x) => /liked your Frostagram post/.test(x)),
  null,
  10000,
);
console.log("A notifications after like:", await A.evaluate(() => (window.__leviNotif?.items ?? []).map((x) => x.text)), "toasts:", await toasts(A));
await shot(A, "5_A_like_notification");
check(!!liked, "B's like is on (1)");
check(!!likeToast, "A got the like (phone notification)");
// A: rate limit (second post right away)
await A.keyboard.press("Space");
check(!!(await until(A, () => window.__levi.phone.feed.sheetOpen, null, 8000)), "A snapped again: post sheet open");
await A.keyboard.press("Enter");
const limited = await until(
  A,
  () => {
    const t = document.querySelector(".fg-sheet .st")?.textContent ?? "";
    return t && !/Posting/.test(t) ? t : "";
  },
  null,
  15000,
);
console.log("A second post status:", limited);
await shot(A, "6_A_rate_limited");
check(/One post every 30 s/.test(limited ?? ""), `second post right away is refused: one post every 30 s (the sheet says "${limited}")`);
await A.keyboard.press("Escape");
const kept = await hasToast(A, /Kept private/);
console.log("A after Esc keep private:", await sheetOpen(A), (await toasts(A)).slice(-1));
check(!!kept && !(await sheetOpen(A)), "Esc keeps the second snap private");
// A views the feed: own post (delete menu)
check(!!(await openFeed(A)), "A: feed loaded");
await A.click(`${card} .fg-more`);
const menu = await until(A, (sel) => document.querySelector(sel + " .fg-menu.show")?.textContent, card, 5000);
await shot(A, "7_A_feed_own_menu");
console.log("A menu:", menu);
check(menu === "Delete", "A's own post offers Delete");
// B reports
await B.click(`${card} .fg-more`);
await until(B, (sel) => !!document.querySelector(sel + " .fg-menu.show"), card, 5000);
await shot(B, "8_B_menu");
const flagged = B.waitForResponse((r) => r.url().includes(`/api/feed/${id}/flag`), { timeout: 15000 * SLACK }).then(
  (r) => r.status(),
  () => 0,
);
await B.click(`${card} .fg-menu [data-m=report]`);
const reported = await until(B, () => [...document.querySelectorAll(".fg-gone")].some((e) => /Reported\. Hidden for you/.test(e.textContent)), null, 5000);
console.log("B after report:", await B.evaluate(() => document.querySelector(".fg-gone")?.textContent), "server said", await flagged);
check(!!reported && (await flagged) === 200, "B reported the post: hidden at once, server took the report");
// B reopens: reported post stays hidden for B, still visible for A
await key(B, "Escape", "home");
await key(B, "Digit3", "feed");
check(!!(await openFeed(B)), "B: feed reloaded");
const bIds = await postIds(B);
console.log("B posts after reopen:", bIds.length);
check(!bIds.includes(id), `the reported post stays hidden for B (${bIds.length} posts listed, ${before.length} before the test)`);
await key(A, "Escape", "home");
await key(A, "Digit3", "feed");
check(!!(await openFeed(A)), "A: feed reloaded");
const aIds = await postIds(A);
console.log("A posts after B's report:", aIds.length);
check(aIds.includes(id), "A still sees the post after B's report");
// offline: B drops the connection
await key(B, "Escape", "home");
await B.evaluate(() => window.__leviNet.client.stop());
await until(B, () => window.__leviNet.client.status === "offline", null, 5000);
await key(B, "Digit3", "selfie");
await key(B, "KeyG", "feed");
const offText = await until(
  B,
  () => {
    const t = document.querySelector(".ph-body")?.textContent ?? "";
    return /Offline/.test(t) ? t : "";
  },
  null,
  5000,
);
console.log("B offline feed:", offText);
await shot(B, "9_B_offline");
check(/Offline — the feed needs a connection/.test(offText ?? ""), "offline: the feed says it needs a connection");
await B.click(".fg-tabs [data-t=cam]");
await app(B, "selfie");
await B.keyboard.press("Space");
const snapped = await until(B, () => !!window.__levi.phone.lastShot, null, 10000);
console.log("B offline snap: postcard", !!snapped, "sheet", await sheetOpen(B), (await toasts(B)).slice(-1));
check(!!snapped && !(await sheetOpen(B)) && !!(await hasToast(B, /Snapped!/)), "offline: the snap is a private postcard, no post sheet");
// A deletes its post (also keeps the server's feed from growing run after run)
await A.click(`${card} .fg-more`);
await A.click(`${card} .fg-menu [data-m=del]`);
await A.click(`${card} .fg-menu [data-m=del]`); // "Delete? Tap again"
const deleted = await until(A, () => [...document.querySelectorAll(".fg-gone")].some((e) => /Deleted/.test(e.textContent)), null, 10000);
check(!!deleted, "A deleted its post");
// errors: the refused second post is a 429 the browser logs; anything else is a failure
console.log("errors A", A.errors, "B", B.errors);
const aErr = realErrors(A, /status of 429/),
  bErr = realErrors(B);
check(A.errors.filter((e) => /status of 429/.test(e)).length === 1, "exactly one 429 on A (the rate-limited post)");
check(aErr.length === 0, `A console errors besides the 429: ${JSON.stringify(aErr.slice(0, 4))}`);
check(bErr.length === 0, `B console errors: ${JSON.stringify(bErr.slice(0, 4))}`);
await finish(browser);
