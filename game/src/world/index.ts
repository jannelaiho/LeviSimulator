// World module entry: loads /world/* data and builds terrain, sky, forest, town, lifts and piste extras.
import { SlopeJumps } from "./slopeJumps";
import * as THREE from "three";
import type { LiftData, VenueData, World, WorldFeatures, WorldMeta } from "../types";
import { Heightfield, buildTerrain, updateTerrainDetail } from "./terrain";
import { buildLakeMask, buildSurfaceMask, buildYardMask } from "./surface";
import { RoadSurface } from "./roads";
import { LIFT as XC_LIFT } from "./xcTracks"; // (roadfeet)
import { Nature } from "./nature";
import { Roadside } from "./roadside"; // (organic)
import { WallDrifts } from "./wallDrifts"; // (organic)
import { SnowBankField } from "./snowBanks"; // (banks) physical snowbanks / drifts
import { Sky } from "./sky";
import { Forest, setForestNight } from "./trees";
import { ForestDressing } from "./forestDressing"; // (forest) ground dressing near the player
import { Town } from "./town";
import { Lifts } from "./lifts";
import { PisteExtras } from "./pistes";
import { XcTracks } from "./xcTracks"; // (xc) cross-country tracks, lamps, boards, kota
import { XC_ENABLED } from "../flags";
import { TOURS_ENABLED } from "../flags";
import { tourSites } from "../tours/sites"; // (tours) trail corridors + yards the forest keeps clear
import { tourLights } from "../tours/lights"; // (tours) lanterns at the safari base, the lean-to fire
import { SLEDHILL_ENABLED } from "../flags";
import { sledClear, sledLights, toWorld as sledAt, FIRE as SLED_FIRE } from "../sledhill/site"; // (sled) the sled hill keeps clear of trees, floodlights + fire
import { WorldQueries } from "./queries";
import { KeepClear } from "./keepClear";
import { GlowMap, LightPool, type LightSource } from "./lights";
import { Props, type PropStats } from "./props";
import { Yards } from "./yards";
import { YARDS_ENABLED } from "../flags";
import { setOpenYardForest } from "./openYards/dress"; // (yards)
import { readGrayPng } from "./grayPng";
import { VenueWindows } from "./venueWindows";
import { TUIKKU_ENABLED } from "../flags";
import { TuikkuSite } from "./tuikku"; // (tuikku)
import { Plumes, Snowfall } from "./snowfall";
import { imagePixels, loadImage } from "./util";
import { TOUCH } from "../ui/device"; // (mobile)
import { BUDGET } from "../render/budget"; // (mobile)
import { collideDyn, dynClimbShapes, setSolidSink } from "./thinSolids"; // (solid2) (climb) dynClimbShapes
import type { ClimbShape } from "../sim/climbShape";
import type { RoofInfo } from "./roofs";

const BASE = "/world/";
const LOAD_PAINT_TIMEOUT_MS = 50;

export type WorldLoadProgress = (message: string) => void;

/** Solids a feature adds once the world has loaded (src/roofstairs): World.collide and World.climbShapes ask them too. */
export interface ExtraSolids {
  /** Push pos out, as World.collide (feetY: on foot; minPost > 0: the camera's probe). True if it moved. */
  collide(pos: { x: number; z: number }, r: number, feetY: number | undefined, minPost: number): boolean;
  /** Append the climbable shapes near (x, z) to out from index n; returns the new count. */
  climbShapes(x: number, z: number, r: number, out: ClimbShape[], n: number): number;
  /** Is a circle on them, or on the ground kept free to reach them? Things placed after load ask it. */
  near(x: number, z: number, r: number): boolean;
}

async function fetchJson<T>(name: string): Promise<T> {
  const r = await fetch(BASE + name);
  if (!r.ok) throw new Error(`Failed to load ${name}: ${r.status}`);
  return (await r.json()) as T;
}

