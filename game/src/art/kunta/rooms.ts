import * as THREE from "three";
import type { InteriorLayout, Room } from "../../interiors/layoutTypes";
import type { RoomPaint } from "../../interiors/roomPaint";
import type { ArtFrame, ArtMaterials } from "../hooks";
import { OUTSIDE } from "../../world/outside";
import { power } from "../../world/power";
import { Backdrop } from "./hour";
import { glsl, INK_GLSL, INKS, vec } from "./inks";

type Ink = keyof typeof INKS;

/** Oil paint up to the rail and distemper above it, as in a school corridor. Timber has no rail and no `dado`. */
interface Paint {
  wall: string;
  dado?: Ink;
  floor: Ink;
  ceil?: Ink;
}

const RAIL_M = 0.92;
/** The room builder shades a wall's colour for the rail and for the grooves between logs; the shader knows them by these. */
const RAIL_SHADE = 0.82;
const GROOVE_SHADE = 0.62;
/** Two walls of one paint meet in a corner that has no pen line, so one of them is a little darker. */
const SIDE_TONE = 0.94;

const tint = (ink: Ink, paper: number): string => {
  const c = vec(INKS[ink]).lerp(vec(INKS.paper), paper);
  return `#${new THREE.Color().setRGB(c.x, c.y, c.z, THREE.SRGBColorSpace).getHexString()}`;
};

/** Wall colours differ a little from every ink, because the shader finds a wall by its colour. */
export const PAINTS = {
  timber: { wall: tint("putty", 0.34), floor: "slush" },
  sauna: { wall: tint("bark", 0.42), floor: "slush" },
  pub: { wall: tint("butter", 0.52), dado: "corridor", floor: "slush" },
  office: { wall: tint("butter", 0.74), dado: "corridor", floor: "slush" },
  tiled: { wall: tint("slush", 0.62), dado: "workBlue", floor: "slush" },
  shop: { wall: tint("putty", 0.72), dado: "ochre", floor: "slush" },
  club: { wall: tint("navy", 0.14), dado: "wine", floor: "concrete" },
  brewery: { wall: tint("corridor", 0.4), dado: "spruce", floor: "concrete" },
  local: { wall: tint("ochre", 0.3), dado: "bark", floor: "slush" },
  parlour: { wall: tint("wine", 0.3), dado: "bark", floor: "putty" },
  falu: { wall: tint("brick", 0.22), floor: "putty" },
  frost: { wall: tint("workBlue", 0.3), dado: "navy", floor: "putty" },
  home: { wall: tint("butter", 0.3), dado: "workBlue", floor: "putty" },
  spruce: { wall: tint("spruce", 0.32), floor: "putty" },
  rust: { wall: tint("rust", 0.3), dado: "brick", floor: "slush" },
  chalk: { wall: tint("slush", 0.4), dado: "line", floor: "concrete" },
  heaven: { wall: tint("navy", 0.32), dado: "navy", floor: "putty", ceil: "navy" },
  tar: { wall: tint("bark", 0.2), floor: "putty", ceil: "bark" },
  barn: { wall: tint("concrete", 0.36), floor: "putty" },
  piglet: { wall: tint("wine", 0.6), dado: "wine", floor: "putty" },
  harbour: { wall: tint("spruce", 0.5), dado: "navy", floor: "putty" },
} satisfies Record<string, Paint> & Record<RoomPaint, Paint>;

const TILED = new Set(["WC", "Toilets", "Kitchen"]);

export function paintOf(kind: InteriorLayout["kind"], room: Room): Paint {
  if (room.paint) return PAINTS[room.paint];
  if (room.built.wall === "logs") return room.name === "Sauna" ? PAINTS.sauna : PAINTS.timber;
  if (TILED.has(room.name)) return PAINTS.tiled;
  if (kind === "club") return PAINTS.club;
  if (kind === "bar") return PAINTS.pub;
  if (kind === "shop" || kind === "rental") return PAINTS.shop;
  return PAINTS.office;
}

function paintRoom(kind: InteriorLayout["kind"], room: Room): Room {
  if (room.outdoor || room.name === "Ice bar") return room;
  const paint: Paint = paintOf(kind, room);
  const { floor, wall } = room.built;
  return {
    ...room,
    // oil paint and distemper hide the boards; the joints between them would show as light cracks
    built: { floor, wall: wall === "panels" ? "plaster" : wall, ceil: "plaster" },
    wall: paint.wall,
    floor: INKS[paint.floor],
    ceil: paint.ceil ? INKS[paint.ceil] : kind === "club" && room.built.wall !== "logs" ? INKS.line : INKS.paper,
  };
}

