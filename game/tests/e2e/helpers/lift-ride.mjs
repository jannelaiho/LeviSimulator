// One ride up a lift by the game's own rules, for crowd.mjs. A process of its own: building the world needs browser stubs.
import { pathToFileURL } from "node:url";
import { installBrowserStubs } from "../../helpers/browser.mjs";
import { buildWorld, bundleWorld } from "../../helpers/world.mjs";

export const EVERY_S = 0.5;

async function ride(id) {
  installBrowserStubs();
  const g = await bundleWorld(`
export { Lifts } from "./src/world/lifts.ts";
export { makeSimWorld } from "./src/player/worldAdapter.ts";
export { stepLift, liftSpeed } from "./src/sim/physics.ts";
export { newState } from "./src/sim/state.ts";
`);
  const { world, f, hf, glow, lights } = buildWorld(g);
  const lift = f.lifts.find((l) => l.id === id);
  if (!lift) throw new Error(`no lift ${id}: ${f.lifts.map((l) => l.id).join(" ")}`);
  const lifts = new g.Lifts(hf, f, glow, lights);
  const heightAt = (x, z) => Math.max(world.heightAt(x, z), lifts.deckAt(x, z));
  const sim = g.makeSimWorld({ ...world, heightAt, features: f, liftPath: (l) => lifts.path(l) });
  const s = g.newState(...lift.points[0]);
  Object.assign(s.player, { mode: "lift", liftId: id, liftS: 0 });
  const places = [];
  for (let dt = 0; s.player.mode === "lift"; dt = EVERY_S) {
    g.stepLift(s, sim, dt);
    const { x, y, z, yaw } = s.player;
    places.push([x, y, z, yaw].map((v) => +v.toFixed(3)));
  }
  const [x, z] = lift.points[0];
  const foot = [x, heightAt(x, z), z, places[0][3]];
  return { type: lift.type, speed: g.liftSpeed(lift.type), foot, places };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.stdout.write(`\n${JSON.stringify(await ride(process.argv[2]))}`);
