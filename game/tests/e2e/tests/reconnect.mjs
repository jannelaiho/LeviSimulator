// e2e: reconnect low
// covers: game/src/net/resume.ts
// covers: game/src/net/client.ts
// Multiplayer reconnect: a dropped connection resumes the same player with nobody seeing them leave; a closed
// page leaves at once; a player who never comes back leaves when the room's grace runs out.
import { chromium } from "playwright";
import { GPU_ARGS, boot, check, checkNoErrors, exception, finish, sleep, untilNode, watchErrors } from "../lib.mjs";

const GRACE_MS = 30_000;
const browser = await chromium.launch({ args: GPU_ARGS });
try {
  const ctx = () => browser.newContext({ viewport: { width: 900, height: 560 } });
  const open = async () => {
    const p = watchErrors(await (await ctx()).newPage());
    return boot(p, { query: "&lowgfx=1", online: true });
  };
  const [A, B] = await Promise.all([open(), open()]);
  const sees = (P, id) => P.evaluate((id) => window.__leviNet.remotes.map.has(id), id);
  const log = (P) => P.evaluate(() => document.querySelector(".net-chat")?.textContent ?? "");
  const toasts = (P) => P.evaluate(() => [...document.querySelectorAll(".toast")].map((t) => t.textContent).join(" | "));
  const idA = await A.evaluate(() => window.__leviNet.selfId);
  const idB = await B.evaluate(() => window.__leviNet.selfId);
  check(!!(await untilNode(async () => (await sees(A, idB)) && (await sees(B, idA)), 20000)), `A (${idA}) and B (${idB}) see each other`);

  // 1. B's connection drops (the socket dies as on a network change) and B reconnects by itself
  const logA0 = await log(A);
  await B.evaluate(() => window.__leviNet.client.ws.close(4000));
  let gapA = false,
    gapB = false;
  const back = await untilNode(
    async () => {
      if (!(await sees(A, idB))) gapA = true;
      if (!(await sees(B, idA))) gapB = true;
      return B.evaluate(() => window.__leviNet.client.status === "online" && window.__leviNet.resumed);
    },
    15000,
    50,
  );
  check(!!back, "B is back online and the room says it resumed B's place");
  check((await B.evaluate(() => window.__leviNet.selfId)) === idB, "B keeps the same player id");
  check(!gapA, "A never stops seeing B while B reconnects");
  check(!gapB, "B keeps drawing A while it reconnects");
  const logA1 = (await log(A)).slice(logA0.length);
  check(!/flew home|arrived in Sirkka/.test(logA1), `A's chat has no leave or arrival for the drop: ${JSON.stringify(logA1)}`);
  check(!/Lost the connection/.test(await toasts(B)), "a short drop shows B no lost-connection toast");

  // 2. chat said while B is away reaches B when it comes back, once
  await B.evaluate(() => {
    const c = window.__leviNet.client;
    c.stopped = true;
    c.ws.close(4000);
  });
  await sleep(300);
  await A.evaluate(() => window.__leviNet.client.send(["c", "said while you were away"]));
  await sleep(500);
  await B.evaluate(() => window.__leviNet.client.start(window.__leviNet.client.room));
  check(
    !!(await untilNode(() => B.evaluate(() => window.__leviNet.client.status === "online" && window.__leviNet.selfId > 0), 15000)),
    "B reconnects after a longer pause",
  );
  const missed = await untilNode(async () => ((await log(B)).match(/said while you were away/g) ?? []).length, 5000);
  check(missed === 1, `B gets the chat line it missed exactly once (${missed})`);
  check(!/flew home/.test((await log(A)).slice(logA0.length)), "A still saw no leave for B");

  // 3. a player who drops and never comes back leaves when the grace runs out, not before
  await B.evaluate(() => {
    const c = window.__leviNet.client;
    c.stopped = true;
    c.ws.close(4000);
  });
  const t0 = Date.now();
  await sleep(GRACE_MS / 2);
  check(await sees(A, idB), "halfway through the grace A still sees B");
  const gone = await untilNode(async () => !(await sees(A, idB)), 25000, 250);
  const took = Date.now() - t0;
  check(!!gone && took >= GRACE_MS - 1000, `B leaves A's world when the grace is over (${(took / 1000).toFixed(1)} s)`);
  check(/flew home/.test(await log(A)), "A's chat says B flew home");

  // 4. B comes back after that: a fresh arrival; then B closes the page and leaves at once
  await B.evaluate(() => window.__leviNet.client.start(window.__leviNet.client.room));
  check(!!(await untilNode(() => B.evaluate(() => window.__leviNet.client.status === "online"), 15000)), "B can join again");
  const idB2 = await B.evaluate(() => window.__leviNet.selfId);
  check(!(await B.evaluate(() => window.__leviNet.resumed)), "joining after the grace is a new arrival, not a resume");
  check(!!(await untilNode(() => sees(A, idB2), 10000)), "A sees B again");
  checkNoErrors("A", A);
  checkNoErrors("B", B);
  // a closing tab runs its pagehide handler, which says goodbye
  await B.close({ runBeforeUnload: true });
  const t1 = Date.now();
  check(!!(await untilNode(async () => !(await sees(A, idB2)), 10000, 100)), `closing B's page removes B at once (${Date.now() - t1} ms)`);
} catch (e) {
  await exception(e);
}
await finish(browser);
