import * as THREE from "three";
import type { ArtStyle } from "../hooks";
import { bakeSlopes } from "../slopeMap";
import { hide, inTheAir, readSky } from "./air";
import { drawAnimal } from "./animals";
import { flattenBuilding, ROOF_SNOW_M } from "./buildings";
import { groundMaterials } from "./ground";
import { INKS } from "./inks";
import { drawBeacon, drawBeaconIcon, drawBubble, drawFleece, drawFoam, drawGlass, drawGuidingLight, drawLampPool, drawSpark } from "./machines";
import { townPlan } from "./map";
import { venueBoard, villageExtras } from "./paperwork";
import { minding } from "./queue";
import { patchChunks } from "./patch";
import { calmFloor, cutMist, inkPanorama, inkWater, municipalLayout, paintRoomMaterials, printSign } from "./rooms";
import { drawBody, drawCrowd, printParts, snowMaster } from "./people";
import { StripScreen, SUN_R } from "./screen";
import { placeSun } from "../sunDisc";
import { AIR } from "./hour";
import { SNOW, SNOW_GLOW } from "./snow";
import css from "./ui.css?inline";
import { squareSpruce, stripTree, treeCards } from "./trees";

const mark =
  (name: string, value = "") =>
  (m: THREE.Material) => {
    m.defines = { ...m.defines, [name]: value };
    m.needsUpdate = true;
  };
const paper = () => new THREE.Color(INKS.paper);

export default {
  setup: patchChunks,
  css,
  screen: () => new StripScreen(),
  onSky(sky) {
    readSky(sky);
    sky.group.visible = false;
    sky.light.castShadow = false;
    placeSun(sky, SUN_R, AIR.sun);
  },
  onWorld: (w) => bakeSlopes(w.heightAt, w.groundGlow.half, w.pistes),
  onFrame: minding,
  shaders: { snow: () => SNOW, snowGlow: () => SNOW_GLOW, snowNormal: () => "" },
  values: {
    groundPicture: () => false,
    flakeCount: () => (amount, most) => amount ** 0.6 * Math.min(9000, most),
    rocketFlicker: () => false,
    map: townPlan,
    roofSnow: () => ({ color: paper(), shade: paper(), depth: ROOF_SNOW_M }),
    buildings: (today) => ({ ...today, trinkets: false, trimRangeM: 140 }),
    roomPlan: municipalLayout,
    liftFloor: () => INKS.concrete,
    squareTree: () => ({ starY: 12.5, girth: 0.112 }),
    peopleParts: printParts,
    snowShoveller: snowMaster,
  },
  materials: {
    ...inTheAir,
    flames: (m) => void Object.assign(m, { transparent: false, opacity: 1, depthWrite: true, blending: THREE.NormalBlending }),
    trees(m) {
      m.onBeforeCompile = () => {};
      m.customProgramCacheKey = () => "kunta-tree";
    },
    animals: drawAnimal,
    walls: mark("KUNTA_WALL", "1.15"),
    logs: mark("KUNTA_WALL", "1.25"),
    roofs: mark("KUNTA_FIT", "1.0"),
    fittings: mark("KUNTA_FIT", "1.0"),
    scenery: mark("KUNTA_SCENERY"),
    signHalo: hide,
    ...groundMaterials,
    body: drawBody,
    glass: drawGlass,
    bubbles: drawBubble,
    sparks: drawSpark,
    foam: drawFoam,
    fleece: drawFleece,
    lampPools: drawLampPool,
    beacons: drawBeacon,
    beaconIcons: drawBeaconIcon,
    guidingLight: drawGuidingLight,
    people: drawCrowd,
    signs: mark("KUNTA_RAW"),
    room: paintRoomMaterials,
    roomSign: printSign,
    roomMist: cutMist,
    clubHaze: hide,
    danceFloor: calmFloor,
    iceHole: inkWater,
    panorama: inkPanorama,
    footShadows: hide,
  },
  models: {
    tree: stripTree,
    treeCards,
    villageSpruce: () => squareSpruce(5),
    bendBuilding: flattenBuilding,
    villageExtras,
    venueBoard,
  },
} satisfies ArtStyle;
