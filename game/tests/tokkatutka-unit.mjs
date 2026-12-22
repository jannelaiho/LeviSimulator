import { build } from "esbuild";
import { installBeasts } from "./helpers/beasts.mjs";
import { installBrowserStubs } from "./helpers/browser.mjs";

installBrowserStubs();
const store = new Map();
globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
const out = await build({
  stdin: {
    contents: `
export * from "./src/tokkatutka/board.ts";
export * from "./src/tokkatutka/share.ts";
export * from "./src/tokkatutka/trust.ts";
export * from "./src/tokkatutka/lines.ts";
export * from "./src/tokkatutka/rules.ts";
export * from "./src/tokkatutka/wire.ts";
export { Reindeer } from "./src/npc/reindeer.ts";
export { Vehicles } from "./src/npc/vehicles.ts";
export { BEASTS } from "./src/npc/beast/list.ts";
export { installBeast } from "./src/npc/beast/data.ts";
export * as THREE from "three";
`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
  define: { "import.meta.env": '{"DEV":false}' },
});
const M = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);
installBeasts(M);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};
const told = (x, z, more = {}) => ({ x, z, ageS: 0, real: true, doubted: false, ...more });
const drive = (b, from, to, step = 10) => {
  const heard = [];
  for (let x = from; from < to ? x <= to : x >= to; x += from < to ? step : -step) {
    const h = b.hear(x, 0);
    if (h) heard.push(`${h.what}@${Math.round(h.d)}`);
  }
  return heard;
};

