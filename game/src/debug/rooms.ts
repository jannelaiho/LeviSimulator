import * as THREE from "three";
import { gigOn } from "../../../places/levi/content/interiors/band";
import { airportLayout } from "../airport/layout";
import { ART_STYLES, FIRST_STYLE } from "../art/styles";
import { cabinLayout } from "../cabins/layout";
import { NETTED } from "../fishnet/finds";
import { hutLayout } from "../hut/layout";
import { type BuiltInterior, buildInterior } from "../interiors/build";
import { handsUp } from "../interiors/dance";
import { lampFrame } from "../interiors/lamps";
import { makeCollider, makeLayout } from "../interiors/layout";
import { InteriorLife } from "../interiors/life";
import type { InteriorLayout, LayoutInput } from "../interiors/layoutTypes";
import { driftSteam, inSaunaRoom, makeSteam, steamFog } from "../interiors/steam";
import { loadBody } from "../npc/body/mesh";
import { venueHasTag } from "../place/venues";
import { Graphics } from "../render";
import { configureRenderer } from "../render/configure";
import { quality, type Tier } from "../render/quality";
import type { WorldFeatures, WorldMeta } from "../types";
import { snowVisibility, weather } from "../render/weather";
import { parseDebugDate, seasonAt } from "../season/calendar";
import { wx } from "../weather/state";
import { Sky } from "../world/sky";
import { Heightfield } from "../world/terrain";
import { setFlameTime } from "../world/flame";
import { forestDensity } from "../world/trees";
import { tuikkuPlan } from "../world/tuikkuPlan";
import { setTuikkuViewSource } from "../world/tuikkuView";
import { holdStill } from "./holdStill";

type Vec = [number, number, number];

/** The style changes the light over some seconds. */
const SETTLE_S = 30;

/** One picture, read from an address such as /rooms.html?room=v12&from=2,1.9,4&to=-1,1.2,-3&style=kunta */
interface RoomShot {
  /** A venue id, "airport", "cabin", "hut", "hut-lit", or any other name together with `kind`. */
  room: string;
  kind?: LayoutInput["kind"];
  from?: Vec;
  to?: Vec;
  fov?: number;
  hour?: number;
  /** The day, as YYYY-MM-DD, and its weather, which the windows show. */
  date: string;
  cloud: number;
  snow: number;
  activity: number;
  gfx?: Tier;
  people: boolean;
  /** Sauna steam, 0 to 1. */
  steam: number;
  /** Seconds and music bars into the animations. */
  t?: number;
  bar?: number;
  /** Seconds since the band of the arena stopped between two songs. */
  rest?: number;
}

const style = new URLSearchParams(location.search).get("style") ?? FIRST_STYLE;
if (style !== "today" && !ART_STYLES.some((s) => s.id === style))
  throw new Error(`no art style "${style}": ${ART_STYLES.map((s) => s.id).join(", ")} or today`);
await loadBody();
const features: WorldFeatures = await (await fetch("/world/features.json")).json();
const canvas = document.getElementById("c") as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
renderer.info.autoReset = false;
configureRenderer(renderer);
const scene = new THREE.Scene();
const gfx = new Graphics(renderer, scene);
const camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.05, 200);
const sky = new Sky(new THREE.Scene());
const life = new InteriorLife();
scene.add(life.batch.group);
let built: BuiltInterior | null = null;
let steam: THREE.Points | null = null;
const fog = new THREE.Fog("#d8ccbc", 500, 1000);
scene.fog = fog;

async function loadFellView(): Promise<void> {
  const meta: WorldMeta = await (await fetch("/world/meta.json")).json();
  const [heights, forest] = await Promise.all([fetch(`/world/${meta.heightFile}`).then((r) => r.arrayBuffer()), createImage(`/world/${meta.forestMask}`)]);
  const hf = new Heightfield(meta, heights);
  const heightAt = (x: number, z: number) => hf.heightAt(x, z);
  const plan = tuikkuPlan(features, heightAt);
  if (plan) setTuikkuViewSource({ plan, heightAt, density: forestDensity(forest, hf.half).density, features, half: hf.half });
}

async function createImage(url: string): Promise<HTMLImageElement> {
  const img = new Image();
  img.src = url;
  await img.decode();
  return img;
}
await loadFellView();

function layoutOf({ room, kind }: RoomShot): InteriorLayout {
  if (room === "airport") return airportLayout();
  if (room === "hut" || room === "hut-lit") return hutLayout(9, room === "hut-lit");
  if (room === "cabin") return cabinLayout("c1", "Cabin", [], NETTED);
  const v = features.venues.find((q) => q.id === room);
  if (!v) {
    if (!kind) throw new Error(`no venue "${room}": use an id from features.json, airport, cabin, or give a kind`);
    return makeLayout({ id: room, kind, name: room, area: 0 });
  }
  const outline = features.buildings.find((q) => q.venueId === room)?.points ?? [];
  const area = Math.abs(THREE.ShapeUtils.area(outline.map(([x, y]) => new THREE.Vector2(x, y))));
  return makeLayout({ id: room, kind: v.kind, name: v.name, area, own: venueHasTag(room, "playerHotel") });
}

/** Where the step in from the door faces a bare wall: from the corner by the table to the stove. */
const HUT_VIEW: { from: Vec; to: Vec } = { from: [-1.9, 1.9, 1.5], to: [1.2, 0.6, -1] };

