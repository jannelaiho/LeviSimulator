// Piste extras: coloured marker poles and evening-skiing floodlights.
import * as THREE from "three";
import { artMaterial } from "../art/hooks";
import { segDist } from "../sim/dist";
import { DIFFICULTY_COLOR, type PisteData, type WorldFeatures } from "../types";
import { type GlowMap, type LightSource, haloPoints } from "./lights";
import { mountPoleShapes, type PoleMark } from "./pisteShapes";
import { polylineLength, walkPolyline } from "./util";
import { stormVisual } from "./stormVisual";
import { bendyPoles } from "./bendyPoles";
import { liftTowers } from "./lifts";
import { onTowLine, underLift } from "./liftShapes";

const MARKER_TOW_CLEAR_M = 2.6;
/** The outer side of a passing cabin, and the lamp heads. */
const FLOOD_LIFT_CLEAR_M = 5.6;
const FLOOD_SIDES_M = [19, 16, 22];
const FLOOD_FOOT_M = 0.2;
const FLOOD_HOUSE_CLEAR_M = 1.5;
const FLOOD_RUN_CLEAR_M = 12;
const FLOOD_APART_M = 2.5;
const MARKER_HOUSE_CLEAR_M = 0.2;

const BRIGHT_REFS = new Set(["G.2", "W.2", "W.3", "ICE.1", "ICE.2", "N.1", "E.1"]);

/** Whether the middle line of a run passes within `r` metres. */
export function onRunLine(pistes: readonly PisteData[], x: number, z: number, r: number): boolean {
  return pistes.some((p) => !p.area && p.points.some(([bx, bz], i) => i > 0 && segDist(x, z, p.points[i - 1][0], p.points[i - 1][1], bx, bz) < r));
}

export class PisteExtras {
  readonly group = new THREE.Group();
  readonly floodHeadMat: THREE.MeshBasicMaterial;
  private markerStorm = { value: 0 };
  markerCount = 0;
  floodCount = 0;

