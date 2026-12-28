// Plays the game as a person at the keyboard does, for play-test steps: `lib.play` in docs/agent-testing-run.md.
// Every move is a key. Only the camera is turned by script, in place of the mouse, and a goal over 60 m away is first
// brought near with a teleport (goNear) by everything but walk and ski.
import { SLACK, enterRoom, pressAction, resumeGame, simWait, sleep, teleport, touchHands, until, untilNode, visibleCentre } from "../lib.mjs";
import { LAYOUTS, typedOn } from "./layouts.mjs";
import { hands, layoutPages, thumbsOf } from "./playState.mjs";
import { planRoute } from "./route.mjs";
import { HILL } from "./sledhill.mjs";

// Runs in the page: may use nothing from this module's scope.
function installPlay(version) {
  window.__play?.quit();
  const L = window.__levi;
  const probe = L.rig.target.clone();
  const angle = (a) => Math.atan2(Math.sin(a), Math.cos(a));
  const me = () => L.state.interior ?? L.state.player;
  const yawTo = (x, z) => Math.atan2(-(x - me().x), -(z - me().z));
  const bodies = [];
  const people = () => (L.state.interior ? [] : L.npcs.hittables(bodies));
  const PLAYER_R = 0.35;
  const held = new Map();
  const key = (code, on) => {
    if (!!held.get(code) === on) return;
    held.set(code, on);
    const name = code === "Space" ? " " : code.replace(/^Key/, "").toLowerCase();
    window.dispatchEvent(new KeyboardEvent(on ? "keydown" : "keyup", { code, key: name, bubbles: true }));
  };
  const letGo = () => {
    for (const code of held.keys()) key(code, false);
  };

  const fits = (x, z) => {
    if (L.state.interior) {
      const walls = L.interiors.collider(L.state.interior.id);
      if (!walls) return true;
      const at = { x, z };
      walls.collide(at, 0.3);
      return Math.hypot(at.x - x, at.z - z) < 0.05;
    }
    probe.set(x, L.world.heightAt(x, z), z);
    return !L.world.collide(probe, 0.55) && !window.__thinSolids.blocks(x, z, 0.35);
  };

  const walk = { on: false, points: [], to: null, stop: 0, short: 0, checked: 0 };
  walk.plan = () => {
    const { x, z } = me();
    const [tx, tz] = walk.to;
    // whoever stands at the goal is the one being walked to, and whoever touches the player cannot be planned round
    const around = people().filter((b) => Math.hypot(b.x - tx, b.z - tz) > 0.8 && Math.hypot(b.x - x, b.z - z) > b.r + PLAYER_R);
    const free = (px, pz) => fits(px, pz) && !around.some((b) => Math.hypot(b.x - px, b.z - pz) < b.r + PLAYER_R + 0.15);
    const far = Math.hypot(tx - x, tz - z);
    const grid = L.state.interior ? { cell: 0.3, pad: 14 } : { cell: Math.min(1.5, Math.max(0.6, far / 60)), pad: 60 };
    const { points, short } = window.__playRoute({ from: [x, z], to: walk.to, free, stop: walk.stop, ...grid });
    walk.points = points ?? [walk.to];
    walk.short = short;
    walk.checked = performance.now();
  };
  walk.endsShort = () => (walk.short && walk.points.length === 1 && Math.hypot(walk.points[0][0] - me().x, walk.points[0][1] - me().z) < 1 ? walk.short : 0);
  const personAhead = () => {
    const { x, z } = me();
    const [nx, nz] = walk.points[0];
    const d = Math.hypot(nx - x, nz - z) || 1;
    return people().some((b) => {
      const along = ((b.x - x) * (nx - x) + (b.z - z) * (nz - z)) / d;
      const aside = Math.abs((b.x - x) * (nz - z) - (b.z - z) * (nx - x)) / d;
      return along > 0 && along < 2.5 && aside < b.r + PLAYER_R && Math.hypot(b.x - walk.to[0], b.z - walk.to[1]) > 0.8;
    });
  };
  const steer = () => {
    if (!walk.on) return;
    const near = L.state.interior ? 0.35 : 1;
    const { x, z } = me();
    while (walk.points.length > 1 && Math.hypot(walk.points[0][0] - x, walk.points[0][1] - z) < near) walk.points.shift();
    if (performance.now() - walk.checked > 700 && personAhead()) walk.plan();
    const [px, pz] = walk.points[0];
    if (Math.hypot(px - x, pz - z) > 0.15) L.rig.yaw = yawTo(px, pz);
  };

  const ski = { on: false, line: [], next: 0, top: 13, push: 6 };
  // a vehicle is steered as skis are, and backs off for a moment when it stands against something
  const back = { until: 0, x: 0, z: 0, since: 0 };
  const mover = () => L.state.drive?.vehicles.find((v) => v.id === L.state.drive.current) ?? L.state.player;
  ski.start = (line, top, push, ahead) => {
    Object.assign(back, { until: 0, since: performance.now() });
    // the time trial's line holds its turn twice
    line = line.filter(([x, z], i) => !i || x !== line[i - 1][0] || z !== line[i - 1][1]);
    const p = mover();
    const away = line.map(([x, z]) => Math.hypot(x - p.x, z - p.z));
    const closest = Math.min(...away);
    // the first near stretch: on a course out and back the way home runs beside the way out
    let next = away.findIndex((d) => d < closest + 8);
    while (away[next + 1] <= away[next]) next++;
    Object.assign(ski, { on: true, line, top, push, ahead, next, wheel: L.state.drive?.current ?? -1, lost: false });
    aim();
    return ski.on;
  };
  ski.end = () => {
    ski.on = false;
    letGo();
  };
  const HAIRPIN_M = 3;
  const turnsBack = (i) => {
    const [a, b, c] = [ski.line[i - 1], ski.line[i], ski.line[i + 1]];
    return !!c && (b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1]) < 0;
  };
  // `ski.next` becomes the end of the stretch the player is abreast of; null once they are past the whole line
  const onLine = (p) => {
    const { line, ahead } = ski;
    let i = Math.max(1, ski.next);
    let t;
    for (; ; i++) {
      const [[ax, az], [bx, bz]] = [line[i - 1], line[i]];
      t = ((p.x - ax) * (bx - ax) + (p.z - az) * (bz - az)) / ((bx - ax) ** 2 + (bz - az) ** 2);
      // somebody heading for a hairpin never gets past its end, only near it
      if (t < 1 && !(turnsBack(i) && Math.hypot(bx - p.x, bz - p.z) < HAIRPIN_M)) break;
      if (i === line.length - 1) return null;
    }
    ski.next = i;
    let [x, z] = line[i - 1].map((from, k) => from + (line[i][k] - from) * Math.max(0, t));
    let left = ahead;
    for (; i < line.length; i++) {
      const [bx, bz] = line[i];
      const d = Math.hypot(bx - x, bz - z);
      if (d > left) return [x + ((bx - x) * left) / d, z + ((bz - z) * left) / d];
      left -= d;
      [x, z] = line[i];
      // aiming round a hairpin would turn the skier before they reach it
      if (turnsBack(i)) break;
    }
    return [x, z];
  };
  const aim = () => {
    const p = mover();
    const speed = Math.abs(p === L.state.player ? Math.hypot(p.vx, p.vz) : p.speed);
    if (ski.ahead && ski.line.length > 1) ski.to = onLine(p);
    else {
      while (ski.next < ski.line.length && Math.hypot(ski.line[ski.next][0] - p.x, ski.line[ski.next][1] - p.z) < 6 + speed * 0.9) ski.next++;
      ski.to = ski.line[ski.next];
    }
    if (!ski.to) ski.end();
    return speed;
  };
  const carve = () => {
    if (!ski.on) return;
    const { mode } = L.state.player;
    if (ski.wheel >= 0 ? L.state.drive.current !== ski.wheel : mode !== "ski" && mode !== "crashed") {
      ski.lost = true;
      ski.end();
      return;
    }
    const p = mover();
    const speed = aim();
    if (!ski.on) return;
    const [tx, tz] = ski.to;
    const off = angle(Math.atan2(-(tx - p.x), -(tz - p.z)) - p.yaw);
    const wheels = p !== L.state.player;
    const now = performance.now();
    if (wheels && now - back.since > 3000) {
      if (Math.hypot(p.x - back.x, p.z - back.z) < 0.8) back.until = now + 2500;
      Object.assign(back, { x: p.x, z: p.z, since: now });
    }
    if (now < back.until) {
      // in reverse the wheels point the other way to come round to the same side
      key("KeyW", false);
      key("KeyS", true);
      key("KeyA", off < -0.07);
      key("KeyD", off > 0.07);
      return;
    }
    L.rig.yaw = p.yaw;
    key("KeyA", off > 0.07);
    key("KeyD", off < -0.07);
    key("KeyS", speed > (wheels && Math.abs(off) > 1 ? 5 : ski.top));
    // only skis turn on the spot
    key("KeyW", speed < (Math.abs(off) < 1 ? Math.min(ski.push, ski.top) : wheels ? 4 : 0));
  };

  // a reward can come with a purchase and hide it in the sum, so this hears each payment on its own
  const till = { paid: false };
  till.watch = () => {
    const { stats } = L.state;
    let money = stats.money;
    till.paid = false;
    Object.defineProperty(stats, "money", {
      configurable: true,
      enumerable: true,
      get: () => money,
      set: (to) => {
        if (to < money) till.paid = true;
        money = to;
      },
    });
    till.close = () => {
      Object.defineProperty(stats, "money", { configurable: true, enumerable: true, writable: true, value: money });
      till.close = null;
    };
  };

  const toasts = window.__play?.toasts ?? [];
  const heard = new MutationObserver((changes) => {
    for (const change of changes) {
      for (const node of change.addedNodes) {
        if (node.classList?.contains("toast")) toasts.push({ time: +L.state.time.toFixed(1), text: node.textContent.trim() });
      }
    }
  });
  heard.observe(document.body, { childList: true, subtree: true });

  const timer = setInterval(() => {
    steer();
    carve();
  }, 30);
  const quit = () => {
    clearInterval(timer);
    heard.disconnect();
    letGo();
    till.close?.();
  };
  window.__play = { version, quit, walk, ski, till, toasts, me, yawTo, fits };
}

const VERSION = Number(new URL(import.meta.url).searchParams.get("renewed"));

export const ready = async (page) => {
  if (await page.evaluate((version) => window.__play?.version >= version, VERSION)) return;
  await page.evaluate(`window.__playRoute = ${planRoute}`);
  await page.evaluate(installPlay, VERSION);
};
const place = (page) =>
  page.evaluate(() => {
    const { x, z } = window.__play.me();
    return { x, z, mode: window.__levi.state.player.mode };
  });
const inside = (page) => page.evaluate(() => window.__levi.state.interior?.id ?? null);
const outdoors = async (page, what) => {
  await ready(page);
  const room = await inside(page);
  if (room) throw new Error(`${what}: the player is indoors, in ${room}; leave(page) first`);
};
const wheel = (page) => page.evaluate(() => window.__levi.choice.info);

