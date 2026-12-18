// because a full map is tens of millions of height samples; the light moves slowly, so it is redone rarely.
import { shadeMap, type ShadeJob } from "./terrainShadeMath";

let heights: Float32Array | null = null;
let n = 0;
let size = 0;

self.onmessage = (e: MessageEvent<{ heights?: Float32Array; n?: number; size?: number; job?: ShadeJob }>) => {
  const d = e.data;
  if (d.heights) {
    heights = d.heights;
    n = d.n!;
    size = d.size!;
  }
  if (!d.job || !heights) return;
  const out = shadeMap(heights, n, size, d.job);
  postMessage({ id: d.job.id, out }, { transfer: [out.buffer] });
};
