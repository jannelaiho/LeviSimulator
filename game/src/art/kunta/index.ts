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
import { signPaint, villageExtras } from "./paperwork";
import { minding } from "./queue";
import { patchChunks } from "./patch";
import { calmFloor, clothOutside, cutMist, flatView, inkPanorama, inkWater, municipalLayout, paintRoomMaterials, printSign } from "./rooms";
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
  onFrame(frame) {
    minding(frame);
    clothOutside(frame);
  },
  shaders: {
    snow: () => SNOW,
    snowGlow: () => SNOW_GLOW,
    snowNormal: () => "",
  },
  values: {
    buildings: (today) => ({ ...today, trinkets: false, trimRangeM: 140 }),
    flakeCount: () => (amount, most) => amount ** 0.6 * Math.min(9000, most),
    groundPicture: () => false,
    liftFloor: () => INKS.concrete,
    map: townPlan,
    peopleParts: printParts,
    rocketFlicker: () => false,
    roofSnow: () => ({ color: paper(), shade: paper(), depth: ROOF_SNOW_M }),
    roomPlan: municipalLayout,
    snowShoveller: snowMaster,
    squareTree: () => ({ starY: 12.5, girth: 0.112 }),
  },
  materials: {
    ...inTheAir,
    ...groundMaterials,
    animals: drawAnimal,
    beaconIcons: drawBeaconIcon,
    beacons: drawBeacon,
    body: drawBody,
    bubbles: drawBubble,
    clubHaze: hide,
    danceFloor: calmFloor,
    fittings: mark("KUNTA_FIT", "1.0"),
    fleece: drawFleece,
    foam: drawFoam,
    footShadows: hide,
    glass: drawGlass,
    guidingLight: drawGuidingLight,
    iceHole: inkWater,
    lampPools: drawLampPool,
    logs: mark("KUNTA_WALL", "1.25"),
    panorama: inkPanorama,
    people: drawCrowd,
    roofs: mark("KUNTA_FIT", "1.0"),
    room: paintRoomMaterials,
    roomMist: cutMist,
    roomSign: printSign,
    scenery: mark("KUNTA_SCENERY"),
    signHalo: hide,
    signs: mark("KUNTA_RAW"),
    sparks: drawSpark,
    trees(m) {
      m.onBeforeCompile = () => {};
      m.customProgramCacheKey = () => "kunta-tree";
    },
    walls: mark("KUNTA_WALL", "1.15"),
    windowView: flatView,
  },
  models: {
    bendBuilding: flattenBuilding,
    signPaint,
    tree: stripTree,
    treeCards,
    villageExtras,
    villageSpruce: () => squareSpruce(5),
  },
} satisfies ArtStyle;