/**
 * Which wheel is open: "choice" (a counter, a quest giver), "gear" (the Tab wheel, on a phone the bag and smile buttons) or
 * null. An open wheel is `position: fixed`, so its `offsetParent` is null and reads as closed.
 */
export const wheelOpen = (page) =>
  page.evaluate(() => (window.__levi.choice.info.open ? "choice" : document.documentElement.classList.contains("wheel-open") ? "gear" : null));
// what takes the movement keys, so that a walk would stand still
const covered = (page) =>
  page.evaluate(() => {
    const { choice, phone, cutscene } = window.__levi;
    if (choice.info.open) return `the wheel "${choice.info.title}" is open; closeWheel(page) first`;
    if (document.documentElement.classList.contains("wheel-open")) return "the gear wheel is open; closeWheel(page) first";
    if (phone?.isOpen) return "the phone is open";
    return cutscene?.playing?.() ? "a scene is playing; skipScene(page) first" : null;
  });
const at = (p) => `${p.x.toFixed(1)}, ${p.z.toFixed(1)} (${p.mode})`;

/** Puts a drink in the hand. Writing `state.carry` by hand saves a game that crashes on the next load unless it is whole. */
export async function putInHand(page, item = "beer", sips = 5) {
  const held = await page.evaluate(([item, sips]) => window.__levi.setup.hold(item, sips), [item, sips]);
  if (held !== true) throw new Error(`putInHand: ${held}`);
}

/** What the game has told this player since the last call: [{ time, text }], time in game minutes. The first call starts the list. */
export async function toasts(page) {
  await ready(page);
  return page.evaluate(() => window.__play.toasts.splice(0));
}

/** Puts the player at a free spot 6 to 12 m from a point outdoors, to save a long walk. Never onto somebody. */
export async function goNear(page, { x, z }) {
  await outdoors(page, "goNear");
  const spot = await page.evaluate(
    ([x, z]) => {
      const taken = window.__levi.npcs.hittables([]);
      for (let r = 6; r <= 12; r += 2) {
        for (let a = 0; a < 16; a++) {
          const px = x + Math.cos(a * 0.393) * r;
          const pz = z + Math.sin(a * 0.393) * r;
          if (window.__play.fits(px, pz) && !taken.some((b) => Math.hypot(b.x - px, b.z - pz) < 1.5)) return { x: px, z: pz };
        }
      }
      return null;
    },
    [x, z],
  );
  if (!spot) throw new Error(`goNear: no free spot around ${x.toFixed(1)}, ${z.toFixed(1)}`);
  await teleport(page, spot, { within: 2 });
  await simWait(page, 0.5);
}

/** Turns the camera, and with it the player's aim, to a point. */
export async function face(page, { x, z }) {
  await ready(page);
  await page.evaluate(
    ([x, z]) => {
      window.__levi.rig.yaw = window.__play.yawTo(x, z);
    },
    [x, z],
  );
  await simWait(page, 0.4);
}

const THINGS = {
  cash: { action: "things:atm", spots: "machine", name: "^Rahaa ATM" },
  vend: { action: "things:vend", spots: "machine", name: "^(?!Rahaa ATM)" },
  // notice boards have no spot of their own, so only the maps are found
  board: { action: "things:board", spots: "board", name: "^(Slope map|Ski trail map)" },
  busk: { action: "crime:busk", spots: null, name: "" },
};

/**
 * Stands the player in front of a cash machine ("cash"), a vending machine ("vend"), a slope or trail map ("board") or a
 * busking spot ("busk"), facing it, until E offers it. The nearest one to `near` (else to the player) comes first.
 * Returns { x, z } of the thing. Throws with where the player stood and what the game offered at each one tried.
 */
export async function standAt(page, kind, { near = null, tries = 5 } = {}) {
  await outdoors(page, "standAt");
  const thing = THINGS[kind];
  if (!thing) throw new Error(`standAt: no such thing as ${kind}, only ${Object.keys(THINGS).join(", ")}`);
  await closeWheel(page);
  await wearSkis(page, false);
  const found = await page.evaluate(
    ({ thing, near }) => {
      const L = window.__levi;
      const from = near ?? L.state.player;
      const all = thing.spots
        ? L.spots
            .all()
            .filter((s) => s.kind === thing.spots && !s.room && new RegExp(thing.name).test(s.name))
            .map((s) => ({ x: s.x, z: s.z, stand: L.spots.stand(s.id, 0.8) }))
        : L.crime.spots.busk.map((s) => ({ x: s.x, z: s.z, stand: { x: s.x, z: s.z } }));
      return all.sort((a, b) => Math.hypot(a.x - from.x, a.z - from.z) - Math.hypot(b.x - from.x, b.z - from.z));
    },
    { thing, near },
  );
  const tried = [];
  for (const { x, z, stand } of found.slice(0, tries)) {
    try {
      await teleport(page, { x: stand.x, z: stand.z });
    } catch (e) {
      tried.push(e.message);
      continue;
    }
    await face(page, { x, z });
    if (await until(page, (id) => window.__leviAction().offered === id, thing.action, 4000)) return { x, z };
    const offered = await page.evaluate(() => window.__leviAction().offered ?? "nothing");
    tried.push(`at ${at(await place(page))} E offered ${offered}`);
  }
  throw new Error(`standAt: no ${kind} offered itself; ${tried.join("; ") || "there is none in this world"}`);
}

/**
 * The line of the longest road of this name as [x, z] points every `step` m, `side` m right of its middle, cut to the part
 * inside the map. Give it to `drive`. `reverse` runs it the other way.
 */
export async function roadLine(page, name, { side = 1.5, step = 6, reverse = false } = {}) {
  const line = await page.evaluate(
    async ({ name, side, step, reverse }) => {
      const L = window.__levi;
      const length = (pts) => pts.slice(1).reduce((n, q, i) => n + Math.hypot(q[0] - pts[i][0], q[1] - pts[i][1]), 0);
      const road = L.world.features.roads.filter((r) => r.name === name && r.kind !== "path").sort((a, b) => length(b.points) - length(a.points))[0];
      if (!road) return null;
      const points = reverse ? [...road.points].reverse() : road.points;
      const dense = [points[0]];
      for (let i = 1; i < points.length; i++) {
        const [a, b] = [points[i - 1], points[i]];
        const n = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / step));
        for (let k = 1; k <= n; k++) dense.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
      }
      // the game puts a vehicle that leaves the map back inside this
      const edge = (await (await fetch("/world/meta.json")).json()).size / 2 - 30;
      let best = [];
      let run = [];
      dense.forEach(([x, z], i) => {
        const [ax, az] = dense[Math.max(0, i - 1)];
        const [bx, bz] = dense[Math.min(dense.length - 1, i + 1)];
        const len = Math.hypot(bx - ax, bz - az) || 1;
        const q = [x - ((bz - az) / len) * side, z + ((bx - ax) / len) * side];
        if (Math.abs(q[0]) > edge || Math.abs(q[1]) > edge) run = [];
        else run.push(q);
        if (run.length > best.length) best = run;
      });
      return best;
    },
    { name, side, step, reverse },
  );
  if (!line?.length) throw new Error(`roadLine: ${line ? "none of" : "no road called"} ${name}${line ? " is inside the map" : ""}`);
  return line;
}

/**
 * Takes the skis off and walks with W (and Shift) to within `stop` metres of a point, outdoors or in a room, round walls and people.
 * `cond` runs in the page and ends the walk early when it is true. Returns { end: "there" | "cond", seconds }; throws,
 * saying where the player stands, when they are stuck or `max` seconds have passed.
 */
export async function walk(page, { x, z }, { stop = 1.2, run = true, max = 240, cond = null } = {}) {
  await ready(page);
  const cover = await covered(page);
  if (cover) throw new Error(`walk: ${cover}`);
  // skis turn with A and D, not with the camera
  await wearSkis(page, false);
  const t0 = Date.now();
  const seconds = () => Math.round((Date.now() - t0) / 1000);
  const plan = () => page.evaluate(() => window.__play.walk.plan());
  await page.evaluate(
    ([to, stop]) => {
      const { walk } = window.__play;
      Object.assign(walk, { to, stop });
      walk.plan();
      walk.on = true;
    },
    [[x, z], stop],
  );
  if (run) await page.keyboard.down("ShiftLeft");
  await page.keyboard.down("KeyW");
  try {
    let last = null;
    let still = 0;
    let jams = 0;
    let dead = false;
    while (Date.now() - t0 < max * 1000) {
      if (cond && (await page.evaluate(cond))) return { end: "cond", seconds: seconds() };
      const now = await place(page);
      if (Math.hypot(now.x - x, now.z - z) < stop) return { end: "there", seconds: seconds() };
      still = last && Math.hypot(now.x - last.x, now.z - last.z) < 0.15 ? still + 1 : 0;
      last = now;
      const short = await page.evaluate(() => window.__play.walk.endsShort());
      if (short && dead) throw new Error(`walk: no way through: it ends at ${at(now)}, ${short.toFixed(1)} m from the goal`);
      // whoever stood in the way may have moved on, so look once more
      if (short) await plan();
      dead = !!short;
      if (still >= 8) {
        still = 0;
        if (++jams > 4) throw new Error(`walk: stuck at ${at(now)}: ${(await covered(page)) ?? "nothing is open"}`);
        // a side step and a hop, as a person does who is caught on something the map does not know
        const side = jams % 2 ? "KeyA" : "KeyD";
        await page.keyboard.up("KeyW");
        await page.keyboard.down(side);
        await simWait(page, 0.3 + jams * 0.3);
        await page.keyboard.up(side);
        await page.keyboard.press("Space", { delay: 60 });
        await simWait(page, 0.5);
        await plan();
        await page.keyboard.down("KeyW");
      }
      await sleep(150);
    }
    throw new Error(`walk: ${max} s passed; now at ${at(await place(page))}`);
  } finally {
    await page.keyboard.up("KeyW");
    if (run) await page.keyboard.up("ShiftLeft");
    await page.evaluate(() => {
      window.__play.walk.on = false;
    });
  }
}

const fingers = async (page) => {
  if (thumbsOf.has(page) && (await page.evaluate(() => !!window.__thumbs))) return thumbsOf.get(page);
  thumbsOf.set(page, await (await import("./thumbs.mjs")).thumbs(page));
  return thumbsOf.get(page);
};
const WHEEL_BACK = ".rwheel.choice .hub";
const GEAR_CLOSE = ".tc-x";

