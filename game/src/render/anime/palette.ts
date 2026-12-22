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
  LOW_SUN: Record<"horizon" | "mid" | "zenith" | "hemiSky" | "hemiGround" | "dir" | "glow", C>;
}): void {
  const { NIGHT, TWILIGHT, SUNNY, LOW_SUN } = p;
  NIGHT.zenith.set("#060a33");
  NIGHT.horizon.set("#23478f");
  NIGHT.hemiSky.set("#4a6cf0");
  NIGHT.hemiGround.set("#4a50d0");
  NIGHT.dir.set("#9fd0ff");
  NIGHT.dirI = 1.15;
  NIGHT.hemiI = 0.85;
  TWILIGHT.zenith.set("#2a3fae");
  TWILIGHT.horizon.set("#f2a6b8");
  TWILIGHT.hemiSky.set("#86b6ff");
  TWILIGHT.hemiGround.set("#7fa6f2");
  TWILIGHT.dir.set("#ffd6b4");
  SUNNY.zenith.set("#0f4fd0");
  SUNNY.mid.set("#2f93f5");
  SUNNY.horizon.set("#b9ecff");
  SUNNY.hemiSky.set("#8ecbff");
  SUNNY.hemiGround.set("#8cb6fa");
  SUNNY.hemiI = 1.75;
  SUNNY.dir.set("#fffae2");
  SUNNY.dirI = 3.3;
  SUNNY.fogFar = 9000;
  LOW_SUN.horizon.set("#ffd9a6");
  LOW_SUN.mid.set("#8fb6ff");
  LOW_SUN.zenith.set("#2f62dc");
  LOW_SUN.hemiSky.set("#86bcff");
  LOW_SUN.hemiGround.set("#84acf8");
  LOW_SUN.dir.set("#fff0c8");
  LOW_SUN.glow.set("#ffd08a");
}

export function animeCloudTones(lit: C, dark: C, twilight: number, sun: number, overcast: number): void {
  const mix = (c: C, night: [number, number, number], dusk: [number, number, number], day: [number, number, number]) => {
    const k = (i: number) => {
      const a = night[i] + (dusk[i] - night[i]) * twilight;
      return (a + (day[i] - a) * Math.min(1, sun * 1.5)) * (1 - 0.25 * overcast);
    };
    c.setRGB(k(0), k(1), k(2));
  };
  mix(lit, [0.1, 0.17, 0.42], [1.0, 0.62, 0.56], [1.12, 1.1, 1.06]);
  mix(dark, [0.025, 0.045, 0.17], [0.3, 0.26, 0.62], [0.36, 0.52, 0.9]);
}
