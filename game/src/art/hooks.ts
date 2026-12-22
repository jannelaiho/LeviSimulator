import type * as THREE from "three";
import type { Role } from "../drive/vehicleLook";
import type { BodyData } from "../npc/body/mesh";
import type { Look } from "../npc/rigTypes";
import type { ClimbShape } from "../sim/climbShapeTypes";
import type { SlimBloomPass } from "../render/bloom";
import type { MapLook } from "../maps/mapPaint";
import type { Part } from "../world/mesh";
import type { SkyPalette } from "../world/sky";
import type { Builder } from "../world/roofs";
import type { PisteData, Pt, VenueData } from "../types";
import type { MatClass } from "../interiors/geo";
import type { InteriorLayout } from "../interiors/layoutTypes";

export interface ArtMaterials {
  sky: THREE.ShaderMaterial;
  stars: THREE.ShaderMaterial;
  aurora: THREE.ShaderMaterial;
  eventAurora: THREE.ShaderMaterial;
  ground: THREE.MeshLambertMaterial;
  roads: THREE.MeshLambertMaterial;
  /** The square's stones, worn through the snow; its `uv` counts 4 m. */
  paving: THREE.MeshLambertMaterial;
  /** Cross-country tracks. */
  skiTrails: THREE.MeshLambertMaterial;
  /** Heaps standing on the ground: snowbanks, drifts against walls, jumps and shaped turns. */
  snowPiles: THREE.Material;
  /** Ski, tyre and foot marks, multiplied onto the snow. */
  tracks: THREE.ShaderMaterial;
  skiSpray: THREE.ShaderMaterial;
  /** Snow thrown up by falls and wheels; one material per puff, its `opacity` falls as it ages. */
  snowPuffs: THREE.SpriteMaterial;
  pisteMarkers: THREE.MeshLambertMaterial;
  lampHalos: THREE.PointsMaterial;
  /** The soft dark patch under each person's feet. */
  footShadows: THREE.ShaderMaterial;
  trees: THREE.MeshLambertMaterial;
  treeCards: THREE.MeshLambertMaterial;
  walls: THREE.MeshLambertMaterial;
  logs: THREE.MeshLambertMaterial;
  roofs: THREE.MeshLambertMaterial;
  /** Doors, window frames, ledges, balconies and everything else fixed to a building. */
  fittings: THREE.MeshLambertMaterial;
  /** Every board with writing on it: venue names, shop fronts, hanging signs, street and piste signs. */
  signs: THREE.MeshBasicMaterial | THREE.MeshLambertMaterial;
  flames: THREE.MeshBasicMaterial;
  /** Paint, metal and cloth of what moves: vehicles, helicopters, lift chairs, event sleighs and suitcases. Called for each material. */
  things: THREE.Material;
  /** The shaggy coats and masks of the goats on 13 January, after `things`. `lock` runs 0 to 1 down each tuft of wool and is -1 elsewhere; a coat's own colour is its instance colour, which a mask lacks. */
  fleece: THREE.MeshLambertMaterial;
  /** What stands still but is no building: event huts and poles, fuse cabinets, the sled hill's hut and posts, the helicopter pad. Called for each material. */
  standing: THREE.Material;
  /** Windows of vehicles, see-through or not. */
  glass: THREE.Material;
  /** The see-through hoods on lift chairs. */
  bubbles: THREE.MeshLambertMaterial;
  /** Additive flames, sparks and small lamps. */
  sparks: THREE.Material;
  /** Christmas bulbs, one point each: a shader on the small trees round the square, plain points on the big tree, eaves and yards. */
  fairyLights: THREE.ShaderMaterial | THREE.PointsMaterial;
  /** Headlight beams, halos round lamps and the glow round a fire. */
  lampPools: THREE.Material;
  /** Everything solid standing about outdoors, parked cars included: one mesh with vertex colours. */
  props: THREE.MeshLambertMaterial;
  beacons: THREE.ShaderMaterial;
  beaconIcons: THREE.SpriteMaterial;
  /** The light to walk to in a dream. */
  guidingLight: THREE.SpriteMaterial;
  people: THREE.MeshStandardMaterial;
  body: THREE.MeshStandardMaterial;
  snowfall: THREE.ShaderMaterial;
  snowfallNear: THREE.ShaderMaterial;
  smoke: THREE.ShaderMaterial;
  cannonSpray: THREE.ShaderMaterial;
  breath: THREE.ShaderMaterial;
  /** Snow streaming low over the open fell. */
  spindrift: THREE.ShaderMaterial;
  /** Snow blown along the ground. */
  looseSnow: THREE.PointsMaterial;
  /** The player's extra breath below -15 C, on top of `breath`. */
  coldBreath: THREE.PointsMaterial;
  eventFlames: THREE.ShaderMaterial;
  /** The heaps at the foam party. */
  foam: THREE.MeshLambertMaterial;
  eventPuffs: THREE.ShaderMaterial;
  eventVeil: THREE.MeshBasicMaterial;
  fireworks: THREE.ShaderMaterial;
  /** The sparks of the New Year show and of players' own rockets; `fireworks` is the village event. See `art/burst.ts`. */
  rocketSparks: THREE.ShaderMaterial;
  /** The line behind each of those sparks, not drawn on Low graphics. */
  rocketStreaks: THREE.LineBasicMaterial;
  /** Draws the new people's shadows: a style that moves their vertices does it here too. */
  bodyShadow: THREE.MeshDepthMaterial;
  /** Everything built into a room: `solid`, `glow`, `glass`, the contact `shade` on the floor and light beams (`additive`). */
  room: Record<MatClass, THREE.MeshLambertMaterial | THREE.MeshBasicMaterial>;
  /** Signs, menus, screens and neon inside a room, one material each. */
  roomSign: THREE.MeshLambertMaterial | THREE.MeshBasicMaterial;
  iceHole: THREE.ShaderMaterial;
  /** Sauna steam and the mist over the ice hole: soft round points whose `opacity` changes as they fade. */
  roomMist: THREE.PointsMaterial;
  /** The lit haze that drifts over a techno dance floor. */
  clubHaze: THREE.ShaderMaterial;
  /** The disco floor: one lit tile per instance, its colour set on the beat. */
  danceFloor: THREE.MeshBasicMaterial;
  /** The painted view from the windows of the fell-top restaurant. */
  panorama: THREE.MeshBasicMaterial;
  animals: THREE.MeshLambertMaterial;
  outline: THREE.ShaderMaterial;
  picture: THREE.ShaderMaterial;
  /** The glow in front of the venue signs; it goes through `lampHalos` first. */
  signHalo: THREE.PointsMaterial;
}