/** Picks an entry of the open wheel by its id, with its number key, or with a tap on it when `touch` is set. */
export async function pick(page, id, { touch = false } = {}) {
  if (!(await until(page, (id) => window.__levi.choice.info.open && window.__levi.choice.info.ids.includes(id), id, 1500))) {
    const { open, ids } = await wheel(page);
    throw new Error(open ? `pick: the wheel has no ${id}, only ${ids.join(", ")}` : `pick: no wheel is open for ${id}`);
  }
  await sleep(300);
  const { ids, off, subs } = await wheel(page);
  const i = ids.indexOf(id);
  if (off[i]) throw new Error(`pick: ${id} cannot be chosen: ${subs[i]}`);
  if (touch) await (await fingers(page)).tap(`.rwheel.choice .slot[data-i="${i}"] .lb`);
  else if (i > 9) throw new Error(`pick: ${id} is entry ${i + 1}, which has no number key`);
  else await page.keyboard.press(`Digit${(i + 1) % 10}`);
  await sleep(400);
}

/** Closes the choice wheel, whichever page of it is open, and the gear wheel: with Escape, or when `touch` is set with taps on the choice wheel's middle and on the gear wheel's ×. */
export async function closeWheel(page, { touch = false } = {}) {
  for (let i = 0, open; i < 4 && (open = await wheelOpen(page)); i++) {
    if (touch) await (await fingers(page)).tap(open === "choice" ? WHEEL_BACK : GEAR_CLOSE);
    else await page.keyboard.press("Escape");
    await sleep(400);
  }
  const still = await wheelOpen(page);
  if (still) throw new Error(`closeWheel: the ${still} wheel stays open`);
}

/** Holds X until the scene that is playing ends. Returns whether there was one. */
export async function skipScene(page) {
  if (!(await page.evaluate(() => !!window.__levi.cutscene?.playing?.()))) return false;
  await page.keyboard.down("KeyX");
  const over = await until(page, () => !window.__levi.cutscene.playing(), null, 8000);
  await page.keyboard.up("KeyX");
  if (!over) throw new Error("skipScene: the scene goes on");
  await sleep(500);
  return true;
}

const NOT_FOR_CHAT = ["driver", "police", "lost", "reindeer", "bear", "moose", "dog", "game"];
const HOLD_TALKS = /invite|say goodbye|ask the way/;
const chatWith = (page, role, near) =>
  page.evaluate(
    ([role, near, never]) => {
      const { x, z } = near ?? window.__play.me();
      let best = null;
      let bestD = Number.POSITIVE_INFINITY;
      for (const b of window.__levi.npcs.hittables([])) {
        if (!b.role || !b.onTalk || b.noTalk || b.fight || never.includes(b.role) || (role && b.role !== role)) continue;
        const d = Math.hypot(b.x - x, b.z - z);
        if (d < bestD) [best, bestD] = [b, d];
      }
      window.__play.chatWith = best;
      const bubbles = window.__levi.npcs.bubbles;
      if (!window.__play.heard) {
        window.__play.heard = [];
        const say = bubbles.say.bind(bubbles);
        bubbles.say = (text, pos, o) => {
          window.__play.heard.push({ line: `${o?.who ?? "?"}: ${text}`, by: o?.speaker ?? null });
          return say(text, pos, o);
        };
      }
      return best ? best.role : null;
    },
    [role, near, NOT_FOR_CHAT],
  );
const chatPlace = (page) =>
  page.evaluate(() => {
    const b = window.__play.chatWith;
    const me = window.__play.me();
    const mine = window.__levi.npcs.talkTarget(me.x, me.z, window.__levi.state.player.yaw)?.body === b;
    const front = { x: b.x - Math.sin(b.yaw) * 1.4, z: b.z - Math.cos(b.yaw) * 1.4 };
    return { x: b.x, z: b.z, front, d: Math.hypot(b.x - me.x, b.z - me.z), mine, offered: window.__leviAction().offered, prompt: window.__leviPromptAll() };
  });

/**
 * Talks to a villager who may be walking: goes up to the nearest one who can be talked to (to `near`, else to the player; `role` asks for
 * one role), following them until E offers the talk, then holds E and picks `pick` from their wheel ("soc:chat" is "Just chat", "soc:way",
 * "soc:inv:drink"), or taps E when `pick` is null. Returns { role, said, heard }: what they said in bubbles from the key on, as "Who: text",
 * and everything anybody said meanwhile.
 * It stops in front of them: from behind, E picks their pocket. Throws, with what E offered, when the villager cannot be reached or
 * something else there takes E (a door, a stand, somebody lying on the ground).
 */
export async function chat(page, { role = null, near = null, pick: id = "soc:chat", tries = 8 } = {}) {
  await outdoors(page, "chat");
  const cover = await covered(page);
  if (cover) throw new Error(`chat: ${cover}`);
  const who = await chatWith(page, role, near);
  if (!who) throw new Error(`chat: nobody ${role ? `with the role ${role} ` : ""}can be talked to out here`);
  let at = await chatPlace(page);
  if (at.d > 60) await goNear(page, at);
  const offers = (a) => a.mine && (id ? HOLD_TALKS.test(a.prompt) : a.offered === "talk");
  let from = 0;
  for (let i = 0, talking = false; !talking; i++) {
    if (i === tries) throw new Error(`chat: the ${who} is ${at.d.toFixed(1)} m away and E offers ${at.offered ?? "nothing"} ("${at.prompt}")`);
    // from behind E picks their pocket, and a run into them knocks them over
    if (at.d > 10) await walk(page, at, { stop: 6, max: 15 }).catch(() => {});
    else if (!offers(at)) await walk(page, at.front, { stop: 0.5, run: false, max: 15 }).catch(() => {});
    await face(page, await chatPlace(page));
    at = await chatPlace(page);
    if (!offers(at)) continue;
    from = await page.evaluate(() => window.__play.heard.length);
    const runs = await page.evaluate(() => window.__leviAction().runs);
    // a walker can step out of reach during the key
    if (id) {
      await holdKey(page, "KeyE", 0.9);
      talking = !!(await until(page, () => window.__levi.choice.info.open && window.__leviSocial.npc.menuFor === window.__play.chatWith, null, 1000));
      if (!talking) await closeWheel(page);
    } else {
      await page.keyboard.press("KeyE", { delay: 90 });
      talking = !!(await until(
        page,
        (n) => window.__leviAction().runs > n && window.__leviAction().ran === "talk" && window.__leviSocial.npc.spokenTo === window.__play.chatWith,
        runs,
        1000,
      ));
    }
    at = await chatPlace(page);
  }
  if (id) await pick(page, id);
  await simWait(page, 1);
  const heard = await page.evaluate((n) => window.__play.heard.slice(n).map((h) => ({ line: h.line, theirs: h.by === window.__play.chatWith })), from);
  return { role: who, said: heard.filter((h) => h.theirs).map((h) => h.line), heard: heard.map((h) => h.line) };
}

/** Walks up to a quest giver (`herder`, `bartender`, `instructor`: `GiverId` in quests/defs.ts), presses E and skips their scene. Returns the ids on their wheel, or null. */
export async function talk(page, giver) {
  await outdoors(page, "talk");
  const who = await page.evaluate((g) => {
    const quests = window.__leviQuests;
    return quests.givers.some((q) => q.id === g) ? quests.giverNow(g, window.__levi.state) : null;
  }, giver);
  if (!who) throw new Error(`talk: there is no giver called ${giver}`);
  const here = await place(page);
  if (Math.hypot(here.x - who.x, here.z - who.z) > 60) await goNear(page, who);
  await walk(page, who, { stop: 2, run: false, max: 60 });
  await simWait(page, 0.5);
  await face(page, who);
  await pressAction(page, "quest");
  await sleep(600);
  await skipScene(page);
  const { open, ids } = await wheel(page);
  return open ? ids : null;
}

/** Talks to a giver and takes one of their quests. */
export async function takeQuest(page, giver, quest) {
  await talk(page, giver);
  await pick(page, `ask:${quest}`);
  await pick(page, `take:${quest}`);
  if (!(await until(page, (id) => window.__levi.state.quests.active.some((q) => q.id === id), quest, 3000)))
    throw new Error(`takeQuest: ${quest} was not taken (three at a time is the most)`);
}

/** Hands a quest in to its giver, for those that end there (`turnIn` in quests/defs.ts). Returns the pay; throws when the quest does not end. */
export async function handIn(page, giver, quest) {
  const money = () => page.evaluate(() => window.__levi.state.stats.money);
  const over = (id) => !window.__levi.state.quests?.active.some((q) => q.id === id);
  if (await page.evaluate(over, quest)) throw new Error(`handIn: the player is not on ${quest}`);
  // one E hands in one quest, and with several ready the giver takes the oldest first
  for (let i = 0; i < 3; i++) {
    const before = await money();
    const ids = await talk(page, giver);
    if (await until(page, over, quest, 500)) return +((await money()) - before).toFixed(1);
    if (ids) break;
  }
  const left = await page.evaluate((id) => window.__leviQuests.log(window.__levi.state).active.find((q) => q.id === id)?.text, quest);
  throw new Error(`handIn: ${giver} did not take ${quest}; it still says "${left}"`);
}

/** Walks to a venue's door and in with E. `venue` is an id from the world data, such as "v12". */
export async function enter(page, venue) {
  await outdoors(page, "enter");
  const door = await page.evaluate((id) => window.__levi.world.features.venues.find((v) => v.id === id)?.door, venue);
  if (!door) throw new Error(`enter: ${venue} has no door`);
  const to = { x: door[0], z: door[1] };
  const here = await place(page);
  if (Math.hypot(here.x - to.x, here.z - to.z) > 60) await goNear(page, to);
  await walk(page, to, { stop: 1.4 }).catch(async (e) => {
    // the game offers a door from 4 m, and somebody on the step can keep the walk from getting closer
    const now = await place(page);
    if (Math.hypot(now.x - to.x, now.z - to.z) > 3.5) throw e;
  });
  await face(page, to);
  await pressAction(page, "door");
  if (!(await until(page, (id) => window.__levi.state.interior?.id === id && window.__levi.state.player.mode === "inside", venue, 8000)))
    throw new Error(`enter: E at the door did not lead into ${venue}`);
  await sleep(600);
}

/**
 * Walks to the first of these points the room has ("bar", "counter", "exit", "stage" and so on), with the stick when
 * `touch` is set, and stops as soon as E offers one of them: somebody may stand on the point itself.
 */
export async function walkToPoint(page, kinds, { stop = 0.5, touch = false } = {}) {
  const points = await page.evaluate(() => {
    const room = window.__levi.state.interior;
    return room && window.__levi.interiors.layout(room.id).points.map(({ kind, x, z }) => ({ kind, x, z }));
  });
  if (!points) throw new Error("walkToPoint: the player is outdoors");
  const point = [kinds].flat().reduce((found, kind) => found ?? points.find((p) => p.kind === kind), undefined);
  if (!point) throw new Error(`walkToPoint: no ${[kinds].flat().join(" or ")} here, only ${[...new Set(points.map((p) => p.kind))].join(", ")}`);
  const offered = `(${pointOffered})(${JSON.stringify({ kinds: [kinds].flat() })})`;
  if (!touch) {
    await walk(page, point, { stop, run: false, max: 40, cond: offered });
    return point;
  }
  await ready(page);
  const hands = await fingers(page);
  await hands.walk(point, { stop, push: 0.6, wait: false });
  let end = null;
  for (const t0 = Date.now(); !end && Date.now() - t0 < 40000; await sleep(150)) {
    if (await page.evaluate(offered)) break;
    end = await page.evaluate(() => window.__thumbs.end);
  }
  await hands.stop();
  await sleep(400);
  if (end !== "there" && !(await page.evaluate(offered))) throw new Error(`walkToPoint: ${end ?? "40 s passed"}; now at ${at(await place(page))}`);
  return point;
}

