import * as THREE from "three";
import type { ArtStyle } from "../hooks";
import { gigGear } from "./gear";
import { groundMaterials, groundShaders, INK_NIGHT } from "./ground";
import { PAGE } from "./page";
import { patchChunks } from "./patch";
import { BODY_TONE } from "./people";
import { MangaScreen } from "./screen";
import { droop, mangaImpostor, mangaSpruce, mangaTree } from "./trees";

/** The artist's sun never drops low: long shadows at noon in December would fill every page with black. */
const LOWEST_SUN = 0.55;

export default {
  setup: patchChunks,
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
    roofSnow: () => ({ color: new THREE.Color("#f4f6f8"), shade: new THREE.Color("#eceff2"), depth: 1.15 }),
    shadow: (today) => ({ ...today, size: Math.min(2048, today.size), radius: 1 }),
    squareTree: () => ({ lean: (t) => 12 * droop(t), starY: 10.9 }),
  },
  materials: {
    ...groundMaterials,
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
