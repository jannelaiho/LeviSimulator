import { installBrowserStubs } from "./helpers/browser.mjs";
import { bundleWorld, buildWorld } from "./helpers/world.mjs";

installBrowserStubs();
const M = await bundleWorld(`
export { isLeftOut } from "./src/world/propsTypes.ts";
export { Calm } from "./src/world/openYards/calm.ts";
export { openYardStats } from "./src/world/openYards/dress.ts";
export { bendShare, endShare, END_MARKS_M } from "./src/world/roadEnd.ts";
`);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

{
  const wallAtZero = { nearBuilding: (x, _z, m) => x < m, nearestRoad: (x) => ({ edge: 100 - x }) };
  const calm = new M.Calm(wallAtZero);
  ok(!calm.allows("feeder", 50, 0, 1), "nothing small stands alone on open snow");
  ok(calm.allows("feeder", 4, 0, 1) && calm.allows("feeder", 97, 0, 1), "it may stand by a wall or by a road");
  calm.stands("feeder", 4, 0);
  ok(!calm.allows("picnic", 4, 8, 1) && calm.allows("picnic", 4, 20, 1), "the next thing leaves room");
  ok(calm.allows("playground", 50, 0, 5), "a playground may stand in the open");
  calm.stands("playground", 50, 0);
  ok(!calm.allows("fire", 50, 40, 3) && calm.allows("fire", 50, 50, 3), "but not in sight of another big thing");
  ok(calm.allows("tub", 50, 5, 3), "a hot tub always stays");
  calm.standsAtWall(0, 0);
  ok(!calm.wallClear(0, 7) && calm.wallClear(0, 11), "racks and benches along a wall come in groups");
}

{
  const shares = Array.from({ length: 60 }, (_, i) => M.endShare(12 - i * 0.25, 2.5));
  ok(
    shares.every((s, i) => s < 0.5 && (!i || s >= shares[i - 1])) && M.endShare(M.END_MARKS_M, 2.5) === 0,
    "a road's end fades steadily and never reads as another kind of road",
  );
  ok(M.bendShare(0) > 0.3 && M.bendShare(0) < 0.5 && M.bendShare(9) === 0, "the ruts fade at a sharp bend only");
}

const { props, q, roads, f } = buildWorld(M);
{
  const verts = [];
  roads.group.traverse((o) => {
    const r = o.geometry?.getAttribute("aR"),
      p = o.geometry?.getAttribute("position");
    if (r)
      for (let i = 0; i < r.count; i++)
        if (r.getZ(i) < 2.5) verts.push({ x: p.getX(i), z: p.getZ(i), v: r.getY(i), hw: r.getW(i), share: r.getZ(i) - Math.round(r.getZ(i)) });
  });
  const snowed = (x, z) => verts.filter((a) => Math.hypot(a.x - x, a.z - z) < 1.5 && a.share > 0.401).length;
  const tips = verts.filter((a) => a.v < -0.98 * a.hw && a.share > 0.401);
  ok(tips.length > 40 && tips.every((a) => a.share > 0.475), `a road that starts in the open is all snow at its tip (${tips.length})`);
  const loops = f.roads.filter(({ points: p }) => p.length > 3 && Math.hypot(p[0][0] - p.at(-1)[0], p[0][1] - p.at(-1)[1]) < 0.5);
  ok(loops.length > 5 && loops.every(({ points: [[x, z]] }) => !snowed(x, z)), `a road that closes on itself has no snow across it (${loops.length})`);
  ok(!snowed(442, -1995), "nor has a road that runs back into itself");
}
const onMap = (t) => !M.isLeftOut(t);
const cars = props.takeables().filter((t) => ["car", "van", "pickup", "mound"].includes(t.kind));
ok(cars.every(onMap), "no parked car is left out");
ok(
  props.parkingBays.length > 300 && props.parkingBays.every((b) => cars.some((c) => Math.hypot(c.x - b.x, c.z - b.z) < 1.5)),
  `a parking bay is drawn only under a car (${props.parkingBays.length})`,
);
const gone = props.knockables().filter((k) => !onMap(k));
ok(gone.length > 100 && gone.every((k) => props.detachKnockable(k.id) === null), `what is left out can not be knocked over (${gone.length})`);
const goneTakeables = props.takeables().filter((t) => !onMap(t));
for (const t of goneTakeables) props.setTakeableHidden(t.id, true);
for (const t of goneTakeables) props.setTakeableHidden(t.id, false);
ok(goneTakeables.length > 100, `a friend's game may take and return what is left out here (${goneTakeables.length})`);
ok(props.takeables().filter((t) => t.kind === "skis" && onMap(t)).length > 300, "plenty of ski racks are left");
const solid = Array.from({ length: q.obstacleCount }, (_, i) => q.obstacleAt(i)).filter((o) => o.hw === -100);
ok(solid.length > 300, `nor walked into (${solid.length})`);

const { list } = M.openYardStats;
ok(
  list.every((a) => a.at.length / 2 === a.vig.length - (a.vig[0]?.startsWith("cars") ? 2 : 0)),
  "each scene that is told to others has its place",
);
process.exit(bad ? 1 : 0);