// Runs in the page. `interiors.focus` is the room's own choice; the action says whether a press of E goes to the room.
// "barfight:chair" passes the room's E on while nobody fights. The prompt text is not read: phones have none.
function pointOffered({ x, z, kind, kinds = [kind] }) {
  const L = window.__levi;
  const t = L.interiors.focus?.room === L.state.interior?.id ? L.interiors.focus.t : null;
  if (t?.kind !== "point" || !kinds.includes(t.p.kind)) return false;
  if (x !== undefined && (t.p.x !== x || t.p.z !== z)) return false;
  const { offered } = window.__leviAction();
  if (offered !== "barfight:chair") return offered === "interior";
  return !L.interiors.fight.fighting && L.interiors.bar.prompt(L.state) === null;
}

/**
 * Walks to the point of this kind in the current room ("kiuas", "toilet", "knots"; `PointKind` in interiors/layoutTypes.ts),
 * turns to it and waits until E offers it. Of several, the nearest to `near` (in room metres), else to the player.
 * Returns { kind, x, z }; throws, saying where the player stands and what E offers, when something else has E.
 */
export async function point(page, kind, { near = null } = {}) {
  await ready(page);
  const found = await page.evaluate(
    ({ kind, near }) => {
      const L = window.__levi;
      const room = L.state.interior;
      if (!room) return null;
      const from = near ?? room;
      return L.interiors
        .layout(room.id)
        .points.filter((p) => p.kind === kind)
        .map(({ kind, x, z }) => ({ kind, x, z }))
        .sort((a, b) => Math.hypot(a.x - from.x, a.z - from.z) - Math.hypot(b.x - from.x, b.z - from.z));
    },
    { kind, near },
  );
  if (!found?.length) await walkToPoint(page, kind);
  const cover = await covered(page);
  if (cover) throw new Error(`point: ${cover}`);
  const [goal] = found;
  // close first: somebody or a seat beside the player can take E at the edge of the point's reach
  let short = "";
  for (const stop of [0.5, 0.2]) {
    // a point can sit in furniture: from as near as one gets, E may still reach it
    await walk(page, goal, { stop, run: false, max: 40 }).catch((e) => {
      short = ` (${e.message})`;
    });
    if (await until(page, pointOffered, goal, 1000)) return goal;
    // indoors the player turns only by walking, so a short step towards it
    await face(page, goal);
    await page.keyboard.press("KeyW", { delay: 80 });
    if (await until(page, pointOffered, goal, 1000)) return goal;
  }
  const offers = await page.evaluate(() => `${window.__leviAction().offered ?? "nothing"} ("${window.__leviPromptAll()}")`);
  throw new Error(`point: no E for ${kind} at ${at(await place(page))}; E offers ${offers}${short}`);
}

/**
 * Walks to the counter and opens its wheel with E, or with the stick and the action button when `touch` is set.
 * The button is tapped only while it offers the counter. Returns [{ id, label, sub, off }].
 */
export async function counter(page, { touch = false } = {}) {
  const kinds = ["bar", "counter"];
  await walkToPoint(page, kinds, { touch });
  for (let i = 0; i < 5 && !(await wheel(page)).open; i++) {
    if (touch) {
      // the button follows the offer a moment later, and a friend at the bar can take the tap for their own wheel
      if (!(await until(page, pointOffered, { kinds }, 1500))) break;
      await until(page, () => document.querySelector(".tc-e")?.getBoundingClientRect().width > 0, null, 1500);
      await (await fingers(page)).tap(".tc-e");
      await sleep(900);
      if ((await wheel(page)).open && (await page.evaluate(() => window.__leviAction().ran)) !== "interior") await closeWheel(page, { touch });
      continue;
    }
    await page.keyboard.press("KeyE", { delay: 90 });
    await sleep(900);
  }
  const { open, ids, labels, subs, off } = await wheel(page);
  if (!open) {
    const offers = await page.evaluate(() => `${window.__leviAction().offered ?? "nothing"} ("${window.__leviPromptAll()}")`);
    throw new Error(`counter: no wheel opened at ${at(await place(page))}; E offers ${offers}`);
  }
  return ids.map((id, i) => ({ id, label: labels[i], sub: subs[i], off: off[i] }));
}

// Runs in the page: the free seats of the room, or the free places to sit outdoors, nearest to `from` first.
function freeSeats({ type, near }) {
  const L = window.__levi;
  const room = L.state.interior;
  const from = near ?? room ?? L.state.player;
  const far = (s) => Math.hypot(s.x - from.x, s.z - from.z);
  if (room) {
    const { seatsTaken, playerSeats } = L.interiors.life;
    return L.interiors
      .layout(room.id)
      .seats.map(({ x, z, yaw, type }, i) => ({ i, x, z, yaw, type }))
      .filter((s) => s.type !== "bed" && (!type || s.type === type) && !seatsTaken.has(s.i) && !playerSeats.has(s.i))
      .sort((a, b) => far(a) - far(b));
  }
  const { seatsNear, slotsOf, slotAt, slotHeight, sittable, npcSeated } = window.__seats;
  const found = [];
  for (const seat of seatsNear(from.x, from.z, 250)) {
    for (let i = 0; i < slotsOf(seat); i++) {
      const { x, z } = slotAt(seat, i);
      const key = `${seat.key}:${i}`;
      if (!npcSeated(key) && sittable(slotHeight(seat, L.world.heightAt(x, z))))
        found.push({ key, x, z, yaw: seat.yaw, type: seat.key.startsWith("y:hotTubs:") ? "hotTub" : "bench" });
    }
  }
  for (const c of L.crime.spots.weapons) {
    if (c.w === "chair" && !(L.state.crime?.taken[c.key] > L.state.time) && !npcSeated(c.key))
      found.push({ key: c.key, x: c.x, z: c.z, yaw: c.yaw, type: "chair" });
  }
  return found.filter((s) => !type || s.type === type).sort((a, b) => far(a) - far(b));
}

// Runs in the page: whether a press of E would now sit the player on this very seat.
function seatOffered({ i, key }) {
  const L = window.__levi;
  const { offered } = window.__leviAction();
  if (key !== undefined) return !!offered?.startsWith("sit:") && window.__sit.find(L.state)?.key === key;
  const t = L.interiors.focus?.room === L.state.interior?.id ? L.interiors.focus.t : null;
  if (t?.kind !== "seat" || t.i !== i || t.budge) return false;
  if (offered !== "barfight:chair") return offered === "interior";
  return !L.interiors.fight.fighting && L.interiors.bar.prompt(L.state) === null;
}

const seated = () => (window.__levi.state.interior?.seat ?? -1) >= 0 || !!window.__levi.state.player.bench;

/**
 * Walks to the nearest free seat (to `near` as { x, z }, else to the player), turns to it, waits until E offers it and
 * presses E. `type` indoors is "chair", "armchair", "stool", "bench" or "sofa" (a bed is `point(page, "bed")`); outdoors "bench"
 * (any fixed seat), "chair" (a café's) or "hotTub". Returns { type, x, z, yaw } with `i`, the seat's number in the room,
 * or `key` outdoors. Throws with where the player stood and what E offered at each seat tried.
 */
export async function sit(page, { type = null, near = null, tries = 4 } = {}) {
  await ready(page);
  await closeWheel(page);
  if (await page.evaluate(seated)) throw new Error("sit: the player is sitting already; stand(page) first");
  await wearSkis(page, false);
  const found = await page.evaluate(freeSeats, { type, near });
  const tried = [];
  for (const seat of found.slice(0, tries)) {
    // the side the sitter faces: the other one is often a backrest or a wall
    const front = { x: seat.x - Math.sin(seat.yaw) * 0.7, z: seat.z - Math.cos(seat.yaw) * 0.7 };
    const here = await place(page);
    if (!(await inside(page)) && Math.hypot(here.x - seat.x, here.z - seat.z) > 60) await goNear(page, seat);
    let offered = false;
    let short = "";
    for (const [goal, stop] of [
      [front, 0.35],
      [seat, 0.6],
    ]) {
      // a seat sits in its own furniture: from as near as one gets, E may still reach it
      await walk(page, goal, { stop, run: false, max: 40 }).catch((e) => {
        short = ` (${e.message})`;
      });
      await face(page, seat);
      offered = await until(page, seatOffered, seat, 1000);
      if (!offered) {
        // indoors the player turns only by walking, so a short step towards it
        await page.keyboard.press("KeyW", { delay: 80 });
        offered = await until(page, seatOffered, seat, 1000);
      }
      if (offered) break;
    }
    if (offered) {
      await page.keyboard.press("KeyE", { delay: 90 });
      const down = ({ i, key }) => (key === undefined ? window.__levi.state.interior?.seat === i : window.__levi.state.player.bench?.key === key);
      if (await until(page, down, seat, 3000)) {
        await simWait(page, 1);
        return seat;
      }
    }
    const e = await page.evaluate(() => `${window.__leviAction().offered ?? "nothing"} ("${window.__leviPromptAll()}")`);
    tried.push(`${seat.type} at ${seat.x.toFixed(1)}, ${seat.z.toFixed(1)}: from ${at(await place(page))} E offered ${e}${short}`);
  }
  throw new Error(`sit: ${tried.length ? `could not sit down; ${tried.join("; ")}` : `no free ${type ?? "seat"} here`}`);
}

/**
 * Puts the player on seat number `i` of the room they are in, by the game's sit command and not by keys: for a seat that
 * `sit` cannot walk to, as beside or opposite a seated friend. Returns the seat as `sit` does once they have settled on it.
 */