{
  const w = M.decodeTold(M.encodeTold(told(12.34, -56.78, { ageS: 90, doubted: true })));
  ok(w.x === 12.34 && w.z === -56.78 && w.ageS === 90 && w.real && w.doubted, "a warning survives the trip");
  for (const d of [[], [0, 0, 0], [0, 0, 0, 4], [0, 0, -1, 1], [0.5, 0, 0, 1], ["0", 0, 0, 1], [2e6, 0, 0, 1]])
    ok(!M.decodeTold(d), `refuses ${JSON.stringify(d)}`);
}
{
  const b = new M.Board();
  b.put(7, "Aino", told(0, 0), 0);
  ok(drive(b, -1000, -600).length === 0, "too far away to hear it");
  ok(drive(b, -600, 300).join() === "bell@390", "one bell on the way in, none on the way out");
  ok(drive(b, 300, -300).length === 0, "none on turning back at once");
  drive(b, -300, -900);
  ok(drive(b, -900, 0).length === 1, "it rings again on another trip");
}
{
  const b = new M.Board();
  b.put(7, "Aino", told(0, 0), 0);
  ok(drive(b, 200, 390).length === 0, "driving away from it rings nothing");
  const c = new M.Board();
  c.put(7, "Aino", told(50, 0), 0);
  ok(c.hear(0, 0)?.what === "bell", "a parked car right beside it hears it");
  const own = new M.Board();
  own.put(M.SELF, "", told(0, 0), 0);
  ok(drive(own, -600, 600).length === 0, "nobody hears their own bell");
}
{
  const b = new M.Board();
  b.put(7, "Aino", told(0, 0, { real: false }), 0);
  ok(drive(b, -600, 300).join() === "bell@390,nothing@10", "a believed lie is found out after passing the place");
  const c = new M.Board();
  c.put(7, "Aino", told(0, 0, { real: false, doubted: true }), 0);
  ok(drive(c, -600, 300).join() === "bell@390", "nobody looks for the reindeer of a known liar");
}
{
  const b = new M.Board();
  b.put(7, "Aino", told(0, 0, { ageS: 3000 }), 0);
  b.expire(599_000);
  ok(b.all.length === 1, "an old warning keeps its own hour");
  b.expire(600_000);
  ok(b.all.length === 0, "and ends with it");
  for (let i = 0; i < 9; i++) b.put(7, "Aino", told(i * 500, 0), i);
  ok(b.all.length === 3 && b.all.some((w) => w.x === 4000), "a player has at most three, the newest stay");
}
{
  const b = new M.Board();
  b.put(M.SELF, "", told(0, 0), 0);
  b.put(7, "Aino", told(10, 0), 5000);
  ok(b.all.length === 1 && b.all[0].from === M.SELF, "a second warning of the same animals changes nothing");
  b.put(7, "Aino", told(200, 0, { real: false }), 0);
  b.put(8, "Veikko", told(205, 0), 0);
  ok(b.all.length === 2 && b.all[1].from === 8 && b.all[1].real, "real reindeer replace a lie");
  ok(b.known(260, 0) && !b.known(500, 0), "believed places are known");
  b.forgetOthers();
  ok(b.all.length === 1 && b.all[0].from === M.SELF, "another room keeps only my own");
}
{
  const b = new M.Board();
  b.setBus("herd1", 0, 0);
  ok(drive(b, -600, 0).length === 1 && drive(b, 0, 100).length === 0, "the bus driver warns about the herd once");
  b.setBus("herd2", 100, 0);
  ok(b.hear(0, 0)?.what === "bell", "the next herd rings again");
  b.setBus("", 100, 0);
  ok(!b.known(100, 0) && !b.hear(50, 0), "and stops when the herd is gone");
}
{
  const { doubted, remembered } = M;
  let lies = 0;
  const seen = [];
  for (let i = 0; i < 3; i++) seen.push(doubted((lies = remembered(lies, false))));
  ok(seen.join() === "false,false,true", "the third lie is one too many");
  ok(!doubted(remembered(lies, true)), "one true warning is believed again after three lies");
  for (let i = 0; i < 20; i++) lies = remembered(lies, false);
  let honest = 0;
  while (doubted(lies)) (lies = remembered(lies, true)), honest++;
  ok(honest === 3, "the worst liar needs three");
  const set = localStorage.setItem;
  localStorage.setItem = () => {
    throw new Error("full");
  };
  for (let i = 0; i < 3; i++) M.saveLies("full", remembered(M.loadLies("full"), false));
  ok(doubted(M.loadLies("full")), "a browser that cannot save still remembers the lies");
  localStorage.setItem = set;
  M.saveLies("a", 4);
  ok(M.loadLies("a") === 4 && M.loadLies("b") === 0, "each character has its own name to lose");
  store.set("levi.tokkatutka.lies.c", "lots");
  ok(M.loadLies("c") === 0, "a broken save is a clean start");
}
{
  const texts = [M.pressLine(true, 0, 0), M.pressLine(true, 3, 2), M.pressLine(false, 0, 1), M.pressLine(false, 1, 2), M.pressLine(false, 2, 3)];
  ok(new Set(texts).size === 5, "each press has its own line");
  ok(texts[1].startsWith("There really are") && texts[4].includes("Nobody believes"), "and the right one");
  const w = { from: 7, doubted: false };
  ok(M.heardLine({ what: "bell", w: { ...w, doubted: true }, d: 300 }, "Aino").includes("always says so"), "a known liar");
  ok(M.heardLine({ what: "nothing", w, d: 10 }, "Aino").startsWith("No reindeer here"), "a lie found out");
  ok(M.thanksLine("Aino", true).includes("drove on") && !M.thanksLine("Aino", false).includes("drove on"), "the sender learns which");
  ok(M.heardLine({ what: "bell", w, d: 312 }, "Aino").includes("in 300 m, says Aino"), "the bell says how far and who");
  ok(M.heardLine({ what: "bell", w, d: 40 }, "Aino").includes("right here"), "or right here");
}
{
  const sent = [];
  let open = true;
  const b = new M.Board();
  const s = new M.TokkaShare(
    b,
    (op, data) => open && (sent.push([op, ...data]), true),
    () => 0,
  );
  b.put(M.SELF, "", told(0, 0), 0);
  b.put(M.SELF, "", told(500, 0), 0);
  b.put(7, "Aino", told(900, 0), 0);
  open = false;
  s.welcome(false, 60_000);
  s.tick(60_000);
  open = true;
  for (let t = 60_500; t < 63_000; t += 500) s.tick(t);
  ok(sent.map((m) => m[0]).join() === "join,prog,prog", "coming in: asks once, then tells its own two, one at a time");
  ok(sent[1][3] === 61 && sent[2][1] === 50_000, "with their age");
  b.put(7, "Aino", told(900, 0), 70_000);
  s.asked(70_000);
  s.asked(70_000);
  for (let t = 70_000; t < 73_000; t += 500) s.tick(t);
  ok(sent.length === 5, "two newcomers at once get one answer, with only my own warnings");
  s.later(b.all[0]);
  s.thank(7, true);
  open = false;
  s.tick(80_000);
  open = true;
  for (let t = 80_500; t < 82_500; t += 500) s.tick(t);
  ok(
    sent
      .slice(5)
      .map((m) => m.join())
      .join(";") === "prog,0,0,81,1;done,7,1",
    "a warning and a thank-you wait until the room takes them",
  );
  s.welcome(true, 90_000);
  ok(b.all.length === 3, "a resumed connection keeps the others' warnings");
  s.welcome(false, 90_000);
  ok(b.all.length === 2, "another room does not");
}
{
  const b = new M.Board();
  for (let i = 0; i < 3; i++) b.put(M.SELF, "", told(i * 500, 0), i);
  b.put(7, "Aino", told(5000, 0, { doubted: true }), 0);
  ok(!b.known(5000, 0), "a liar's warning is not known");
  b.put(M.SELF, "", told(5000, 0), 9);
  ok(b.all.length === 3 && b.all.every((w) => w.from === M.SELF), "taking over a place counts towards the three");
  const c = new M.Board();
  c.put(7, "Aino", told(0, 0), 0);
  c.forgetIds(() => true);
  ok(c.known(0, 0), "known while its sender is here");
  c.forgetIds(() => false);
  ok(!c.known(0, 0) && c.all.length === 1, "newcomers have not heard it once the sender is gone");
  c.put(9, "Aino", told(0, 0), 0);
  ok(c.all[0].from === 9, "a sender who comes back with a new id gets it back");
}
{
  const b = new M.Board();
  const lie = M.pressed(b, 2, false, 0, 0);
  ok(lie.lies === 3 && lie.told.doubted && !lie.told.real, "the third lie goes out disbelieved");
  let r = M.pressed(b, 5, true, 0, 0);
  ok(r.lies === 4 && r.told.doubted, "a true one wins trust back");
  b.put(M.SELF, "", r.told, 0);
  r = M.pressed(b, 4, true, 20, 0);
  ok(r.lies === 4 && !r.told, "but the same animals only once");
  r = M.pressed(b, 2, true, 20, 0);
  ok(r.lies === 2 && r.told && !r.told.doubted, "believed again, the place can be warned about properly");
  b.put(M.SELF, "", r.told, 0);
  ok(!M.pressed(b, 2, true, 20, 0).told, "and then it is known");
  const c = new M.Board();
  c.put(7, "Aino", told(0, 0, { doubted: true }), 0);
  c.put(M.SELF, "", M.pressed(c, 5, true, 0, 0).told, 0);
  ok(M.pressed(c, 4, true, 0, 0).lies === 4, "also when another liar warned here first");
  c.expire(3_600_000);
  ok(M.pressed(c, 4, true, 0, 0).lies === 3, "an hour later they count again");
}
{
  const b = new M.Board();
  const warned = [9];
  const called = [];
  b.put(7, "Aino", told(300, 0), 0);
  b.put(7, "Aino", told(100, 0, { real: false }), 0);
  b.put(8, "Veikko", told(200, 0, { doubted: true }), 0);
  b.put(8, "Veikko", told(900, 0), 0);
  M.tellVillage(b, 0, 0, warned, called);
  ok(warned.join() === "300,0,100,0", "cars slow down where they believe it, near enough");
  ok(called.join() === "300,0,200,0", "a herd goes to each true place, believed or not");
  M.tellVillage(b, 5000, 0, warned, called);
  ok(!warned.length && !called.length, "nothing far away");
}

