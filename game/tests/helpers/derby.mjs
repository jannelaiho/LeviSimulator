/** The derby's real course, and the outlines of its sleighs and reindeer measured from their drawn shapes. */
import { installBeasts } from "./beasts.mjs";
import { installBrowserStubs, installStorageStub } from "./browser.mjs";
import { build } from "./build.mjs";
import { readVillage } from "./village.mjs";

installBrowserStubs();
installStorageStub();
const out = await build({
  stdin: {
    contents: `
      import "./src/render/flagSim.ts";
      export { rivalPlace, rivalWay, RIVAL_DEER_M, derbyHeat, DERBY_HEAT, DERBY_LAPS, DERBY_LINEUP, DERBY_HERDER, DERBY_CPS } from "./src/events/derbyRun.ts";
      export { DERBY_GRID, DERBY_PADDOCK, Rules } from "./src/events/rules.ts";
      export { newRig, SLED_AHEAD_M } from "./src/events/sledRoom.ts";
      export { newState } from "./src/sim/state.ts";
      export { sleigh, DEER_SIZE } from "./src/events/props.ts";
      export { bannerHalf } from "./src/events/banner.ts";
      export { installBeast } from "./src/npc/beast/data.ts";
      export { BEASTS } from "./src/npc/beast/list.ts";
    `,
    resolveDir: new URL("../..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
  define: { "import.meta.env": '{"DEV":false}' },
});
export const M = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

export const { places } = await readVillage();
export const course = places.derby;
export const lap = course.loop.total;
export const total = lap * M.DERBY_LAPS;

/** The part of a drawn shape seen from above as a rectangle: how far its middle is ahead of the sleigh, half its length, half its width. */
function plate(geometry, ahead, scale, only = () => true) {
  const p = geometry.getAttribute("position");
  let [front, back, half] = [-Infinity, Infinity, 0];
  for (let i = 0; i < p.count; i++) {
    if (!only(p.getX(i))) continue;
    front = Math.max(front, ahead - p.getZ(i) * scale);
    back = Math.min(back, ahead - p.getZ(i) * scale);
    half = Math.max(half, Math.abs(p.getX(i)) * scale);
  }
  return { mid: (front + back) / 2, long: (front - back) / 2, wide: half };
}
const sleigh = M.sleigh();
const deer = installBeasts(M).reindeer.levels[0];
const POLE = 0.03;
export const PLATES = [
  plate(sleigh, 0, 1, (x) => Math.abs(x) > POLE),
  plate(sleigh, 0, 1, (x) => Math.abs(x) <= POLE),
  plate(deer, M.RIVAL_DEER_M, M.DEER_SIZE),
];

/** A player's sleigh, whose reindeer stands a little nearer than a rival's. `player` is where the player sits. */
export const PLAYER_DEER_M = 3.3 - M.SLED_AHEAD_M;
export const PLAYER_PLATES = [PLATES[0], PLATES[1], plate(deer, PLAYER_DEER_M, M.DEER_SIZE)];
export const sleighOf = (player) => ({
  x: player.x - Math.sin(player.yaw) * M.SLED_AHEAD_M,
  z: player.z - Math.cos(player.yaw) * M.SLED_AHEAD_M,
  yaw: player.yaw,
});

export const lying = (place, { mid, long, wide }) => {
  const fx = -Math.sin(place.yaw),
    fz = -Math.cos(place.yaw);
  return { x: place.x + fx * mid, z: place.z + fz * mid, fx, fz, long, wide };
};
export function gap(a, b) {
  const reach = (o, x, z) => o.long * Math.abs(x * o.fx + z * o.fz) + o.wide * Math.abs(z * o.fx - x * o.fz);
  const between = (x, z) => Math.abs((b.x - a.x) * x + (b.z - a.z) * z) - reach(a, x, z) - reach(b, x, z);
  return Math.max(between(a.fx, a.fz), between(-a.fz, a.fx), between(b.fx, b.fz), between(-b.fz, b.fx));
}
export const sledGap = (a, b, plates = PLATES, others = PLATES) => Math.min(...plates.flatMap((p) => others.map((q) => gap(lying(a, p), lying(b, q)))));

const POST_M = M.bannerHalf("derby");
const [ux, uz] = course.dir;
export const posts = [-POST_M, POST_M].map((side) => ({
  x: course.start[0] - uz * side,
  z: course.start[1] + ux * side,
  fx: ux,
  fz: uz,
  long: 0.06,
  wide: 0.06,
}));
export const postGap = (a, plates = PLATES) => Math.min(...plates.flatMap((p) => posts.map((post) => gap(lying(a, p), post))));
/** Inside the banner's line, its posts to the left and right. */
export const between = ({ x, z }) => Math.abs(-uz * (x - course.start[0]) + ux * (z - course.start[1])) < POST_M;