/** What shows where a room has no wall. The strip screen takes the scene's linear colour as it is, so the ink goes in as linear. */
const asLinear = (ink: THREE.Vector3): string => `#${new THREE.Color(ink.x, ink.y, ink.z).getHexString()}`;
const BEHIND = asLinear(vec(INKS.corridor));

export function municipalLayout(lay: InteriorLayout): InteriorLayout {
  return { ...lay, background: BEHIND, rooms: lay.rooms.map((r) => paintRoom(lay.kind, r)) };
}

const linear = (hex: string): string => {
  const c = new THREE.Color(hex);
  return `vec3( ${[c.r, c.g, c.b].map((v) => v.toFixed(5)).join(", ")} )`;
};
const list = Object.values(PAINTS) as Paint[];
/** Every wall is one colour from corner to corner, so its paint is looked up once for each corner, not for each dot. */
const FIND_WALL = `
const vec3 K_WALL[ ${list.length} ] = vec3[ ${list.length} ]( ${list.map((p) => linear(p.wall)).join(", ")} );
const vec3 K_ABOVE[ ${list.length} ] = vec3[ ${list.length} ]( ${list.map((p) => glsl(p.wall)).join(", ")} );
const vec3 K_BELOW[ ${list.length} ] = vec3[ ${list.length} ]( ${list.map((p) => glsl(p.dado ? tint(p.dado, 0.3) : p.wall)).join(", ")} );
flat varying float vWall;
flat varying vec3 vAbove;
flat varying vec3 vBelow;
varying vec2 vRoom;
bool kSame( vec3 a, vec3 b ) { vec3 d = abs( a - b ); return max( d.r, max( d.g, d.b ) ) < 0.006; }
void findWall( vec3 paint ) {
  vWall = 0.0;
  for ( int i = 0; i < ${list.length}; i++ ) {
    vAbove = K_ABOVE[ i ];
    vBelow = K_BELOW[ i ];
    if ( kSame( paint, K_WALL[ i ] ) ) vWall = 1.0;
    else if ( kSame( paint, K_WALL[ i ] * ${RAIL_SHADE} ) ) vWall = 2.0;
    else if ( kSame( paint, K_WALL[ i ] * ${GROOVE_SHADE} ) ) vWall = 3.0;
    if ( vWall > 0.0 ) return;
  }
}
`;
const WALL_PAINT = `
flat varying float vWall;
flat varying vec3 vAbove;
flat varying vec3 vBelow;
varying vec2 vRoom;
`;
const ROOM_INK = `
#include <opaque_fragment>
if ( styleL.w > 0.5 && vWall > 0.5 ) {
  if ( vWall > 2.5 ) gl_FragColor.rgb = vAbove * 0.84;
  else if ( vWall > 1.5 ) gl_FragColor.rgb = vBelow;
  else gl_FragColor.rgb = ( vRoom.x < ${RAIL_M} ? vBelow : vAbove ) * ( vRoom.y > 0.5 ? ${SIDE_TONE} : 1.0 );
}
`;

// Dark stains and lacquers are nearly black in linear light; painted from a list they are brown, green or red.
const LIFT = `
#include <color_fragment>
{
  float hi = max( diffuseColor.r, max( diffuseColor.g, diffuseColor.b ) ), lo = min( diffuseColor.r, min( diffuseColor.g, diffuseColor.b ) );
  if ( hi > 0.012 && lo < hi * 0.62 ) diffuseColor.rgb *= max( 1.0, 0.11 / hi );
}
`;

const inked = (m: THREE.Material, color: string): void => {
  m.onBeforeCompile = (s) => {
    s.fragmentShader = `${INK_GLSL}\n${s.fragmentShader.replace("#include <opaque_fragment>", `#include <opaque_fragment>\ngl_FragColor.rgb = kuntaInk( ${color} );`)}`;
  };
  m.customProgramCacheKey = () => `kunta-ink ${color}`;
};
export function paintRoomMaterials(m: ArtMaterials["room"]): void {
  m.shade.visible = false;
  m.solid.onBeforeCompile = (s) => {
    s.vertexShader = `${FIND_WALL}\n${s.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\nvRoom = vec2( position.y, abs( normal.x ) );\nfindWall( color.rgb );")}`;
    s.fragmentShader = `${WALL_PAINT}\n${s.fragmentShader.replace("#include <color_fragment>", LIFT).replace("#include <opaque_fragment>", ROOM_INK)}`;
  };
  inked(m.glow, "diffuseColor.rgb");
  // a faint light is dark paint when it is added, but must not darken what it lies over
  inked(m.additive, "diffuseColor.rgb / max( 1e-3, max( diffuseColor.r, max( diffuseColor.g, diffuseColor.b ) ) )");
  Object.assign(m.additive, { blending: THREE.NormalBlending, opacity: 0.3 });
}

