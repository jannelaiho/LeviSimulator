import { bundleWorld, buildWorld } from "./world.mjs";

let village = null;

/**
 * The built village, for a test that only reads it. unit.mjs runs such tests one after another in one process
 * (villageRun.mjs), so they get the same village; it fails a test that leaves the village changed.
 * It has modules of its own: what the build puts in a module (seats, taken spots, thin solids, heat) is
 * missing from the modules a test bundles. A test that needs that, or changes the village, calls buildWorld instead.
 */
export const readVillage = async () => (village ??= buildWorld(await bundleWorld()));