export interface WorldStats {
  trees: number;
  buildings: number;
  lamps: number;
  floodlights: number;
  markers: number;
  loadMs: number;
  treeTypes: { spruce: number; tykky: number; pine: number; birch: number };
  props: PropStats;
  nature: Record<string, number>;
  roads: Record<string, number>;
  obstacles: number;
  /** Village square (Christmas tree) position. */
  square: [number, number];
}

/** Extra, non-contract handles for debugging/tuning. */
export interface WorldInternals {
  stats: WorldStats;
  root: THREE.Group;
  /** see-through venue storefronts; main.ts calls venueWindows.update() each outdoor frame */
  venueWindows: VenueWindows;
  /** (xc) cross-country track renderer (debug handle) */
  xcTracks?: XcTracks;
  /** (skis) placement queries for things added after load (src/player/skiHire.ts rental huts): prop occupancy, solid obstacles (trees, props), buildings, road edge distance; addBox makes a spot solid */
  placement?: {
    occHit(x: number, z: number, r: number): boolean;
    obstacleNear(x: number, z: number, r: number): boolean;
    nearBuilding(x: number, z: number, margin: number): boolean;
    roadEdge(x: number, z: number): number;
    addBox(x: number, z: number, hw: number, hd: number, yaw: number, h?: number, ck?: number): void; // (climb) h / ck: climbable top
  };
  /** Ground that things placed by rule leave empty: doors and the way out of them, the queue at counters */
  keepClear: KeepClear;
  /** Each building's drawn roof by building id (filled only while ROOFSTAIRS_ENABLED) */
  roofs: ReadonlyMap<string, RoofInfo>;
  /** the wall windows drawn on each building (src/world/town.ts Town.windows) */
  windows: ReadonlyMap<string, readonly number[]>;
  /** Register solids added after load (see ExtraSolids) */
  addSolids(solids: ExtraSolids): void;
  /** (tracks) GPU terrain inputs + CPU surface masks, for snow decals and snow depth (src/fx/tracks.ts, src/fx/snowDepth.ts) */
  ground: {
    hf: Heightfield;
    uniforms: import("./terrain").TerrainUniforms;
    heightTex: THREE.DataTexture;
    detailTex: THREE.DataTexture;
  };
}

async function reportLoad(message: string, onProgress?: WorldLoadProgress): Promise<void> {
  if (!onProgress) return;
  onProgress(message);
  await new Promise<void>((resolve) => {
    const frame = requestAnimationFrame(() => {
      clearTimeout(timer);
      resolve();
    });
    const timer = setTimeout(() => {
      cancelAnimationFrame(frame);
      resolve();
    }, LOAD_PAINT_TIMEOUT_MS);
  });
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
}

