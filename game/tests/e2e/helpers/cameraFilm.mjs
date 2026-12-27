import { installCameraTrace, installFixedCamera } from "./cameraTrace.mjs";
import { saveSheet } from "./devPage.mjs";
import { SEED_STEP_MS } from "./seededTrip.mjs";

const COLUMNS = 4;
const CELL_WIDTH = 420;

const seconds = (frame) => +((frame * SEED_STEP_MS) / 1000).toFixed(2);

/** Films what the player sees from the next frame on, or what a camera at `cam` sees, and saves it as one sheet. */
export async function filmCamera(page, file, { every, pictures }, cam = null) {
  if (cam) await page.evaluate(`(${installFixedCamera})(window, ${JSON.stringify(cam)})`);
  await page.evaluate(`(${installCameraTrace})(window)`);
  const cells = [];
  let trace;
  try {
    for (let i = 0; i < pictures; i++) {
      const frame = await page.evaluate(
        async (to) => {
          const film = window.__cameraTrace;
          await film.run(to - film.frame() - 1);
          return film.draw();
        },
        i * every + 1,
      );
      const jpg = await page.screenshot({ type: "jpeg", quality: 85, scale: "css", timeout: 120000 });
      cells.push(`<figure><img src="data:image/jpeg;base64,${jpg.toString("base64")}"><b>${seconds(frame).toFixed(2)} s</b></figure>`);
    }
  } finally {
    trace = await page.evaluate(() => {
      window.__fixedCamera?.remove();
      return window.__cameraTrace.stop();
    });
  }
  const rows = [];
  while (cells.length) rows.push(cells.splice(0, COLUMNS).join(""));
  await saveSheet(page.context().browser(), file, {
    width: COLUMNS * CELL_WIDTH,
    css: `section{display:flex}figure{margin:0;position:relative;width:${CELL_WIDTH}px}img{display:block;width:100%}b{position:absolute;left:4px;bottom:4px;padding:1px 4px;background:#000a}`,
    rows,
  });
  if (cam) return { fixed: cam };
  const { step, turn } = trace;
  return { step: { m: +step.m.toFixed(2), at: seconds(step.frame) }, turn: { deg: +turn.deg.toFixed(1), at: seconds(turn.frame) } };
}