export async function sitAt(page, i) {
  await ready(page);
  await closeWheel(page);
  if (await page.evaluate(seated)) throw new Error("sitAt: the player is sitting already; stand(page) first");
  const { seat, why } = await page.evaluate((i) => {
    const L = window.__levi;
    const it = L.state.interior;
    if (!it) return { why: "the player is not in a room" };
    const { seats } = L.interiors.layout(it.id);
    if (!seats[i]) return { why: `this room has no seat ${i}, only 0 to ${seats.length - 1}` };
    const { seatsTaken, playerSeats } = L.interiors.life;
    if (seatsTaken.has(i) || playerSeats.has(i)) return { why: `somebody sits on seat ${i}` };
    const { x, z, yaw, type } = seats[i];
    it.x = x - Math.sin(yaw) * 0.6;
    it.z = z - Math.cos(yaw) * 0.6;
    L.commands.push({ type: "sit", seat: i });
    return { seat: { i, x, z, yaw, type } };
  }, i);
  if (why) throw new Error(`sitAt: ${why}`);
  const settled = (i) => window.__levi.state.interior?.seat === i && !!window.__levi.interiors.settledSeat(window.__levi.state);
  if (!(await until(page, settled, i, 6000))) {
    const now = await page.evaluate(
      () =>
        `sits on ${window.__levi.state.interior?.seat ?? "nothing"}, E offers ${window.__leviAction().offered ?? "nothing"} ("${window.__leviPromptAll()}")`,
    );
    throw new Error(`sitAt: not settled on seat ${i}: ${now}`);
  }
  return seat;
}

/** Gets up from a seat with E, or with W where E is busy with something else in reach. */
export async function stand(page) {
  await ready(page);
  await closeWheel(page);
  if (!(await page.evaluate(seated))) throw new Error("stand: the player is not sitting");
  const byE = await page.evaluate(() => {
    const L = window.__levi;
    const { offered } = window.__leviAction();
    return L.state.interior ? offered === "interior" && L.interiors.focus?.t?.kind === "stand" : offered === "sit:stand";
  });
  await page.keyboard.press(byE ? "KeyE" : "KeyW", { delay: 90 });
  if (!(await until(page, () => (window.__levi.state.interior?.seat ?? -1) < 0 && !window.__levi.state.player.bench, null, 3000)))
    throw new Error(`stand: still sitting: ${await page.evaluate(() => window.__leviPromptAll())}`);
  await simWait(page, 1);
}

// not "€15 + tips" (a bar shift) or "2 × €20" (selling pelts), which bring money in, or "€0" (a full coffee card)
const PRICE = /^€(?!0( |$))[\d.,]+( · .*)?$/;

/**
 * Buys something from the open wheel, looking in its groups too, with taps when `touch` is set.
 * Throws when it has a price and no money was paid.
 */
export async function buy(page, id, { touch = false } = {}) {
  await ready(page);
  const shows = async () => (await wheel(page)).ids.includes(id);
  const back = async () => {
    if (touch) await (await fingers(page)).tap(WHEEL_BACK);
    else await page.keyboard.press("Escape");
    await sleep(400);
  };
  // a counter stays open after a purchase, inside the group it came from
  if ((await wheel(page)).group && !(await shows())) await back();
  const { ids } = await wheel(page);
  for (const group of ids.filter((q) => q.startsWith("group:"))) {
    if (await shows()) break;
    await pick(page, group, { touch });
    if (!(await shows())) await back();
  }
  if (!(await shows())) throw new Error(`buy: nobody sells ${id} here, only ${ids.join(", ")}`);
  const now = await wheel(page);
  const price = now.subs[now.ids.indexOf(id)];
  await page.evaluate(() => window.__play.till.watch());
  try {
    await pick(page, id, { touch });
    if (PRICE.test(price) && !(await until(page, () => window.__play.till.paid, null, 1000)))
      throw new Error(`buy: ${id} (${price}) was picked, but nothing was paid; last message: ${await page.evaluate(() => window.__play.toasts.at(-1)?.text)}`);
  } finally {
    await page.evaluate(() => window.__play.till.close());
  }
}

/** Leaves the room through its exit, without the jacket when it is still in a club's coat check (the game asks for a second E). */
export async function leave(page) {
  await closeWheel(page);
  await walkToPoint(page, "exit");
  const out = () => until(page, () => !window.__levi.state.interior, null, 700);
  for (let i = 0; i < 3 && !(await out()); i++) await page.keyboard.press("KeyE", { delay: 90 });
  if (!(await out())) throw new Error(`leave: still in ${await inside(page)}: ${await page.evaluate(() => window.__leviPromptAll())}`);
}

/** Puts the skis on (or takes them off) with C. */
export async function wearSkis(page, on = true) {
  const now = () =>
    page.evaluate(() => {
      const { player, stats } = window.__levi.state;
      return { mode: player.mode, butt: !!player.butt, own: !!stats.hasSkis };
    });
  // somebody who fell gets up in the mode they fell in
  if (!(await until(page, () => window.__levi.state.player.mode !== "crashed", null, 5000))) throw new Error("wearSkis: the player stays down");
  const before = await now();
  // without skis C starts a slide on the backside, which the game also calls "ski"
  if (on && !before.own) throw new Error("wearSkis: the player has no skis (state.stats.hasSkis)");
  if (on ? before.mode === "ski" && !before.butt : before.mode !== "ski") return;
  await page.keyboard.press("KeyC", { delay: 90 });
  const done = (on) => {
    const { mode, butt } = window.__levi.state.player;
    return on ? mode === "ski" && !butt : mode !== "ski";
  };
  if (!(await until(page, done, on, 2000))) throw new Error(`wearSkis: C left the player in mode ${(await now()).mode}`);
}

/**
 * Stands the player at the top of a piste with skis on, for `ski(page, line)` with the line it returns. A player without
 * skis is given a pair.
 */
export async function startRun(page, id, step = 6) {
  await outdoors(page, "startRun");
  const line = await pisteLine(page, id, step);
  await page.evaluate(() => (window.__levi.state.stats.hasSkis = true));
  await goNear(page, { x: line[0][0], z: line[0][1] });
  await wearSkis(page);
  return line;
}

/**
 * Makes the player on skis or a snowboard fall where they are, standing or moving: a full jump with Space, and Space held
 * again in the air, so that they land in the middle of a grab. Returns { x, z, seconds, missed } as they go down, with
 * what became of the jumps before that one; throws with the reason when
 * no fall came.
 */
export async function fall(page, { tries = 4 } = {}) {
  await ready(page);
  await closeWheel(page);
  const why = await page.evaluate(() => {
    const { player, stats } = window.__levi.state;
    if (player.mode === "crashed") return "the player is down already";
    if (player.mode !== "ski" || player.butt) return `the skis are not on (mode ${player.mode}); wearSkis(page) first`;
    return stats.xcSkis && stats.hasSkis ? "nobody jumps on cross-country skis" : null;
  });
  if (why) throw new Error(`fall: ${why}`);
  const t0 = Date.now();
  const down = () => window.__levi.state.player.mode === "crashed";
  const tried = [];
  for (let i = 1; i <= tries; i++) {
    let flew = false;
    try {
      await page.keyboard.down("Space");
      await simWait(page, 1);
      await page.keyboard.up("Space");
      flew = await until(page, () => !window.__levi.state.player.grounded, null, 1000);
      if (flew) {
        await page.keyboard.down("Space");
        await until(page, () => window.__levi.state.player.grounded || window.__levi.state.player.mode === "crashed", null, 6000);
      }
    } finally {
      await page.keyboard.up("Space");
    }
    if (await page.evaluate(down)) {
      const { x, z } = await place(page);
      return { x, z, seconds: Math.round((Date.now() - t0) / 100) / 10, missed: tried };
    }
    const now = await place(page);
    tried.push(`${flew ? "landed on the feet" : "did not leave the ground"} at ${at(now)} (mode ${now.mode})`);
    if (now.mode !== "ski") break;
    await simWait(page, 0.5);
  }
  throw new Error(`fall: no fall came; ${tried.join("; ")}`);
}

/** The middle of a piste from the top down, as [x, z] points about `step` metres apart. */
export const pisteLine = (page, id, step = 6) =>
  page.evaluate(
    ([id, step]) => {
      const { world } = window.__levi;
      const piste = world.features.pistes.find((p) => p.id === id);
      if (!piste) throw new Error(`pisteLine: no piste ${id}`);
      const line = piste.points.map(([x, z]) => [x, z]);
      if (world.heightAt(...line[0]) < world.heightAt(...line.at(-1))) line.reverse();
      return line.flatMap(([x, z], i) => {
        if (!i) return [[x, z]];
        const [fx, fz] = line[i - 1];
        const n = Math.max(1, Math.round(Math.hypot(x - fx, z - fz) / step));
        return Array.from({ length: n }, (_, k) => [fx + ((x - fx) * (k + 1)) / n, fz + ((z - fz) * (k + 1)) / n]);
      });
    },
    [id, step],
  );

async function follow(page, line, { top, push, ahead, max, cond, what }) {
  const t0 = Date.now();
  const seconds = () => Math.round((Date.now() - t0) / 1000);
  if (!(await page.evaluate(([line, top, push, ahead]) => window.__play.ski.start(line, top, push, ahead), [line, top, push, ahead])))
    throw new Error(`${what}: the player is already at the end of the line, at ${at(await place(page))}`);
  try {
    let last = null;
    let still = 0;
    let falls = 0;
    while (Date.now() - t0 < max * 1000) {
      const { on, lost } = await page.evaluate(() => ({ on: window.__play.ski.on, lost: window.__play.ski.lost }));
      if (cond && (await page.evaluate(cond))) return { end: "cond", seconds: seconds(), falls };
      const now = await place(page);
      if (lost) throw new Error(`${what}: ended before the end of the line, at ${at(now)}`);
      if (!on) return { end: "end", seconds: seconds(), falls };
      if (now.mode === "crashed" && last?.mode !== "crashed") falls++;
      still = last && Math.hypot(now.x - last.x, now.z - last.z) < 0.1 ? still + 1 : 0;
      last = now;
      if (still > 25) throw new Error(`${what}: stuck at ${at(now)}`);
      await sleep(300);
    }
    throw new Error(`${what}: ${max} s passed; now at ${at(await place(page))}`);
  } finally {
    await page.evaluate(() => window.__play.ski.end());
  }
}

/**
 * Skis along a line with W, A, S and D, from the first point near the player to its end: brakes above `top` m/s and pushes
 * below `push` (use 8 on cross-country skis). It aims 6 m plus 0.9 s of travel on, which cuts corners; with `ahead` it
 * aims that many metres along the line from where the player is abreast of it (6 takes slalom gates at 12 m/s). `cond` as in walk. Returns { end: "end" | "cond", seconds, falls }; throws
 * when the player is stuck, takes the skis off or `max` seconds have passed.
 */
export async function ski(page, line, { top = 13, push = 6, ahead = 0, max = 120, cond = null } = {}) {
  await ready(page);
  if (!(await page.evaluate(() => window.__levi.state.player.mode === "ski" && !window.__levi.state.player.butt && !window.__levi.sled?.riding)))
    throw new Error("ski: the skis are not on; wearSkis(page) first");
  return follow(page, line, { top, push, ahead, max, cond, what: "ski" });
}

/** The cross-country time trial's course, out and back, as [x, z] points. It starts with E at the first one, on cross-country skis. */
export const trailCourse = (page, step = 6) =>
  page.evaluate((step) => {
    const { net } = window.__levi.xc;
    const length = 2 * net.course.out;
    const n = Math.ceil(length / step);
    return Array.from({ length: n + 1 }, (_, i) => {
      const { x, z } = net.coursePoint((length * i) / n, { x: 0, z: 0, tx: 0, tz: 0 });
      return [x, z];
    });
  }, step);

