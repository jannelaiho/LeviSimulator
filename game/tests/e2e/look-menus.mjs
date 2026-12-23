// Menu pictures: every common menu and HUD state, on desktop and phone, in every art style players can pick, with the layout faults of each.
//   sh tests/e2e/gate.sh node tests/e2e/look-menus.mjs <out dir> [--style today|<id>]... [--device desktop|phone]... [--only state]... [--film state]... [--base url] [--webkit]
// --film shows how that menu opens and closes, in <style>/<device>-<state>-film.jpg, and takes no picture that --only does not name.
// --webkit takes them in Safari's engine, to set beside a run without it. Without --base it builds the game and serves it offline itself. Writes <style>/<device>-<state>.jpg, index.html and report.md.
// Exits 1 when a state could not be opened or the page logged an error; layout faults alone do not fail the run.
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs, stripVTControlCharacters } from "node:util";
import { chromium, webkit } from "playwright";
import { fakePointerLock } from "./helpers/pointerLock.mjs";
import { GPU_ARGS, SOFTWARE, realErrors, setClock, skipIntro, startNew, suppressDraws, until, waitTitle, watchErrors } from "./lib.mjs";
import { auditLayout } from "./look-menus-audit.mjs";
import { screenStates } from "./look-menus-screens.mjs";
import { filmMenu } from "./look-menus-film.mjs";

