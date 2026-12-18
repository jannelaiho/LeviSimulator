// Two online players in one room, each in their own vehicle of one kind, a few metres apart.
import { chromium } from "playwright";
import { GPU_ARGS, boot, until, watchErrors } from "../lib.mjs";

const enter = ([kind, skip]) => {
  const L = window.__levi;
  const p = L.state.player;
  const list = L.drive
    .takeables()
    .filter((t) => t.kind === kind)
    .sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z));
  const c = list[skip];
  if (!c) return null;
  L.commands.push({ type: "teleport", x: c.x + 2, z: c.z });
  L.commands.push({ type: "drive", cmd: { a: "enterProp", propId: c.id, kind: c.kind, x: c.x, z: c.z, yaw: c.yaw + Math.PI, color: c.color } });
  return { x: c.x, z: c.z };
};

/** Returns { browser, A, B, close }; A and B are pages. Throws when a player could not get into a vehicle. */
export async function openVehiclePair({ kind = "car", query = "" } = {}) {
  const browser = await chromium.launch({ args: GPU_ARGS });
  try {
    const player = async () => watchErrors(await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage());
    const [A, B] = await Promise.all([boot(await player(), { online: true, query }), boot(await player(), { online: true, query })]);
    for (const [i, page] of [A, B].entries()) {
      if (!(await page.evaluate(enter, [kind, i])) || !(await until(page, () => window.__levi.state.player.mode === "drive", null, 8000)))
        throw new Error(`openVehiclePair: player ${i + 1} could not get into a ${kind}`);
    }
    return { browser, A, B, close: () => browser.close() };
  } catch (e) {
    await browser.close();
    throw e;
  }
}