export interface ArtShaders {
  /** `float styleRamp(float x)`: how light falls off across a surface. */
  lightRamp: string;
  rimLight: string;
  hillShade: string;
  snow: string;
  snowNormal: string;
  snowGlow: string;
  /** `vec3 villageLight(vec2 xz, float glow)`: light from windows and lamps on the ground and walls at night. */
  villageLight: string;
  /** Low graphics only: the lines that turn `gl_FragColor` into finished colour. Pair it with `lowColor`. */
  lowTone: string;
}

export interface ArtValues {
  /** Each part of a vehicle, once, with today's colours painted in; `dirt` runs 0..1 down the bodywork. */
  vehiclePart: { geometry: THREE.BufferGeometry; role: Role; color: THREE.Color };
  /** Each part of a parked car, once per model, before all of them are packed into the shared props mesh. */
  parkedPart: Part & { role: Role };
  roofSnow: { color: THREE.Color; shade: THREE.Color; depth: number | null };
  shadow: { size: number; bias: number; normalBias: number; radius: number };
  buildings: {
    /** Null keeps today's paint. */
    wallColor: ((id: string, today: THREE.Color) => THREE.Color) | null;
    trimColor: ((wall: THREE.Color) => THREE.Color) | null;
    /** The longest flat piece fixed to a wall, so that ledges and glass can follow a bent wall. */
    ledgeM: number;
    /** Icicles, log ends, specks in the plaster and the modelled eaves on the square, which hang on an unbent roof. */
    trinkets: boolean;
    /** How far away window frames and sills are drawn, in metres. */
    trimRangeM: number;
  };
  /** `renderOrder` of the signs in a room: above 4 draws them after glass, beams and haze. */
  signOrder: number;
  /** The lit tree on the square, 12 m tall: how far it leans at a height of 0 to 1, where its star sits, and its widest radius per metre of height. */
  squareTree: { lean(height: number): number; starY: number; girth: number };
  /** Whether a postal carrier with a kick sled does a daily round in the village. */
  postRound: boolean;
  /** How many of today's snowflakes are drawn, 0 to 1. */
  flakeShare: number;
  /** Whether the sparks of the New Year show and of players' rockets flicker. */
  rocketFlicker: boolean;
  /** How much higher a low sun shades than it stands, so that cast shadows show on level snow. 0 is the real sun. */
  sunLift: number;
  /** `allowed` is the player's own setting; `line` is 0 on tiers where today's look has no outlines. */
  outline: { line: number; lineFar: number; ao: number; allowed: boolean };
  /** How far a snowstorm event pulls the fog to its own blue-white, 0 to 1. */
  stormFogTint: number;
  /** A room before it is built: its colours and lamps. Return a changed copy, never move walls or furniture. */
  roomPlan: InteriorLayout;
  /** A fixed 0 to 1 beat for every lamp in a room, so none of them jumps with the music. Null follows the music. */
  lampBeat: number | null;
  /** How far each layer of contact shade reaches out from a wall or a piece of furniture, in metres. */
  roomShade: number[];
  /** The new people's meshes, once, as they load. */
  body: BodyData;
  /** The colours and run lines of both maps. */
  map: MapLook;
  /** Sung karaoke words as dark letters on a bright strip, for a look that cannot tell them apart by colour. */
  karaokeStrip: boolean;
  /** The jointed people's parts, indexed by `PART` in `npc/rig.ts`. */
  peopleParts: THREE.BufferGeometry[];
  /** The floor people board a lift from. */
  liftFloor: string;
  /** Whoever clears the snow in front of a hotel or a shop, once each time somebody starts. */
  snowShoveller: Look;
}