const GAME = path.join(path.dirname(fileURLToPath(import.meta.url)), "../..");
const DEVICES = {
  desktop: { viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 },
  phone: { viewport: { width: 844, height: 390 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
};
const SQUARE = { x: -1336.5, z: -1662 };

const styleLines = [...fs.readFileSync(path.join(GAME, "src/art/styles.ts"), "utf8").matchAll(/\{ id: "(\w+)", name: "[^"]+", ready: (\w+)/g)];
const styleIds = styleLines.map((m) => m[1]);

// the phone's own list, so a new app is pictured too and none is asked for that the phone does not have
const appUnion = /^type App =([^;]+);/m.exec(fs.readFileSync(path.join(GAME, "src/player/phone.ts"), "utf8"))?.[1];
if (!appUnion) throw new Error("look-menus: no `type App = ...;` in src/player/phone.ts");
const APPS = [...appUnion.matchAll(/"(\w+)"/g)].map((m) => m[1]);

const { values: opt, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    style: { type: "string", multiple: true },
    device: { type: "string", multiple: true },
    only: { type: "string", multiple: true },
    film: { type: "string", multiple: true, default: [] },
    base: { type: "string" },
    webkit: { type: "boolean" },
  },
});
const out = positionals[0];
const styles = opt.style ?? styleLines.filter((m) => m[2] === "true").map((m) => m[1]);
const devices = opt.device ?? Object.keys(DEVICES);
async function serve() {
  const child = spawn("sh", ["tests/e2e/look-serve.sh"], { cwd: GAME, stdio: ["ignore", "pipe", "inherit"] });
  const stop = () => child.kill("SIGTERM");
  process.on("exit", stop);
  const url = await new Promise((resolve, reject) => {
    let text = "";
    child.stdout.on("data", (d) => {
      text += d;
      // vite colours the port, so the escape codes would split the address
      const found = /http:\/\/127\.0\.0\.1:\d+/.exec(stripVTControlCharacters(text));
      if (found) resolve(found[0]);
    });
    child.on("exit", (code) => reject(new Error(`look-serve.sh ended with ${code} before it served`)));
  });
  return { url, stop };
}

const key = (page, code, type) =>
  page.evaluate(([code, type]) => void document.body.dispatchEvent(new KeyboardEvent(type, { code, key: code, bubbles: true })), [code, type]);
const openTouchMenu = (page) => page.locator(".tc .tc-menu").tap({ timeout: 10000 });
const openGear = (page) => page.locator(".tc-top .b", { hasText: "Gear and emotes" }).tap({ timeout: 5000 });
const press = async (page, code) => {
  await key(page, code, "keydown");
  await key(page, code, "keyup");
};
const shown = (selector) => (page) =>
  page.evaluate((s) => !!document.querySelector(s)?.checkVisibility({ visibilityProperty: true, opacityProperty: true }), selector);
const marked = (name) => (page) => page.evaluate((n) => document.documentElement.classList.contains(n), name);
const click = (page, selector) => page.evaluate((s) => document.querySelector(s).click(), selector);
// these two sit in the pause menu, or inside Settings in builds from before Settings had groups
const extra = (inSettings, label) => (page) =>
  page.evaluate(
    ([selector, label]) => {
      const old = document.querySelector(selector);
      if (old) {
        document.querySelector(".snd-btn").click();
        return void old.click();
      }
      window.__levi.gameMenu.show();
      const entry = [...document.querySelectorAll(".gm button")].find((b) => b.textContent.startsWith(label));
      if (!entry) throw new Error(`no "${label}" in the pause menu or Settings`);
      entry.click();
    },
    [inSettings, label],
  );
const MENUS = {
  map: ".map2",
  Controls: ".overlay.help.show",
  "pause menu": ".gm.show",
  Settings: ".snd-panel.show",
  Today: ".today.show",
  "day list": ".ev-panel.show",
  "day so far": ".recap.show",
  phone: ".ph.show",
  camera: ".ph-sf.show",
  chat: ".net-chat-in input",
};
const openMenus = (page) =>
  page.evaluate((menus) => {
    const up = Object.entries(menus)
      .filter(([, s]) => document.querySelector(s)?.checkVisibility({ visibilityProperty: true, opacityProperty: true }))
      .map(([name]) => name);
    const root = document.documentElement.classList;
    for (const name of ["wheel-open", "choice-open", "tc-menu-open"]) if (root.contains(name)) up.push(name.replace("-open", ""));
    return up.join(", ");
  }, MENUS);
const vehicle = (kind) => async (page) => {
  await page.evaluate((k) => window.__levi.setup.vehicle(k), kind);
};
const leaveVehicle = async (page) => {
  await page.evaluate(() => window.__levi.commands.push({ type: "drive", cmd: { a: "exit" } }));
  if (!(await until(page, () => window.__levi.state.player.mode === "walk", null, 5000))) throw new Error("still in the vehicle");
};
const driving = (page) => page.evaluate(() => window.__levi.state.player.mode !== "walk");

// every state closes itself, so one that fails does not spoil the next; `before` is what must be up before the menu itself opens
function playStates(phone) {
  const act = async (page, selector, code) => (phone ? page.locator(selector).tap({ timeout: 10000 }) : press(page, code));
  return [
    { name: "hud", world: true },
    { name: "map", open: (p) => press(p, "KeyM"), is: shown(".map2"), close: (p) => press(p, "KeyM") },
    {
      name: "map-legend",
      before: async (p) => {
        await press(p, "KeyM");
        // open already on a desktop, shut on a phone
        if (await shown(".map2-legend.show")(p)) await click(p, ".map2-keybtn");
      },
      open: (p) => click(p, ".map2-keybtn"),
      is: shown(".map2-legend.show"),
      close: (p) => press(p, "KeyM"),
    },
    {
      name: "day-list",
      open: (p) => press(p, "KeyJ"),
      is: shown(".ev-panel.show"),
      close: (p) => (phone ? p.locator(".ev-x").tap({ timeout: 60000 }) : p.locator(".ev-x").click({ timeout: 60000 })),
    },
    { name: "controls", open: (p) => press(p, "KeyH"), is: shown(".overlay.help.show"), close: (p) => press(p, "KeyH") },
    { name: "pause", open: (p) => p.evaluate(() => void window.__levi.gameMenu.show()), is: shown(".gm.show"), close: (p) => press(p, "Escape") },
    {
      name: "settings",
      open: (p) => click(p, ".snd-btn"),
      is: shown(".snd-panel.show"),
      scroll: ".snd-panel.show .snd-body, .snd-panel.show",
      tabs: ".snd-panel .snd-tabs button",
      close: (p) => click(p, ".snd-btn"),
    },
    {
      name: "today",
      open: extra(".snd-panel .today-open", "Today"),
      is: shown(".today.show"),
      close: (p) => press(p, "Escape"),
    },
    {
      name: "day-so-far",
      open: extra(".snd-panel .recap-open", "Day so far"),
      is: shown(".recap.show"),
      close: (p) => press(p, "Escape"),
    },
    ...APPS.map((app) => ({
      name: `app-${app}`,
      open: async (p) => {
        const opened = await p.evaluate((a) => window.__levi.setup.app(a), app);
        if (opened !== true) throw new Error(opened);
      },
      is: shown(app === "selfie" ? ".ph-sf.show" : ".ph.show"),
      scroll: ".ph.show .ph-body",
      world: app === "selfie",
      close: (p) => p.evaluate(() => void window.__levi.setup.closeApp()),
    })),
    {
      name: "guide-entry",
      before: async (p) => {
        const opened = await p.evaluate(() => window.__levi.setup.app("guide"));
        if (opened !== true) throw new Error(opened);
        // the guide opens at the entry it was left at
        if (await shown(".gd-acts")(p)) await click(p, ".ph.show [data-back]");
      },
      open: (p) => click(p, '[data-g="lesson"]'),
      is: shown(".ph.show .gd-acts"),
      close: (p) => p.evaluate(() => void window.__levi.setup.closeApp()),
    },
    {
      name: "wheel",
      before: phone ? openTouchMenu : undefined,
      open: (p) => (phone ? openGear(p) : key(p, "Tab", "keydown")),
      is: marked("wheel-open"),
      close: async (p) => (phone ? press(p, "Escape") : key(p, "Tab", "keyup")),
    },
    ...(phone
      ? [
          {
            name: "touch-menu",
            open: openTouchMenu,
            is: marked("tc-menu-open"),
            close: (p) => p.locator(".tc .tc-menu").tap(),
          },
        ]
      : [
          {
            name: "chat",
            open: (p) => press(p, "Enter"),
            is: (p) => p.evaluate(() => document.activeElement?.tagName === "INPUT"),
            close: (p) =>
              p.evaluate(() => void document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true }))),
          },
        ]),
    { name: "driving-car", world: true, open: vehicle("car"), is: driving, settle: 2500, close: leaveVehicle },
    { name: "driving-snowmobile", world: true, open: vehicle("snowmobile"), is: driving, settle: 2500, close: leaveVehicle },
    {
      name: "bar-order",
      world: true,
      open: async (p) => {
        const entered = await p.evaluate(() => window.__levi.setup.interior("v12", "bar"));
        if (entered !== true) throw new Error(entered);
        await until(p, () => !window.__levi.interiors.busy, null, 10000);
        await p.waitForTimeout(800);
        await act(p, ".tc .tc-e", "KeyE");
      },
      is: marked("choice-open"),
      close: async (p) => {
        await press(p, "Escape");
        await p.evaluate(() => window.__levi.commands.push({ type: "leave" }));
        if (!(await until(p, () => !window.__levi.state.interior, null, 10000))) throw new Error("still in the bar");
      },
    },
    ...screenStates({ phone, home: SQUARE, press }),
  ];
}

