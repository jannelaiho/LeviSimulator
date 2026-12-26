import { MathUtils, Matrix4, Vector2 } from "three";
import type { ArtFrame, ArtSkyFrame, ArtStyle, ArtWorld } from "../hooks";
import { drawAnimal } from "./animals";
import { BRUSH_FS, EDGES_FS, UNLINED, fogReach } from "./brush";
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
import { lights, lightsFromEvent, moveLights, PAINTED_SKY_MAIN, paintSky } from "./sky";
import { paintedSnow, PAINTED_SNOW_NORMAL_F, paintedGround } from "./snow";
import { paintedHeaps, paintedScenery, sceneryDay } from "./scenery";
import { closeTree } from "./closeTrees";
import { brownBark, cardAlpha, farCard, forestTree, paintCards, treeColors, villageSpruce } from "./spruce";
import { edit, repaint, TAG_TREE, tagged } from "./tag";
import css from "./ui.css?inline";
import { drawBubble, drawGlass, drawThing, paintLampPool, paintSpark, parkedPart, vehiclePart } from "./vehicles";
import { uFall, weatherOverGround, weather } from "./weather";

const eye = {
  uCamWorld: { value: new Matrix4() },
  uViewProj: { value: new Matrix4() },
  uLight: { value: 1 },
  uRoom: { value: 0 },
  uFog: { value: new Vector2(1e6, 2e6) },
};
let stormVeil = { opacity: 0 };
let world: ArtWorld | null = null;

function onFrame(f: ArtFrame): void {
  f.lightSteps.fill(0);
  moveLights(f.dt, f.outdoor);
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
    snow: paintedSnow,
    snowGlow: (today) => edit(edit(today, "(1.0 - fr * 0.6) * 0.2;", "0.0;"), "float glintF = ", "float glintF = 0.0 * "),
    snowNormal: (today) => `${today}${PAINTED_SNOW_NORMAL_F}`,
  },
  materials: {
    ...weather,
    animals: drawAnimal,
    aurora(m) {
      m.visible = false;
    },
    body(m) {
      repaint(m, (sh) => {
        sh.vertexShader = drawnPeopleVertex(sh.vertexShader, sh.fragmentShader);
        sh.fragmentShader = drawnPeople(sh.fragmentShader);
      });
      drawn(m, true);
    },
    bodyShadow(m) {
      repaint(m, (sh) => {
        sh.vertexShader = drawnPeopleVertex(sh.vertexShader);
      });
    },
    bubbles: drawBubble,
    eventAurora(m) {
      m.visible = false;
      lightsFromEvent(m.uniforms.uAmt);
    },
    eventVeil(m) {
      stormVeil = m;
      weather.eventVeil(m);
    },
    glass: drawGlass,
    ground: paintedGround,
    lampPools: paintLampPool,
    logs: paintedWalls(true),
    outline(m) {
      m.fragmentShader = BRUSH_FS;
      Object.assign(m.uniforms, eye, slopeUniforms, { tDab: { value: dabTexture() } });
    },
    people: (m) => drawn(m, true),
    picture(m) {
      m.fragmentShader = EDGES_FS;
      m.defines = { ...m.defines, THIN: "" };
    },
    roads: paintedRoads,
    roofs: paintedRoofs,
    room: paintedRoom,
    scenery: paintedScenery,
    signHalo(m) {
      m.visible = false;
    },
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
    sky(m) {
      const at = m.fragmentShader.indexOf("void main() {");
      if (at < 0) throw new Error("painted: the sky has no main");
      m.fragmentShader = m.fragmentShader.slice(0, at) + PAINTED_SKY_MAIN;
      m.uniforms.uDay = { value: 0 };
      Object.assign(m.uniforms, lights.uniforms);
      m.uniforms.uLid = { value: 0 };
      m.uniforms.uDrive = { value: 0 };
      m.uniforms.uSunUp = { value: 0 };
    },
    snowPiles: paintedHeaps,
    sparks: paintSpark,
    things: drawThing,
    treeCards(m) {
      paintCards(m.map);
      repaint(m, (sh) => {
        sh.vertexShader = cardAlpha(sh.vertexShader);
        sh.fragmentShader = tagged(farCard(sh.fragmentShader), TAG_TREE);
      });
    },
    trees(m) {
      repaint(m, (sh) => {
        sh.vertexShader = treeColors(sh.vertexShader);
        sh.fragmentShader = tagged(brownBark(sh.fragmentShader), TAG_TREE);
      });
    },
    walls: paintedWalls(false),
  },
  values: {
    flakeCount: () => (amount, most) => amount ** 0.7 * Math.min(16000, most),
    groundNoiseAniso: (today) => Math.min(today, 2),
    lampBeat: () => LAMP_BEAT,
    lampsByDay: () => ({ ground: 0.13, near: 0.2 }),
    map: paintedMap,
    outline(today) {
      lowLine.value = today.allowed ? 1 : UNLINED;
      // the brush makes every edge hard again, so four samples a pixel bought little: EDGES_FS smooths the finished paint
      return { ...today, line: lowLine.value, ao: 0, samples: 0 };
    },
    parkedPart,
    postRound: () => true,
    rocketFlicker: () => false,
    roofSnow,
    roomPlan: paintedPlan,
    signLightWarmth: () => 0.88,
    stormFogTint: () => 0,
    sunLift: () => 0,
    vehiclePart,
  },
  models: {
    closeTree,
    groundPlant: dryGrass,
    tree: forestTree,
    villageSpruce,
  },
  lowScreen: () => new LowBrush(),
  onWorld(w) {
    world = w;
    castWorld(w);
    bakeSlopes(w.heightAt, w.groundGlow.half, w.pistes);
  },
  onSky,
  onFrame,
} satisfies ArtStyle;