/** Drives the vehicle the player sits in along a line, as ski does. It backs off by itself when it stands against something, and throws when the player is no longer at the wheel. */
export async function drive(page, line, { top = 12, max = 240, cond = null } = {}) {
  await ready(page);
  if (!(await page.evaluate(() => window.__levi.state.player.mode === "drive" && window.__levi.state.drive.current >= 0)))
    throw new Error("drive: the player is not at a wheel");
  return follow(page, line, { top, push: top, max, cond, what: "drive" });
}

/**
 * Brings the police van up behind the car the player is driving, for the stop that otherwise comes by chance. The van starts
 * `behind` metres back along the way just driven: throws when that is shorter, or a van is already out.
 */
export async function policeStop(page, { behind = 75 } = {}) {
  await ready(page);
  const why = await page.evaluate((behind) => {
    const { player, drive: d, wanted, events } = window.__levi.state;
    const car = player.mode === "drive" ? d.vehicles.find((v) => v.id === d.current) : null;
    if (!car) return "the player is not at a wheel";
    if (car.kind === "kicksled") return "nobody stops a kick sled";
    if (d.police) return `a van is already out (${d.police.phase})`;
    if (wanted?.phase === "chase" || wanted?.phase === "search") return "the police are already after the player, and their van comes by itself";
    const x = (i) => d.trail[i * 2];
    const z = (i) => d.trail[i * 2 + 1];
    let i = d.trail.length / 2 - 1;
    let way = 0;
    for (; i > 0 && way < behind; i--) way += Math.hypot(x(i) - x(i - 1), z(i) - z(i - 1));
    if (way < behind) return `the car has only ${Math.round(way)} m of driving behind it, ${behind} m are needed`;
    d.police = {
      phase: "chase",
      x: x(i),
      z: z(i),
      yaw: Math.atan2(x(i) - x(i + 1), z(i) - z(i + 1)),
      speed: Math.abs(car.speed),
      idx: i + 1,
      t: 0,
      nearT: 0,
      stopT: 0,
      warned: false,
    };
    events.push({ text: "POLIISI! Pull over: stop the vehicle (S).", kind: "info" });
    return null;
  }, behind);
  if (why) throw new Error(`policeStop: ${why}`);
}

// a snow mound or another car in the next bay offers the same action
const besideCar = () => {
  const { car } = window.__play;
  const { drive, state } = window.__levi;
  const target = drive.targetAt(state);
  return window.__leviAction().offered === "vehicle" && !!target && Math.hypot(target.x - car.x, target.z - car.z) < 0.5;
};

/**
 * Walks up to the nearest parked vehicle of a kind ("car", "van", "pickup", "snowmobile", "kicksled") and gets in with E.
 * `near` ({ x, z }) picks the one nearest to a point instead. The car keeps its snow; `clean` takes it off by script.
 * Returns { x, z, yaw, kind, name }. Throws when there is none left or the player did not get in.
 */
export async function takeCar(page, { kind = "car", near = null, clean = false } = {}) {
  await outdoors(page, "takeCar");
  const tried = [];
  let why = null;
  while (tried.length < 4) {
    const car = await page.evaluate(
      ([kind, near, tried]) => {
        const { state, drive } = window.__levi;
        const from = near ?? state.player;
        const gone = (id) => state.drive.taken.includes(id) || drive.netTaken.has(id) || tried.includes(id);
        const free = drive.takeables().filter((t) => t.kind === kind && !gone(t.id));
        const far = (t) => Math.hypot(t.x - from.x, t.z - from.z);
        const best = free.reduce((a, b) => (a && far(a) <= far(b) ? a : b), null);
        return best && { id: best.id, x: best.x, z: best.z };
      },
      [kind, near, tried],
    );
    if (!car) break;
    tried.push(car.id);
    await page.evaluate((car) => {
      window.__play.car = car;
    }, car);
    try {
      const here = await place(page);
      if (Math.hypot(here.x - car.x, here.z - car.z) > 60) await goNear(page, car);
      if (!(await page.evaluate(besideCar))) await walk(page, car, { stop: 1, run: false, max: 60, cond: besideCar });
      await face(page, car);
      await pressAction(page, "vehicle");
      if (!(await until(page, () => window.__levi.state.player.mode === "drive", null, 4000)))
        throw new Error(`E did not put the player in the ${kind} at ${car.x.toFixed(1)}, ${car.z.toFixed(1)}`);
    } catch (e) {
      why = e;
      continue;
    }
    return page.evaluate((clean) => {
      const { vehicles, current } = window.__levi.state.drive;
      const v = vehicles.find((o) => o.id === current);
      if (clean) Object.assign(v, { snow: 0, screen: 0, frost: 0 });
      return { x: v.x, z: v.z, yaw: v.yaw, kind: v.kind, name: v.name };
    }, clean);
  }
  throw new Error(why ? `takeCar: none of the ${tried.length} nearest could be taken; the last: ${why.message}` : `takeCar: no ${kind} left to take`);
}

/** Holds a key for some seconds of game time: E for the second offer, C to plant the skis. It does not check what came of it. */
export async function holdKey(page, code, seconds = 0.7) {
  await page.keyboard.down(code);
  try {
    await simWait(page, seconds);
  } finally {
    await page.keyboard.up(code);
  }
}

const gunState = (page) =>
  page.evaluate(() => {
    const { drawn, aim, cd, fired, loaded, reloading, guns, last } = window.__levi.crime.guns.debug();
    const rounds = (drawn && guns?.[drawn]) ?? 0;
    return { drawn, aim, cd, fired, loaded, reloading, rounds, last, locked: !!document.pointerLockElement, down: (window.__levi.state.brawl?.downT ?? 0) > 0 };
  });

// Runs in the page. Turns the camera as the mouse would and returns how far its middle still is from the point, in metres.
function aimCamera([x, y, z]) {
  const L = window.__levi;
  const cam = L.rig.camera ?? L.camera;
  const dir = cam.getWorldDirection(cam.position.clone());
  const dx = x - cam.position.x;
  const dy = (y ?? L.world.heightAt(x, z) + 1) - cam.position.y;
  const dz = z - cam.position.z;
  const far = Math.hypot(dx, dy, dz);
  const turn = Math.atan2(-dx, -dz) - Math.atan2(-dir.x, -dir.z);
  const tilt = Math.asin(dir.y) - Math.asin(dy / far);
  L.rig.yaw += Math.atan2(Math.sin(turn), Math.cos(turn));
  L.rig.pitch += tilt;
  return far * Math.hypot(turn, tilt);
}

const SHOT_MS = 5_000;

/**
 * Gives the player a gun (20 rounds when they own none), draws it, aims with G held and fires with the left mouse button,
 * keeping the camera on the target as the mouse would. `target` is a point { x, z, y } (y: the height to hit, else 1 m
 * above the ground) or a function for the page that returns one, for a target that moves; when it returns nothing after
 * the first shot, the shooting ends early. Returns { shots, hits }: the shots that left the gun and what the game says
 * they hit ("bear", "player", "body:down" …; a flare's hits come when it lands and are not among them). Throws, saying why, when a shot did not leave the gun. Mouse and keyboard only.
 */
export async function shoot(page, target, { gun = "rifle", shots = 1, within = 0.15 } = {}) {
  const given = await page.evaluate((gun) => window.__levi.setup.gun(gun), gun);
  if (given !== true) throw new Error(`shoot: ${given}`);
  if (!(await until(page, (gun) => window.__levi.crime.guns.debug().drawn === gun, gun, 3000))) {
    throw new Error(`shoot: the ${gun} did not come into the hands (${JSON.stringify(await gunState(page))})`);
  }
  const view = page.viewportSize();
  if (view) await page.mouse.move(view.width / 2, view.height / 2);
  const { fired: before } = await gunState(page);
  const hits = [];
  await page.keyboard.down("KeyG");
  try {
    for (let n = 1; n <= shots; n++) {
      const t0 = Date.now();
      for (;;) {
        let state = await gunState(page);
        if (state.fired >= before + n) {
          hits.push(...(state.last?.hits ?? []));
          break;
        }
        const at = typeof target === "function" ? await page.evaluate(target) : target;
        if (!at) {
          if (n > 1) return { shots: n - 1, hits };
          throw new Error("shoot: the target function gave nothing to aim at");
        }
        const off = await page.evaluate(aimCamera, [at.x, at.y ?? null, at.z]);
        state = await gunState(page);
        if (state.fired >= before + n) continue;
        const stuck = !state.locked ? "the mouse is not locked to the game" : state.drawn === gun && state.rounds <= 0 ? "no rounds left" : null;
        if (stuck || Date.now() - t0 > SHOT_MS * SLACK) {
          const why =
            stuck ??
            (state.drawn !== gun
              ? `the ${gun} is not in the hands`
              : state.down
                ? "the player is knocked down"
                : state.aim < 0.9
                  ? "the gun never came up to aim"
                  : off > within
                    ? `the aim stayed ${off.toFixed(2)} m off the target`
                    : "the trigger did nothing");
          throw new Error(`shoot: shot ${n} of ${shots} did not leave the gun: ${why} (${JSON.stringify(state)})`);
        }
        if (state.drawn === gun && state.aim > 0.9 && off <= within && state.cd <= 0 && !state.reloading) {
          await page.mouse.down();
          try {
            await simWait(page, 0.1);
          } finally {
            await page.mouse.up();
          }
          await until(page, (n) => ((d) => d.fired >= n || d.reloading)(window.__levi.crime.guns.debug()), before + n, 1500);
        } else await sleep(50);
      }
    }
  } finally {
    await page.keyboard.up("KeyG");
  }
  return { shots, hits };
}

// Runs in the page before the game's scripts, so the game's first key listener already reads the layout's letter.
function installLayout(typed) {
  for (const type of ["keydown", "keyup"])
    window.addEventListener(
      type,
      (e) => {
        const key = e.isTrusted && typed[sessionStorage.getItem("zz.layout")]?.[e.shiftKey ? 1 : 0][e.code];
        if (key) Object.defineProperty(e, "key", { value: key, configurable: true });
      },
      true,
    );
}

/**
 * Makes the page's keys type what a French ("fr") or German ("de") keyboard types, or an American one again (null), for
 * engines that cannot be given a real layout. Reloads the page. Keys stay the physical ones ("KeyW" types z on "fr"),
 * only the press carries the letter (a text field still gets the American one), and only a real press counts, so give it a length: page.keyboard.press("KeyW", { delay: 60 }).
 */
