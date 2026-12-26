import { Color, SRGBColorSpace } from "three";
import type { InteriorLayout, LightDef, Room } from "../../interiors/layoutTypes";
import type { ArtMaterials } from "../hooks";
import { repaint } from "./tag";

const KELO = "#a9a498";
const SCRUBBED_PINE = "#b39a76";
const CLUB_SLATE = "#5b5766";
const PANEL_PAINTS = ["#6f7b6c", "#66757c", "#94805a"];

const c = new Color();
const other = new Color();
const hsl = { h: 0, s: 0, l: 0 };

const toward = (hex: string, paint: string, k: number) => `#${c.set(hex).lerp(other.set(paint), k).getHexString()}`;

function brown(hex: string): boolean {
  c.set(hex).getHSL(hsl, SRGBColorSpace);
  return hsl.h * 360 >= 14 && hsl.h * 360 <= 40 && hsl.s >= 0.14 && hsl.l < 0.62;
}

const dark = (hex: string): boolean => c.set(hex).getHSL(hsl, SRGBColorSpace).l < 0.3;

/** Bare log is silver kelo, dark panelling gives way to a painted wall and floors are scrubbed, so brown furniture stands clear of them. */
function decorate(r: Room, { kind, seed }: InteriorLayout): Room {
  if (r.outdoor || r.name === "Sauna" || r.paint) return r;
  if (kind === "club" && r.built.wall !== "logs")
    return dark(r.floor) ? { ...r, wall: toward(r.wall, CLUB_SLATE, 0.3), floor: toward(r.floor, CLUB_SLATE, 0.45) } : r;
  const wall =
    brown(r.wall) && dark(r.wall)
      ? toward(r.wall, PANEL_PAINTS[seed % PANEL_PAINTS.length], 0.8)
      : r.built.wall === "logs" || brown(r.wall)
        ? toward(r.wall, KELO, 0.62)
        : r.wall;
  return { ...r, wall, floor: brown(r.floor) ? toward(r.floor, SCRUBBED_PINE, 0.6) : r.floor };
}

/** A pool of light has an edge here, and a lamp that blinks would throw it back and forth across the room. */
export const LAMP_BEAT = 0.45;
const steady = (l: LightDef): LightDef =>
  l.fx === "strobe" ? { ...l, fx: "pulse", i: l.i * 0.5 } : l.fx === "flicker" ? { ...l, fx: undefined, i: l.i * 0.85 } : l;

export const paintedPlan = (lay: InteriorLayout): InteriorLayout => ({
  ...lay,
  rooms: lay.rooms.map((r) => decorate(r, lay)),
  lights: lay.lights.map(steady),
});

/** Dark stains would be black holes in the picture. */
const LIFTED = `vec3 lifted( vec3 paint ) {
  float hi = max( paint.r, max( paint.g, paint.b ) );
  return paint * ( 1.0 + 1.6 * ( 1.0 - smoothstep( 0.02, 0.2, hi ) ) ) + 0.014;
}`;

/** Three paints for each colour: cool shade, the room's own light, and a warm pool under a lamp. */
const ROOM_PAINTS = `#include <lights_fragment_end>
{
  vec3 paint = material.diffuseColor;
  vec3 lamp = reflectedLight.directDiffuse / max( paint, vec3( 2e-3 ) );
  float reach = max( lamp.r, max( lamp.g, lamp.b ) );
  vec3 air = vec3( 0.2 );
#if NUM_HEMI_LIGHTS > 0
  air = mix( hemisphereLights[ 0 ].groundColor, hemisphereLights[ 0 ].skyColor, 0.6 ) * RECIPROCAL_PI;
#endif
  float airy = max( air.r, max( air.g, air.b ) );
  vec3 facing = abs( inverseTransformDirection( geometryNormal, viewMatrix ) );
  float turned = facing.x > 0.75 ? 0.84 : 1.0;
  float half_ = smoothstep( 0.07, 0.15, reach );
  float full = smoothstep( 0.27, 0.37, reach );
  vec3 hue = mix( lamp / max( reach, 1e-3 ), vec3( 1.0, 0.9, 0.74 ), 0.35 );
  vec3 shade = mix( air / max( airy, 1e-3 ), vec3( 0.74, 0.88, 1.0 ), 0.6 ) * ( 0.13 + 0.1 * min( airy, 1.0 ) );
  vec3 light = mix( mix( shade, hue * 0.42, half_ ), hue * 0.92, full );
  reflectedLight.directDiffuse = lifted( paint ) * light * turned;
  reflectedLight.indirectDiffuse = vec3( 0.0 );
}`;

export function paintedRoom(room: ArtMaterials["room"]): void {
  repaint(room.solid, (sh) => {
    const relief = "- 0.5, vSurf) * 2.0;";
    const daylit = "diffuseColor.rgb * uDaylight";
    if (!sh.fragmentShader.includes(relief) || !sh.fragmentShader.includes(daylit)) throw new Error("painted: the room material changed");
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>\n${LIFTED}`)
      .replace(relief, "- 0.5, vSurf) * 0.8;")
      .replace(daylit, "lifted( diffuseColor.rgb ) * uDaylight")
      .replace("#include <lights_fragment_end>", ROOM_PAINTS);
    sh.vertexShader = sh.vertexShader.replace("aGrain.zw);", "0.0, aGrain.w);");
  });
  room.additive.opacity = 0.12;
}
