import { readFileSync } from "node:fs";
import { loadWorker } from "./helpers/worker.mjs";

const { BOOK_DAYS, CHAT_KEEP_MS, CLOUD_KEEP_MS, DAY_KEEP_DAYS, DAY_MS, DAYS_KEEP, ERR_DAYS_KEEP, FB_KEEP, FEED_CAP } = await loadWorker(`
export { CLOUD_KEEP_MS } from "./src/cloudsave/proto.ts";
export { DAY_KEEP_DAYS } from "./src/dayrun/proto.ts";
export { BOOK_DAYS } from "./src/hut/proto.ts";
export { FEED_CAP } from "./src/net/feedProto.ts";
export { CHAT_KEEP_MS } from "./worker/chatKeep.ts";
export { DAY_MS } from "./worker/quota.ts";
export { ERR_DAYS_KEEP, FB_KEEP } from "./worker/stats.ts";
export { DAYS_KEEP } from "./worker/statsAgg.ts";
`);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};
const HOUR = 3_600_000;
const page = readFileSync(new URL("../public/privacy.html", import.meta.url), "utf8");
const says = (text, what) => ok(page.includes(text), `${what}: the page says "${text}"`);

says(`for ${CLOUD_KEEP_MS / HOUR / 24} days after you last used it`, "character backup");
says(`the last ${CHAT_KEEP_MS / HOUR} hours`, "chat");
says(`The newest ${FEED_CAP} photos are kept`, "photos");
says(`run of the day is kept for ${DAY_KEEP_DAYS} days and the hut’s guest book for ${BOOK_DAYS}.`, "run of the day and guest book");
says(`kept for ${DAYS_KEEP} days and errors for ${ERR_DAYS_KEEP}.`, "visits and errors");
says(`the newest ${FB_KEEP} messages`, "feedback");
ok(DAY_MS === 24 * HOUR && page.includes("for about a day when you do something that has a daily limit"), "network tag: the page says about a day");
ok(!/@[\w-]+\.\w/.test(page), "no email address on the page");
ok(readFileSync(new URL("../src/ui/screens.ts", import.meta.url), "utf8").includes('href="/privacy.html"'), "the fine print links to the page");

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
