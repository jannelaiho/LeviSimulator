import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildArt } from "./helpers/art.mjs";
import { installBrowserStubs, memStorage } from "./helpers/browser.mjs";

const out = await buildArt({
  contents: `export * from "./src/art/styles.ts"; export * as hooks from "./src/art/hooks.ts"; export * from "./src/art/titleStyles.ts";`,
});
const {
  ART_STYLES,
  FIRST_STYLE,
  NO_STYLE,
  activeStyle,
  addressWithoutStyle,
  loadArtStyle,
  pickStyle,
  mountTitleStyles,
  styleOptions,
  switchedStyle,
  switchStyle,
  takeCarryOn,
  hooks,
} = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let bad = 0;
const ok = (cond, msg) => {
  if (cond) return;
  bad++;
  console.log("FAIL", msg);
};

const styles = [
  { id: "first", name: "First", ready: true },
  { id: "done", name: "Done", ready: true },
  { id: "wip", name: "Unfinished", ready: false },
];
const pick = (search, saved) => pickStyle(search, saved, styles, "first")?.id ?? null;
ok(pick("", null) === "first", "no choice is the first style");
ok(pick("", "done") === "done", "a saved finished style opens");
ok(pick("", "wip") === "first", "a saved style that is not offered makes way for the first style");
ok(pick("", "gone") === "first", "a saved style that no longer exists makes way for the first style");
ok(pick("?style=wip", null) === "wip", "the address opens an unfinished style");
ok(pick("?style=wip", "done") === "wip", "the address wins over the saved choice");
ok(pick("?style=today", "done") === null, "?style=today shows the plain world");
ok(pick("", "today") === null, "the plain world stays after a rescue");
ok(pick("?style=done", "today") === "done", "the address wins over a rescue");
ok(pick("?style=gone", "done") === "done", "an unknown style in the address leaves the choice alone");
const names = (active) =>
  styleOptions(active, styles)
    .map(([id]) => id)
    .join();
ok(names("first") === "first,done", "the settings list the finished styles and not the plain world");
ok(names("today") === "first,done,today", "the plain world is listed only while a rescue shows it");
ok(names("wip") === "first,done,wip", "an unfinished style is listed only while it is open, so the player can leave it");
ok(addressWithoutStyle("https://x.fi/?debug&style=wip&a=1#h") === "https://x.fi/?debug=&a=1#h", "the address keeps everything but the style");
ok(new Set(ART_STYLES.map((s) => s.id)).size === ART_STYLES.length && !ART_STYLES.some((s) => s.id === NO_STYLE), "style ids are unique and not today");
ok(
  styleOptions(FIRST_STYLE)
    .map(([, name]) => name)
    .join() === "Painted,Comic strip",
  "players choose between Painted and Comic strip",
);
for (const dropped of [null, "anime", "manga"]) ok(pickStyle("", dropped)?.id === "painted", `a player with ${dropped ?? "no saved style"} gets Painted`);
ok(pickStyle("", "kunta")?.id === "kunta", "a player in Comic strip stays there");