  constructor(
    ground: (x: number, z: number) => number,
    f: WorldFeatures,
    glow: GlowMap,
    lights: LightSource[],
    keepOff: (x: number, z: number, r: number) => boolean,
    inHouse: (x: number, z: number, r: number) => boolean,
    onWay: (x: number, z: number) => boolean,
  ) {
    this.group.name = "piste-extras";
    const markers: PoleMark[] = [];
    const floods: { x: number; y: number; z: number; yaw: number }[] = [];

    for (const p of f.pistes) {
      if (p.type !== "downhill" || p.area || p.points.length < 2) continue;
      const len = polylineLength(p.points);
      const base = DIFFICULTY_COLOR[p.difficulty];
      const color = base === "#111111" ? "#1a1a1a" : base;
      walkPolyline(p.points, 24, 10, (x, z, dx, dz, i) => {
        const side = i % 2 ? 13 : -13;
        const mx = x - dz * side,
          mz = z + dx * side;
        if (!keepOff(mx, mz, 1) && !inHouse(mx, mz, MARKER_HOUSE_CLEAR_M) && !onTowLine(f.lifts, mx, mz, MARKER_TOW_CLEAR_M))
          markers.push({ x: mx, y: ground(mx, mz), z: mz, yaw: Math.atan2(dx, dz), difficulty: p.difficulty, color });
      });
      if (p.lit === false) continue;
      if (p.lit === undefined && (len < 200 || p.difficulty === "advanced" || p.difficulty === "expert" || p.difficulty === "freeride")) continue;
      if (p.lit && len < 60) continue;
      const bright = !!p.ref && BRIGHT_REFS.has(p.ref);
      walkPolyline(p.points, bright ? 50 : 85, bright ? 15 : 30, (x, z, dx, dz, i) => {
        const way = i % 2 ? 1 : -1;
        const at = (s: number): [number, number] => [x - dz * s, z + dx * s];
        const clearOfLifts = (s: number) => !underLift(f.lifts, ...at(s), FLOOD_LIFT_CLEAR_M);
        const out = FLOOD_SIDES_M.map((m) => way * m);
        let side = out.find(clearOfLifts);
        if (side !== undefined && inHouse(...at(side), FLOOD_HOUSE_CLEAR_M))
          side = [...out, ...out.map((s) => -s)].find(
            (s) => clearOfLifts(s) && !inHouse(...at(s), FLOOD_HOUSE_CLEAR_M) && !onWay(...at(s)) && !onRunLine(f.pistes, ...at(s), FLOOD_RUN_CLEAR_M),
          );
        if (side === undefined) return;
        const fx = x - dz * side,
          fz = z + dx * side;
        if (keepOff(fx, fz, 1.5) || floods.some((o) => Math.hypot(o.x - fx, o.z - fz) < FLOOD_APART_M)) return;
        const y = ground(fx, fz);
        floods.push({ x: fx, y, z: fz, yaw: Math.atan2(x - fx, z - fz) });
        liftTowers.push(fx, fz, FLOOD_FOOT_M);
        glow.add(x - dz * side * 0.3, z + dx * side * 0.3, 42, 0.85, { flood: true });
      });
    }

    const mGeo = new THREE.CylinderGeometry(0.04, 0.04, 1.7, 5, 1, true).translate(0, 0.75, 0);
    const markerMat = new THREE.MeshLambertMaterial({ emissive: "#222222" });
    markerMat.onBeforeCompile = (shader) => {
      shader.uniforms.uMarkerStorm = this.markerStorm;
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", "#include <common>\nuniform float uMarkerStorm; varying float vMarkerHeight;")
        .replace(
          "#include <begin_vertex>",
          `#include <begin_vertex>
vMarkerHeight = position.y;
transformed.xz *= 1.0 + smoothstep(1.02, 1.20, position.y) * uMarkerStorm * 0.95;`,
        );
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", "#include <common>\nuniform float uMarkerStorm; varying float vMarkerHeight;")
        .replace(
          "#include <emissivemap_fragment>",
          `#include <emissivemap_fragment>
totalEmissiveRadiance += mix(vec3(0.74), diffuseColor.rgb, 0.44) * smoothstep(1.02, 1.20, vMarkerHeight) * uMarkerStorm * 0.42;`,
        );
    };
    markerMat.customProgramCacheKey = () => "piste-marker-storm";
    artMaterial("pisteMarkers", markerMat);
    const mMesh = new THREE.InstancedMesh(mGeo, markerMat, markers.length);
    mMesh.name = "piste-markers";
    const m = new THREE.Matrix4();
    const c = new THREE.Color();
    markers.forEach((k, i) => {
      m.makeTranslation(k.x, k.y, k.z);
      mMesh.setMatrixAt(i, m);
      mMesh.setColorAt(i, c.set(k.color));
    });
    mMesh.computeBoundingSphere();
    this.markerCount = markers.length;
    bendyPoles.add(mMesh, mountPoleShapes(this.group, markers));

    const poleGeo = new THREE.CylinderGeometry(0.12, 0.2, 13, 6, 1, true).translate(0, 6.5, 0);
    const headGeo = new THREE.BoxGeometry(2.0, 0.6, 0.4).rotateX(-0.6).translate(0, 13, 0.3);
    const poles = new THREE.InstancedMesh(poleGeo, new THREE.MeshLambertMaterial({ color: "#5d636b" }), floods.length);
    this.floodHeadMat = new THREE.MeshBasicMaterial({ color: "#fff8e8", toneMapped: false });
    const heads = new THREE.InstancedMesh(headGeo, this.floodHeadMat, floods.length);
    const halo: number[] = [];
    const flColor = new THREE.Color("#e9f0ff");
    floods.forEach((fl, i) => {
      m.makeRotationY(fl.yaw).setPosition(fl.x, fl.y, fl.z);
      poles.setMatrixAt(i, m);
      heads.setMatrixAt(i, m);
      const hx = fl.x + Math.sin(fl.yaw) * 0.5,
        hz = fl.z + Math.cos(fl.yaw) * 0.5;
      halo.push(hx, fl.y + 13, hz);
      lights.push({ x: hx + Math.sin(fl.yaw) * 6, y: fl.y + 11, z: hz + Math.cos(fl.yaw) * 6, color: flColor, intensity: 400, distance: 45, ownPower: true });
    });
    poles.computeBoundingSphere();
    heads.computeBoundingSphere();
    this.floodCount = floods.length;
    this.group.add(mMesh, poles, heads, haloPoints(halo, "#f4f1e6", 13));
  }

  updateWeather(): void {
    this.markerStorm.value = stormVisual();
  }
}