const flat = {
  features: { roads: [], lifts: [], pistes: [], venues: [], buildings: [] },
  heightAt: () => 0,
  isOnRoad: () => true,
  pisteAt: () => null,
  collide: () => false,
};
const { THREE } = M;
const ctx = (over = {}) => ({
  dt: 0.3,
  px: 0,
  pz: 0,
  fill: false,
  cam: new THREE.Vector3(),
  frustum: { intersectsSphere: (s) => s.center.z < 0 },
  bodies: [],
  obstacles: [],
  budget: 1,
  ...over,
});
{
  const seen = { x: 0, z: 0 };
  const herdAt = (x, z, over) => {
    const r = new M.Reindeer(flat, 5);
    r.called.push(x, z);
    r.stepCalled(ctx(over));
    return r;
  };
  const r = herdAt(300, 300);
  ok(r.activeCount >= 3 && r.nearest(300, 300, 40, seen) < 40 && Math.hypot(seen.x - 300, seen.z - 300) < 40, "a herd comes to the warned place");
  const n = r.activeCount;
  const places = () =>
    r.deer
      .filter((d) => d.active)
      .map((d) => `${d.x},${d.z}`)
      .join();
  const before = places();
  for (let i = 0; i < 9; i++) r.stepCalled(ctx());
  ok(r.activeCount === n && places() === before, "and stays, only one herd");
  const full = (seen) => {
    const q = new M.Reindeer(flat, 5);
    for (let h = 0; h < 4; h++) q.placeHerd(h, 200, seen ? -200 : 200, 4);
    q.called.push(-300, 300);
    q.stepCalled(ctx());
    return [q.activeCount, q.nearest(-300, 300, 40, { x: 0, z: 0 }) < 40];
  };
  ok(!full(true)[1] && full(true)[0] === 16, "herds in view stay where they are");
  ok(full(false)[1] && full(false)[0] < 21, "one out of view moves over");
  for (const gap of [150, 300, 600]) {
    const fast = new M.Reindeer(flat, 5);
    const met = [-800, -800 - gap].map((at) => {
      fast.called.push(0, at);
      return { at, n: 99 };
    });
    for (let z = 0; z > -800 - gap; z -= 1) {
      fast.stepCalled(ctx({ dt: 1 / 40, pz: z, cam: new THREE.Vector3(0, 0, z), camVX: 0, camVZ: -40, frustum: { intersectsSphere: (s) => s.center.z < z } }));
      for (const m of met) if (z === m.at + 200) m.n = fast.nearest(0, m.at, 50, seen);
    }
    ok(
      met.every((m) => m.n < 50),
      `a fast driver meets reindeer at both of two places ${gap} m apart`,
    );
  }
  for (const gap of [200, 250]) {
    const many = new M.Reindeer(flat, 5);
    const met = [0, 1, 2, 3, 4, 5].map((i) => ({ at: -800 - i * gap, n: 99 }));
    let placings = 0;
    const place = many.placeHerd.bind(many);
    many.placeHerd = (...a) => {
      placings++;
      place(...a);
    };
    for (let z = 0; z > met[5].at - 500; z -= 1) {
      many.called.length = 0;
      for (const m of met) if (Math.abs(m.at - z) < 600) many.called.push(0, m.at);
      many.stepCalled(ctx({ dt: 1 / 25, pz: z, cam: new THREE.Vector3(0, 0, z), camVX: 0, camVZ: -25, frustum: { intersectsSphere: (s) => s.center.z < z } }));
      for (const m of met) if (z === m.at + 100) m.n = many.nearest(0, m.at, 50, seen);
    }
    ok(
      met.every((m) => m.n < 50),
      `reindeer at all six places ${gap} m apart`,
    );
    ok(placings === 6, `each place gets its herd once, ${gap} m apart (${placings})`);
  }
  {
    const busy = new M.Reindeer(flat, 5);
    for (let h = 0; h < 4; h++) {
      busy.placeHerd(h, 200 * h - 300, 300, 4);
      busy.called.push(200 * h - 300, 300);
    }
    busy.called.push(0, 480, 200, 480);
    for (let i = 0; i < 9; i++) busy.stepCalled(ctx());
    ok(
      [-300, -100, 100, 300].every((x) => busy.nearest(x, 300, 50, seen) < 50) && busy.nearest(0, 480, 50, seen) === 50,
      "two warned places never take each other's herd",
    );
  }
  {
    const spare = new M.Reindeer(flat, 5);
    spare.placeHerd(0, 0, -300, 4);
    spare.called.push(0, -300);
    const step = (pz) => spare.stepCalled(ctx({ dt: 1, pz, cam: new THREE.Vector3(0, 0, pz), frustum: { intersectsSphere: () => false } }));
    step(-280);
    spare.called.push(0, -700);
    step(-420);
    ok(spare.nearest(0, -700, 50, seen) < 50, "a new warning ahead gets a herd");
    ok(spare.nearest(0, -300, 50, seen) < 50, "and the place just passed keeps its own while other herds are free");
  }
  ok(herdAt(300, -300).activeCount === 0, "never while the player looks at the place");
  ok(herdAt(0, -540).activeCount >= 3, "but far down the road it may appear");
  ok(herdAt(700, 0).activeCount === 0, "not where it would be cleared away again");
}
{
  const road = { id: "r1", kind: "main", width: 7.5, points: Array.from({ length: 61 }, (_, i) => [0, -i * 20]) };
  const slowest = (warned) => {
    const t = new M.Vehicles({ ...flat, features: { ...flat.features, roads: [road] } }, 1);
    t.warned.push(...warned);
    const v = t.list.find((q) => !q.active);
    Object.assign(v, {
      active: true,
      type: 0,
      style: 0,
      wreck: null,
      slot: -1,
      v: 11,
      vmax: 11,
      x: 1.875,
      z: 0,
      yaw: 0,
      honkT: 0,
      stopT: 0,
      cur: { r: 0, i: 0, dir: 1, t: 0 },
    });
    let min = 11;
    for (let i = 0; i < 2500 && v.z > -700; i++) {
      t.drive(v, { dt: 1 / 30, px: 1e6, pz: 1e6, pmode: "walk", obstacles: [], bodies: [] }, 1e6, 11);
      min = Math.min(min, v.v);
    }
    return { min, end: v.v };
  };
  const warned = slowest([0, -400]);
  ok(slowest([]).min > 10, "village cars keep their speed without a warning");
  ok(warned.min < 6.5 && warned.min > 4 && warned.end > 10, "they slow down at a warned place and drive on");
}
process.exit(bad ? 1 : 0);