/** Changes the shape of a finished building: walls, roof, doors, windows and signs all move together. */
export interface ArtBend {
  /** The middle of the building. */
  x: number;
  z: number;
  /** Cuts long triangles from this vertex on, so that there is something to move. `peak` is the height of the finished roof. */
  split(mesh: Builder, from: number, peak: number): void;
  /** Moves the point that starts at `pos[i]`. */
  move(pos: number[], i: number): void;
  /** Set by `split` where the finished roof is lower than the one people stand on: the height to draw their feet at. */
  feet?: number;
}

/** Things standing on the village square, each as [x, z]. */
export interface ArtSquare {
  tree: [number, number];
  sculpture: [number, number] | null;
  fires: [number, number][];
  benches: [number, number][];
  snowmen: [number, number][];
}

export interface ArtThing {
  /** A `KnockKind` (bench, bin, rack, lamp ...), or bus, taxi, bay, cannon or lift. */
  kind: string;
  x: number;
  z: number;
  /** The way it faces: a bench, a bin and a bus stop face the road, a lift its queue. */
  yaw: number;
}

export interface ArtVillage extends ArtSquare {
  things: ArtThing[];
  /** Whether a circle is clear of houses, doors, counters, roads, ploughed snow, pistes, ski tracks, trees and everything that stands there. */
  free(x: number, z: number, r: number): boolean;
  /** Claims a spot for something people bump into, `halfWidth` to its sides and `halfDepth` along the yaw. Returns the height of the ground. */
  stand(x: number, z: number, yaw: number, halfWidth: number, halfDepth: number, height: number): number;
}