const STATES = ["title", "creator", "title-saved", ...new Set([...playStates(false), ...playStates(true)].map((s) => s.name))];
const unknown = opt.only?.filter((name) => !STATES.includes(name)) ?? [];
if (unknown.length) console.error(`no state called ${unknown.join(", ")}: ${STATES.join(", ")}`);
// what is drawn in the 3D view does not stand still while the pictures are taken
const FILMS = [...new Set(devices.flatMap((d) => playStates(d === "phone").filter((s) => s.open && !s.world)).map((s) => s.name))];
const unfilmed = opt.film.filter((name) => !FILMS.includes(name));
if (unfilmed.length) console.error(`no film of ${unfilmed.join(", ")} on ${devices.join(" or ")}: ${FILMS.join(", ")}`);
if (!out || unknown.length || unfilmed.length || styles.some((s) => s !== "today" && !styleIds.includes(s)) || devices.some((d) => !(d in DEVICES))) {
  console.error(
    `usage: node tests/e2e/look-menus.mjs <out dir> [--style today|${styleIds.join("|")}]... [--device desktop|phone]... [--only state]... [--film state]... [--base url] [--webkit]`,
  );
  process.exit(2);
}

async function draw(page) {
  if (!SOFTWARE) return;
  const drawn = await page.evaluate(() => {
    window.__e2eDraw = 1;
    return new Promise((done) => {
      const t0 = performance.now();
      const wait = () => (window.__e2eDraw === 0 || performance.now() - t0 > 60000 ? done(window.__e2eDraw === 0) : setTimeout(wait, 50));
      wait();
    });
  });
  if (!drawn) throw new Error("no frame was drawn in 60 s");
}

// on software WebGL the screenshot after a fresh frame costs seconds, so a menu lies over the frame drawn before it
async function picture(page, dir, name, { settle = 500, world = false } = {}) {
  await page.waitForTimeout(settle);
  if (world) await draw(page);
  const file = `${dir}-${name}.jpg`;
  await page.screenshot({ path: path.join(out, file), type: "jpeg", quality: 85, timeout: 90000 });
  return file;
}

