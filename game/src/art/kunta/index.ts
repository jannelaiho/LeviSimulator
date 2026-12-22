import * as THREE from "three";
import type { ArtStyle } from "../hooks";
import { drawAnimal } from "./animals";
import { flattenBuilding, ROOF_SNOW_M } from "./buildings";
import { groundMaterials } from "./ground";
import { HOUR } from "./hour";
import { INKS } from "./inks";
import { drawBeacon, drawBeaconIcon, drawBubble, drawGlass, drawLampPool, drawSpark } from "./machines";
import { townPlan } from "./map";
import { venueBoard, villageExtras } from "./paperwork";
import { minding } from "./queue";
import { patchChunks } from "./patch";
import { calmFloor, cutMist, inkPanorama, inkWater, municipalLayout, paintRoomMaterials, printSign } from "./rooms";
import { drawBody, drawCrowd, printParts, snowMaster } from "./people";
import { StripScreen } from "./screen";
import { SNOW, SNOW_GLOW } from "./snow";
import css from "./ui.css?inline";
import { squareSpruce, stripTree, treeCards } from "./trees";

const sun = new THREE.Vector3(0, 1, 0);
const mark =
  (name: string, value = "") =>
  (m: THREE.Material) => {
    m.defines = { ...m.defines, [name]: value };
    m.needsUpdate = true;
  };
const hide = (m: THREE.Material): void => void (m.visible = false);
const closeWith = (line: string) => (m: THREE.ShaderMaterial) => {
  m.fragmentShader = m.fragmentShader.replace(/}\s*$/, `${line}\n}`);
};
const flatPuff = closeWith("gl_FragColor.rgb = vec3( 0.97 );");
const paper = () => new THREE.Color(INKS.paper);

export default {
  setup: patchChunks,
  css,
  screen: () => new StripScreen(sun),
  onSky(sky) {
    HOUR.now = sky.hours;
    sky.group.visible = false;
    sky.light.castShadow = false;
    sun.copy(sky.light.position).normalize();
  },
  onFrame: minding,
  shaders: { snow: () => SNOW, snowGlow: () => SNOW_GLOW, snowNormal: () => "" },
  values: {
    map: townPlan,
    roofSnow: () => ({ color: paper(), shade: paper(), depth: ROOF_SNOW_M }),
    buildings: (today) => ({ ...today, trinkets: false, trimRangeM: 140 }),
    roomPlan: municipalLayout,
    squareTree: () => ({ lean: () => 0, starY: 12.5, girth: 0.112 }),
    peopleParts: printParts,
    snowShoveller: snowMaster,
  },
  materials: {
    aurora: hide,
    eventAurora: hide,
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
    signHalo: hide,
    ...groundMaterials,
    body: drawBody,
    glass: drawGlass,
    bubbles: drawBubble,
    sparks: drawSpark,
    lampPools: drawLampPool,
    beacons: drawBeacon,
    beaconIcons: drawBeaconIcon,
    people: drawCrowd,
    signs: mark("KUNTA_RAW"),
    smoke: flatPuff,
    cannonSpray: flatPuff,
    breath: flatPuff,
    skiSpray: flatPuff,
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
