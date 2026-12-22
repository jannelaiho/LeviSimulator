import * as THREE from "three";
import type { ArtStyle } from "../hooks";
import { flattenBuilding, ROOF_SNOW_M } from "./buildings";
import { HOUR } from "./hour";
import { INKS } from "./inks";
import { drawBeacon, drawBeaconIcon, drawBubble, drawGlass, drawLampPool, drawSpark } from "./machines";
import { townPlan } from "./map";
import { venueBoard, villageExtras } from "./paperwork";
import { minding } from "./queue";
import { patchChunks } from "./patch";
import { drawBody } from "./people";
import { calmFloor, cutMist, inkPanorama, inkWater, municipalLayout, paintRoomMaterials, printSign } from "./rooms";
import { StripScreen } from "./screen";
import { SNOW } from "./snow";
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
  shaders: { snow: (today) => today + SNOW, snowNormal: () => "" },
  values: {
    map: townPlan,
    roofSnow: () => ({ color: paper(), shade: paper(), depth: ROOF_SNOW_M }),
    buildings: (today) => ({ ...today, trinkets: false, trimRangeM: 140 }),
    roomPlan: municipalLayout,
    squareTree: () => ({ lean: () => 0, starY: 12.5, girth: 0.112 }),
  },
  materials: {
    aurora: hide,
    eventAurora: hide,
    flames: (m) => void Object.assign(m, { transparent: false, opacity: 1, depthWrite: true, blending: THREE.NormalBlending }),
    trees(m) {
      m.onBeforeCompile = () => {};
      m.customProgramCacheKey = () => "kunta-tree";
    },
    walls: mark("KUNTA_WALL", "1.15"),
    logs: mark("KUNTA_WALL", "1.25"),
    roofs: mark("KUNTA_FIT", "1.0"),
    fittings: mark("KUNTA_FIT", "1.0"),
    signHalo: hide,
    ground: mark("KUNTA_GROUND"),
    body: drawBody,
    glass: drawGlass,
    bubbles: drawBubble,
    sparks: drawSpark,
    lampPools: drawLampPool,
    beacons: drawBeacon,
    beaconIcons: drawBeaconIcon,
    signs: mark("KUNTA_RAW"),
    smoke: flatPuff,
    cannonSpray: flatPuff,
    breath: flatPuff,
    skiSpray: flatPuff,
    tracks: closeWith("gl_FragColor = vec4( vec3( d * depthW > 0.3 ? 0.42 : 0.5 ), 1.0 );"),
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
    tree: (type, lod) => stripTree(type, lod > 0),
    treeCards,
    villageSpruce: () => squareSpruce(5),
    bendBuilding: flattenBuilding,
    villageExtras,
    venueBoard,
  },
} satisfies ArtStyle;
