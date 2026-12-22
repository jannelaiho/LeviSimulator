import * as THREE from "three";
import { PAGE } from "./page";

const rgb = (hex: number) => new THREE.Vector3(((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255);
export interface Stock {
  paper: THREE.Vector3;
  /** The one flat middle tone: shade by day, unlit snow at night. */
  tone: THREE.Vector3;
  ink: THREE.Vector3;
}
const stock = (paper: number, tone: number, ink: number): Stock => ({ paper: rgb(paper), tone: rgb(tone), ink: rgb(ink) });
const MORNING = stock(0xe6e3da, 0xa9aeb0, 0x28232a);
const NOON = stock(0xe3e8e0, 0x9fb0ae, 0x1b2a2c);
const AFTERNOON = stock(0xeddccf, 0xb59a9f, 0x292038);
const NIGHT = stock(0xe8dfc8, 0x56657a, 0x131a27);
const INDOOR = stock(0xe6dfd0, 0xa8998a, 0x2b201d);

const FADE_H = 0.5;
const over = (hour: number, at: number) => THREE.MathUtils.smoothstep(hour, at - FADE_H, at + FADE_H);

const page = stock(0, 0, 0);
const mix = (to: Stock, k: number) => {
  page.paper.lerp(to.paper, k);
  page.tone.lerp(to.tone, k);
  page.ink.lerp(to.ink, k);
};

/** Which paper and ink the page is printed with. The answer is reused by the next call. */
export function stockAt(night: number, outdoor: boolean): Stock {
  if (!outdoor) return INDOOR;
  const h = PAGE.hour;
  page.paper.copy(AFTERNOON.paper);
  page.tone.copy(AFTERNOON.tone);
  page.ink.copy(AFTERNOON.ink);
  mix(MORNING, h < 12 ? over(h, 0) : over(h, 24));
  mix(NOON, h < 18 ? over(h, 10.2) : 0);
  mix(AFTERNOON, h < 18 ? over(h, 13.5) : 0);
  mix(NIGHT, THREE.MathUtils.smoothstep(night, 0.25, 0.75));
  return page;
}

/** What the sky tells the ink pass each frame. */
export const AIR = { night: 0, cloud: 0, snow: 0, storm: 0, aurora: 0, sun: new THREE.Vector4(), fog: { far: 5000 }, drift: new THREE.Vector2() };

export const AIR_PARS = `
uniform vec4 uAir; // cloud, falling snow, storm, aurora
uniform vec4 uSun; // see placeSun
uniform float uFog;
uniform vec2 uDrift;
`;
export const airUniforms = () => ({
  uAir: { value: new THREE.Vector4() },
  uSun: { value: AIR.sun },
  uFog: { value: 0 },
  uDrift: { value: new THREE.Vector2() },
});

export function setAir(u: Record<string, THREE.IUniform>, outdoor: boolean): void {
  const on = outdoor ? 1 : 0;
  (u.uAir.value as THREE.Vector4).set(AIR.cloud * on, AIR.snow * on, AIR.storm * on, AIR.aurora * on);
  u.uFog.value = (on * Math.max(THREE.MathUtils.smoothstep(AIR.snow, 0.15, 0.6), AIR.storm)) / AIR.fog.far;
  (u.uDrift.value as THREE.Vector2).copy(AIR.drift);
}
