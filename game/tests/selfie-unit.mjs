// Node unit checks for a video call's picture (src/voice/selfie.ts): where the other player's selfie camera sits,
// and the backdrop trees around them.
import { SELFIE_REACH_M, TREE_CELL_M, TREE_CLEAR_M, TREE_MAX, cellHash, scatterTrees, selfieView } from "../src/voice/selfie.ts";

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const v = { x: 0, y: 0, z: 0, tx: 0, ty: 0, tz: 0 };
for (const yaw of [0, 1, Math.PI / 2, 2.5, -2]) {
  selfieView(10, 2, -5, yaw, v);
  const fx = -Math.sin(yaw),
    fz = -Math.cos(yaw);
  const dx = v.x - 10,
    dz = v.z + 5;
  const ahead = dx * fx + dz * fz;
  const d = Math.hypot(dx, v.y - 2, dz);
  ok(ahead > SELFIE_REACH_M * 0.95 && d < 0.8, `yaw ${yaw}: the camera is held ${ahead.toFixed(2)} m in front of the face, ${d.toFixed(2)} m away`);
  ok(v.tx === 10 && v.tz === -5 && v.ty < 2 && v.y > 2, `yaw ${yaw}: it looks back at the face from a little above`);
}

const out = new Float32Array(TREE_MAX * 3);
ok(scatterTrees(100, 200, () => 0, out) === 0, "no forest, no trees");
const n = scatterTrees(100, 200, () => 1, out);
ok(n > 10 && n <= TREE_MAX, `dense forest: ${n} trees`);
let clear = true;
for (let i = 0; i < n; i++) if (Math.hypot(out[i * 3], out[i * 3 + 1]) < TREE_CLEAR_M) clear = false;
ok(clear, "no tree stands in the caller's face");
const first = Array.from(out.subarray(0, n * 3));
const again = new Float32Array(TREE_MAX * 3);
scatterTrees(100 + 2, 200, () => 1, again);
// the same trees in the world: each one's offset moves by the 2 m the caller moved
let same = 0;
for (let i = 0; i < n; i++)
  for (let j = 0; j < TREE_MAX; j++)
    if (Math.abs(first[i * 3] - 2 - again[j * 3]) < 1e-4 && Math.abs(first[i * 3 + 1] - again[j * 3 + 1]) < 1e-4) {
      same++;
      break;
    }
ok(same >= n - 12, `moving 2 m keeps the trees where they stand in the world (${same} of ${n})`);
const half = scatterTrees(100, 200, () => 0.4, out);
ok(half > 0 && half < n, `thin forest, fewer trees (${half})`);
const h34 = cellHash(3, 4, 1);
ok(h34 === cellHash(3, 4, 1) && h34 !== cellHash(4, 3, 1), "cells hash the same each time, and differently from each other");
ok(TREE_CELL_M > TREE_CLEAR_M, "a cell is wider than the clear ring");

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