export async function keyboardLayout(page, layout) {
  if (layout !== null && !LAYOUTS[layout]) throw new Error(`keyboardLayout: no layout "${layout}", only ${Object.keys(LAYOUTS).join(", ")}`);
  if (!layoutPages.has(page)) {
    const codes = [..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"].map((c) => `Key${c}`);
    for (let i = 0; i < 10; i++) codes.push(`Digit${i}`);
    codes.push("Minus", "Equal", "BracketLeft", "BracketRight", "Semicolon", "Quote", "Backquote", "Backslash", "IntlBackslash", "Comma", "Period", "Slash");
    const table = (name, shift) => Object.fromEntries(codes.map((code) => [code, typedOn(name, code, shift)]));
    await page.addInitScript(installLayout, Object.fromEntries(Object.keys(LAYOUTS).map((name) => [name, [table(name, false), table(name, true)]])));
    layoutPages.add(page);
  }
  await page.evaluate((name) => {
    if (name) sessionStorage.setItem("zz.layout", name);
    else sessionStorage.removeItem("zz.layout");
    // what the game learnt about the keyboard before
    localStorage.removeItem("levisim.keys");
  }, layout);
  await page.reload();
  await resumeGame(page, { online: true });
}

const RUN_OUT = 92; // TRAP_S in src/sledhill/site.ts

/** Takes a toboggan (or a snow tube, by holding E) from the sled hill's rack and rides down one lane. Returns as ski does; throws when the player falls off or stops before the run-out. */
export async function sledRun(page, { tube = false, lane = "family" } = {}) {
  await outdoors(page, "sledRun");
  await page.evaluate(HILL);
  const spot = (s, u) => page.evaluate(([s, u]) => window.__hill(s, u), [s, u]);
  const across = { family: -3.5, kamikaze: 2.5 }[lane];
  if (across === undefined) throw new Error(`sledRun: no lane ${lane}, only family and kamikaze`);
  const carried = () => page.evaluate(() => window.__levi.sled.debug().carrying);
  const wanted = tube ? "snow tube" : "toboggan";
  if ((await carried()) && (await carried()) !== wanted) {
    await page.keyboard.press("KeyQ", { delay: 90 });
    if (!(await until(page, () => !window.__levi.sled.debug().carrying, null, 1500))) throw new Error(`sledRun: the ${await carried()} stays in the hand`);
  }
  if (!(await carried())) {
    const rack = await spot(-8, -9.2);
    const here = await place(page);
    if (Math.hypot(here.x - rack.x, here.z - rack.z) > 60) await goNear(page, rack);
    await walk(page, rack, { stop: 1.6, run: false, max: 60 });
    await face(page, rack);
    if (tube) await holdKey(page, "KeyE");
    else await pressAction(page, "sled:take");
    if (!(await until(page, (kind) => window.__levi.sled.debug().carrying === kind, wanted, 2000)))
      throw new Error(`sledRun: no ${wanted} taken from the rack`);
  }
  await walk(page, await spot(0, across), { stop: 0.8, run: false, max: 60 });
  await face(page, await spot(20, across));
  await pressAction(page, "sled:sit-hill");
  if (!(await until(page, () => window.__levi.sled.riding, null, 3000))) throw new Error("sledRun: the player did not sit on the sled");
  const line = await page.evaluate(
    (u) =>
      Array.from({ length: 24 }, (_, i) => {
        const { x, z } = window.__hill(i * 6, u);
        return [x, z];
      }),
    across,
  );
  const spills = () => page.evaluate(() => window.__levi.sled.debug().spills);
  const before = await spills();
  const run = await follow(page, line, { top: 30, push: 3, max: 60, cond: () => !window.__levi.sled.riding, what: "sledRun" });
  const s = await page.evaluate(() => window.__levi.sled.debug().s);
  if ((await spills()) > before) throw new Error(`sledRun: fell off, ${s.toFixed(0)} m down the hill`);
  if (s < RUN_OUT) throw new Error(`sledRun: got off ${s.toFixed(0)} m down the hill, before the run-out`);
  return run;
}

const liftEntrance = (page, id) => page.evaluate((id) => window.__levi.spots.stand(`lift:${id}`, 2), id);

async function board(page, id, what) {
  await outdoors(page, what);
  const stand = await liftEntrance(page, id);
  if (!stand) throw new Error(`${what}: ${id} has no entrance`);
  const ahead = { x: stand.x - Math.sin(stand.yaw) * 5, z: stand.z - Math.cos(stand.yaw) * 5 };
  const here = await place(page);
  if (Math.hypot(here.x - stand.x, here.z - stand.z) > 60) await goNear(page, stand);
  await walk(page, stand, { stop: 1, run: false, max: 60 });
  await face(page, ahead);
  await pressAction(page, "lift");
  await sleep(900);
  const bought = (await wheel(page)).open;
  if (bought) {
    await buy(page, "liftpass");
    await closeWheel(page);
    await face(page, ahead);
    await pressAction(page, "lift");
  }
  if (!(await until(page, () => window.__levi.state.player.mode === "lift", null, 6000))) throw new Error(`${what}: not on ${id}: ${at(await place(page))}`);
  return bought;
}

/**
 * Walks into a lift's entrance, boards with E (buying a pass from the wheel when the player has none) and rides to the
 * top with Space held. `fast: false` rides at the lift's own speed, as friends ride together; `max` is the longest ride in
 * seconds. `cond` as in walk, checked during the ride. Returns { seconds, bought }.
 */
export async function rideLift(page, id, { fast = true, max = fast ? 240 : 900, cond = null } = {}) {
  const bought = await board(page, id, "rideLift");
  const t0 = Date.now();
  if (fast) await page.keyboard.down("Space");
  try {
    while ((await place(page)).mode === "lift") {
      if (cond && (await page.evaluate(cond))) break;
      if (Date.now() - t0 > max * 1000) throw new Error(`rideLift: still on ${id} after ${max} s`);
      await sleep(200);
    }
  } finally {
    if (fast) await page.keyboard.up("Space");
  }
  return { seconds: Math.round((Date.now() - t0) / 1000), bought };
}

const who = (i) => String.fromCharCode(65 + i);
const ridingAt = (page) =>
  page.evaluate(() => {
    const { player: p, liftStall } = window.__levi.state;
    return { lift: p.mode === "lift" ? p.liftId : null, s: p.liftS, stalled: !!liftStall, mode: p.mode, x: p.x, z: p.z };
  });
const setLiftS = (page, s) =>
  page.evaluate((s) => {
    window.__levi.state.player.liftS = s;
  }, s);
const whereabouts = (riders) =>
  riders
    .map((r, i) => `${who(i)}: ${r.lift ? `${r.lift} at ${r.s.toFixed(1)} m${r.stalled ? ", which stands still" : ""}` : `not on a lift, at ${at(r)}`}`)
    .join("; ");

/**
 * Puts several players on one lift, a given way apart: `apart` is the metres from each player to the next one behind, or one
 * number per player of how far behind the foremost they ride. Boards whoever is not on it yet (as rideLift does, one after
 * another), then moves everybody so that the last one is `from` metres up the line. Holds them so for `settle` seconds while the
 * games hear of each other (after that a slow page falls behind again) and throws, saying where everybody is, unless all ride and are within `within` metres of what was asked.
 * Returns the metres up the line of each.
 */
export async function boardTogether(players, id, { apart = 0, from = 40, within = 1.5, settle = 3 } = {}) {
  const behind = Array.isArray(apart) ? apart : players.map((_, i) => i * apart);
  if (behind.length !== players.length) throw new Error(`boardTogether: ${behind.length} distances for ${players.length} players`);
  const head = from + Math.max(...behind);
  const total = await players[0].evaluate((id) => {
    const { world } = window.__levi;
    const lift = world.features.lifts.find((l) => l.id === id);
    if (!lift) return null;
    const path = world.liftPath(lift);
    return path.slice(1).reduce((sum, p, i) => sum + path[i].distanceTo(p), 0);
  }, id);
  if (total === null) throw new Error(`boardTogether: there is no lift ${id}`);
  if (head >= total - 10) throw new Error(`boardTogether: ${id} is ${total.toFixed(0)} m, too short for ${head.toFixed(0)} m`);
  for (const [i, page] of players.entries()) {
    await ready(page);
    const rider = await ridingAt(page);
    // they ride on while the others walk in, and must not reach the top meanwhile
    if (rider.lift === id) {
      await setLiftS(page, 0);
      continue;
    }
    try {
      if (rider.lift) await getOffLift(page);
      await board(page, id, "boardTogether");
    } catch (e) {
      const riders = await Promise.all(players.map(ridingAt));
      throw new Error(`boardTogether: player ${who(i)} did not get on ${id}: ${e.message.split("\n")[0]}; ${whereabouts(riders)}`);
    }
  }
  await Promise.all(players.map((page, i) => setLiftS(page, head - behind[i])));
  // a page under 10 frames a second rides slower than the others (boot/frame.ts caps a step), so hold them to the first
  for (const end = Date.now() + settle * 1000; Date.now() < end; ) {
    await sleep(200);
    const first = await ridingAt(players[0]);
    await Promise.all(players.slice(1).map((page, i) => setLiftS(page, first.s + behind[0] - behind[i + 1])));
  }
  const riders = await Promise.all(players.map(ridingAt));
  // the hold hides a lift that stands in one game only
  const off = riders.some((r, i) => r.lift !== id || r.stalled !== riders[0].stalled || Math.abs(riders[0].s - r.s - (behind[i] - behind[0])) > within);
  if (off) throw new Error(`boardTogether: asked for ${behind.join(", ")} m behind the foremost on ${id}, got ${whereabouts(riders)}`);
  return riders.map((r) => Math.round(r.s * 10) / 10);
}

// real seconds on a slow page too: the server passes a second invitation to the same player on after 30 s
const INVITE_MS = 60_000;

/** In the page of the host: the key to a cabin (their own, else a rent of `cabin`, with the money for it given) and the room it opens. */
const hostRoom = (cabin) => {
  const { cabins, state } = window.__levi;
  const doors = cabins.doors().map((d) => d.id);
  if (!doors.includes(cabin)) return { why: `there is no cabin ${cabin}, only ${doors.join(", ")}` };
  const keyTo = (id) => cabins.doorRows(id).some((row) => row.id === `cabin:enter:${id}`);
  const inside = state.interior?.id;
  const own = doors.filter(keyTo);
  const mine = own.find((id) => cabins.room(id) === inside) ?? own.find((id) => id === cabin) ?? own[0];
  if (mine) return { room: cabins.room(mine) };
  const row = cabins.doorRows(cabin).find((r) => r.id === `cabin:rent:${cabin}`);
  state.stats.money = Math.max(state.stats.money, row.price);
  cabins.pick(row);
  return keyTo(cabin) ? { room: cabins.room(cabin) } : { why: `${cabin} could not be rented` };
};

/** In the page of the host, who stands in the room: the invitation the phone's Invite button sends. False while the game makes them wait. */
const inviteIn = ([to, room]) => {
  const { social, state } = window.__levi;
  if (!window.__leviNet.remotes.map.has(to)) return "the host's game does not see them online";
  const { act, x, z, interior, label, need } = social.myOffer(state);
  if (act !== "cabin" || interior !== room) return `the host's phone invites to "${label}", not to the cabin`;
  return social.offer(act, x, z, interior, { label, need, to, quiet: true });
};
const invitedTo = (room) => window.__levi.cabins.passes().some((p) => p.room === room);

async function letIn(host, guest, room) {
  if ((await inside(guest)) === room) return;
  const id = await guest.evaluate(() => window.__leviNet.selfId);
  let why = "";
  for (const end = Date.now() + INVITE_MS; !(await guest.evaluate(invitedTo, room)); await sleep(500)) {
    if (Date.now() > end) throw new Error(why || "the invitation did not reach them");
    const sent = await host.evaluate(inviteIn, [id, room]);
    why = typeof sent === "string" ? sent : "";
  }
  await enterRoom(guest, room);
}

/**
 * Puts a host and one guest or several in the host's cabin: the one the host has a key to, else `cabin`, which is rented
 * for them (with the money for it). The host goes in and invites each guest from inside, since an invitation from outside leads
 * to no room; the game lets a host invite once in 8 s, so each further guest takes that long. Returns the id of the room. Throws,
 * naming who is missing and why.
 */
export async function visitCabin(host, guests, { cabin = "cabin1" } = {}) {
  const visitors = [guests].flat();
  if (!visitors.length) throw new Error("visitCabin: no guests");
  for (const page of [host, ...visitors]) await ready(page);
  const { room, why } = await host.evaluate(hostRoom, cabin);
  if (why) throw new Error(`visitCabin: ${why}`);
  await enterRoom(host, room).catch((e) => {
    throw new Error(`visitCabin: the host is missing: ${e.message.split("\n")[0]}`);
  });
  const failed = new Map();
  for (const guest of visitors) await letIn(host, guest, room).catch((e) => failed.set(guest, e.message.split("\n")[0]));
  const missing = [];
  for (const [i, page] of [host, ...visitors].entries()) {
    const now = await inside(page);
    if (now !== room) missing.push(`${i ? `guest ${i}` : "the host"} is ${now ? `in ${now}` : "outdoors"}${failed.has(page) ? ` (${failed.get(page)})` : ""}`);
  }
  if (missing.length) throw new Error(`visitCabin: not everybody is in ${room}: ${missing.join("; ")}`);
  return room;
}

// each closes on Esc
const PANELS = {
  "the pause menu": ".gm.show",
  "the big map": ".map2.show",
  "the help": ".overlay.help.show",
  "the settings": ".snd-panel.show",
  "the recovery code": ".pf-code.show",
  "the character creator": ".pf-creator.show",
  "a gift": ".gift-screen",
  "the airport invitation": ".air-invite",
  "a webcam": ".webcam.show",
  "a card": ".pop-card.show",
};

const openPanel = (page) =>
  page.evaluate(
    (panels) =>
      Object.keys(panels).find((name) => {
        const el = document.querySelector(panels[name]);
        return el?.getClientRects().length && getComputedStyle(el).visibility === "visible";
      }) ?? null,
    PANELS,
  );

async function closePanels(page) {
  await closeWheel(page);
  await page.evaluate(() => {
    document.querySelector(".net-chat-in.show input")?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    const { phone, events } = window.__levi;
    phone.feed.closeSheet(false);
    phone.close();
    events.closeToday();
  });
  for (let i = 0; i < 6 && (await openPanel(page)); i++) {
    await page.keyboard.press("Escape");
    await sleep(400);
  }
  const still = await openPanel(page);
  if (still) throw new Error(`${still} stays open`);
}

// by teleport: E on a lift jumps off a chair, which ends in a fall, and a gondola's doors stay shut
async function getOffLift(page) {
  const id = await page.evaluate(() => {
    const p = window.__levi.state.player;
    return p.mode === "lift" ? p.liftId : null;
  });
  if (id) await teleport(page, await liftEntrance(page, id));
}

async function getOut(page) {
  if ((await page.evaluate(() => window.__levi.state.player.mode)) !== "drive") return;
  await page.keyboard.press("KeyE", { delay: 90 });
  // bailing out of a moving one ends on the ground
  if (!(await until(page, () => !["drive", "crashed"].includes(window.__levi.state.player.mode), null, 8000)))
    throw new Error("E did not get the player out of the vehicle");
}

const onTouch = (page) => page.evaluate(() => document.documentElement.classList.contains("touch"));

const PHONE_MS = 3000;

// a phone that still slides in has its buttons somewhere else a moment later, and a tap then lands on the neighbour
const standsStill = (page, selector) =>
  untilNode(async () => {
    const at = await visibleCentre(page, selector);
    await sleep(150);
    const now = await visibleCentre(page, selector);
    if (!at || !now || at.x !== now.x || at.y !== now.y) return null;
    const onTop = await page.evaluate(
      ([selector, { x, y }]) => [...document.querySelectorAll(selector)].some((e) => e.contains(document.elementFromPoint(x, y))),
      [selector, now],
    );
    return onTop ? now : null;
  }, PHONE_MS);

async function press(page, selector) {
  if (!(await onTouch(page))) return page.click(selector);
  const at = await standsStill(page, selector);
  if (!at) throw new Error(`nothing to tap at ${selector}: it is not shown, still moves or lies under something else`);
  if (!hands.has(page)) hands.set(page, await touchHands(page));
  await hands.get(page).tap(at);
}

const lastSaid = (page) => page.evaluate(() => window.__play?.toasts.at(-1)?.text ?? "nothing");

/**
 * Opens the phone when it is closed, with P or, on a touch page, a tap on the phone button, after closing any wheel.
 * Returns whether it had to. Throws when the phone stays closed.
 */
export async function openPhone(page) {
  await ready(page);
  if (await page.evaluate(() => window.__levi.phone.isOpen)) return false;
  await closeWheel(page);
  const touch = await onTouch(page);
  if (touch) await press(page, ".tc-ph");
  else await page.keyboard.press("KeyP");
  if (!(await until(page, () => window.__levi.phone.isOpen, null, PHONE_MS)))
    throw new Error(`openPhone: ${touch ? "a tap on the phone button" : "P"} did not open the phone; the game last said: ${await lastSaid(page)}`);
  return true;
}

// Runs in the page. Null while one phone page turns into the next.
function phoneView() {
  if (window.__levi.phone.selfie) return "camera";
  if (!window.__levi.phone.isOpen) return "closed";
  const shown = (selector) => [...document.querySelectorAll(selector)].some((e) => e.checkVisibility());
  const views = [shown(".ph.show .ph-home") && "home", shown(".ph.show .fg-tabs [data-t=cam]") && "feed"].filter(Boolean);
  return views.length === 1 ? views[0] : views.length ? null : "other";
}

/**
 * Opens the phone's camera from wherever the phone is, through Frostagram as a player does: the front camera, or with
 * `back: true` the back one. Throws when the camera does not come up.
 */
export async function openCamera(page, { back = false } = {}) {
  await openPhone(page);
  const view = async () => (await until(page, phoneView, null, PHONE_MS)) ?? "between two pages";
  if ((await view()) === "other") {
    await page.evaluate(() => window.__levi.phone.close());
    await openPhone(page);
  }
  if ((await view()) === "home") {
    const n = await page.evaluate(() => [...document.querySelectorAll(".ph.show .ph-app")].find((app) => app.textContent.includes("Frostagram"))?.dataset.n);
    if (!n) throw new Error("openCamera: the phone has no Frostagram");
    await press(page, `.ph.show .ph-app[data-n="${n}"]`);
    if (!(await untilNode(async () => ["feed", "camera"].includes(await page.evaluate(phoneView)), PHONE_MS)))
      throw new Error(`openCamera: Frostagram did not open, the phone shows ${await view()}`);
  }
  if ((await view()) === "feed") await press(page, ".ph.show .fg-tabs [data-t=cam]");
  if (!(await until(page, () => window.__levi.phone.selfie, null, PHONE_MS)))
    throw new Error(`openCamera: the camera did not come up, the phone shows ${await view()}; the game last said: ${await lastSaid(page)}`);
  // the sheet of the last photo keeps the camera from taking the next one
  await page.evaluate(() => window.__levi.phone.feed.closeSheet(false));
  if ((await page.evaluate(() => window.__levi.phone.backCamera)) !== back) {
    await press(page, ".ph-sf.show [data-a=lens]");
    if (!(await until(page, (back) => window.__levi.phone.backCamera === back, back, PHONE_MS)))
      throw new Error(`openCamera: Flip did not turn to the ${back ? "back" : "front"} camera`);
  }
}

/**
 * Leaves a player on foot with nothing open: ends a scene, closes wheels, panels, cards and the phone, gets up, leaves the
 * room, the vehicle or the lift and takes the skis off. Returns what it could not end, as a list of texts. The players tool calls it
 * before each step.
 */
export async function clear(page) {
  if (!(await page.evaluate(() => !!window.__levi && !document.querySelector(".title.show")).catch(() => false))) return [];
  const left = [];
  const attempt = (what) => what().catch((e) => left.push(e.message.split("\n")[0]));
  await attempt(async () => {
    await ready(page);
    await page.evaluate(() => {
      window.__thumbs?.done("cleared");
      window.__play.walk.on = false;
      window.__play.ski.end();
    });
    await skipScene(page);
  });
  await attempt(() => closePanels(page));
  await attempt(async () => {
    if (await page.evaluate(seated)) await stand(page);
  });
  await attempt(async () => {
    if (await inside(page)) await leave(page);
  });
  await attempt(() => getOut(page));
  await attempt(() => getOffLift(page));
  await attempt(() => wearSkis(page, false));
  const mode = await page.evaluate(() => window.__levi.state.player.mode).catch(() => "gone");
  if (!left.length && mode !== "walk") left.push(`the player is still in mode "${mode}"`);
  // the touch buttons come back a moment after the phone or its camera has closed
  if (
    !left.length &&
    !(await until(
      page,
      () => !document.documentElement.classList.contains("touch") || document.querySelector(".tc-ph")?.getBoundingClientRect().width > 0,
      null,
      3000,
    ))
  )
    left.push("the touch buttons are still hidden");
  return left;
}

const CLEAR_MS = 90_000;

// a page that stops answering would otherwise hold the run for ever
const inTime = (work) => {
  let timer;
  const late = new Promise((_, no) => {
    timer = setTimeout(no, CLEAR_MS, new Error("the page did not answer in time"));
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
};

/** `clear` on every open page of a run: one line that names what stayed, by player, or null. */
export async function clearAll(players) {
  const left = await Promise.all(
    players.map(async (page, i) => {
      if (page.isClosed()) return [];
      const stayed = await inTime(clear(page)).catch((e) => [e.message.split("\n")[0]]);
      return stayed.map((text) => `${String.fromCharCode(65 + i)}: ${text}`);
    }),
  );
  return left.flat().length ? `WARNING not cleared before this step: ${left.flat().join("; ")}` : null;
}