// alpha 0.9 is printed matter: screen.ts draws no pen line inside it
const PRINTED = `
#include <opaque_fragment>
gl_FragColor.a = 0.9;
`;
// a tube on a wall has no glow to show, so neon becomes a light box: a dark plate with coloured letters
const NEON = `
vec3 tube = diffuseColor.rgb - 0.7 * min( diffuseColor.r, min( diffuseColor.g, diffuseColor.b ) );
tube /= max( max( tube.r, max( tube.g, tube.b ) ), 1e-3 );
gl_FragColor = vec4( mix( ${glsl(INKS.line)}, pow( tube, vec3( 0.4545 ) ) * 0.75 + 0.25, smoothstep( 0.55, 0.85, diffuseColor.a ) ), 0.9 );
`;

export function printSign(m: ArtMaterials["roomSign"]): void {
  const neon = m.blending === THREE.AdditiveBlending;
  if (m.transparent && !neon) return;
  if (neon) Object.assign(m, { blending: THREE.NoBlending, depthWrite: true });
  m.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader.replace("#include <opaque_fragment>", neon ? NEON : PRINTED);
  };
  m.customProgramCacheKey = () => (neon ? "kunta-neon" : "kunta-sign");
}

/** Puffs are discs of one ink. They run together into one cloud, and the pen goes round it where the ink changes. */
const PUFF = `
if ( length( gl_PointCoord - 0.5 ) > 0.3 * min( 1.0, opacity * 2.5 ) ) discard;
gl_FragColor = vec4( ${glsl(INKS.paper)}, 1.0 );
`;
export function cutMist(m: ArtMaterials["roomMist"]): void {
  m.blending = THREE.NoBlending;
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace("#include <fog_vertex>", "gl_PointSize *= smoothstep( 0.4, 2.2, - mvPosition.z );\n#include <fog_vertex>"); // a puff at the player's nose would hide the room
    s.fragmentShader = s.fragmentShader.replace("#include <opaque_fragment>", PUFF);
  };
  m.customProgramCacheKey = () => "kunta-mist";
}

export function inkWater(m: ArtMaterials["iceHole"]): void {
  m.fragmentShader = m.fragmentShader.replace(
    "gl_FragColor = vec4(col, 1.0);",
    `gl_FragColor = vec4( mix( ${glsl(INKS.navy)}, ${glsl(INKS.workBlue)}, step( 1.0, h ) ), 0.9 );\n    return;`,
  );
}

/** The tiles keep their colours but hardly change in strength, because a floor of full inks flashing on the beat drowns the dancers. */
export function calmFloor(m: ArtMaterials["danceFloor"]): void {
  m.onBeforeCompile = (s) => {
    s.fragmentShader = `${INK_GLSL}\n${s.fragmentShader.replace(
      "#include <opaque_fragment>",
      `#include <opaque_fragment>
float hi = max( diffuseColor.r, max( diffuseColor.g, diffuseColor.b ) );
gl_FragColor = vec4( mix( kuntaInk( diffuseColor.rgb / max( hi, 1e-3 ) * 0.5 ), ${glsl(INKS.concrete)}, mix( 0.6, 0.35, smoothstep( 0.1, 0.9, hi ) ) ), 1.0 );`,
    )}`;
  };
}

const cloth = new Backdrop();
const PAPER = vec(INKS.paper);
const SPRUCE = vec(INKS.spruce);
/** An ink as the night prints it: the same shade as screen.ts gives the village. */
const lateInk = (ink: THREE.Vector3): THREE.Vector3 =>
  ink
    .clone()
    .multiply(new THREE.Vector3(0.4, 0.53, 0.66))
    .add(new THREE.Vector3(0.03, 0.05, 0.08));
const NIGHT_PAPER = lateInk(PAPER);
const NIGHT_SPRUCE = lateInk(SPRUCE);
const _ink = new THREE.Vector3();