export interface ArtModels {
  /** More things for the village, placed once everything of the game's own is up. */
  villageExtras(village: ArtVillage): THREE.Object3D;
  /** The board over a venue's door, 112 pixels high for a sign of 1.1 m. */
  venueBoard(venue: VenueData): HTMLCanvasElement;
  /** One unit tall with vertex colours. Type: 0 spruce, 1 snow-loaded spruce, 2 pine, 3 birch. `lod` 0 is near, 1 far, 2 in between. Null keeps today's. */
  tree(type: number, lod: number): THREE.BufferGeometry | null;
  treeCards(): THREE.Texture;
  /** Runs every frame at night with one car's headlight pool, or with the instanced mesh of all traffic's: allocate nothing. */
  layHeadlights(beam: THREE.Mesh, world: { heightAt(x: number, z: number): number }): void;
  /** What stands up through open snow around the player, about half a metre tall. Set `wind` in the material as x, z and seconds. */
  groundPlant(): { geometry: THREE.BufferGeometry; material: THREE.Material; wind: { value: THREE.Vector3 } };
  /** A spruce standing in the village, 5 m tall, with vertex colours. */
  villageSpruce(seed: number): THREE.BufferGeometry;
  /** What the player hauls when on foot with free hands and no skis: on the back and in the left hand. */
  playerCarries(): { back: THREE.Object3D; hand: THREE.Object3D };
  /**
   * Called once for each building in the village. The game stands people on today's roof, not on the bent one.
   * Where `climbed` is true there may be a ladder or stairs, so keep the drawn snow at their feet; elsewhere set `feet`.
   */
  bendBuilding(points: Pt[], ground: number, top: number, climbed: boolean): ArtBend;
}

/** One object, reused every frame: read it, do not keep it. */
export interface ArtSkyFrame {
  hours: number;
  twilight: number;
  /** Height of the real sun in degrees, below zero under the horizon, whatever the weather or the season. */
  sunDeg: number;
  sun: number;
  /** How clearly the sun shows while it is up, 0 to 1, whatever the strength of the day: cloud, blizzard and the land in front of it take from it. */
  sunClear: number;
  cloud: number;
  snow: number;
  /** How strongly northern lights show, 0 to 1. */
  aurora: number;
  /** Metres per second. */
  wind: number;
  blizzard: number;
  uniforms: Record<string, THREE.IUniform>;
  stars: Record<string, THREE.IUniform>;
  hemi: THREE.HemisphereLight;
  light: THREE.DirectionalLight;
  fog: THREE.Fog;
  /** The glow of the horizon seen through the fog (rgb) and the density of the valley haze. */
  haze: Float32Array;
  group: THREE.Group;
}

/** One object, reused every frame: read it, do not keep it. */
export interface ArtFrame {
  /** Real seconds since the last picture. */
  dt: number;
  time: number;
  focus: THREE.Vector3;
  night: number;
  outdoor: boolean;
  scene: THREE.Scene;
  camera: THREE.Camera;
  lightSteps: Float32Array;
  rim: Float32Array;
  /** Null on Low graphics, like `picture`. */
  bloom: SlimBloomPass | null;
  picture: Record<string, THREE.IUniform> | null;
}

export interface ArtPerson {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly h: number;
  readonly r: number;
  readonly role: string | null;
}

/** What stands in the village, given once when the world is ready. */
export interface ArtWorld {
  renderer: THREE.WebGLRenderer;
  heightAt(x: number, z: number): number;
  /** Lamp light (red) and floodlight (green) on the ground, over the whole square map. */
  groundGlow: { map: THREE.IUniform<THREE.Texture | null>; strength: THREE.IUniform<number>; half: number };
  /** Houses, posts and things near a point; the results are reused by the next call. */
  shapesNear(x: number, z: number, r: number, out: ClimbShape[]): number;
  eachTree(x: number, z: number, r: number, fn: (x: number, z: number, trunk: number, height: number) => void): void;
  people(): readonly ArtPerson[];
  /** Feet of the player while they are on foot or on skis. */
  player(): { readonly x: number; readonly y: number; readonly z: number } | null;
  pistes: readonly PisteData[];
  /** Points at the sun or the moon. */
  toLight: THREE.Vector3;
}