function draw(asked: RoomShot) {
  const shot = asked.room.startsWith("hut") && !asked.from && !asked.to ? { ...asked, ...HUT_VIEW } : asked;
  const t = shot.t ?? 1.2;
  holdStill(t);
  if (shot.gfx && shot.gfx !== quality.tier) quality.set(shot.gfx);
  const lay = layoutOf(shot);
  const hour = shot.hour ?? 21;
  const day = parseDebugDate(shot.date);
  if (day === null) throw new Error(`date=${shot.date} should be YYYY-MM-DD`);
  const season = seasonAt(day);
  const { snow, cloud, activity } = shot;
  Object.assign(weather, {
    snow,
    cloud,
    activity,
    visibility: snowVisibility(snow),
    daylight: Math.min(1, season.daylight * 1.6) * (1 - cloud * 0.55),
    sunNoon: season.sun.noon,
    sunHalf: season.sun.half,
    sunElev: season.sun.maxElev,
    dateKey: season.dateKey,
  });
  gfx.setHour(hour);
  sky.setTimeOfDay(hour);
  wx.now = hour * 60;
  wx.daylight = 1 - gfx.night;
  steam?.removeFromParent();
  steam?.geometry.dispose();
  steam = null;
  built?.root.removeFromParent();
  built?.dispose();
  built = buildInterior(lay);
  scene.add(built.root);
  scene.background = built.background;

  const { x, z, yaw } = lay.spawn;
  const ahead = (d: number, y: number): Vec => [x - Math.sin(yaw) * d, y, z - Math.cos(yaw) * d];
  camera.fov = shot.fov ?? 60;
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  camera.position.set(...(shot.from ?? ahead(0.3, 1.9)));
  camera.lookAt(...(shot.to ?? ahead(6, 1.1)));
  camera.updateMatrixWorld();

  const bar = shot.bar ?? 4.1;
  const beat = Math.max(0, 1 - ((bar * 4) % 1) * 5);
  steam = shot.steam > 0 ? makeSteam(lay) : null;
  if (steam) {
    (steam.material as THREE.PointsMaterial).opacity = 0.55 * shot.steam;
    driftSteam(steam, t);
    scene.add(steam);
  }
  // the game hazes only the sauna room itself
  const inSauna = inSaunaRoom(lay, camera.position.x, camera.position.z);
  steamFog(fog, steam && inSauna ? shot.steam : 0);
  life.setLayout(lay);
  life.setHour(hour);
  life.bandPlaying = lay.music === "arena" && gigOn(hour) && shot.rest === undefined;
  life.breakS = shot.rest ?? -1;
  life.see(camera, makeCollider(lay));
  life.update(t, beat, bar * 4, handsUp(bar));
  life.batch.group.visible = shot.people;
  for (const a of built.anims) a({ t, lampT: t, dt: 0.05, x: camera.position.x, z: camera.position.z, beat, bar, songBar: bar, gig: gigOn(hour) });
  lampFrame(built.lights, t, 1 / 60, beat, bar, 1);
  scene.updateMatrixWorld(true);
  renderer.info.reset();
  setFlameTime(t);
  gfx.update(SETTLE_S, camera.position);
  gfx.render(scene, camera, false);
  return {
    room: shot.room,
    name: lay.name,
    gfx: quality.tier,
    calls: renderer.info.render.calls,
    triangles: renderer.info.render.triangles,
    rooms: lay.rooms.map((r) => ({ name: r.name, x: [r.x0, r.x1], z: [r.z0, r.z1], h: r.h })),
    lights: lay.lights,
  };
}

function readShot(query: string): RoomShot {
  const q = new URLSearchParams(query);
  const numbers = (key: string, count: number): number[] | undefined => {
    const text = q.get(key);
    if (text === null) return undefined;
    const list = text.split(",").map(Number);
    if (list.length !== count || !list.every(Number.isFinite)) throw new Error(`${key}=${text} should be ${count} number(s)`);
    return list;
  };
  const tier = q.get("gfx");
  if (tier !== null && tier !== "low" && tier !== "medium" && tier !== "high") throw new Error(`gfx=${tier} should be low, medium or high`);
  return {
    room: q.get("room") ?? "",
    kind: (q.get("kind") as LayoutInput["kind"] | null) ?? undefined,
    from: numbers("from", 3) as Vec | undefined,
    to: numbers("to", 3) as Vec | undefined,
    fov: numbers("fov", 1)?.[0],
    hour: numbers("hour", 1)?.[0],
    date: q.get("date") ?? "2026-12-23",
    cloud: numbers("cloud", 1)?.[0] ?? 0,
    snow: numbers("snow", 1)?.[0] ?? 0,
    activity: numbers("activity", 1)?.[0] ?? 0,
    gfx: tier ?? undefined,
    people: q.get("people") !== "0",
    steam: Math.min(1, Math.max(0, numbers("steam", 1)?.[0] ?? 0)),
    t: numbers("t", 1)?.[0],
    bar: numbers("bar", 1)?.[0],
    rest: numbers("rest", 1)?.[0],
  };
}

Object.assign(window, {
  __rooms: {
    draw: (query: string) => draw(readShot(query)),
    png: () => canvas.toDataURL("image/png"),
    scene,
    camera,
    gfx,
  },
});
if (location.search.includes("room=")) {
  const shot = readShot(location.search);
  console.info("[rooms]", draw(shot));
  addEventListener("resize", () => draw(shot));
}
document.body.dataset.ready = "1";
