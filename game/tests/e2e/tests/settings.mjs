// The Sound & settings panel and Help on a desktop window of 1280×720: the panel fits on the screen, Esc, the
import { chromium } from "playwright";
import { GPU_ARGS, check, exception, finish, until, shot, watchErrors, checkNoErrors, boot } from "../lib.mjs";
const browser = await chromium.launch({ args: GPU_ARGS });

const contrast = (root) => {
  const rgba = (c) => {
    const p = c.match(/[\d.]+/g).map(Number);
    return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1];
  };
  const over = (top, bottom) => top.map((v, i) => (i < 3 ? v * top[3] + bottom[i] * (1 - top[3]) : 1));
  const lum = (c) => {
    const f = (v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
  };
  const behind = (el) => {
    const layers = [];
    for (let e = el; e; e = e.parentElement) {
      const c = rgba(getComputedStyle(e).backgroundColor);
      if (c[3] > 0) layers.push(c);
      if (c[3] >= 1) break;
    }
    return layers.reduceRight((acc, l) => (acc ? over(l, acc) : l), null);
  };
  const out = [];
  for (const el of [root, ...root.querySelectorAll("*")]) {
    const own = el.tagName === "SELECT" ? el.selectedOptions[0]?.text : el.tagName === "OPTION" ? el.text : "";
    const text = (
      own ||
      [...el.childNodes]
        .filter((n) => n.nodeType === 3)
        .map((n) => n.textContent.trim())
        .join(" ")
    ).trim();
    if (!text) continue;
    const cs = getComputedStyle(el);
    const bg = behind(el);
    const fg = over(rgba(cs.color), bg ?? [0, 0, 0, 1]);
    const [a, b] = [lum(fg), lum(bg ?? [0, 0, 0, 1])];
    const large = parseFloat(cs.fontSize) >= 24 || (Number(cs.fontWeight) >= 700 && parseFloat(cs.fontSize) >= 18.66);
    out.push({
      where: `${el.parentElement?.className ?? ""} > ${el.tagName.toLowerCase()}.${el.className}`,
      text: text.slice(0, 30),
      fg: cs.color,
      bg: bg ? `rgb(${bg.slice(0, 3).map(Math.round).join(",")})` : "none",
      ratio: bg ? (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05) : 0,
      need: large ? 3 : 4.5,
    });
  }
  return out;
};

