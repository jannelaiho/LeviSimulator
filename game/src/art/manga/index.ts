import * as THREE from "three";
import type { ArtStyle } from "../hooks";
import { mangaBuildings, ROOF_SNOW_M, sagBuilding } from "./buildings";
import { gigGear } from "./gear";
import { inkSign, plainRoof, plainWall } from "./village";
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
  shaders: { snowNormal: (today) => `surfN.xz *= 0.12;\n${today}` },
  values: {
    roofSnow: () => ({ color: new THREE.Color("#f4f6f8"), shade: new THREE.Color("#eceff2"), depth: ROOF_SNOW_M }),
    shadow: (today) => ({ ...today, size: Math.min(2048, today.size), radius: 1 }),
    buildings: () => mangaBuildings,
    squareTree: () => ({ lean: (t) => 12 * droop(t), starY: 10.9 }),
  },
  materials: {
    walls: plainWall,
    logs: plainWall,
    fittings: plainWall,
    roofs: plainRoof,
    signs: inkSign,
    halos: (m) => void (m.visible = false),
    flames: (m) => void Object.assign(m, { transparent: false, opacity: 1, depthWrite: true, blending: THREE.NormalBlending }),
    trees(m) {
      m.onBeforeCompile = () => {};
      m.customProgramCacheKey = () => "manga-tree";
      m.side = THREE.DoubleSide;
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
    bendBuilding: sagBuilding,
    playerCarries: gigGear,
  },
} satisfies ArtStyle;
