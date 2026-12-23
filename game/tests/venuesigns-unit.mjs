import { installBrowserStubs } from "./helpers/browser.mjs";
import { buildWorld, bundleWorld } from "./helpers/world.mjs";

installBrowserStubs();
const M = await bundleWorld(`
export { canWrite, layLetters } from "./src/world/venueSign/letters.ts";
export { SIGN_PAINT, signLayout } from "./src/world/venueSign/paint.ts";
export { signSpec } from "./src/world/venueSign/spec.ts";
export { DEPTH, signFixings } from "./src/world/venueSign/fixings.ts";
export { placeSign, venueSignMesh } from "./src/world/venueSigns.ts";
export { VENUE_SIGNS } from "../places/levi/content/venueSigns.ts";
`);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const { f, town, q } = buildWorld(M);
const specs = f.venues.map((v) => ({ v, spec: M.signSpec(v, M.VENUE_SIGNS) }));
const words = (s) => [s.above, s.name, s.below].filter(Boolean).join(" ");

const mute = specs.filter(({ spec }) => !M.canWrite(words(spec)));
ok(!mute.length, `every venue's name can be written in the drawn letters (${mute.map(({ v }) => v.name).join(", ")})`);
ok(!M.canWrite("Ж"), "a letter that is not drawn is noticed");
const plain = (t) =>
  t
    .toLowerCase()
    .replace(/\(.*\)/, "")
    .replace(/[^\p{L}\d]/gu, "");
const renamed = specs.filter(({ v, spec }) => plain(words(spec)) !== plain(v.name));
ok(!renamed.length, `a sign says the venue's whole name (${renamed.map(({ v }) => v.name).join(", ")})`);
const ids = new Set(f.venues.map((v) => v.id));
ok(
  Object.keys(M.VENUE_SIGNS).every((id) => ids.has(id)),
  "every sign in the place's list belongs to a venue",
);
ok(
  specs.every(({ spec }) => spec.ink !== spec.ground),
  "no name has the colour of what it stands on",
);

const tooBig = specs.filter(({ spec }) => {
  const { w, h, lines } = M.signLayout(spec);
  return w > 6.05 || h > 1.75 || lines.some((l) => l.x < 0 || l.y < 0 || l.y + l.cap > h);
});
ok(!tooBig.length, `every sign fits its wall and holds its words (${tooBig.map(({ v }) => v.name).join(", ")})`);
const long = M.signLayout({ make: "kelo", name: "Rinneravintola Pitkänimi Siwakka", ink: "black", ground: "cream" });
ok(long.w <= 6.01 && long.lines[0].cap < 0.5, `a name too long for a wall is written smaller (${long.w.toFixed(1)} m)`);
const [flat, dotted] = ["Panimo", "Panimö"].map((name) => M.signLayout({ make: "neon", name, ink: "amber", ground: "black" }));
ok(dotted.h > flat.h && dotted.lines[0].y - 0.27 * dotted.lines[0].cap > 0.05, "the dots of Ö have room on the sign");
ok(M.layLetters("Ä", 40).strokes.filter((s) => s.dot).length === 1, "the dots are drawn as points, also with a pen that has cut ends");

const reach = (parts, k) => parts.flatMap(({ geo }) => [...geo.attributes.position.array].filter((_, i) => i % 3 === k));
for (const make of Object.keys(M.DEPTH)) {
  const wall = M.signFixings(make, 4, 1, { on: "wall", reach: 1.3 }).solid;
  ok(Math.min(...reach(wall, 2)) < -1.3, `${make}: its arms reach the wall behind it`);
  const porch = M.signFixings(make, 4, 1, { on: "porch", doorX: 1.6 }).solid;
  ok(Math.min(...reach(porch, 1)) <= -0.95 && Math.max(...reach(porch, 0)) <= 2.02, `${make}: over a porch it stands on legs`);
}

const faces = ["venue-signs", "venue-signs-lit"].map((n) => town.group.getObjectByName(n));
const shown = faces.flatMap((m) => m.userData.venues);
ok(new Set(shown).size === shown.length, "no venue has two signs");
const without = f.venues.filter((v) => !shown.includes(v.id)).map((v) => v.name);
ok(without.sort().join("|") === "Bar Iihku|Old Pals|Tuikkuu", `only the houses with signs of their own go without (${without.join(", ")})`);

const inWall = [];
for (const m of faces)
  m.userData.venues.forEach((id, i) => {
    const p = m.geometry.attributes.position;
    const [a, b] = [0, 1].map((k) => [p.getX(i * 8 + k), p.getZ(i * 8 + k)]);
    for (let t = 0.02; t < 1; t += 0.08) if (q.nearBuilding(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, 0.1)) return inWall.push(id);
  });
ok(!inWall.length, `every sign is clear of the walls (${inWall.join(", ")})`);

const venue = { id: "x", name: "Baari", kind: "bar" };
const it = { venue, spec: M.signSpec(venue, {}), x: 0, y: 3, z: 0, yaw: 0, out: 0, on: "wall" };
const out = M.placeSign(it, (_, z) => z > 0.6);
ok(out.hold.reach === 0.4 + 0.75 && out.y - out.h / 2 === 3, "a sign hung further out has longer arms and keeps its lower edge");
const signs = M.venueSignMesh([out], M.SIGN_PAINT);
const [lit, lamplit] = signs.meshes.map((m) => m.material.color);
signs.light(1, 0);
const dark = [lit.r, lamplit.r];
signs.light(1, 1);
ok(dark[0] < 0.3 && dark[1] < 0.3 && lit.r === 1 && lamplit.r > 0.7, "the signs go out in a power cut and come back");
signs.light(0, 0);
ok(lit.r === 1 && lamplit.r === 1, "by day a power cut does not darken them");

if (bad) process.exit(1);
console.log("ALL OK");