async function run(browser, base, style, device, results) {
  const phone = device === "phone";
  const ctx = await browser.newContext(DEVICES[device]);
  const page = watchErrors(await ctx.newPage());
  page.setDefaultTimeout(120000);
  await page.addInitScript(() => {
    localStorage.setItem("levi.airport.played", "1");
    localStorage.setItem("levisim.gfx", "low");
  });
  await suppressDraws(page);
  if (SOFTWARE) await page.addInitScript(fakePointerLock);
  fs.mkdirSync(path.join(out, style), { recursive: true });
  const dir = `${style}/${device}`;
  const wanted = (name) => (opt.only ? opt.only.includes(name) : !opt.film.length);

  let drawn = false;
  const filmed = async ({ name, before, open, is, close }) => {
    const result = { style, device, name: `${name}-film` };
    results.push(result);
    let closed = false;
    try {
      const up = await openMenus(page);
      if (up) result.error = `${up} still open from before`;
      if (!drawn) await draw(page);
      drawn = true;
      await before?.(page);
      result.file = `${dir}-${name}-film.jpg`;
      const opened = await filmMenu(browser, page, {
        file: path.join(out, result.file),
        title: `${style} ${device} ${name}${opt.webkit ? " (WebKit)" : ""}`,
        open,
        is,
        close: async (p) => {
          closed = true;
          await close(p);
        },
      });
      if (!opened) result.error ??= "did not open";
    } catch (e) {
      result.error ??= String(e.message ?? e).split("\n")[0];
      if (result.file && !fs.existsSync(path.join(out, result.file))) delete result.file;
    }
    try {
      if (!closed) await close(page);
      await page.waitForTimeout(200);
      const left = await openMenus(page);
      if (left) result.error ??= `did not close: ${left}`;
    } catch (e) {
      result.error ??= `did not close: ${String(e.message ?? e).split("\n")[0]}`;
    }
    console.log(`${style} ${device} ${name} film${result.error ? ` FAILED: ${result.error}` : ""}`);
  };
  const take = async (state) => {
    if (opt.film.includes(state.name)) await filmed(state);
    if (!wanted(state.name)) return;
    const { name, before: prepare, open, is, close, scroll, tabs, settle, world } = state;
    const result = { style, device, name };
    results.push(result);
    try {
      const before = await openMenus(page);
      if (before) result.error = `${before} still open from before`;
      await prepare?.(page);
      await open?.(page);
      if (is && !(await is(page))) {
        await page.waitForTimeout(1500);
        if (!(await is(page))) result.error = "did not open";
      }
      result.file = await picture(page, dir, name, { settle, world: world || !drawn });
      drawn = true;
      result.faults = await page.evaluate(auditLayout, { phone });
      const more =
        scroll &&
        (await page.evaluate((s) => {
          const el = document.querySelector(s);
          if (!el || el.scrollHeight <= el.clientHeight + 4) return false;
          el.scrollTop = el.scrollHeight;
          return true;
        }, scroll));
      if (more) result.end = await picture(page, dir, `${name}-end`);
      const count = tabs ? await page.locator(tabs).count() : 0;
      for (let i = 1; i < count; i++) {
        const label = await page.evaluate(
          ([s, i]) => {
            const tab = document.querySelectorAll(s)[i];
            tab.click();
            return tab.textContent.trim().toLowerCase();
          },
          [tabs, i],
        );
        const sub = { style, device, name: `${name}-${label}` };
        results.push(sub);
        sub.file = await picture(page, dir, sub.name);
        sub.faults = await page.evaluate(auditLayout, { phone });
      }
    } catch (e) {
      result.error = String(e.message ?? e).split("\n")[0];
    }
    try {
      await close?.(page);
      await page.waitForTimeout(200);
      // the title and the creator are no menus of the list, so they pass
      const left = await openMenus(page);
      if (left) result.error ??= `did not close: ${left}`;
    } catch (e) {
      result.error ??= `did not close: ${String(e.message ?? e).split("\n")[0]}`;
    }
    console.log(`${style} ${device} ${name}${result.error ? ` FAILED: ${result.error}` : ""}`);
  };

  try {
    await page.goto(`${base}/?debug&noairport&season=off&wx=calm&date=2027-02-20T12:00&style=${style}`);
    await waitTitle(page);
    await take({ name: "title", settle: 1500, world: true });
    await take({
      name: "creator",
      open: (p) => click(p, ".pf-acts [data-k=new], .pf-card.add"),
      is: shown("input[data-k=name]"),
      settle: 1500,
      world: true,
      close: (p) =>
        p.evaluate(() => [...document.querySelectorAll("button")].find((b) => /^(Cancel|Back)/.test(b.textContent) && b.checkVisibility())?.click()),
    });
    await startNew(page);
    if (!(await skipIntro(page, { synthetic: phone }))) throw new Error("the HUD never came up");
    const active = await page.evaluate(() => document.documentElement.dataset.art ?? "today");
    if (active !== style) throw new Error(`asked for the ${style} style, the game shows ${active}`);
    await setClock(page, "12:00");
    await page.evaluate((at) => window.__levi.commands.push({ type: "teleport", ...at }), SQUARE);
    await page.waitForTimeout(2000);
    for (const state of playStates(phone)) await take(state);
    if (wanted("title-saved")) {
      await page.reload();
      await waitTitle(page);
      await take({ name: "title-saved", settle: 1500, world: true });
    }
  } catch (e) {
    results.push({ style, device, name: "run", error: String(e.message ?? e).split("\n")[0] });
    console.log(`${style} ${device} FAILED: ${e.message}`);
  }
  const errors = realErrors(page, /status of 502|Ignored attempt to cancel a touch/);
  if (errors.length) results.push({ style, device, name: "page errors", error: errors.slice(0, 5).join(" | ") });
  await ctx.close().catch(() => {});
}

