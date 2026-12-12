// Opt-in tool (not in the suite): visits every phone touch mode at several sizes, dumps visible buttons and flags blank, off-screen and overlapping ones.
// Run: sh tests/e2e/gate.sh node tests/e2e/touch-audit.mjs   (WK=1 for WebKit full-size shots; E2E_SCALE=2 is slow on software WebGL; AUDIT_DEST sets the output dir)
import { chromium, webkit, devices } from "playwright";
import fs from "node:fs";
import { BASE, GPU_ARGS, OUT, shot, startNew, waitTitle, skipIntro, watchErrors, until, sleep, buildChunks, seedCharacter } from "./lib.mjs";
const DEST = process.env.AUDIT_DEST ?? "/tmp/audit/";
fs.mkdirSync(DEST, { recursive: true });
const NAME = process.env.E2E_NAME ?? "zz-touchaudit";
const browser = process.env.WK ? await webkit.launch() : await chromium.launch({ args: GPU_ARGS });
const out = { problems: [], errors: [], states: {} };
const tp = (page, x, z, yaw = 0) => page.evaluate((a) => window.__levi.commands.push({ type: "teleport", x: a[0], z: a[1], yaw: a[2] }), [x, z, yaw]);
const info = (page) =>
  page.evaluate(() => {
    const vis = (e) => {
      for (let p = e; p; p = p.parentElement) {
        const c = getComputedStyle(p);
        if (c.display === "none" || c.visibility === "hidden" || c.opacity === "0") return false;
      }
      const r = e.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    };
    const rect = (e) => {
      const r = e.getBoundingClientRect();
      return { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) };
    };
    const btns = [...document.querySelectorAll(".tc .b, .tc3 .b, .tc-pad .b, [class*=tc-] .b")]
      .filter((e, i, a) => a.indexOf(e) === i && vis(e))
      .map((e) => {
        const svg = e.querySelector("svg");
        const txt = [...e.querySelectorAll("*")].length ? e.innerText.trim() : e.textContent.trim();
        const hasIcon = !!svg && svg.innerHTML.trim().length > 0 && vis(svg);
        const r = rect(e);
        const off = r.x < 0 || r.y < 0 || r.x + r.w > innerWidth + 1 || r.y + r.h > innerHeight + 1;
        return { cls: e.className.replace(/\s+/g, "."), text: txt.slice(0, 40), icon: hasIcon, off, ...r };
      });
    const hud = {};
    for (const s of [".hud-prompt", ".hud-tl", ".hud-tr", ".minimap", ".hotbar", ".eq-hotbar", ".tc-e .tx", ".hud-bottom"]) {
      const e = document.querySelector(s);
      if (e && vis(e) && (e.textContent.trim() || e.querySelector("canvas,svg"))) hud[s] = rect(e);
    }
    return {
      m: document.querySelector(".tc")?.dataset.m,
      tcCls: document.querySelector(".tc")?.className,
      mode: window.__levi.state.player.mode,
      wheel: !!document.querySelector(".rwheel.show"),
      btns,
      hud,
      prompt: document.querySelector(".hud-prompt")?.textContent?.trim() ?? "",
      W: innerWidth,
      H: innerHeight,
    };
  });
