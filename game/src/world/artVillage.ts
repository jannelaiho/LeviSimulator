import { isLeftOut } from "./propsTypes";
import type { ArtThing, ArtVillage } from "../art/hooks";
import type { WorldFeatures } from "../types";
import { isVirtualStop, stopKerb } from "./busStopKerb";
import type { KeepClear } from "./keepClear";
import type { Props } from "./props";
import { spotTaken } from "./takenSpots";

const WALL_M = 0.6;
/** Ploughed snow lies this far out from the edge of the carriageway. */
const SNOWBANK_M = 2.4;

export interface ArtGround {
  heightAt(x: number, z: number): number;
  pisteAt(x: number, z: number): unknown;
  onXc(x: number, z: number, margin: number): boolean;
  treeNear(x: number, z: number, r: number): boolean;
  placement: {
    occHit(x: number, z: number, r: number): boolean;
    obstacleNear(x: number, z: number, r: number): boolean;
    nearBuilding(x: number, z: number, margin: number): boolean;
    roadEdge(x: number, z: number): number;
    addBox(x: number, z: number, hw: number, hd: number, yaw: number, h?: number): void;
  };
  keepClear: Pick<KeepClear, "hit">;
}

/** Some things are round or keep no direction: those face the nearest road. */
const TURNLESS = new Set(["bin", "lamp"]);

function towardsRoad(x: number, z: number, roadEdge: (x: number, z: number) => number): number {
  let best = 0,
    least = Number.POSITIVE_INFINITY;
  for (let k = 0; k < 16; k++) {
    const a = (k / 16) * Math.PI * 2;
    const edge = roadEdge(x + Math.sin(a) * 2, z + Math.cos(a) * 2);
    if (edge < least) [least, best] = [edge, a];
  }
  return best;
}

function thingsOf(f: WorldFeatures, props: Props, roadEdge: (x: number, z: number) => number): ArtThing[] {
  const things: ArtThing[] = props
    .knockables()
    .filter((k) => !isLeftOut(k))
    .map(({ kind, x, z, yaw }) => ({ kind, x, z, yaw: TURNLESS.has(kind) ? towardsRoad(x, z, roadEdge) : yaw }));
  for (const st of f.busStops ?? []) {
    const kerb = isVirtualStop(st.name) ? null : stopKerb(f.roads, st.x, st.z);
    if (kerb) things.push({ kind: "bus", x: kerb.signX, z: kerb.signZ, yaw: Math.atan2(-kerb.nx, -kerb.nz) });
  }
  for (const t of f.taxiStands ?? []) things.push({ kind: "taxi", x: t.x, z: t.z, yaw: towardsRoad(t.x, t.z, roadEdge) });
  for (const b of props.parkingBays) things.push({ kind: "bay", x: b.x, z: b.z, yaw: Math.atan2(b.nx, b.nz) });
  for (let i = 0; i < props.cannons.length; i += 3) things.push({ kind: "cannon", x: props.cannons[i], z: props.cannons[i + 1], yaw: props.cannons[i + 2] });
  for (const { points } of f.lifts) {
    if (points.length < 2) continue;
    const [[x, z], [nx, nz]] = points;
    things.push({ kind: "lift", x, z, yaw: Math.atan2(x - nx, z - nz) });
  }
  return things;
}

/** Everything the game placed is already up: what a style adds here can never move a tree, a bench or a car that other players see. */
export function artVillage(f: WorldFeatures, props: Props, g: ArtGround): ArtVillage {
  const free = (x: number, z: number, r: number): boolean =>
    !g.placement.occHit(x, z, r) &&
    !spotTaken(x, z, r) &&
    !g.placement.obstacleNear(x, z, r) &&
    !g.placement.nearBuilding(x, z, r + WALL_M) &&
    g.placement.roadEdge(x, z) > r + SNOWBANK_M &&
    !g.keepClear.hit(x, z, r) &&
    !g.pisteAt(x, z) &&
    !g.onXc(x, z, r + 1) &&
    !g.treeNear(x, z, r + 0.5);
  return {
    ...props.squareSpots,
    things: thingsOf(f, props, g.placement.roadEdge),
    free,
    stand(x, z, yaw, halfWidth, halfDepth, height) {
      g.placement.addBox(x, z, halfWidth, halfDepth, yaw, height);
      return g.heightAt(x, z);
    },
  };
}
