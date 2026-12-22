import * as THREE from "three";
import type { ArtStyle } from "../hooks";
import { inkFlakes, inkHalo, inkSmoke, inkSpindrift, inkSpray, setLamps } from "./air";
import { gigGear } from "./gear";
import { PAGE } from "./page";
import { patchChunks } from "./patch";
import { BODY_TONE } from "./people";
import { MangaScreen } from "./screen";
import { AIR } from "./stocks";
import { droop, mangaImpostor, mangaSpruce, mangaTree } from "./trees";

/** The artist's sun never drops low: long shadows at noon in December would fill every page with black. */
const LOWEST_SUN = 0.55;

let eventAurora: THREE.IUniform = { value: 0 };
let stormVeil = { opacity: 0 };

export default {
  setup: patchChunks,
  screen: () => new MangaScreen(),
  onSky(sky) {
    PAGE.hour = sky.hours;
    sky.group.visible = false;
    AIR.night = 1 - Math.max(sky.twilight, sky.sun);
    setLamps(AIR.night);
    AIR.cloud = sky.cloud;
    AIR.snow = sky.snow;
    AIR.storm = Math.max(sky.storm, Math.min(1, stormVeil.opacity * 3));
    AIR.aurora = Math.max(sky.aurora, Math.min(1, eventAurora.value) * (1 - sky.snow));
    AIR.fog = sky.fog;
    if (sky.uniforms.uCloudOff) AIR.drift = sky.uniforms.uCloudOff.value;
    const p = sky.light.position;
    p.y = Math.max(p.y, LOWEST_SUN * Math.hypot(p.x, p.z));
  },
  shaders: { snowNormal: (today) => `surfN.xz *= 0.12;\n${today}` },
  values: {
    roofSnow: () => ({ color: new THREE.Color("#f4f6f8"), shade: new THREE.Color("#eceff2"), depth: 1.15 }),
    shadow: (today) => ({ ...today, size: Math.min(2048, today.size), radius: 1 }),
    flakeShare: () => 0.45,
    squareTree: () => ({ lean: (t) => 12 * droop(t), starY: 10.9 }),
  },
  materials: {
    snowfall: inkFlakes,
    smoke: inkSmoke,
    snowCannon: inkSpray,
    spindrift: inkSpindrift,
    halo: inkHalo,
    signHalo: (m) => void (m.visible = false),
    eventAurora(m) {
      m.visible = false;
      eventAurora = m.uniforms.uAmt;
    },
    stormVeil(m) {
      m.visible = false;
      stormVeil = m;
    },
    flames: (m) => void Object.assign(m, { transparent: false, opacity: 1, depthWrite: true, blending: THREE.NormalBlending }),
    trees(m) {
      m.onBeforeCompile = () => {};
      m.customProgramCacheKey = () => "manga-tree";
    },
    body(m) {
      const today = m.onBeforeCompile;
      m.onBeforeCompile = (sh, renderer) => {
        today.call(m, sh, renderer);
        sh.fragmentShader = sh.fragmentShader.replace("shadeCharacter(diffuseColor.rgb, bodyRoughness);", (line) => line + BODY_TONE);
      };
      m.customProgramCacheKey = () => "manga-body";
    },
  },
  models: {
    tree: (type, lod) => mangaTree(type as 0 | 1 | 2 | 3, lod > 0),
    treeCards: mangaImpostor,
    villageSpruce: () => mangaSpruce(5),
    playerCarries: gigGear,
  },
} satisfies ArtStyle;