const load = async (search, change) => {
  globalThis.location = { search };
  const errors = [];
  const real = console.error;
  console.error = (...a) => errors.push(a.join(" "));
  const before = ART_STYLES[0].load;
  ART_STYLES[0].load = change;
  try {
    await loadArtStyle();
  } finally {
    console.error = real;
    ART_STYLES[0].load = before;
  }
  return errors;
};
const page = { root: { dataset: {} }, sheets: [] };
globalThis.document = {
  documentElement: page.root,
  body: { append: (el) => page.sheets.push(el.textContent) },
  createElement: () => ({ textContent: "" }),
};
const first = `?style=${ART_STYLES[0].id}`;
{
  const errors = await load(first, () => Promise.reject(new Error("offline")));
  ok(errors.length === 1 && errors[0].includes("offline"), "a style that fails to load is logged");
  let tries = 0;
  const retried = await load(first, () => (++tries, Promise.reject(new Error("offline"))));
  ok(tries === 2 && retried.length === 1, "a style that did not arrive is asked for once more");
  ok(!page.sheets.length && page.root.dataset.art === undefined, "a style that fails to load leaves the menus alone");
  let set = 0;
  await load(first, async () => ({
    default: { css: "a{}", setup: () => set++, shaders: { snow: (s) => `${s}!` }, values: { shadow: (v) => ({ ...v, size: 7 }) } },
  }));
  ok(set === 1, "setup runs once");
  ok(page.sheets.join() === "a{}" && page.root.dataset.art === ART_STYLES[0].id, "a style's sheet is added and the page is marked with its id");
  ok(hooks.artShader("snow", "a") === "a!", "a shader hook changes today's text");
  ok(hooks.artShader("snowGlow", "a") === "a", "a shader without a hook stays as it is");
  ok(hooks.artValue("shadow", { size: 1, bias: 2, normalBias: 3, radius: 4 }).size === 7, "a value hook changes today's value");
  ok(hooks.artModel("tree") === undefined && hooks.artScreen() === null && hooks.artOnFrame() === undefined, "hooks the style leaves out are empty");
  const late = await load(first, async () => ({ default: { css: "b{}" } }));
  ok(late.length === 1 && late[0].includes("before the art style was ready"), "a style put in place too late is refused");
  ok(page.sheets.length === 1, "a refused style adds no sheet");
}

{
  const store = () => {
    const kept = new Map();
    return { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v), removeItem: (k) => kept.delete(k) };
  };
  const go = [];
  const at = (href) => {
    globalThis.location = { href, search: new URL(href).search, reload: () => go.push("reload"), replace: (to) => go.push(to) };
  };
  const stub = (name, value) => Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  const [saved, session] = [store(), store()];
  stub("localStorage", saved);
  stub("sessionStorage", session);
  const other = ART_STYLES.find((s) => s.ready && s.id !== activeStyle()).id;
  at("https://x.fi/");
  switchStyle(activeStyle(), true);
  ok(!go.length, "picking the style already shown does nothing");
  switchStyle(other, true);
  ok(go.pop() === "reload" && saved.getItem("levisim.gfx.style") === other, "a new style is saved and the page reloads");
  ok(switchedStyle() === ART_STYLES.find((s) => s.id === activeStyle())?.name, "the page after a switch knows that it was reloaded for a style");
  ok(takeCarryOn() && !takeCarryOn() && switchedStyle() === null, "a switch in the middle of a trip carries on once");
  at(`https://x.fi/?style=${other}`);
  switchStyle("done", false);
  ok(go.pop() === "https://x.fi/" && !takeCarryOn(), "a style in the address makes way for the choice, and the title screen stays");
  {
    const node = () => ({
      kids: [],
      attrs: {},
      on: {},
      setAttribute(k, v) {
        this.attrs[k] = v;
      },
      addEventListener(k, f) {
        this.on[k] = f;
      },
      append(...kids) {
        this.kids.push(...kids);
      },
      querySelector: () => node(),
    });
    const page = globalThis.document;
    const app = node();
    const frames = [];
    globalThis.document = { ...page, createElement: node, getElementById: () => null, body: app };
    stub("requestAnimationFrame", (fn) => frames.push(fn));
    const slot = node();
    mountTitleStyles(slot);
    const buttons = slot.kids[0].kids.slice(1);
    const pressed = () => buttons.filter((b) => b.attrs["aria-pressed"] === "true").map((b) => b.textContent);
    const options = styleOptions(activeStyle());
    ok(buttons.map((b) => b.textContent).join() === options.map((o) => o[1]).join(), "the main menu offers the same styles as the settings");
    ok(pressed().join() === options.find((o) => o[0] === activeStyle())[1], "the main menu marks the style in use");
    at("https://x.fi/");
    const i = options.findIndex((o) => o[0] === other);
    buttons.find((b) => pressed().includes(b.textContent)).on.click();
    ok(!go.length && !buttons.some((b) => b.disabled) && !app.kids.length, "picking the style in use changes nothing");
    buttons[i].on.click();
    ok(app.kids[0].className === "overlay loading show" && !go.length, "the loading screen comes up before the reload");
    while (frames.length) frames.shift()();
    globalThis.document = page;
    ok(go.pop() === "reload" && saved.getItem("levisim.gfx.style") === other, "picking a style in the main menu saves it and reloads");
    ok(
      buttons.every((b) => b.disabled),
      "a second pick waits for the reload",
    );
    let stopped = 0;
    slot.kids[0].on.keydown({ stopPropagation: () => stopped++ });
    ok(stopped === 1, "Tab and Space on the styles stay away from the game's keys");
    ok(pressed().join() === options[i][1] && !takeCarryOn(), "the picked style is marked at once, and the reload stays on the main menu");
  }
  const full = () => {
    throw new Error("no storage");
  };
  stub("localStorage", { getItem: full, setItem: full });
  at("https://x.fi/?a=1");
  switchStyle("done", true);
  ok(go.pop() === "https://x.fi/?a=1&style=done", "without storage the address carries the choice");
}