const KINDS = {
  small: "text under 11 px",
  cut: "text cut off",
  tails: "letters cut off at the bottom",
  targets: "tap targets under 40 px",
  overlaps: "overlapping plates",
  contrast: "text under 4.5:1 (3:1 from 24 px)",
  unmeasured: "texts whose contrast cannot be measured (on a picture plate, over the 3D view or fading)",
};

function report(results, finished) {
  const md = ["# Menu pictures", ""];
  const planned = styles.length * devices.length;
  if (finished < planned) md.push(`**The run did not finish: ${finished} of ${planned} style and device pairs.**`, "");
  const failed = results.filter((r) => r.error);
  if (failed.length) md.push("## Not opened or broken", "");
  else if (finished === planned) md.push("Every state opened and the pages logged no errors.", "");
  for (const r of failed) md.push(`- ${r.style} ${r.device} ${r.name}: ${r.error}`);
  const huds = new Map();
  for (const r of results) if (r.name === "hud" && r.faults) huds.set(`${r.style}/${r.device}`, r.faults);
  for (const r of results) {
    if (!r.faults) continue;
    const hud = r.name === "hud" ? null : huds.get(`${r.style}/${r.device}`);
    const lines = Object.entries(KINDS).flatMap(([kind, label]) => {
      const list = r.faults[kind].filter((f) => !hud?.[kind].includes(f));
      return list.length ? [`- ${label}: ${kind === "unmeasured" ? list.length : list.join("; ")}`] : [];
    });
    if (lines.length) md.push("", `## ${r.style} ${r.device} ${r.name}`, "", ...lines);
  }
  if (huds.size) md.push("", "Faults a state shares with its HUD are listed under the HUD only.");
  fs.writeFileSync(path.join(out, "report.md"), `${md.join("\n")}\n`);

  const names = [...new Set(results.filter((r) => r.file).map((r) => `${r.device} ${r.name}`))];
  const cell = (file) => `<a href="${file}"><img loading="lazy" src="${file}" alt="${file}"></a>`;
  const rows = names.map((n) => {
    const cells = styles.map((s) => {
      const r = results.find((r) => r.style === s && `${r.device} ${r.name}` === n);
      return `<td>${r?.file ? cell(r.file) : ""}${r?.end ? cell(r.end) : ""}${r?.error ? `<p>${r.error.replace(/</g, "&lt;")}</p>` : ""}</td>`;
    });
    return `<tr><th>${n}</th>${cells.join("")}</tr>`;
  });
  fs.writeFileSync(
    path.join(out, "index.html"),
    `<!doctype html><meta charset="utf-8"><title>Menu pictures</title><style>body{font:14px sans-serif}img{width:420px;display:block;margin:2px}th{text-align:left;vertical-align:top}thead th{position:sticky;top:0;background:#fff}</style><table><thead><tr><th></th>${styles.map((s) => `<th>${s}</th>`).join("")}</tr></thead>${rows.join("")}</table>\n`,
  );
  return failed.length;
}

fs.mkdirSync(out, { recursive: true });
const results = [];
let finished = 0;
// written first, so a build or a browser that fails to start leaves no earlier run's report behind
report(results, finished);
const server = opt.base ? { url: opt.base.replace(/\/$/, ""), stop: () => {} } : await serve();
const browser = opt.webkit ? await webkit.launch() : await chromium.launch({ args: GPU_ARGS });
try {
  for (const style of styles) {
    for (const device of devices) {
      const t0 = Date.now();
      await run(browser, server.url, style, device, results);
      report(results, ++finished);
      console.log(`${style} ${device}: ${Math.round((Date.now() - t0) / 1000)} s`);
    }
  }
} finally {
  await browser.close();
  server.stop();
}
const failed = report(results, finished);
console.log(`${results.filter((r) => r.file).length} pictures, ${failed} failed: ${path.join(out, "index.html")} and report.md`);
process.exit(failed ? 1 : 0);
