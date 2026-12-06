// Worn winter streets (src/world/streets.ts): the wear map is built and the road shader with the layer compiles
// and draws without an error, and the layer is rendering only: the ground height on roads (World.heightAt, which
// has the drawn road deck in it) is exactly what a build without the layer gives, and a player stands on it.
// SKIP unless `streets` is on (VITE_FLAGS=streets).
import { chromium } from "playwright";
import { GPU_ARGS, check, exception, finish, skipFlagOff, until, shot, watchErrors, checkNoErrors, boot } from "../lib.mjs";

/**
 * Road points with World.heightAt and the road deck, recorded on a build with STREETS_ENABLED off (main, 2026-12-06).
 * Record them again when the world data or the road deck (src/world/roadDeck.ts, roads.ts LIFT) changes.
 */
const GOLDEN = {
  "village main road": [-1680.7, -1804.7, 200.60194570225298, 0.124],
  "side street": [-1410.5, -1690.8, 203.12844268510483, 0.089],
  roundabout: [-1610.8, -1709, 201.2269156958309, 0.1],
  "bus stop": [-1536.9, -1678, 201.62908321737157, 0.054],
  "fell road": [300.9, -4.5, 450.8423830642361, 0.108],
  "road over a piste": [-677.5, -657.1, 345.77794326587144, 0.093],
  "hotel square": [-1412.8, -1827.5, 206.98546285603004, 0],
};

const browser = await chromium.launch({ args: GPU_ARGS });
try {
  const page = watchErrors(await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage());
  await boot(page);
  if (!(await page.evaluate(() => !!window.__leviStreets))) await skipFlagOff(browser, "streets");

  const info = await page.evaluate(() => {
    const S = window.__leviStreets;
    return { ...S.stats, map: !!S.uniforms.uStreetWear.value, on: S.uniforms.uStreetBox.value.w };
  });
  console.log("streets:", JSON.stringify(info));
  check(info.map && info.on === 1, "the wear map is built and the layer is on");
  check(info.res === 512 || info.res === 1024, `wear map ${info.res}² (512² on low graphics)`);
  check(
    info.junctions > 100 && info.crossings > 10 && info.busBays >= 1 && info.doors > 5,
    `junctions ${info.junctions}, crossings ${info.crossings}, bus bays ${info.busBays}, venue doors ${info.doors}`,
  );

  // heights at fixed road points: the same as without the layer, with the layer drawn and with it switched off
  const got = await page.evaluate((G) => {
    const W = window.__levi.world,
      U = window.__leviStreets.uniforms.uStreetBox.value;
    const read = () => Object.fromEntries(Object.entries(G).map(([k, [x, z]]) => [k, [W.heightAt(x, z), W.roadDeckAt(x, z)]]));
    const on = read();
    U.w = 0;
    const off = read();
    U.w = 1;
    return { on, off };
  }, GOLDEN);
  for (const [k, [, , h, deck]] of Object.entries(GOLDEN)) {
    const [hOn, dOn] = got.on[k];
    const [hOff] = got.off[k];
    check(
      Math.abs(hOn - h) < 1e-6 && Math.abs(dOn - deck) < 1e-6 && hOn === hOff,
      `${k}: ground ${hOn.toFixed(3)} m, deck ${dOn.toFixed(3)} m, as without the layer (${h.toFixed(3)}, ${deck.toFixed(3)})`,
    );
  }

  // stand on the village main road and draw it: the shader compiles, the player stands on the deck
  const [mx, mz] = GOLDEN["village main road"];
  await page.evaluate(([x, z]) => window.__levi.commands.push({ type: "teleport", x, z, yaw: 0.4 }), [mx, mz]);
  const stood = await until(
    page,
    ([x, z]) => {
      const p = window.__levi.state.player;
      return Math.hypot(p.x - x, p.z - z) < 0.5 && Math.abs(p.y - window.__levi.world.heightAt(p.x, p.z)) < 0.02 ? p.y : null;
    },
    [mx, mz],
    10000,
  );
  check(stood !== null, `standing on the main road at the deck height (y ${stood?.toFixed?.(3)})`);
  const drawn = await page.evaluate(
    () =>
      new Promise((res) => {
        let n = 0;
        const f = () => (++n < 10 ? requestAnimationFrame(f) : res(window.__levi.renderer.info.programs.length));
        requestAnimationFrame(f);
      }),
  );
  check(drawn > 0, `ten frames drawn on the road (${drawn} shader programs)`);
  await shot(page, "mainroad");
  checkNoErrors("streets", page);
  await finish(browser);
} catch (e) {
  await exception(e);
}