{
  const bundle = await buildArt({
    contents: `export { startTrip, staysPut } from "./src/boot/trip.ts"; export { newState, serialize } from "./src/sim/index.ts"; export { Claim } from "./src/events/done.ts";`,
    plugins: [
      {
        name: "no-rooms",
        setup(b) {
          b.onLoad({ filter: /content[\\/]intro[\\/]index\.ts$/ }, () => ({ contents: "export const playIntro = async () => {}" }));
          b.onLoad({ filter: /interiors[\\/]meetroom\.ts$/ }, () => ({ contents: `export const MEET_ID = "meet"` }));
        },
      },
    ],
  });
  const start = async (keepPlace, search, saved = true) => {
    globalThis.location = { href: `https://x.fi/${search}`, search };
    const { startTrip, staysPut, newState, serialize, Claim } = await import(
      `data:text/javascript;base64,${Buffer.from(`${bundle.outputFiles[0].text}\n//${keepPlace}${search}${saved}`).toString("base64")}`
    );
    const calls = [];
    const any = () => new Proxy(() => {}, { get: () => any(), apply: () => undefined });
    const parts = {
      interiors: { interiorWorld: () => ({ door: { x: 900, z: 900, yaw: 0 } }) },
      spawnNear: { begin: () => calls.push("spawnNear") },
      airport: { arrive: () => (calls.push("airport"), false) },
    };
    const run = { playing: false, introPlaying: false, hotelStart: false, keepPlace };
    const g = {
      run,
      ...Object.fromEntries("hud title controls net cover avatar npcs".split(" ").map((k) => [k, any()])),
      world: { heightAt: () => 0 },
      f: { venues: [] },
      spawn: { x: 0, z: 0 },
      commands: [],
      rig: { snap: () => {} },
      renderer: {},
      gfx: { warm: async () => {} },
      profiles: { ensure: () => true, activeSave: () => (saved ? serialize({ ...newState(120, 340), claims: { k: "5:wallet:0" } }) : null), begin: () => {} },
      host: { get: (k) => parts[k], maybe: (k) => parts[k] },
    };

    await startTrip(g, false);
    const claim = new Claim("k");
    const had = claim.has("5:wallet:0");
    claim.set("6:wallet:0");
    const claims = `${had} ${run.state.claims.k}`;
    return { claims, x: Math.round(run.state.player.x), z: Math.round(run.state.player.z), calls: calls.join(), stays: staysPut(run) };
  };
  for (const search of ["", "?meet"]) {
    const kept = await start(true, search);
    ok(kept.x === 120 && kept.z === 340 && !kept.calls && kept.stays, `a carried-on trip stays where it was (${search}): ${JSON.stringify(kept)}`);
  }
  const usual = await start(false, "?meet");
  ok(usual.x > 800 && usual.calls === "spawnNear", `any other start still places the player: ${JSON.stringify([usual.x, usual.calls])}`);
  const plain = await start(false, "");
  ok(
    plain.calls === "airport,spawnNear" && plain.x === 120 && plain.stays,
    `a resumed trip starts where it was left, with no taxi to the others: ${JSON.stringify(plain)}`,
  );
  const fresh = await start(false, "", false);
  ok(
    plain.claims === "true 6:wallet:0" && fresh.claims === "false 6:wallet:0",
    `finished happenings are in the trip's own save: ${plain.claims}, ${fresh.claims}`,
  );
  ok(fresh.calls === "airport,spawnNear" && !fresh.stays, `a new trip lets the arrival place the player: ${JSON.stringify(fresh)}`);
}

