import type * as THREE from "three";

type C = THREE.Color;
interface Sky {
  zenith: C;
  horizon: C;
  hemiSky: C;
  hemiGround: C;
  hemiI: number;
  dir: C;
  dirI: number;
  fogFar: number;
}

export function animePalette(p: {
  NIGHT: Sky;
  TWILIGHT: Sky;
  SUNNY: Sky & { mid: C };
  DAY_CLOUD: Record<"zenith" | "mid" | "horizon" | "lit" | "hemiSky" | "dir", C> & { hemiI: number };
  OVERCAST: Record<"night" | "nightH" | "day" | "dayH", C>;
  LOW_SUN: Record<"horizon" | "mid" | "zenith" | "hemiSky" | "hemiGround" | "dir" | "glow", C>;
}): void {
  const { NIGHT, TWILIGHT, SUNNY, LOW_SUN, DAY_CLOUD, OVERCAST } = p;
  NIGHT.zenith.set("#04100f");
  NIGHT.horizon.set("#2a4a3e");
  NIGHT.hemiSky.set("#34565c");
  NIGHT.dir.set("#a9d8c8");
  NIGHT.dirI = 0.55;
  TWILIGHT.zenith.set("#17363c");
  TWILIGHT.horizon.set("#b9b184");
  TWILIGHT.hemiSky.set("#4d6f78");
  TWILIGHT.dir.set("#ffe9b0");
  TWILIGHT.dirI = 4;
  SUNNY.zenith.set("#1c464d");
  SUNNY.mid.set("#5f8f88");
  SUNNY.horizon.set("#e9dba4");
  SUNNY.hemiSky.set("#64868c");
  SUNNY.dir.set("#fff1c4");
  SUNNY.dirI = 4.6;
  SUNNY.fogFar = 9000;
  LOW_SUN.horizon.set("#f0d98c");
  LOW_SUN.mid.set("#7d9f86");
  LOW_SUN.zenith.set("#1f4a50");
  LOW_SUN.hemiSky.set("#587b82");
  LOW_SUN.dir.set("#ffe7a2");
  LOW_SUN.glow.set("#ffe58a");
  DAY_CLOUD.zenith.set("#5c6f70");
  DAY_CLOUD.mid.set("#83948f");
  DAY_CLOUD.horizon.set("#b9bda9");
  DAY_CLOUD.lit.set("#c9cbb6");
  DAY_CLOUD.hemiSky.set("#7b9294");
  DAY_CLOUD.hemiI = 1;
  DAY_CLOUD.dir.set("#eef0dd");
  OVERCAST.night.set("#0b1a1a");
  OVERCAST.nightH.set("#2c3a34");
  OVERCAST.day.set("#4a5f60");
  OVERCAST.dayH.set("#8d998c");
  for (const k of [NIGHT, TWILIGHT, SUNNY]) k.hemiI = 1;
}

export function animeCloudTones(lit: C, dark: C, twilight: number, sun: number, overcast: number): void {
  const mix = (c: C, night: [number, number, number], dusk: [number, number, number], day: [number, number, number]) => {
    const k = (i: number) => {
      const a = night[i] + (dusk[i] - night[i]) * twilight;
      return (a + (day[i] - a) * Math.min(1, sun * 1.5)) * (1 - 0.25 * overcast);
    };
    c.setRGB(k(0), k(1), k(2));
  };
  mix(lit, [0.03, 0.055, 0.05], [0.7, 0.62, 0.36], [1.0, 0.9, 0.6]);
  mix(dark, [0.006, 0.014, 0.015], [0.03, 0.065, 0.07], [0.045, 0.1, 0.11]);
}
