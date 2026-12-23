import { HillShade, type ShadeJob } from "./terrainShadeMath";

let hills: HillShade | null = null;

self.onmessage = (e: MessageEvent<{ heights?: Float32Array; n?: number; size?: number; res?: number; job?: ShadeJob }>) => {
  const d = e.data;
  if (d.heights) hills = new HillShade(d.heights, d.n!, d.size!, d.res!);
  if (!d.job || !hills) return;
  const out = hills.map(d.job);
  postMessage({ id: d.job.id, out }, { transfer: [out.buffer] });
};