{
  const bundle = await buildArt({
    contents: `export * from "./src/art/styles.ts"; export { watchContextLoss } from "./src/render/contextLoss.ts"; export { readNote } from "./src/deviceNote.ts";`,
  });
  const STYLE = "levisim.gfx.style";
  const [painted, comic] = [FIRST_STYLE, "kunta"].map((id) => ART_STYLES.find((s) => s.id === id));
  installBrowserStubs();
  const stub = (name, value) => Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  let page = null;
  let visits = 0;
  let now = 1e12;
  const realNow = Date.now;
  Date.now = () => now;
  console.warn = () => {};
  stub("setTimeout", (fn) => ((page.reload = fn), 1));
  stub("history", { state: null, replaceState: (_s, _t, href) => go(href) });
  const go = (href) => {
    globalThis.location = { href, search: new URL(href).search, reload: () => page.close(), replace: (to) => (page.close(), go(to)) };
  };
  const player = (saved, href = "https://x.fi/") => {
    stub("localStorage", memStorage());
    stub("sessionStorage", memStorage());
    if (saved) localStorage.setItem(STYLE, saved);
    go(href);
  };
  const visit = async (touch = true) => {
    const on = {};
    const listen = (name, fn) => (on[name] ??= []).push(fn);
    const fire = (name) => on[name]?.forEach((fn) => fn({ preventDefault() {} }));
    globalThis.addEventListener = listen;
    globalThis.document = {
      hidden: false,
      documentElement: { dataset: {} },
      body: { append() {} },
      createElement: () => ({ style: {}, querySelector: () => ({ addEventListener() {} }), append() {} }),
      addEventListener: listen,
    };
    page = { close: () => fire("pagehide") };
    const m = await import(`data:text/javascript;base64,${Buffer.from(`${bundle.outputFiles[0].text}\n//${visits++}`).toString("base64")}`);
    for (const s of m.ART_STYLES) s.load = async () => ({ default: {} });
    if (!(await m.loadArtStyle(touch))) return visit(touch);
    m.watchContextLoss({ addEventListener: listen }, () => {});
    const here = page;
    return {
      ...m,
      style: m.activeStyle(),
      notice: m.takeStyleNotice(),
      hide: () => ((document.hidden = true), fire("visibilitychange")),
      loseThenDie: () => fire("webglcontextlost"),
      lose: () => (fire("webglcontextlost"), here.reload?.()),
    };
  };
  const low = () => localStorage.getItem("levisim.gfx.min") === "1";

  for (const href of ["https://x.fi/", `https://x.fi/?a=1&style=${comic.id}`]) {
    player(comic.id, href);
    (await visit()).lose();
    const second = await visit();
    ok(second.style === comic.id && !second.notice, `one graphics crash keeps the style (${href})`);
    second.lose();
    const third = await visit();
    ok(third.style === painted.id && localStorage.getItem(STYLE) === null, `two graphics crashes go back to the first style (${href})`);
    ok(third.notice?.includes(comic.name), `the player is told which style crashed (${href}): ${third.notice}`);
    ok(!location.search.includes("style"), `the style leaves the address (${href})`);
    ok(!low(), `the style is blamed before the graphics setting (${href})`);
    page.close();
    const later = await visit();
    ok(later.style === painted.id && !later.notice, `the first style stays and the notice is shown once (${href})`);
  }

  for (const end of ["lose", "die"]) {
    player();
    const crashTwice = async () => {
      for (let i = 0; i < 2; i++) {
        const v = await visit();
        ok(v.style === painted.id, `the first style is tried twice (${end})`);
        if (end === "lose") v.lose();
      }
      return visit();
    };
    const light = await crashTwice();
    ok(light.style === painted.id && low(), `the first style crashing twice forces the lightest graphics (${end})`);
    ok(light.notice?.includes("lightest"), `the player is told about the lightest graphics (${end}): ${light.notice}`);
    page.close();
    const plain = await crashTwice();
    ok(plain.style === "today" && plain.notice?.includes("plain"), `two more crashes show the plain world (${end}): ${plain.style} ${plain.notice}`);
    const later = await visit();
    ok(later.style === "today" && !later.notice, `the plain world stays, so the player is not locked out (${end})`);
    later.switchStyle(comic.id, false);
    ok((await visit()).style === comic.id, `a style can be picked again after a rescue (${end})`);
  }

  player(comic.id);
  await visit();
  ok((await visit()).style === comic.id, "a page that died on a phone once reopens in the style");
  const dead = await visit();
  ok(dead.style === painted.id && dead.notice, "a page that died on a phone twice goes back to the first style");

  player(comic.id);
  (await visit()).loseThenDie();
  ok((await visit()).style === comic.id, "a phone that kills the page right after losing the graphics counts as one crash");

  player(comic.id);
  await visit(false);
  await visit(false);
  ok((await visit(false)).style === comic.id, "two open windows on a computer are not taken for crashes");

  player(comic.id);
  (await visit()).hide();
  (await visit()).hide();
  ok((await visit()).style === comic.id, "a page dropped in the background is not a crash");

  player(comic.id);
  (await visit()).lose();
  now += 11 * 60 * 1000;
  (await visit()).lose();
  ok((await visit()).style === comic.id, "crashes more than ten minutes apart keep the style");

  player(comic.id);
  (await visit()).lose();
  (await visit()).switchStyle(painted.id, false);
  (await visit()).lose();
  ok((await visit()).style === painted.id, "a newly picked style starts with a clean slate");

  player(comic.id, "https://x.fi/?style=today");
  ok((await visit()).style === "today" && localStorage.getItem(STYLE) === comic.id, "?style=today keeps the saved style");

  player(comic.id, `https://x.fi/?style=${painted.id}`);
  for (let i = 0; i < 2; i++) (await visit()).lose();
  const own = await visit();
  ok(own.style === comic.id && own.notice?.includes(comic.name) && !low(), "a style from the address that keeps crashing makes way for the saved one");

  player(comic.id);
  for (let i = 0; i < 2; i++) (await visit()).lose();
  (await visit()).lose();
  ok(!low(), "one crash after a step back does not count the crashes before it");
  (await visit()).lose();
  ok(low() && (await visit()).style === painted.id, "the first style gets its own tries after a step back");

  player("today");
  for (let i = 0; i < 2; i++) (await visit()).lose();
  const plain = await visit();
  ok(low() && plain.style === "today" && !plain.notice, "the plain world keeps its own steps after crashes");

  const refuse = () => {
    throw new DOMException("no storage", "QuotaExceededError");
  };
  const troubles = {
    full: () => (localStorage.setItem = refuse),
    blocked: () => {
      for (const name of ["localStorage", "sessionStorage"]) Object.defineProperty(globalThis, name, { get: refuse, configurable: true });
    },
  };
  for (const [trouble, cause] of Object.entries(troubles)) {
    const comeBack = (href) => {
      player(null, href);
      window.name = "";
      cause();
      return visit();
    };
    let v = await comeBack("https://x.fi/?style=today");
    for (let i = 0; i < 2; i++) {
      v.lose();
      v = await visit();
    }
    ok(v.readNote("levisim.gfx") === "low" && v.readNote("levisim.gfx.min") === "1", `the second loss brings the lightest graphics (${trouble})`);
    v.lose();
    ok(!page.reload, `the third loss in ten minutes stops reloading (${trouble})`);
    now += 11 * 60 * 1000;
    v = await visit();
    v.lose();
    ok(page.reload, `a loss much later reloads again (${trouble})`);

    v = await comeBack("https://x.fi/");
    const seen = [];
    for (let i = 0; i < 12 && !seen.includes("stopped"); i++) {
      v.lose();
      seen.push(page.reload ? v.style : "stopped");
      if (page.reload) v = await visit();
    }
    ok(
      seen.join() === `${"painted,".repeat(4)}today,today,stopped`,
      `a style that loses the graphics on every load steps back, then stops (${trouble}): ${seen}`,
    );
  }
  window.name = "";
  Date.now = realNow;
}

const src = path.join(path.dirname(fileURLToPath(import.meta.url)), "../src");
const IMPORT = /^\s*(?:import|export)(?!\s+type\b)\s*(?:([^;'"]*?)\sfrom\s*)?["'](\.[^"']+)["']/gm;
const typesOnly = (names) =>
  /^\{[^}]*\}$/.test(names ?? "") &&
  names
    .slice(1, -1)
    .split(",")
    .every((n) => !n.trim() || n.trim().startsWith("type "));
const imports = (file) => {
  const out = [];
  for (const [, names, spec] of fs.readFileSync(file, "utf8").matchAll(IMPORT)) {
    if (typesOnly(names)) continue;
    const base = path.resolve(path.dirname(file), spec);
    const hit = [`${base}.ts`, path.join(base, "index.ts"), base].find((f) => f.endsWith(".ts") && fs.existsSync(f));
    if (hit) out.push(hit);
  }
  return out;
};
const reach = (entry) => {
  const from = new Map([[entry, null]]);
  for (const f of from.keys()) for (const t of imports(f)) if (!from.has(t)) from.set(t, f);
  return from;
};
const rel = (f) => path.relative(src, f);
const hooksFile = path.join(src, "art/hooks.ts");
for (const { id } of ART_STYLES) {
  const from = reach(path.join(src, "art", id, "index.ts"));
  const trail = [];
  for (let f = from.has(hooksFile) ? hooksFile : null; f; f = from.get(f)) trail.unshift(rel(f));
  ok(!trail.length, `the ${id} style must not reach art/hooks: ${trail.join(" > ")}`);
}
const game = reach(path.join(src, "main.ts"));
ok(game.size > 300 && game.has(hooksFile), `the import walk covers the game (${game.size} files)`);
const all = fs.readdirSync(src, { recursive: true }).filter((f) => f.endsWith(".ts"));
for (const f of all) {
  if (f.startsWith(`art${path.sep}`)) continue;
  for (const t of imports(path.join(src, f))) {
    const r = rel(t).split(path.sep);
    ok(r[0] !== "art" || r.length === 2, `${f} imports ${rel(t)}: only art/styles.ts may load a style`);
  }
}

const manga = await buildArt({
  contents: `export * from "./src/art/manga/things.ts"; export * from "three";`,
});
const M = await import(`data:text/javascript;base64,${Buffer.from(manga.outputFiles[0].text).toString("base64")}`);
const painted = (paint, material, lib) => {
  paint(material);
  const shader = { fragmentShader: M.ShaderLib[lib].fragmentShader };
  material.onBeforeCompile(shader);
  return shader.fragmentShader;
};
for (const [lib, Type] of Object.entries({ lambert: M.MeshLambertMaterial, phong: M.MeshPhongMaterial, standard: M.MeshStandardMaterial })) {
  const text = painted(M.drawThing, new Type(), lib);
  ok(text.indexOf("#define MANGA_KEY") > text.indexOf("#include <normal_fragment_begin>"), `the manga look reaches ${lib} paint, after its normal is known`);
}
ok(painted(M.drawBubble, new M.MeshLambertMaterial(), "lambert").includes("discard"), "the manga look reaches the lift hoods");
for (const [lib, Type] of Object.entries({ basic: M.MeshBasicMaterial, points: M.PointsMaterial, sprite: M.SpriteMaterial }))
  ok(painted(M.drawSpark, new Type(), lib).includes("discard"), `the manga look reaches ${lib} sparks`);
for (const [lib, Type] of Object.entries({ basic: M.MeshBasicMaterial, points: M.PointsMaterial }))
  ok(painted(M.drawLampPool, new Type(), lib).includes("gl_FragColor.a = 0.05"), `the manga look reaches ${lib} lamp pools`);
{
  const m = new M.MeshLambertMaterial();
  m.onBeforeCompile = (sh) => (sh.fragmentShader += "// dirt");
  const beast = new M.MeshLambertMaterial();
  const grain = "diffuseColor.rgb *= furGrain(vCoat);";
  ok(fs.readFileSync(path.join(src, "npc/beast/material.ts"), "utf8").includes(grain), "the animals' fur line is the one the manga look replaces");
  beast.onBeforeCompile = (sh) => (sh.fragmentShader = sh.fragmentShader.replace("#include <color_fragment>", grain));
  const coat = painted(M.drawAnimal, beast, "lambert");
  ok(
    !coat.includes("furGrain") && coat.indexOf("furNoise( tuft )") < coat.indexOf("#define MANGA_KEY"),
    "the manga look swaps fur grain for tufts before it lights the animal",
  );
  ok(painted(M.drawThing, m, "lambert").endsWith("// dirt"), "the manga look keeps a material's own shader change");
  const beam = new M.ShaderMaterial({ fragmentShader: fs.readFileSync(path.join(src, "events/beacons.ts"), "utf8") });
  M.drawBeacon(beam);
  ok(beam.fragmentShader.includes("fract(vY * 45.0)"), "the manga look finds the last line of the mission beam's shader");
}

{
  const text = fs.readFileSync(path.join(src, "art/manga/screen.ts"), "utf8");
  const [, when, level] = /if \( (g\.a > 0\.03 .*?) \) return vec2\( (.*?), 1\.0 \);/.exec(text) ?? [];
  ok(when && level, "the ink pass still draws ground marks in a pool of light");
  const isGround = new Function("g", `return ${when};`);
  const inkOf = new Function("g", `const max = Math.max; return ${level};`);
  const pool = 0.05;
  const ground = fs.readFileSync(path.join(src, "art/manga/ground.ts"), "utf8");
  const blue = Number(/shade \+ mark\), ([\d.]+) \* \(1\.0 - mark\)/.exec(ground)?.[1]);
  const rut = { r: 1, g: 0.2, b: blue * 0.7, a: pool };
  ok(isGround(rut) && inkOf(rut) > 0 && inkOf(rut) < 0.5, "a tyre rut in a headlight beam is a soft mark");
  const bare = { r: 1, g: 0.5, b: blue, a: pool };
  ok(isGround(bare) && inkOf(bare) === 0, "bare snow in a headlight beam is paper");
  ok(!isGround({ r: 1, g: 1, b: 1, a: pool }), "a white lens in its own glow is not taken for a tyre rut");
  ok(!isGround({ r: 1, g: 1, b: 0, a: pool }), "thrown snow in a headlight beam is not taken for a tyre rut");
  ok(!isGround({ r: 1, g: 1, b: blue, a: 0.35 }) && !isGround({ r: 1, g: 1, b: blue, a: 0 }), "only ground in a pool of light is drawn by its marks alone");
  const chunks = fs.readFileSync(path.join(src, "art/manga/patch.ts"), "utf8");
  const red = Number(/vec3\( ([\d.]+), 1\.0, 1\.0 \) \);/.exec(chunks)?.[1]);
  ok(red < 1 && Math.sqrt(red) > 0.985 && !isGround({ r: red, g: 0.9, b: 0.72, a: 0.23 }), "a cream lens under a street lamp is not taken for a tyre rut");
  const unlit = Number(/#else\ngl_FragColor\.r = min\( gl_FragColor\.r, ([\d.]+) \);\n#endif/.exec(chunks)?.[1]);
  for (const hex of ["#fff2c4", "#fff8e8", "#fff1c8"]) {
    const c = new M.Color(hex);
    const lamp = { r: Math.min(c.r, unlit), g: c.g, b: c.b, a: pool };
    ok(unlit < 1 && isGround({ ...lamp, r: c.r }) && !isGround(lamp), `an unlit ${hex} lamp in another car's glow is not taken for a tyre rut`);
  }
  const track = Number(/gl_FragColor = vec4\(0\.0, ([\d.]+) \* m, \1 \* m, 1\.0\);/.exec(ground)?.[1]);
  ok(track > 0.2 && track < 0.6, "a fresh track darkens the snow without turning it to ink");
  const lit = { ...bare, b: blue * (1 - track) };
  ok(isGround(lit) && inkOf(lit) > 0.05, "a fresh track still shows in a headlight beam");
}

{
  const hooksOf = async (id) => (await ART_STYLES.find((s) => s.id === id).load()).default.materials;
  for (const id of ["anime", "manga"]) {
    const { things, standing } = await hooksOf(id);
    ok(things && standing === things, `${id} draws huts, posts and the helicopter pad like vehicles`);
  }
  ok(!(await hooksOf("painted")).standing, "painted gives no line to what stands still");
}

if (bad) process.exit(1);
console.log("art styles: ok");