try {
  const page = watchErrors(await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage());
  await boot(page);
  const open = () => page.evaluate(() => document.querySelector(".snd-panel").classList.contains("show"));
  const helpOpen = () => page.evaluate(() => !!document.querySelector(".overlay.help.show"));
  const focusInPanel = () => page.evaluate(() => !!document.activeElement?.closest(".snd-panel, .snd-btn"));

  check(
    await page.evaluate(() => {
      const btn = document.querySelector(".snd-btn");
      return btn?.getAttribute("aria-label") === "Sound & settings" && !!btn.querySelector('[data-icon="settings"]');
    }),
    "the settings button uses a labelled settings icon",
  );
  await page.click(".snd-btn");
  check(await open(), "the speaker button opens Sound & settings");
  const releaseVersion = process.env.VITE_RELEASE_VERSION?.trim();
  const expectedVersion = releaseVersion ? `Version ${releaseVersion}` : "Unreleased build";
  check(
    await page.locator(".snd-version").evaluate((el, expected) => {
      const panel = el.closest(".snd-panel");
      return el.textContent === expected && panel && el.getBoundingClientRect().bottom <= panel.getBoundingClientRect().bottom;
    }, expectedVersion),
    "the settings panel shows the build version without scrolling",
  );
  const box = await page.evaluate(() => {
    const r = document.querySelector(".snd-panel").getBoundingClientRect();
    return { top: r.top, bottom: r.bottom, width: r.width, h: innerHeight };
  });
  check(box.top >= 0 && box.bottom <= box.h, `the panel fits in the window (top ${box.top.toFixed(0)}, bottom ${box.bottom.toFixed(0)} of ${box.h})`);
  check(box.width <= 400, `the panel leaves the game visible beside it (${box.width.toFixed(0)} px wide)`);
  await shot(page, "panel");

  const low = (await page.evaluate(contrast, await page.$(".snd-panel"))).filter((t) => t.ratio < t.need);
  for (const t of low) console.log(`  low contrast ${t.ratio.toFixed(2)}: "${t.text}" ${t.where} ${t.fg} on ${t.bg}`);
  check(low.length === 0, `every text in the panel reads at AA contrast (${low.length} below)`);

  await page.keyboard.press("Escape");
  check(!(await open()), "Esc closes the panel");
  await page.click(".snd-btn");
  await page.focus(".snd-panel select");
  await page.keyboard.press("Escape");
  check(!(await open()) && !(await focusInPanel()), "Esc closes the panel with a select focused and takes the focus out of it");
  await page.keyboard.press("KeyH");
  check(!!(await until(page, () => !!document.querySelector(".overlay.help.show"), null, 3000)), "H opens Help after the panel closed by Esc");
  await shot(page, "help");
  const lowHelp = (await page.evaluate(contrast, await page.$(".overlay.help .card"))).filter((t) => t.ratio < t.need);
  for (const t of lowHelp) console.log(`  low contrast ${t.ratio.toFixed(2)}: "${t.text}" ${t.where} ${t.fg} on ${t.bg}`);
  check(lowHelp.length === 0, `every text in Help reads at AA contrast (${lowHelp.length} below)`);
  await page.keyboard.press("Escape");
  check(!(await helpOpen()), "Esc closes Help");

  await page.click(".snd-btn");
  await page.keyboard.press("KeyH");
  check(
    !!(await until(page, () => document.querySelector(".overlay.help.show") && !document.querySelector(".snd-panel.show"), null, 3000)),
    "opening Help closes Sound & settings",
  );
  await page.keyboard.press("Escape");

  await page.click(".snd-btn");
  await page.click(".snd-btn");
  check(!(await open()) && !(await focusInPanel()), "the speaker button closes the panel and keeps no focus");
  await page.keyboard.press("Space");
  check(!(await open()), "Space after closing does not reopen the panel");
  await page.keyboard.press("KeyH");
  check(!!(await until(page, () => !!document.querySelector(".overlay.help.show"), null, 3000)), "H opens Help after the panel closed by its button");
  await page.mouse.click(640, 360);
  check(!!(await until(page, () => !document.querySelector(".overlay.help.show"), null, 3000)), "a click closes Help");

  await page.click(".snd-btn");
  const slider = await page.$(".snd-panel [data-k=master]").then((h) => h.boundingBox());
  await page.mouse.move(slider.x + slider.width / 2, slider.y + slider.height / 2);
  await page.mouse.down();
  await page.mouse.move(slider.x + slider.width / 2 - 20, slider.y + slider.height / 2, { steps: 4 });
  await page.mouse.up();
  check(!(await focusInPanel()), "a slider dragged with the mouse lets go of the focus");
  await page.click(".snd-panel [data-k=muted]");
  await page.click(".snd-panel [data-k=muted]");
  check(!(await focusInPanel()), "a box ticked with the mouse lets go of the focus");
  const select = ".snd-panel .extra label:not(.gfx-q) > select";
  await page.click(select);
  const other = await page.$eval(select, (s) => [...s.options].find((o) => !o.selected).value);
  await page.selectOption(select, other);
  check(!(await focusInPanel()), "a choice picked with the mouse lets go of the focus");
  const from = await page.evaluate(() => ({ x: window.__levi.state.player.x, z: window.__levi.state.player.z }));
  await page.keyboard.down("KeyW");
  const walked = await until(page, (f) => Math.hypot(window.__levi.state.player.x - f.x, window.__levi.state.player.z - f.z) > 0.5, from, 5000);
  await page.keyboard.up("KeyW");
  check(!!walked && (await open()), "W walks with the panel still open after using its controls");
  await page.focus(".snd-panel [data-k=master]");
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowLeft");
  check(await page.evaluate(() => document.activeElement?.dataset.k === "master"), "a slider moved with the arrow keys keeps the focus");

  await page.click(".snd-panel h4");
  check(await open(), "a click inside the panel leaves it open");
  await page.mouse.click(640, 200);
  check(!(await open()), "a click outside the panel closes it");
  checkNoErrors("settings", page);
} catch (e) {
  await exception(e);
}
await finish(browser);