/** Draws the whole picture instead of the game's own passes, on every graphics tier. */
export interface ArtScreen {
  /** `samples` is the edge smoothing of the graphics tier: 0 on Low. */
  setSize(width: number, height: number, samples: number): void;
  render(renderer: THREE.WebGLRenderer, frame: ArtFrame): void;
  /** Another tier took over: free the graphics memory. `render` may be called again later. */
  rest?(): void;
}

export interface ArtStyle {
  /** Changes to three's own shader chunks go here, not at import, so a style that fails to load leaves nothing behind. */
  setup?(): void;
  /** Menus and HUD: the style's own sheet, `import css from "./ui.css?inline"`. How to write it: README.md. */
  css?: string;
  shaders?: { [K in keyof ArtShaders]?: (today: ArtShaders[K]) => ArtShaders[K] };
  materials?: { [K in keyof ArtMaterials]?: (material: ArtMaterials[K]) => void };
  values?: { [K in keyof ArtValues]?: (today: ArtValues[K]) => ArtValues[K] };
  models?: Partial<ArtModels>;
  /** Change the colours and strengths in place, once, before the sky is built. */
  paintSky?(palette: SkyPalette): void;
  screen?(): ArtScreen;
  /** Like `screen`, but only on Low graphics, where the game has no passes of its own. */
  lowScreen?(): ArtScreen;
  /** `shaders.lowTone` for a colour that reaches the screen without a shader. */
  lowColor?(from: THREE.Color, exposure: number, out: THREE.Color): THREE.Color;
  onWorld?(world: ArtWorld): void;
  onSky?(sky: ArtSkyFrame): void;
  onFrame?(frame: ArtFrame): void;
}

let style: ArtStyle | null = null;
let asked = "";

const ask = (slot: string): ArtStyle | null => {
  asked ||= slot;
  return style;
};

export function useArtStyle(next: ArtStyle): void {
  if (asked) throw new Error(`the game asked for "${asked}" before the art style was ready: a style must not import game modules that use art/hooks`);
  next.setup?.();
  style = next;
}

export const artShader = <K extends keyof ArtShaders>(slot: K, today: ArtShaders[K]): ArtShaders[K] => ask(slot)?.shaders?.[slot]?.(today) ?? today;

export const artValue = <K extends keyof ArtValues>(slot: K, today: ArtValues[K]): ArtValues[K] => ask(slot)?.values?.[slot]?.(today) ?? today;

export function artMaterial<K extends keyof ArtMaterials, M extends ArtMaterials[K]>(slot: K, material: M): M {
  ask(slot)?.materials?.[slot]?.(material);
  return material;
}

export const artModel = <K extends keyof ArtModels>(slot: K): ArtModels[K] | undefined => ask(slot)?.models?.[slot];

export function artPaintSky(palette: SkyPalette): void {
  ask("paintSky")?.paintSky?.(palette);
}

export const artScreen = (): ArtScreen | null => ask("screen")?.screen?.() ?? null;

export const artLowScreen = (): ArtScreen | null => ask("lowScreen")?.lowScreen?.() ?? null;

export const artLowColor = (): ArtStyle["lowColor"] => ask("lowColor")?.lowColor;

/** The style draws the final picture itself, so the canvas needs no edge smoothing of its own. */
export const artOwnsScreen = (low: boolean): boolean => !!(ask("screen")?.screen ?? (low && style?.lowScreen));

export const artOnWorld = (): ArtStyle["onWorld"] => ask("onWorld")?.onWorld?.bind(style);

export const artOnSky = (): ArtStyle["onSky"] => ask("onSky")?.onSky?.bind(style);

export const artOnFrame = (): ArtStyle["onFrame"] => ask("onFrame")?.onFrame?.bind(style);