/** The windows of a room have the same painted cloth behind them as the village outside. */
export function clothOutside({ dt, night, outdoor }: ArtFrame): void {
  cloth.update(dt, night, !outdoor);
  if (outdoor) return;
  const { zenith, horizon, snow, fell, spruce, air } = OUTSIDE;
  horizon.setFromVector3(cloth.sky);
  zenith.copy(horizon);
  fell.setFromVector3(cloth.hill);
  snow.setFromVector3(_ink.lerpVectors(PAPER, NIGHT_PAPER, cloth.night));
  spruce.setFromVector3(_ink.lerpVectors(SPRUCE, NIGHT_SPRUCE, cloth.night));
  air.set(cloth.night * (1 - cloth.lid), cloth.lights.uniforms.uLights.value.x, cloth.night * (1 - power.cut), cloth.veil);
}

const FLAT_VIEW = `
#include <opaque_fragment>
{
  vec3 ink = uHorizon;
  float shines = step( 0.3, seen.b );
  ink = mix( ink, ${glsl("#7fc29a")}, uAir.y * step( -0.02, wave ) * step( wave, 0.06 ) );
  ink = mix( ink, ${glsl(INKS.paper)}, uAir.x * shines );
  if ( seen.r > 0.25 ) ink = mix( mix( uFell, uSnow, step( 0.6, seen.r ) * ( 1.0 - uAir.w ) ), uSnow, step( 0.86, seen.r ) );
  if ( seen.g > 0.5 ) ink = uSpruce;
  else if ( seen.r > 0.25 ) ink = mix( ink, ${glsl(INKS.butter)}, uAir.z * shines );
  gl_FragColor = vec4( ink, 0.9 );
}
`;

export function flatView(m: ArtMaterials["windowView"]): void {
  const paint = m.onBeforeCompile;
  m.onBeforeCompile = (s, renderer) => {
    paint.call(m, s, renderer);
    if (!s.fragmentShader.includes("vec4 seen = ")) throw new Error("kunta: the view from the windows changed");
    s.fragmentShader = s.fragmentShader.replace("#include <opaque_fragment>", FLAT_VIEW);
  };
  m.customProgramCacheKey = () => "kunta-window-view";
}

// The painting has no layers, so land, fells and sky are told apart by its daytime colours; alpha is below 1 only on near land.
const VIEW = `
#include <opaque_fragment>
{
  vec3 day = sRGBTransferOETF( dT ).rgb, dark = sRGBTransferOETF( vec4( nT.rgb, 1.0 ) ).rgb;
  bool night = uN > 0.5, land = dT.a < 0.985, lamp = dark.r > dark.b + 0.12 && dark.r > 0.5;
  bool hill = !land && abs( day.r - day.g ) < 0.016 && day.b - day.r < 0.205;
  vec3 ink = night ? ${glsl("#27435c")} : ${glsl("#a7c7d6")};
  if ( hill ) ink = night ? ${glsl("#3d6079")} : ${glsl("#dfe6e6")};
  if ( land ) {
    ink = mix( ${glsl(INKS.spruce)}, ${glsl(INKS.paper)}, smoothstep( 0.56, 0.62, dot( day, vec3( 0.333 ) ) ) );
    if ( night && dark.b < 0.6 ) ink = ink * vec3( 0.4, 0.53, 0.66 ) + vec3( 0.03, 0.05, 0.08 );
  }
  if ( !land && uWhite > 0.25 ) ink = night ? ${glsl("#3d6079")} : ${glsl(INKS.slush)};
  else if ( night && !land && !hill ) {
    if ( nT.a < 0.8 && uAurora > 0.3 ) ink = ${glsl("#7fc29a")};
    else if ( dark.r > 0.5 ) ink = ${glsl(INKS.paper)};
  }
  if ( night && lamp ) ink = ${glsl(INKS.butter)};
  gl_FragColor = vec4( ink, 0.9 );
}
`;

export function inkPanorama(m: ArtMaterials["panorama"]): void {
  m.depthWrite = true;
  const paint = m.onBeforeCompile;
  m.onBeforeCompile = (s, renderer) => {
    paint.call(m, s, renderer);
    if (!s.fragmentShader.includes("vec4 nT = ")) throw new Error("kunta: the view from the fell restaurant changed");
    s.fragmentShader = s.fragmentShader.replace("#include <opaque_fragment>", VIEW);
  };
  m.customProgramCacheKey = () => "kunta-panorama";
}
