import { join, dirname } from "node:path";
import { pathToFileURL } from "node:url";

const game = join(dirname(new URL(import.meta.url).pathname), "../../game");

export async function loadSim(entries) {
  const { build } = await import(pathToFileURL(join(game, "node_modules/esbuild/lib/main.js")));
  const out = await build({
    stdin: { contents: entries, resolveDir: game, loader: "ts" },
    bundle: true,
    format: "esm",
    platform: "node",
    write: false,
    logLevel: "silent",
    external: ["three", "three/*"],
  });
  return import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);
}

export function rng(seed) {
  let a = (seed * 2654435761) >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const fp = (o) => JSON.stringify(o, (_k, v) => (typeof v === "number" ? Math.round(v * 1e6) / 1e6 : v));

export const hillWorld = {
  features: {
    buildings: [],
    pistes: [
      {
        id: "t",
        name: "",
        type: "nordic",
        difficulty: "unknown",
        area: false,
        points: [
          [0, 100],
          [0, -100],
          [60, -300],
        ],
      },
    ],
    lifts: [],
    roads: [],
    venues: [],
  },
  heightAt: (x, z) => 0.08 * z + 1.5 * Math.sin(x * 0.05) + Math.sin(z * 0.03) * 2,
  normalAt: (x, z, o) => {
    const gx = 1.5 * 0.05 * Math.cos(x * 0.05),
      gz = 0.08 + 0.06 * Math.cos(z * 0.03);
    const l = Math.hypot(gx, 1, gz);
    o.x = -gx / l;
    o.y = 1 / l;
    o.z = -gz / l;
    return o;
  },
  pisteAt: (x, z) => (Math.abs(x) < 6 ? { id: "t" } : null),
  isOnRoad: (x, z) => z > 150 && z < 170,
  isOnPath: () => false,
  collide: (p) => {
    if (p.x > 90) {
      p.x = 90;
      return true;
    }
    return false;
  },
  liftPath: () => null,
};
