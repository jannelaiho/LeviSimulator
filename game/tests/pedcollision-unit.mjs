import { build } from "./helpers/build.mjs";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const dir = mkdtempSync(join(tmpdir(), "levi-pedcollision-"));
const outfile = join(dir, "bundle.mjs");
const gameDir = fileURLToPath(new URL("../", import.meta.url));
try {
  await build({
    stdin: {
      contents: `
        export { Walls, slideSolidMove } from "./src/npc/walls.ts";
        export { WorldQueries } from "./src/world/queries.ts";
      `,
      resolveDir: gameDir,
      loader: "ts",
    },
    bundle: true,
    format: "esm",
    platform: "node",
    outfile,
    write: true,
  });
  const { Walls, slideSolidMove, WorldQueries } = await import(pathToFileURL(outfile));
  const features = { buildings: [], roads: [], pistes: [], areas: [] };
  const queries = new WorldQueries(features, 100);
  queries.groundAt = () => 0;
  queries.addCircle(0, 0, 1.12, 0.95);
  const world = {
    collide: (pos, radius, feetY) => queries.collide(pos, radius, feetY),
  };
  const walls = new Walls({ features });
  const walker = { x: -3, z: 0, wallT: 0 };
  let enteredTub = false;
  for (let i = 0; i < 600 && walker.x < 2.8; i++) {
    slideSolidMove(world, walls, walker, 0.05, 0, 0.3, 0, walker, 1 / 60);
    if (Math.hypot(walker.x, walker.z) < 1.419) enteredTub = true;
  }
  if (enteredTub) throw new Error("pedestrian entered the hot tub");
  if (walker.x < 2.8) throw new Error(`pedestrian did not steer around the hot tub (${walker.x}, ${walker.z})`);

  const nearby = { x: -3, z: 2, wallT: 0 };
  for (let i = 0; i < 120; i++) slideSolidMove(world, walls, nearby, 0.05, 0, 0.3, 0, nearby, 1 / 60);
  if (nearby.x < 2.9 || Math.abs(nearby.z - 2) > 1e-6) throw new Error("nearby walkway was blocked or redirected");
  console.log("PASS pedestrian routes stay outside hot tubs");
  console.log("PASS nearby walkways remain navigable");
  console.log("ALL OK");
} finally {
  rmSync(dir, { recursive: true });
}