export async function loadWorld(scene: THREE.Scene, renderer: THREE.WebGLRenderer, onProgress?: WorldLoadProgress): Promise<World & WorldInternals> {
  const t0 = performance.now();
  await reportLoad("Downloading the map and terrain…", onProgress);
  const meta = await fetchJson<WorldMeta>("meta.json");
  const [features, heightBuf, terrainImg, forestBuf] = await Promise.all([
    fetchJson<WorldFeatures>("features.json"),
    fetch(BASE + meta.heightFile).then((r) => {
      if (!r.ok) throw new Error("Failed to load " + meta.heightFile);
      return r.arrayBuffer();
    }),
    loadImage(BASE + meta.terrainTexture),
    fetch(BASE + meta.forestMask).then((r) => {
      if (!r.ok) throw new Error("Failed to load " + meta.forestMask);
      return r.arrayBuffer();
    }),
  ]);
  await reportLoad("Preparing the forest…", onProgress);
  // one download: the trees read the mask from an image, the open-area dressing from the bytes (grayPng.ts)
  const forestUrl = URL.createObjectURL(new Blob([forestBuf], { type: "image/png" }));
  const forestImg = await loadImage(forestUrl).finally(() => URL.revokeObjectURL(forestUrl));
  const forestGray = YARDS_ENABLED
    ? await readGrayPng(new Uint8Array(forestBuf), () => {
        const w = forestImg.width,
          h = forestImg.height;
        const rgba = imagePixels(forestImg, w, h);
        const px = new Uint8Array(w * h);
        for (let i = 0; i < px.length; i++) px[i] = rgba[i * 4];
        return { width: w, height: h, px };
      })
    : null;

  // The look is tuned for ACES tone mapping in sRGB output.
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  await reportLoad("Building the fell…", onProgress);
  const root = new THREE.Group();
  root.name = "world";
  scene.add(root);

  const hf = new Heightfield(meta, heightBuf);
  const half = meta.size / 2;

  // ---- terrain
  // (mobile) the 4096² orthophoto is ~90 MB on the GPU with mips; phones / tablets get 2048² (~22 MB)
  const tex = new THREE.Texture(TOUCH ? downscale(terrainImg, 2048) : terrainImg);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  tex.needsUpdate = true;
  const terrain = buildTerrain(hf, tex, BUDGET.on ? BUDGET.terrainStep : 2); // (mobile) half-res mesh on phones (the near detail patch is unchanged)
  root.add(terrain.mesh, terrain.detail);
  terrain.uniforms.uSurf.value = buildSurfaceMask(features, half);
  terrain.uniforms.uLake.value = buildLakeMask(hf);
  terrain.uniforms.uYard.value = buildYardMask(features, half);
  const forestTex = new THREE.Texture(forestImg);
  forestTex.flipY = false; // row 0 = north, like the other world-space masks
  forestTex.needsUpdate = true;
  terrain.uniforms.uForest.value = forestTex;

  // ---- queries, then everything that places things in the world
  const queries = new WorldQueries(features, half);
  queries.groundAt = (x, z) => hf.heightAt(x, z); // (climb) obstacle / building tops
  setSolidSink((x, z, r) => queries.addCircle(x, z, r)); // (solid2) addThinPole(…, all) posts are World.collide circles
  const glow = new GlowMap(half);
  const lightSources: LightSource[] = [];
  await reportLoad("Building Sirkka…", onProgress);
  const town = new Town(hf, features, queries, glow, lightSources, terrain.uniforms);
  const tuikku = TUIKKU_ENABLED ? TuikkuSite.create(hf, features, queries, glow, lightSources, terrain.uniforms, town.group) : null; // (tuikku) the panorama restaurant: before the props / forest so they keep clear of its deck
  const lifts = new Lifts(hf, features, glow, lightSources);
  const pistes = new PisteExtras(hf, features, glow, lightSources);
  const xcTracks = XC_ENABLED ? new XcTracks(hf, features, glow, lightSources, terrain.uniforms, terrain.heightTex, terrain.detailTex) : null; // (xc) before glow.build(): lamp pools; null when the flag is off
  if (xcTracks) root.add(xcTracks.group); // (xc) feature flag
  if (xcTracks)
    for (let i = 0, l = xcTracks.solids; i + 4 < l.length; i += 5)
      l[i + 3] > 0 ? queries.addBox(l[i], l[i + 1], l[i + 2], l[i + 3], l[i + 4]) : queries.addCircle(l[i], l[i + 1], l[i + 2]); // (solid2) kota, fire, log benches, map boards
  if (forestGray) setOpenYardForest(forestGray, half); // (yards) the open-area dressing skips woodland
  const keepClear = new KeepClear();
  keepClear.doors(town.doors, features.venues);
  await reportLoad("Placing village details…", onProgress);
  const props = new Props(hf, features, queries, town, glow, lightSources, terrain.uniforms, keepClear);
  terrain.uniforms.uHiSquare.value.set(props.square[0], props.square[1], 26); // (hdport) trodden plaza on High
  const yards = new Yards(hf, features, queries, town, props.occ, props.avoid, glow, terrain.uniforms);
  props.finishOpenYards(); // (yards) open-area dressing after the building yards, then the props' meshes
  const roads = new RoadSurface(hf, features, queries, town.doors, props.parkingBays, terrain.uniforms, terrain.heightTex, terrain.detailTex);
  if (xcTracks)
    for (const t of xcTracks.net.trails) for (let i = 1; i < t.xs.length; i++) roads.deck.segment(t.xs[i - 1], t.zs[i - 1], t.xs[i], t.zs[i], t.hw, XC_LIFT); // (roadfeet) the groomed XC ribbon is drawn above the terrain too
  const venueWindows = new VenueWindows(town, features.venues);
  const jumps = new SlopeJumps(hf, features, (x, z, r) => queries.obstacleNear(x, z, r)); // (morejumps) landings clear of props // kickers on the pistes: part of the ground (heightAt / normalAt below)
  root.add(jumps.group);
  root.add(venueWindows.group);
  if (TOURS_ENABLED) props.avoid.push(...tourSites(features).clear); // (tours) no trees on the tour trails / yards
  if (tuikku) {
    props.avoid.push(...tuikku.clear);
    root.add(tuikku.group);
  } // (tuikku)
  if (SLEDHILL_ENABLED) {
    // (sled) no trees on the sled hill; its floodlights and fire glow at night (before glow.build())
    props.avoid.push(...sledClear());
    for (const l of sledLights((x, z) => hf.heightAt(x, z))) {
      glow.add(l.tx, l.tz, 22, 0.55);
      lightSources.push({ x: l.x, y: l.y, z: l.z, color: new THREE.Color("#fff1d6"), intensity: 120, distance: 34 });
    }
    const f = sledAt(SLED_FIRE.s, SLED_FIRE.u);
    glow.add(f.x, f.z, 9, 0.6);
    lightSources.push({ x: f.x, y: hf.heightAt(f.x, f.z) + 0.9, z: f.z, color: new THREE.Color("#ff9a40"), intensity: 90, distance: 14, flicker: true });
  }
  await reportLoad("Planting the forest…", onProgress);
  const forest = new Forest(hf, features, forestImg, props.avoid);
  props.drawSlopeMap(forest.densityAt); // (slopemap) board texture, time-sliced after load
  tuikku?.setForest(forest.densityAt, hf, features); // (tuikku) the window view inside
  terrain.uniforms.uForestGain.value = forest.maskGain;
  const nature = new Nature(hf, features, queries, forest, terrain.uniforms);
  const dressing = new ForestDressing(hf, queries, forest, features); // (forest)
  root.add(dressing.group); // (forest)
  const roadside = new Roadside(hf, features, queries); // (organic) plough marker poles, verge boulders
  const wallDrifts = new WallDrifts(hf, features, queries, town.doors, (x, z, r) => props.occ.hit(x, z, r), terrain.uniforms); // (organic) lee-side snow drifts
  root.add(wallDrifts.group); // (organic)
  const bankField = new SnowBankField(hf, [props.group, wallDrifts.group]); // (banks) height grid from the bank / drift meshes
  root.add(roadside.group);
  forest.isBlocked = () => false; // release the placement mask
  const snowfall = new Snowfall();
  const plumes = new Plumes(town.chimneys, props.sprays);
  root.add(town.group, lifts.group, pistes.group, props.group, yards.group, forest.group, nature.group, roads.group, snowfall.points, plumes.group);
  terrain.uniforms.uGlowMap.value = glow.build();

  await reportLoad("Finishing the trip…", onProgress);
  const sky = new Sky(scene);
  if (TOURS_ENABLED) lightSources.push(...tourLights(features, (x, z) => hf.heightAt(x, z))); // (tours)
  const pool = new LightPool(scene, lightSources, 8);
  const extras: ExtraSolids[] = [];
  const extrasNear = (x: number, z: number, r: number): boolean => {
    for (let i = 0; i < extras.length; i++) if (extras[i].near(x, z, r)) return true;
    return false;
  };

  // nearest-first lookups
  const venueNear = (x: number, z: number, maxDist: number): VenueData | null => {
    let best: VenueData | null = null,
      bd = maxDist * maxDist;
    for (const v of features.venues) {
      const d = (v.door[0] - x) ** 2 + (v.door[1] - z) ** 2;
      if (d <= bd) {
        bd = d;
        best = v;
      }
    }
    return best;
  };
  const liftNear = (x: number, z: number, maxDist: number): LiftData | null => {
    let best: LiftData | null = null,
      bd = maxDist * maxDist;
    for (const l of features.lifts) {
      const [bx, bz] = l.points[0];
      const d = (bx - x) ** 2 + (bz - z) ** 2;
      if (d <= bd) {
        bd = d;
        best = l;
      }
    }
    return best;
  };

  const setTimeOfDay = (hours: number) => {
    sky.setTimeOfDay(hours);
    const night = 1 - sky.twilight;
    town.setNight(night);
    props.setNight(night);
    yards.setNight(night);
    venueWindows.setNight(night);
    tuikku?.setNight(night); // (tuikku)
    nature.setNight(night);
    roadside.setNight(night); // (organic)
    wallDrifts.setNight(night); // (organic)
    snowfall.setNight(night);
    plumes.setNight(night);
    lifts.setNight(night);
    xcTracks?.setNight(night); // (xc)
    setForestNight(forest, night);
    terrain.uniforms.uGlowStrength.value = 0.35 + 0.75 * night;
    pool.strength = 0.5 + 0.5 * night;
  };
  setTimeOfDay(20);

  const stats: WorldStats = {
    trees: forest.count,
    buildings: features.buildings.length,
    lamps: town.lampCount,
    floodlights: pistes.floodCount,
    markers: pistes.markerCount,
    loadMs: Math.round(performance.now() - t0),
    treeTypes: { spruce: forest.counts[0], tykky: forest.counts[1], pine: forest.counts[2], birch: forest.counts[3] },
    props: props.counts,
    nature: { ...nature.counts, ...roadside.counts, wallDrifts: wallDrifts.count }, // (organic) roadside + drift counts included
    roads: roads.counts,
    obstacles: queries.obstacleCount,
    square: props.square,
  };
  console.info("[world] loaded", stats);
  console.info("[world] snowbanks", { tiles: bankField.tileCount, tris: bankField.tris, ms: bankField.buildMs }); // (banks)

  return {
    meta,
    features,
    stats,
    root,
    venueWindows,
    ground: { hf, uniforms: terrain.uniforms, heightTex: terrain.heightTex, detailTex: terrain.detailTex }, // (tracks)
    heightAt: (x, z) => hf.heightAt(x, z) + jumps.bump(x, z) + roads.deck.at(x, z), // (roadfeet) + the drawn road deck
    roadDeckAt: (x, z) => roads.deck.at(x, z), // (roadfeet)
    normalAt: (x, z, out) => {
      if (!jumps.near(x, z)) return hf.normalAt(x, z, out);
      const e = 0.35,
        H = (a: number, b: number) => hf.heightAt(a, b) + jumps.bump(a, b, true);
      return out.set(H(x - e, z) - H(x + e, z), 2 * e, H(x, z - e) - H(x, z + e)).normalize();
    },
    pisteAt: (x, z) => queries.pisteAt(x, z),
    isOnRoad: (x, z) => queries.isOnRoad(x, z),
    isOnPath: (x, z) => queries.isOnPath(x, z), // (pathski)
    collide: (pos, radius, feetY?: number, minPost?: number) => {
      let hit = queries.collide(pos, radius, feetY); // (climb) feetY
      // (solid2) event stalls / huts / banners / sculptures while drawn (thinSolids.ts setThinSolids); not for the big
      // "anything near?" probes (ploughed-yard test, spawn spots): those are about permanent things
      if (radius <= 3 && collideDyn(pos, radius, feetY, minPost)) {
        // (climb) feetY
        queries.collide(pos, radius, feetY); // pushed into a wall: the wall wins
        hit = true;
      }
      for (let i = 0; i < extras.length && radius <= 3; i++)
        if (extras[i].collide(pos, radius, feetY, minPost ?? 0)) {
          queries.collide(pos, radius, feetY);
          hit = true;
        }
      return hit;
    },
    snowBankAt: (x, z) => {
      // (banks)
      const d = bankField.depthAt(x, z);
      return d > 0 ? Math.max(0, d - roads.deck.at(x, z)) : 0; // (roadfeet) above heightAt, which has the road deck in it
    },
    climbShapes: (x, z, r, out) => {
      let n = dynClimbShapes(x, z, r, out, queries.climbShapes(x, z, r, out), (a, b) => hf.heightAt(a, b));
      for (let i = 0; i < extras.length; i++) n = extras[i].climbShapes(x, z, r, out, n);
      return n;
    },
    keepClear,
    roofs: town.roofInfo,
    windows: town.windows,
    addSolids: (solids) => void extras.push(solids),
    snowBanks: bankField, // (banks) debug
    xcTracks: xcTracks ?? undefined, // (xc) debug
    placement: {
      // (skis)
      occHit: (x, z, r) => props.occ.hit(x, z, r) || extrasNear(x, z, r),
      obstacleNear: (x, z, r) => queries.obstacleNear(x, z, r) || extrasNear(x, z, r),
      nearBuilding: (x, z, m) => queries.nearBuilding(x, z, m),
      roadEdge: (x, z) => queries.nearestRoad(x, z)?.edge ?? Infinity,
      addBox: (x, z, hw, hd, yaw, h, ck) => queries.addBox(x, z, hw, hd, yaw, h, ck), // (climb) h / ck
    },
    shotBlocked: (x, z, h) => queries.shotBlocked(x, z, h),
    venueNear,
    liftNear,
    liftPath: (lift) => lifts.path(lift),
    setTimeOfDay,
    update(dt, camera) {
      sky.update(dt, camera);
      lifts.update(dt);
      pool.update(dt, camera);
      forest.update(camera, sky.fog.far + 300);
      town.update(camera);
      tuikku?.update(camera); // (tuikku)
      nature.update(camera);
      dressing.update(camera); // (forest)
      roadside.update(camera); // (organic)
      wallDrifts.update(camera); // (organic)
      roads.update(camera, dt);
      xcTracks?.update(dt, camera); // (xc)
      updateTerrainDetail(terrain.uniforms, terrain.detail, hf, camera);
      props.update(dt, camera);
      yards.update(camera);
      const vh = renderer.domElement.height;
      // wind exposure: open fell top (above ~450 m)
      const exposure = THREE.MathUtils.smoothstep(camera.position.y, 445, 505);
      snowfall.update(dt, camera, exposure, vh);
      plumes.update(dt, vh);
    },
  };
}

/** (mobile) Shrink a big image to max px on a side (canvas; the decoded original can be dropped). */
function downscale(img: HTMLImageElement | ImageBitmap, max: number): HTMLImageElement | ImageBitmap | HTMLCanvasElement {
  const w = img.width,
    h = img.height;
  if (Math.max(w, h) <= max) return img;
  const k = max / Math.max(w, h);
  const c = document.createElement("canvas");
  c.width = Math.round(w * k);
  c.height = Math.round(h * k);
  const g = c.getContext("2d");
  if (!g) return img;
  g.imageSmoothingQuality = "high";
  g.drawImage(img, 0, 0, c.width, c.height);
  return c;
}