const ov = (p, q) => p.x < q.x + q.w - 2 && q.x < p.x + p.w - 2 && p.y < q.y + q.h - 2 && q.y < p.y + p.h - 2;
const save = async (page, W, state) => {
  await sleep(700);
  const i = await info(page);
  const key = `${W}-${state}`;
  out.states[key] = i;
  for (const b of i.btns) {
    if (!b.text && !b.icon) out.problems.push(`${key}: EMPTY button ${b.cls} at ${b.x},${b.y} ${b.w}x${b.h}`);
    if (b.off) out.problems.push(`${key}: OFFSCREEN ${b.cls} "${b.text}" ${b.x},${b.y} ${b.w}x${b.h}`);
  }
  for (let a = 0; a < i.btns.length; a++)
    for (let b = a + 1; b < i.btns.length; b++)
      if (ov(i.btns[a], i.btns[b])) out.problems.push(`${key}: OVERLAP ${i.btns[a].cls}"${i.btns[a].text}" x ${i.btns[b].cls}"${i.btns[b].text}"`);
  for (const b of i.btns) for (const [s, r] of Object.entries(i.hud)) if (ov(b, r)) out.problems.push(`${key}: ON-HUD ${b.cls}"${b.text}" x ${s}`);
  console.log(
    "STATE",
    key,
    JSON.stringify({
      m: i.m,
      mode: i.mode,
      wheel: i.wheel,
      prompt: i.prompt.slice(0, 80),
      btns: i.btns.map((b) => `${b.cls}:${b.text}${b.icon ? "[i]" : ""}`),
    }),
  );
  await shot(page, key);
  const src = `${OUT}/shots/${NAME}_${key}.png`;
  if (fs.existsSync(src)) fs.copyFileSync(src, `${DEST}${key}.png`);
  return i;
};
const tapEl = async (page, sel) => {
  const r = await page.evaluate((s) => {
    const e = [...document.querySelectorAll(s)].find((x) => x.getBoundingClientRect().width > 0);
    if (!e) return null;
    const b = e.getBoundingClientRect();
    return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
  }, sel);
  if (!r) return false;
  await page.touchscreen.tap(r.x, r.y);
  return true;
};
// does a tap on the bag (items) button open the gear wheel, and does a drag on HANDS?
const wheelProbe = async (page, W, state) => {
  const res = {};
  res.bagVisible = await page.evaluate(() => {
    const e = document.querySelector(".tc-items");
    return !!e && e.getBoundingClientRect().width > 0 && getComputedStyle(e).display !== "none";
  });
  if (res.bagVisible) {
    await tapEl(page, ".tc-items");
    await sleep(700);
    res.bagOpens = await page.evaluate(() => !!document.querySelector(".rwheel.show"));
    if (res.bagOpens) await save(page, W, `${state}-wheel`);
    await tapEl(page, ".tc-x");
    await sleep(600);
    if (await page.evaluate(() => !!document.querySelector(".rwheel.show"))) out.problems.push(`${W}-${state}: wheel did not close from X`);
  }
  if (!res.bagVisible || !res.bagOpens) out.problems.push(`${W}-${state}: NO-WHEEL bag visible=${res.bagVisible} opens=${res.bagOpens}`);
  console.log("WHEEL", W, state, JSON.stringify(res));
  return res;
};
const only = process.env.ONLY ? new RegExp(process.env.ONLY) : null;
const sizes = (process.env.SIZES ?? "667x375,844x390,932x430").split(",").map((s) => s.split("x").map(Number));
let first = true;
for (const [W, H] of sizes) {
  const ctx = await browser.newContext({ ...devices["iPhone 13 landscape"], viewport: { width: W, height: H }, screen: { width: W, height: H } });
  const page = watchErrors(await ctx.newPage());
  try {
    await page.routeWebSocket(/.*/, (ws) => ws.close());
    if (first) await seedCharacter(page);
    await page.goto(`${BASE}/?debug&lowgfx=1&season=off&wx=calm`);
    await waitTitle(page);
    await buildChunks(page);
    await startNew(page);
    if (!(await skipIntro(page, { synthetic: true }))) throw new Error("no HUD");
    await page.evaluate(() => {
      const s = window.__levi.state;
      s.time = 12 * 60;
      s.stats.money = 5000;
      s.stats.intox = 0;
    });
    const step = async (name, fn) => {
      if (only && !only.test(name)) return;
      try {
        await fn();
      } catch (e) {
        out.errors.push(`${W} ${name}: ${String(e.message).split("\n")[0]}`);
        console.log("ERR", W, name, e.stack?.split("\n").slice(0, 3).join(" | "));
      }
    };
    const toFoot = async () => {
      await page.evaluate(() => {
        const L = window.__levi;
        if (L.state.player.mode === "drive") L.commands.push({ type: "drive", cmd: { a: "exit" } });
      });
      await sleep(300);
      await page.evaluate(() => {
        const L = window.__levi;
        if (L.state.player.mode === "ski") L.commands.push({ type: "toggleSkis" });
      });
      await sleep(500);
    };
    const footAt = await page.evaluate(() => ({ x: window.__levi.state.player.x, z: window.__levi.state.player.z }));
    await step("walk", async () => {
      await save(page, W, "walk");
      await wheelProbe(page, W, "walk");
    });
    await step("near", async () => {
      const v = await page.evaluate(() => {
        const q = window.__levi.state.drive.vehicles.find((v) => v.kind === "pickup");
        return q && { x: q.x, z: q.z };
      });
      if (!v) throw new Error("no vehicle");
      await tp(page, v.x + 3, v.z, Math.PI / 2);
      await sleep(1800);
      await save(page, W, "near");
      await tp(page, footAt.x, footAt.z, 0);
      await sleep(1000);
    });
    await step("hands", async () => {
      await page.evaluate(() => window.__levi.commands.push({ type: "carry", cmd: { a: "drop", put: true } }));
      await until(page, () => !!window.__levi.state.carry, null, 5000);
      await page.evaluate(() => {
        const s = window.__levi.state;
        s.carry.hand = { item: "beer", sips: 3, total: 4 };
      });
      await sleep(1200);
      await save(page, W, "hands");
      await wheelProbe(page, W, "hands");
      await page.evaluate(() => {
        if (window.__levi.state.carry) window.__levi.state.carry.hand = null;
      });
    });
    await step("menu", async () => {
      await tapEl(page, ".tc-menu");
      await sleep(500);
      await save(page, W, "menu");
      await tapEl(page, ".tc-menu");
      await sleep(400);
    });
    await step("phone", async () => {
      await tapEl(page, ".tc-ph");
      await sleep(900);
      await save(page, W, "phone");
      await tapEl(page, ".tc-x");
      await sleep(600);
    });
    await step("map", async () => {
      await page.evaluate(() => {
        document.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyM" }));
        document.dispatchEvent(new KeyboardEvent("keyup", { code: "KeyM" }));
      });
      await sleep(900);
      await save(page, W, "map");
      await tapEl(page, ".tc-x");
      await sleep(600);
    });
    await step("fight", async () => {
      await tp(page, footAt.x, footAt.z, 0);
      await sleep(800);
      for (let k = 0; k < 2; k++) {
        await page.evaluate(() => document.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyF", bubbles: true })));
        await sleep(80);
        await page.evaluate(() => document.dispatchEvent(new KeyboardEvent("keyup", { code: "KeyF", bubbles: true })));
        await sleep(300);
      }
      await until(page, () => document.querySelector(".tc")?.classList.contains("tc-combat"), null, 3000);
      await save(page, W, "fight");
    });
    await step("ski", async () => {
      const v = await page.evaluate(() => window.__levi.world.features.venues.find((q) => q.name === "Ski Rental"));
      await page.evaluate(() => {
        const L = window.__levi;
        L.state.stats.hasSkis = true;
        L.state.stats.hasLiftPass = true;
        L.state.stats.xcSkis = undefined;
        L.state.stats.board = false;
        L.commands.push({ type: "toggleSkis" });
      });
      await tp(page, v.x, v.z + 6, 0);
      await sleep(2000);
      await until(page, () => window.__levi.state.player.mode === "ski", null, 5000);
      await save(page, W, "ski");
      await wheelProbe(page, W, "ski");
    });
    await step("board", async () => {
      await toFoot();
      await page.evaluate(() => {
        const L = window.__levi;
        L.state.stats.board = true;
        L.commands.push({ type: "toggleSkis" });
      });
      await sleep(1500);
      await save(page, W, "board");
      await page.evaluate(() => {
        window.__levi.state.stats.board = false;
      });
    });
    await step("lift", async () => {
      await toFoot();
      const l = await page.evaluate(() => {
        const L = window.__levi;
        const ls = L.world.features.lifts.filter((q) => q.type === "chair_lift" && q.points.length >= 2);
        const q = ls.find((z) => L.spots.get(`lift:${z.id}`)) ?? ls[0];
        return { id: q.id, st: [4, 2, 7].map((d) => L.spots.stand(`lift:${q.id}`, d)).filter(Boolean) };
      });
      for (const s of l.st) {
        await tp(page, s.x, s.z, s.yaw);
        await sleep(1200);
        await page.evaluate((id) => window.__levi.commands.push({ type: "rideLift", liftId: id }), l.id);
        await sleep(1500);
        if (await page.evaluate(() => window.__levi.state.player.mode === "lift")) break;
      }
      if (!(await until(page, () => window.__levi.state.player.mode === "lift", null, 6000))) throw new Error("not on lift");
      await sleep(1000);
      await save(page, W, "lift");
      await wheelProbe(page, W, "lift");
      await page.evaluate(() => window.__levi.commands.push({ type: "liftExit" }));
      await sleep(1500);
    });
    for (const kind of ["pickup"])
      await step(`drive-${kind}`, async () => {
        await toFoot();
        await tp(page, footAt.x, footAt.z, 0);
        await sleep(800);
        const v = await page.evaluate((k) => {
          const q = window.__levi.state.drive.vehicles.find((v) => v.kind === k);
          return q && { x: q.x, z: q.z, id: q.id };
        }, kind);
        if (!v) throw new Error(`no ${kind}`);
        await tp(page, v.x + 3, v.z, Math.PI / 2);
        await sleep(1500);
        await page.evaluate((id) => window.__levi.commands.push({ type: "drive", cmd: { a: "enterOwn", id } }), v.id);
        if (!(await until(page, () => window.__levi.state.player.mode === "drive", null, 6000))) throw new Error("not driving");
        await sleep(1200);
        await save(page, W, `drive-${kind}`);
        await toFoot();
      });
    await step("inside", async () => {
      await toFoot();
      await tp(page, footAt.x, footAt.z, 0);
      await sleep(800);
      await page.evaluate(() => {
        document.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyE" }));
        document.dispatchEvent(new KeyboardEvent("keyup", { code: "KeyE" }));
      });
      await sleep(2500);
      await save(page, W, "inside");
      await wheelProbe(page, W, "inside");
      await page.evaluate(() => {
        document.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyE" }));
        document.dispatchEvent(new KeyboardEvent("keyup", { code: "KeyE" }));
      });
      await sleep(2500);
    });
    await step("mount", async () => {
      await toFoot();
      const ok = await page.evaluate(() => {
        const L = window.__levi;
        const R = L.npcs.rideDeer;
        const d = R?.deer.find((d) => d.active && d.scale >= 0.8 && !d.crash);
        if (!d) return false;
        L.ride.mount(L.state, L.ride.find(d.x, d.z), false);
        return !!L.ride.mounted;
      });
      if (!ok) throw new Error("no deer");
      await sleep(1500);
      await save(page, W, "mount");
      await wheelProbe(page, W, "mount");
    });
    await step("molkky", async () => {
      await page.evaluate(() => window.__levi.ride?.mounted && window.__levi.ride.dismount?.(window.__levi.state));
      await toFoot();
      await page.evaluate(() => {
        const L = window.__levi;
        const st = L.minigames.molkky.site;
        L.commands.push({ type: "teleport", x: st.x - st.dx * 0.35, z: st.z - st.dz * 0.35, yaw: Math.atan2(-st.dx, -st.dz) });
        L.rig.yaw = Math.atan2(-st.dx, -st.dz);
      });
      await sleep(2000);
      await save(page, W, "molkky-near");
      await page.evaluate(() => {
        document.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyE" }));
        document.dispatchEvent(new KeyboardEvent("keyup", { code: "KeyE" }));
      });
      await sleep(1500);
      await save(page, W, "molkky-pick");
      await tapEl(page, ".tc-x");
      await sleep(800);
    });
    await step("gun", async () => {
      await toFoot();
      await tp(page, footAt.x, footAt.z, 0);
      await sleep(600);
      for (const op of ["buy", "ammo", "draw"]) {
        await page.evaluate((o) => window.__levi.commands.push({ type: "crime", cmd: { a: "gun", op: o, w: "rifle" } }), op);
        await sleep(400);
      }
      await sleep(800);
      await save(page, W, "gun");
      await wheelProbe(page, W, "gun");
    });
  } catch (e) {
    out.errors.push(`${W}: ${e.message}`);
    console.log("FATAL", e.stack);
  }
  out.errors.push(...page.errors.map((e) => `${W} page: ${e}`.slice(0, 160)));
  await ctx.close();
  first = false;
}
fs.writeFileSync(`${DEST}summary.json`, JSON.stringify(out, null, 1));
console.log("PROBLEMS\n" + out.problems.join("\n"));
console.log("ERRORS\n" + out.errors.join("\n"));
await browser.close();
process.exit(0);
