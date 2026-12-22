import * as THREE from "three";
import type { ArtStyle } from "../hooks";
import { hide, inTheAir, readSky } from "./air";
import { drawAnimal } from "./animals";
import { flattenBuilding, ROOF_SNOW_M } from "./buildings";
import { groundMaterials } from "./ground";
import { INKS } from "./inks";
import { drawBeacon, drawBeaconIcon, drawBubble, drawGlass, drawLampPool, drawSpark } from "./machines";
import { townPlan } from "./map";
import { squareExtras } from "./paperwork";
import { patchChunks } from "./patch";
import { drawBody } from "./people";
import { calmFloor, cutMist, inkPanorama, inkWater, municipalLayout, paintRoomMaterials, printSign } from "./rooms";
import { StripScreen } from "./screen";
import { SNOW, SNOW_GLOW } from "./snow";
import css from "./ui.css?inline";
import { squareSpruce, stripTree, treeCards } from "./trees";

const sun = new THREE.Vector3(0, 1, 0);
const mark = (name: string) => (m: THREE.Material) => {
  m.defines = { ...m.defines, [name]: "" };
  m.needsUpdate = true;
};
const paper = () => new THREE.Color(INKS.paper);

export default {
  setup: patchChunks,
  css,
  screen: () => new StripScreen(sun),
  onSky(sky) {
    readSky(sky);
    sky.group.visible = false;
    sky.light.castShadow = false;
    sun.copy(sky.light.position).normalize();
  },
  shaders: { snow: () => SNOW, snowGlow: () => SNOW_GLOW, snowNormal: () => "" },
  values: {
    flakeShare: () => 0.45,
    map: townPlan,
    roofSnow: () => ({ color: paper(), shade: paper(), depth: ROOF_SNOW_M }),
    buildings: (today) => ({ ...today, trinkets: false, trimRangeM: 140 }),
    roomPlan: municipalLayout,
    squareTree: () => ({ lean: () => 0, starY: 12.5, girth: 0.112 }),
  },
  materials: {
    ...inTheAir,
    flames: (m) => void Object.assign(m, { transparent: false, opacity: 1, depthWrite: true, blending: THREE.NormalBlending }),
    trees(m) {
      m.onBeforeCompile = () => {};
      m.customProgramCacheKey = () => "kunta-tree";
    },
    animals: drawAnimal,
    walls: mark("KUNTA_WALL"),
    logs: mark("KUNTA_WALL"),
    ...groundMaterials,
    body: drawBody,
    glass: drawGlass,
    bubbles: drawBubble,
    sparks: drawSpark,
    lampPools: drawLampPool,
    beacons: drawBeacon,
    beaconIcons: drawBeaconIcon,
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
    squareExtras,
  },
} satisfies ArtStyle;
