import * as THREE from "three";
import type { ArtStyle } from "../hooks";
import { gigGear } from "./gear";
import { inkMap } from "./map";
import { groundMaterials, groundShaders, INK_NIGHT } from "./ground";
import { PAGE } from "./page";
import { patchChunks } from "./patch";
import { inkLayout, inkMist, inkRoom, inkSign, inkWater } from "./interiors";
import { inkBody, inkCrowd, inkParts } from "./people";
import { MangaScreen } from "./screen";
import { keepLightUnderGlass } from "./seeThrough";
import { drawAnimal, drawBeacon, drawBeaconIcon, drawBubble, drawLampPool, drawSpark, drawThing } from "./things";
import { droop, mangaImpostor, mangaSpruce, mangaTree } from "./trees";
import css from "./ui.css?inline";

/** The artist's sun never drops low: long shadows at noon in December would fill every page with black. */
const LOWEST_SUN = 0.55;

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
  onSky(sky) {
    PAGE.hour = sky.hours;
    sky.group.visible = false;
    const p = sky.light.position;
    p.y = Math.max(p.y, LOWEST_SUN * Math.hypot(p.x, p.z));
  },
  onFrame(frame) {
    INK_NIGHT.value = frame.outdoor && frame.night > 0.5 ? 1 : 0;
  },
  shaders: groundShaders,
  values: {
    map: inkMap,
    roofSnow: () => ({ color: new THREE.Color("#f4f6f8"), shade: new THREE.Color("#eceff2"), depth: 1.15 }),
    shadow: (today) => ({ ...today, size: Math.min(2048, today.size), radius: 1 }),
    roomPlan: inkLayout,
    roomShade: () => [0.04],
    signOrder: () => 5,
    peopleParts: inkParts,
    squareTree: () => ({ lean: (t) => 12 * droop(t), starY: 10.9 }),
  },
  materials: {
    ...groundMaterials,
    flames: (m) => void Object.assign(m, { transparent: false, opacity: 1, depthWrite: true, blending: THREE.NormalBlending }),
    room: inkRoom,
    roomSign: inkSign,
    iceHole: inkWater,
    roomMist: inkMist,
    clubHaze: (m) => void (m.visible = false),
    trees(m) {
      m.onBeforeCompile = () => {};
      m.customProgramCacheKey = () => "manga-tree";
    },
    people: (m) => repaint(m, "manga-people", inkCrowd),
    body: (m) => repaint(m, "manga-body", inkBody),
    animals: drawAnimal,
    things: drawThing,
    glass: drawThing,
    bubbles: drawBubble,
    sparks: drawSpark,
    lampPools: drawLampPool,
    beacons: drawBeacon,
    beaconIcons: drawBeaconIcon,
  },
  models: {
    tree: (type, lod) => mangaTree(type as 0 | 1 | 2 | 3, lod > 0),
    treeCards: mangaImpostor,
    villageSpruce: () => mangaSpruce(5),
    playerCarries: gigGear,
  },
} satisfies ArtStyle;
