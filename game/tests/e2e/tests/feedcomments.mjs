// Frostagram comments, two players: A posts a snap; B opens its comments and writes one (typing moves nothing);
// A gets a banner, sees B's comment under the post and, as the post's author, deletes it.
import { chromium } from "playwright";
import { GPU_ARGS, check, finish, until, shot, watchErrors, realErrors, boot, skipFlagOff } from "../lib.mjs";
const COMMENT = "Hyvä kuva! <b>kaamos</b> cool";
const browser = await chromium.launch({ args: GPU_ARGS });
const player = async () => {
  const page = watchErrors(await (await browser.newContext({ viewport: { width: 1100, height: 700 } })).newPage());
  await boot(page, { query: "&lowgfx=1", online: true });
  await page.evaluate(() => (window.__levi.phone.download = false));
  return page;
};
const [A, B] = await Promise.all([player(), player()]);
if (!(await A.evaluate(() => window.__levi.phone.feed.comments))) await skipFlagOff(browser, "feed_comments");

const appOf = (P) => P.evaluate(() => window.__levi.phone.app);
const openFeed = async (P) => {
  await P.evaluate(() => window.__levi.phone.open("feed"));
  return until(
    P,
    () =>
      window.__levi.phone.app === "feed" &&
      !!document.querySelector(".fg-list") &&
      !/Loading/.test(document.querySelector(".fg-end")?.textContent ?? "Loading"),
    null,
    15000,
  );
};

await A.evaluate(() => window.__levi.phone.open("selfie"));
await until(A, () => window.__levi.phone.app === "selfie", null, 8000);
await A.keyboard.press("Space");
check(!!(await until(A, () => window.__levi.phone.feed.sheetOpen, null, 10000)), "A snapped: post sheet open");
await A.keyboard.press("Enter");
const id = await until(A, () => !window.__levi.phone.feed.sheetOpen && (window.__levi.phone.feed.st.mine.slice(-1)[0] ?? 0), null, 20000);
check(id > 0, `A posted (post #${id})`);
const card = `.fg-post[data-id="${id}"]`;
// away from the phone: an open Frostagram counts its banners as read at once
await A.evaluate(() => window.__levi.phone.close());
check(!!(await openFeed(B)), "B: feed loaded");
const count = (P) => P.evaluate((sel) => document.querySelector(sel + " .fg-cmt span")?.textContent ?? null, card);
check((await count(B)) === "0", `B sees A's post with no comments (${await count(B)})`);
await B.click(`${card} .fg-cmt`);
const empty = await until(B, (sel) => document.querySelector(sel + " .fg-cmts.show .fg-cnone")?.textContent ?? "", card, 10000);
check(/No comments yet/.test(empty ?? ""), `B opened the thread: "${empty}"`);
check(!!(await until(B, () => document.activeElement?.closest(".fg-cin") != null, null, 5000)), "the comment box has the focus");
const pos0 = await B.evaluate(() => [window.__levi.state.player.x, window.__levi.state.player.z]);
await B.keyboard.type(COMMENT);
await B.keyboard.press("Enter");
const row = await until(B, (sel) => document.querySelector(sel + " .fg-c .t")?.textContent ?? "", card, 10000);
const pos1 = await B.evaluate(() => [window.__levi.state.player.x, window.__levi.state.player.z]);
console.log("B comment row:", row, "count", await count(B), "app", await appOf(B), "moved", pos0, pos1);
await shot(B, "1_B_commented");
check(row === `${await B.evaluate(() => window.__leviNet.id.nick)} (you)${COMMENT}`, "B's comment shows under the post as plain text, marked as B's");
check((await count(B)) === "1", "the post now counts 1 comment");
check((await appOf(B)) === "feed" && pos0.join() === pos1.join(), "typing the comment kept the phone open and moved nobody");

const banner = await until(
  A,
  () => [...window.__leviNotif.log, ...window.__leviNotif.items.map((x) => x.text)].find((t) => /commented on your photo/.test(t)) ?? "",
  null,
  15000,
);
console.log("A notifications:", await A.evaluate(() => [...window.__leviNotif.log]));
check(!!banner, `A was told: "${banner}"`);

check(!!(await openFeed(A)), "A: feed loaded");
check((await count(A)) === "1", "A sees 1 comment on the post");
await A.click(`${card} .fg-cmt`);
const seen = await until(A, (sel) => document.querySelector(sel + " .fg-cmts.show .fg-c .t span")?.textContent ?? "", card, 10000);
const x = await A.evaluate((sel) => document.querySelector(sel + " .fg-c .fg-cx")?.title, card);
await shot(A, "2_A_thread");
check(seen === COMMENT && x === "Delete", `A reads B's comment and may delete it as the post's author (${x})`);
await A.click(`${card} .fg-c .fg-cx`);
await A.click(`${card} .fg-c .fg-cx`);
const deleted = await until(A, (sel) => /Comment deleted/.test(document.querySelector(sel + " .fg-cmts")?.textContent ?? ""), card, 10000);
check(!!deleted && (await count(A)) === "0", "A deleted B's comment: the count is back to 0");

await A.click(`${card} .fg-more`);
await A.click(`${card} .fg-menu [data-m=del]`);
await A.click(`${card} .fg-menu [data-m=del]`);
check(!!(await until(A, () => [...document.querySelectorAll(".fg-gone")].some((e) => /Deleted/.test(e.textContent)), null, 10000)), "A deleted the post");

const aErr = realErrors(A),
  bErr = realErrors(B);
check(aErr.length === 0, `A console errors: ${JSON.stringify(aErr.slice(0, 4))}`);
check(bErr.length === 0, `B console errors: ${JSON.stringify(bErr.slice(0, 4))}`);
await finish(browser);
