import type { ArtMaterials } from "../hooks";
import { ROOM_LIGHTS, type InteriorLayout, type LightDef } from "../../interiors/layoutTypes";

const LOW_FIRE_Y = 1.9;
const TUBE_REACH = 1.5;
const CHANDELIER_REACH = 1.45;
const SHOW_REACH = 0.8;
const COUNTER_REACH = 2.2;
const SIDE_TONE = 0.8;
const CEILING_TONE = 0.72;

const hangs = (l: LightDef) => l.y >= LOW_FIRE_Y;

/** A pool has an edge, so every counter needs a lamp of its own (one under drawn pendants first) and wide fittings need wide pools. */
export function animeLamps(lay: InteriorLayout): LightDef[] {
  const near = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z) < COUNTER_REACH;
  const props = (t: string) => lay.props.filter((p) => p.t === t);
  const tubes = props("tubeLights").some((p) => (p.n ?? 0) > 2);
  const chandeliers = props("chandelier");
  const pendants = props("pendant");
  const reach = (l: LightDef) =>
    !hangs(l) ? 1 : l.fx && l.fx !== "pulse" ? SHOW_REACH : tubes ? TUBE_REACH : chandeliers.some((c) => near(c, l)) ? CHANDELIER_REACH : 1;
  const lamps = lay.lights.map((l) => ({ ...l, dist: l.dist * reach(l) }));
  const underPendant = (c: { x: number; z: number }) => Number(pendants.some((p) => near(p, c)));
  for (const c of props("counter").sort((a, b) => underPendant(b) - underPendant(a))) {
    if (lamps.length >= ROOM_LIGHTS) break;
    if (!lamps.some((l) => hangs(l) && near(l, c))) lamps.push({ x: c.x, y: 2.9, z: c.z, color: "#ffd59a", i: 5, dist: 10 });
  }
  return lamps;
}

/** Walls that face different ways get their own tone, so a corner reads without a line in it. */
export function animeRoomPaint(room: ArtMaterials["room"]): void {
  room.shade.opacity = 0.5;
  room.solid.onBeforeCompile = (shader) => {
    const from = "#include <color_vertex>";
    if (!shader.vertexShader.includes(from)) throw new Error("anime: the room material changed");
    shader.vertexShader = shader.vertexShader.replace(
      from,
      `${from}
vColor.rgb *= abs( normal.x ) > 0.8 ? ${SIDE_TONE} : normal.y < -0.8 ? ${CEILING_TONE} : 1.0;`,
    );
  };
}
