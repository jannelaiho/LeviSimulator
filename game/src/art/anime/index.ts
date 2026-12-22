import { type IUniform, Vector3 } from "three";
import { castWorld } from "../castMap";
import type { ArtFrame, ArtSkyFrame, ArtStyle } from "../hooks";
import { animeAnimals } from "./animals";
import { CEL_RAMP_GLSL, patchCelShading } from "./celShade";
import { animeHeads } from "./heads";
import { edit, newMain } from "./edit";
import { animeBeacon, animeFootShadow, animeGuidingLight, animeSparks } from "./glows";
import { ANIME_FINAL_FS, ANIME_INK_MAIN } from "./inkPass";
import { animeLamps, animeRoomPaint } from "./lamps";
import { lowShadeFrame, patchLowShade } from "./lowShade";
import { ANIME_LOW_TONE, animeTone, noPen, patchAnimeTone, patchLowInk } from "./lowTier";
import { animeCloudTones, animePalette } from "./palette";
import { animeBodyVertex, animePeople } from "./people";
import { snowInTheAir } from "./airMaterials";
import { ANIME_AURORA_MAIN, ANIME_SKY_MAIN, ANIME_STAR_FRAGMENT } from "./skyPaint";
import { animeSnow } from "./snow";
import { streaks } from "./streaks";
import { AIR, animeWeather, hardVillageLight } from "./weatherPaint";
import css from "./ui.css?inline";
import { animeGlass, animeLampPools, animeLayHeadlights, animeParkedPart, animeProps, animeThings, animeVehiclePart } from "./vehicles";

const rush = { value: 0 };
let auroraEvent: IUniform<number> | null = null;
const auroraBoost = { value: 0 };
const seen = new Vector3();

function onFrame(f: ArtFrame): void {
  f.lightSteps[2] = f.outdoor ? 0 : 1;
  f.lightSteps[3] = f.outdoor ? AIR.uLid.value : 0;
  if (!f.outdoor) AIR.uStorm.value = 0;
  if (f.dt > 0) {
    const want = f.outdoor ? streaks(seen.distanceTo(f.focus), f.dt) : 0;
    seen.copy(f.focus);
    rush.value += (want - rush.value) * Math.min(1, f.dt * 3);
  }
  lowShadeFrame(f);
  if (!f.bloom || !f.picture) return;
  f.bloom.skip = false;
  f.bloom.threshold = f.outdoor ? 2.6 - 1.2 * f.night : 1.2;
  f.bloom.strength = f.outdoor ? 0.16 + 0.12 * f.night : 0.25;
  f.bloom.radius = 0.7;
  f.picture.uBloomOn.value = f.bloom.enabled ? 1 : 0;
}

function onSky(sky: ArtSkyFrame): void {
  const u = sky.uniforms;
  auroraBoost.value = auroraEvent?.value ?? 0;
  u.uDay.value = Math.max(sky.twilight, sky.sun);
  animeCloudTones(u.uCloudLit.value, u.uCloudDark.value, sky.twilight, sky.sun, sky.cloud);
  animeWeather(sky, u.uDay.value, auroraBoost.value);
}

export default {
  css,
  setup() {
    patchCelShading();
    patchAnimeTone();
    patchLowInk();
    patchLowShade();
  },
  shaders: {
    lightRamp: () => CEL_RAMP_GLSL,
    rimLight: () => "",
    hillShade: (today) => `terrShade = smoothstep( 0.42, 0.5, terrShade );\n\t\t\t${today}`,
    snow: animeSnow,
    snowGlow: (today) => edit(today, "(1.0 - fr * 0.6) * 0.2;", "0.0;"),
    villageLight: hardVillageLight,
    lowTone: () => ANIME_LOW_TONE,
  },
  materials: {
    sky(m) {
      Object.assign(m.uniforms, AIR, { uDay: { value: 0 } });
      m.fragmentShader = newMain(m.fragmentShader, ANIME_SKY_MAIN);
    },
    stars(m) {
      m.vertexShader = edit(m.vertexShader, "gl_PointSize = 1.4 + big * 1.6;", "gl_PointSize = 2.4 + big * (5.0 + 9.0 * fract(seed * 91.0));");
      m.fragmentShader = ANIME_STAR_FRAGMENT;
    },
    aurora(m) {
      Object.assign(m.uniforms, AIR, { uEvent: auroraBoost });
      m.fragmentShader = newMain(m.fragmentShader, ANIME_AURORA_MAIN);
    },
    eventAurora(m) {
      auroraEvent = m.uniforms.uAmt;
      m.visible = false;
    },
    ...snowInTheAir,
    body(m) {
      const today = m.onBeforeCompile;
      m.onBeforeCompile = (shader, renderer) => {
        today.call(m, shader, renderer);
        shader.fragmentShader = animePeople(shader.fragmentShader);
        shader.vertexShader = animeBodyVertex(shader.vertexShader);
      };
    },
    bodyShadow(m) {
      const today = m.onBeforeCompile;
      m.onBeforeCompile = (shader, renderer) => {
        today.call(m, shader, renderer);
        shader.vertexShader = animeBodyVertex(shader.vertexShader);
      };
    },
    animals: animeAnimals,
    glass: animeGlass,
    things: animeThings,
    standing: animeThings,
    lampPools: animeLampPools,
    props: animeProps,
    snowPiles: noPen,
    sparks: animeSparks,
    beacons: animeBeacon,
    guidingLight: animeGuidingLight,
    footShadows: animeFootShadow,
    room: animeRoomPaint,
    outline(m) {
      m.fragmentShader = newMain(m.fragmentShader, ANIME_INK_MAIN);
      m.uniforms.uStorm = AIR.uStorm;
      m.uniforms.uInk.value.setRGB(0.16, 0.24, 0.25);
    },
    picture(m) {
      m.uniforms.uRush = rush;
      m.fragmentShader = ANIME_FINAL_FS;
    },
  },
  values: {
    shadow: (today) => ({ ...today, bias: -0.0008, normalBias: 0.14, radius: 1.1 }),
    outline: (today) => ({ ...today, line: today.allowed ? 1 : 0, lineFar: 420, ao: 0 }),
    body: animeHeads,
    stormFogTint: () => 0,
    vehiclePart: animeVehiclePart,
    parkedPart: animeParkedPart,
    roomPlan: (today) => ({ ...today, lights: animeLamps(today) }),
    roomShade: () => [0.06],
    sunLift: () => 0,
    rocketFlicker: () => false,
  },
  models: { layHeadlights: animeLayHeadlights },
  paintSky: animePalette,
  lowColor: animeTone,
  onWorld: castWorld,
  onSky,
  onFrame,
} satisfies ArtStyle;
