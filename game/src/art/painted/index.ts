import { type IUniform, MathUtils, Matrix4, Vector2 } from "three";
import type { ArtFrame, ArtSkyFrame, ArtStyle, ArtWorld } from "../hooks";
import { drawAnimal } from "./animals";
import { BRUSH_FS, SHOW_FS, UNLINED, fogReach } from "./brush";
import { paintedRoads, paintedRoofs, paintedWalls, roofSnow } from "./buildings";
import { dabTexture } from "./dabs";
import { dryGrass } from "./grass";
import { dimLampsByDay, drawn, PAINTED_RAMP_GLSL, uLampNight } from "./light";
import { castWorld } from "../castMap";
import { bakeSlopes, slopeUniforms } from "../slopeMap";
import { LowBrush, lowLine, patchLowShadows } from "./low";
import { paintedMap } from "./map";
import { drawnPeople, drawnPeopleVertex } from "./people";
import { LAMP_BEAT, paintedPlan, paintedRoom } from "./room";
import { PAINTED_SKY_MAIN, paintSky } from "./sky";
import { PAINTED_SNOW_F, PAINTED_SNOW_NORMAL_F, paintedGround } from "./snow";
import { paintedScenery, sceneryDay } from "./scenery";
import { cardAlpha, forestTree, paintCards, treeColors, villageSpruce } from "./spruce";
import { repaint, TAG_TREE, tagged } from "./tag";
import css from "./ui.css?inline";
import { drawBubble, drawGlass, drawThing, paintLampPool, paintSpark, parkedPart, vehiclePart } from "./vehicles";
import { uFall, weatherOverGround, weather } from "./weather";

function edit(text: string, from: string, to: string): string {
  if (!text.includes(from)) throw new Error(`painted: the game's shader changed near "${from}"`);
  return text.replace(from, () => to);
}

const eye = {
  uCamWorld: { value: new Matrix4() },
  uViewProj: { value: new Matrix4() },
  uLight: { value: 1 },
  uRoom: { value: 0 },
  uFog: { value: new Vector2(1e6, 2e6) },
};
let skyUniforms: Record<string, IUniform> | null = null;
let stormVeil = { opacity: 0 };
let world: ArtWorld | null = null;

function onFrame(f: ArtFrame): void {
  f.lightSteps.fill(0);
  if (world && f.outdoor) weatherOverGround(f.camera, world);
  uLampNight.value = f.outdoor ? f.night : 0;
  if (!f.picture) return;
  if (f.bloom) f.bloom.skip = true;
  f.picture.uBloomOn.value = 0;
  eye.uLight.value = f.picture.uExposure.value;
  eye.uRoom.value = f.outdoor ? 0 : 1;
  fogReach(eye.uFog.value, f.scene);
  f.camera.updateMatrixWorld();
  eye.uCamWorld.value.copy(f.camera.matrixWorld);
  eye.uViewProj.value.multiplyMatrices(f.camera.projectionMatrix, f.camera.matrixWorldInverse);
}

function onSky(sky: ArtSkyFrame): void {
  const drifting = MathUtils.smoothstep(sky.snow, 0.6, 1) * MathUtils.smoothstep(sky.wind, 3.5, 11);
  // the strongest live wind reaches 0.65: a real gale is a storm
  const whiteout = MathUtils.smoothstep(drifting, 0.7, 0.95) * (1 - sky.blizzard);
  const storm = Math.max(sky.blizzard, 0.86 * drifting, Math.min(1, stormVeil.opacity / 0.32));
  uFall.value.set(sky.snow, storm * (1 - 0.5 * whiteout));
  paintSky(sky, storm, whiteout);
  sceneryDay.value = sky.twilight;
}

