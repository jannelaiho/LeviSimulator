// Two players load a place pack's build and meet. Run through tools/smoke-place.sh, which starts that pack's Worker.
import { chromium } from "playwright";
import { GPU_ARGS, check, checkNoErrors, finish, startQuiet, until, watchErrors } from "./lib.mjs";

const browser = await chromium.launch({ args: GPU_ARGS });
try {
  const open = async () => watchErrors(await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage());
  const [A, B] = await Promise.all([open().then((p) => startQuiet(p, { online: true })), open().then((p) => startQuiet(p, { online: true }))]);
  console.log("title:", await A.title());
  const idA = await A.evaluate(() => window.__leviNet.selfId);
  const idB = await B.evaluate(() => window.__leviNet.selfId);
  const sees = (id) => window.__leviNet.remotes.map.has(id);
  check(!!(await until(A, sees, idB, 30000)), `player ${idA} sees player ${idB}`);
  check(!!(await until(B, sees, idA, 30000)), `player ${idB} sees player ${idA}`);
  checkNoErrors("A", A);
  checkNoErrors("B", B);
} finally {
  await browser.close();
}
finish();
