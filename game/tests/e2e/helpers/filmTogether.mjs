import { installFilmClock } from "./thumbsPage.mjs";

const SIM_HZ = 60;
const tickAll = (pages, ms) => Promise.all(pages.map((page) => page.evaluate((ms) => window.__film.tick(ms), ms)));

/** Pictures of the first page while the game clocks of all `pages` go forward by the same small steps; `during` runs beside them. */
export async function stepTogether(pages, { seconds, fps, during }) {
  const [page] = pages;
  const frames = [];
  const steps = Math.round(SIM_HZ / fps / 2);
  const draw = () =>
    page.evaluate(() => {
      window.__e2eDraw = 1;
    });
  const picture = (options) => page.screenshot({ type: "jpeg", scale: "css", ...options });
  let acting;
  let stopped;
  try {
    await Promise.all(pages.map((p) => p.evaluate(installFilmClock)));
    await Promise.all(pages.map((p) => p.evaluate((together) => window.__film.start({ together }), pages.length > 1)));
    await draw();
    await tickAll(pages, 1);
    await picture(); // the first picture still shows what was drawn before the film
    acting = Promise.allSettled([during?.()]);
    for (let i = 0; i < seconds * fps; i++) {
      for (let k = 1; k <= steps; k++) {
        if (k === steps) await draw();
        await tickAll(pages, 1000 / fps / steps);
      }
      frames.push(await picture({ quality: 80 }));
    }
  } finally {
    stopped = await Promise.allSettled(pages.map((p) => p.evaluate(() => (window.__film?.on ? window.__film.stop() : null))));
  }
  const failed = [...stopped, ...(await acting)].find((r) => r.status === "rejected");
  if (failed) throw failed.reason;
  return { frames, clocks: stopped[0].value };
}
