import * as THREE from "three";
import { castWorld } from "../castMap";
import type { ArtStyle } from "../hooks";
import { placeSun } from "../sunDisc";
import {
  inkBreath,
  inkFairyLights,
  inkFireworks,
  inkFlakes,
  inkFlames,
  inkGuidingLight,
  inkHalo,
  inkLooseSnow,
  inkPuffs,
  inkRocketSparks,
  inkRocketStreaks,
  inkSkiSpray,
  inkSmoke,
  inkSpindrift,
  inkSpray,
  setLamps,
} from "./air";
import { mangaBuildings, ROOF_SNOW_M, sagBuilding } from "./buildings";
import { gigGear } from "./gear";
import { groundMaterials, groundShaders, INK_CLOUD, INK_INDOORS, INK_NIGHT } from "./ground";
import { inkBoard, plainRoof, plainWall } from "./village";
import { inkMap } from "./map";
import { PAGE } from "./page";
import { patchChunks } from "./patch";
import { inkDanceFloor, inkLayout, inkMist, inkRoom, inkSign, inkWater } from "./interiors";
import { inkBody, inkCrowd, inkParts } from "./people";
import { MangaScreen } from "./screen";
import { keepLightUnderGlass } from "./seeThrough";
import { SUN_R } from "./sky";
import { AIR } from "./stocks";
import { drawAnimal, drawBeacon, drawBeaconIcon, drawBubble, drawLampPool, drawSpark, drawThing } from "./things";
import { droop, mangaImpostor, mangaSpruce, mangaTree } from "./trees";
import css from "./ui.css?inline";

/** The artist's sun never drops low: long shadows at noon in December would fill every page with black. */
const LOWEST_SUN = 0.55;

let eventAurora: THREE.IUniform = { value: 0 };
let stormVeil = { opacity: 0 };

function repaint(m: THREE.Material, key: string, ink: (sh: Parameters<THREE.Material["onBeforeCompile"]>[0]) => void): void {
  const today = m.onBeforeCompile;
  m.onBeforeCompile = (sh, renderer) => {
    today.call(m, sh, renderer);
    ink(sh);
  };
  m.customProgramCacheKey = () => key;
}

export default {
  setup() {
    patchChunks();
    keepLightUnderGlass();
  },
  css,
  screen: () => new MangaScreen(),
  onWorld: castWorld,
  onSky(sky) {
    PAGE.hour = sky.hours;
    sky.group.visible = false;
    AIR.night = 1 - Math.max(sky.twilight, sky.sun);
    setLamps(AIR.night);
    AIR.cloud = sky.cloud;
    AIR.snow = sky.snow;
    const drifting = 0.86 * THREE.MathUtils.smoothstep(sky.snow, 0.6, 1) * THREE.MathUtils.smoothstep(sky.wind, 3.5, 11);
    AIR.storm = Math.max(sky.blizzard, drifting, Math.min(1, stormVeil.opacity * 3));
    AIR.aurora = Math.max(sky.aurora, Math.min(1, eventAurora.value) * (1 - sky.snow));
    AIR.fog = sky.fog;
    if (sky.uniforms.uCloudOff) AIR.drift = sky.uniforms.uCloudOff.value;
    placeSun(sky, SUN_R, AIR.sun);
    const p = sky.light.position;
    p.y = Math.max(p.y, LOWEST_SUN * Math.hypot(p.x, p.z));
  },
  onFrame(frame) {
    INK_NIGHT.value = frame.outdoor ? AIR.night : 0;
    INK_CLOUD.value = AIR.cloud;
    INK_INDOORS.value = frame.outdoor ? 0 : 1;
  },
  shaders: groundShaders,
  values: {
    roofSnow: () => ({ color: new THREE.Color("#f4f6f8"), shade: new THREE.Color("#eceff2"), depth: ROOF_SNOW_M }),
    map: inkMap,
    shadow: (today) => ({ ...today, size: Math.min(2048, today.size), radius: 1 }),
    flakeShare: () => 0.45,
    buildings: () => mangaBuildings,
    roomPlan: inkLayout,
    sunLift: () => 0,
    roomShade: () => [0.04],
    signOrder: () => 5,
    karaokeStrip: () => true,
    peopleParts: inkParts,
    rocketFlicker: () => false,
    squareTree: () => ({ lean: (t) => 12 * droop(t), starY: 10.9, girth: 0.2 }),
  },
  materials: {
    ...groundMaterials,
    snowfall: inkFlakes,
    snowfallNear: inkFlakes,
    smoke: inkSmoke,
    cannonSpray: inkSpray,
    spindrift: inkSpindrift,
    looseSnow: inkLooseSnow,
    skiSpray: inkSkiSpray,
    breath: inkBreath,
    coldBreath: (m) => void (m.visible = false),
    eventFlames: inkFlames,
    eventPuffs: inkPuffs,
    fireworks: inkFireworks,
    rocketSparks: inkRocketSparks,
    rocketStreaks: inkRocketStreaks,
    guidingLight: inkGuidingLight,
    lampHalos: inkHalo,
    signHalo: (m) => void (m.visible = false),
    eventAurora(m) {
      m.visible = false;
      eventAurora = m.uniforms.uAmt;
    },
    eventVeil(m) {
      m.visible = false;
      stormVeil = m;
    },
    walls: plainWall,
    logs: plainWall,
    fittings: plainWall,
    roofs: plainRoof,
    signs: inkBoard,
    flames: (m) => void Object.assign(m, { transparent: false, opacity: 1, depthWrite: true, blending: THREE.NormalBlending }),
    room: inkRoom,
    roomSign: inkSign,
    iceHole: inkWater,
    roomMist: inkMist,
    danceFloor: inkDanceFloor,
    clubHaze: (m) => void (m.visible = false),
    trees(m) {
      m.onBeforeCompile = () => {};
      m.customProgramCacheKey = () => "manga-tree";
      m.side = THREE.DoubleSide;
    },
    people: (m) => repaint(m, "manga-people", inkCrowd),
    body: (m) => repaint(m, "manga-body", inkBody),
    animals: drawAnimal,
    things: drawThing,
    standing: drawThing,
    glass: drawThing,
    bubbles: drawBubble,
    sparks: drawSpark,
    fairyLights: inkFairyLights,
    lampPools: drawLampPool,
    beacons: drawBeacon,
    beaconIcons: drawBeaconIcon,
  },
  models: {
    tree: (type, lod) => mangaTree(type as 0 | 1 | 2 | 3, lod === 1),
    treeCards: mangaImpostor,
    villageSpruce: () => mangaSpruce(5),
    bendBuilding: sagBuilding,
    playerCarries: gigGear,
  },
} satisfies ArtStyle;