export default {
  css,
  setup() {
    dimLampsByDay();
    patchLowShadows();
  },
  shaders: {
    lightRamp: () => PAINTED_RAMP_GLSL,
    rimLight: () => "",
    snow: (today) => edit(today, "diffuseColor.rgb = col;", `${PAINTED_SNOW_F}diffuseColor.rgb = col;`),
    snowNormal: (today) => `${today}${PAINTED_SNOW_NORMAL_F}`,
    snowGlow: (today) => edit(edit(today, "(1.0 - fr * 0.6) * 0.2;", "0.0;"), "float glintF = ", "float glintF = 0.0 * "),
  },
  materials: {
    sky(m) {
      const at = m.fragmentShader.indexOf("void main() {");
      if (at < 0) throw new Error("painted: the sky has no main");
      m.fragmentShader = m.fragmentShader.slice(0, at) + PAINTED_SKY_MAIN;
      m.uniforms.uDay = { value: 0 };
      m.uniforms.uAur = { value: 0 };
      m.uniforms.uAurEvent = { value: 0 };
      m.uniforms.uLid = { value: 0 };
      m.uniforms.uDrive = { value: 0 };
      m.uniforms.uSunUp = { value: 0 };
      skyUniforms = m.uniforms;
    },
    aurora(m) {
      m.visible = false;
      if (skyUniforms) skyUniforms.uAur = m.uniforms.uStrength;
    },
    eventAurora(m) {
      m.visible = false;
      if (skyUniforms) skyUniforms.uAurEvent = m.uniforms.uAmt;
    },
    ...weather,
    signHalo(m) {
      m.visible = false;
    },
    eventVeil(m) {
      stormVeil = m;
      weather.eventVeil(m);
    },
    trees(m) {
      repaint(m, (sh) => {
        sh.vertexShader = treeColors(sh.vertexShader);
        sh.fragmentShader = tagged(sh.fragmentShader, TAG_TREE);
      });
    },
    treeCards(m) {
      paintCards(m.map);
      repaint(m, (sh) => {
        sh.vertexShader = cardAlpha(sh.vertexShader);
        sh.fragmentShader = tagged(sh.fragmentShader, TAG_TREE);
      });
    },
    ground: paintedGround,
    scenery: paintedScenery,
    snowPiles: paintedScenery,
    walls: paintedWalls(false),
    logs: paintedWalls(true),
    roofs: paintedRoofs,
    roads: paintedRoads,
    skiTrails(m) {
      repaint(
        m,
        (sh) => {
          const wider = edit(sh.fragmentShader, "float gw = ", "float gw = 1.35 * ");
          sh.fragmentShader = edit(wider, "vec3(0.56, 0.63, 0.78)", "vec3(0.42, 0.51, 0.68)");
        },
        "xc",
      );
    },
    people: (m) => drawn(m, true),
    body(m) {
      repaint(m, (sh) => {
        sh.vertexShader = drawnPeopleVertex(sh.vertexShader, sh.fragmentShader);
        sh.fragmentShader = drawnPeople(sh.fragmentShader);
      });
      drawn(m, true);
    },
    room: paintedRoom,
    bodyShadow(m) {
      repaint(m, (sh) => {
        sh.vertexShader = drawnPeopleVertex(sh.vertexShader);
      });
    },
    things: drawThing,
    glass: drawGlass,
    bubbles: drawBubble,
    lampPools: paintLampPool,
    sparks: paintSpark,
    animals: drawAnimal,
    outline(m) {
      m.fragmentShader = BRUSH_FS;
      Object.assign(m.uniforms, eye, slopeUniforms, { tDab: { value: dabTexture() } });
    },
    picture(m) {
      m.fragmentShader = SHOW_FS;
    },
  },
  values: {
    outline(today) {
      lowLine.value = today.allowed ? 1 : UNLINED;
      return { ...today, line: lowLine.value, ao: 0 };
    },
    roomPlan: paintedPlan,
    lampBeat: () => LAMP_BEAT,
    postRound: () => true,
    vehiclePart,
    parkedPart,
    sunLift: () => 0,
    flakeCount: () => (amount, most) => amount ** 0.7 * Math.min(16000, most),
    signLightWarmth: () => 0.88,
    rocketFlicker: () => false,
    map: paintedMap,
    roofSnow,
    stormFogTint: () => 0,
  },
  models: { tree: forestTree, villageSpruce, groundPlant: dryGrass },
  lowScreen: () => new LowBrush(),
  onWorld(w) {
    world = w;
    castWorld(w);
    bakeSlopes(w.heightAt, w.groundGlow.half, w.pistes);
  },
  onSky,
  onFrame,
} satisfies ArtStyle;
