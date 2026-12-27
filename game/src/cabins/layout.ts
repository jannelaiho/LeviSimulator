import { exitDoor, FACE, hashStr, L, LOG_ROOM, Rand, type InteriorLayout } from "../interiors/layout";
import { ADMIRE } from "../interiors/knots";
import { standFurniture } from "../interiors/furniture";
import type { FindId } from "../fishnet/finds";
import { tinToken } from "../newyeartin/kept";
import type { DecorId } from "./catalogue";

const PI = Math.PI;
/** main room, metres */
const W = 8,
  D = 6,
  H = 2.6;
const SX0 = 0,
  SX1 = W / 2,
  SZ0 = -D / 2 - 3.7,
  SZ1 = -D / 2;
const SAUNA_H = 2.6;
const SAUNA_DOOR_X = 2.3;
const BENCH_W = 2.9;
const BENCH_STEP = 0.95;

export const CATALOGUE_AT = { x: 0.5, z: -1.1, r: 1.1 } as const;

export const SHELF_AT = { x: -0.95, z: 1.9, r: 0.95 } as const;

export function cabinLayout(id: string, name: string, decor: readonly DecorId[], finds: readonly FindId[] = [], guest = false, tinWire = 0): InteriorLayout {
  const seed = hashStr(id + ":home");
  const l = new L(new Rand(seed));
  const has = (d: DecorId) => decor.includes(d);
  l.room(name, -W / 2, -D / 2, W / 2, D / 2, H, "#7a5432", "#a87444", "#7a4e2a", LOG_ROOM);
  exitDoor(l, -2.5, D, 1.0, "#5a3a20");

  const bx = -3.0,
    bz = -D / 2 + 1.1;
  l.prop("bed", bx, bz, { w: 1.6, d: 2.1, c: "#efe9de", c2: "#3a5a7a" });
  l.solid(bx, bz, 1.65, 2.15);
  l.seat(bx, bz + 0.8, PI, 0.55, "bed");
  l.point("bed", bx, bz + 1.5, 1.2, "Sleep until 09:00");
  l.prop("nightstand", -1.9, -D / 2 + 0.3, {});
  l.solid(-1.9, -D / 2 + 0.3, 0.5, 0.45);

  l.prop("sofa", 0.5, -D / 2 + 0.5, { yaw: PI, w: 2.2, c: "#56695a" });
  l.solid(0.5, -D / 2 + 0.5, 2.2, 0.8);
  for (let i = 0; i < 3; i++) l.seats[l.seat(-0.25 + i * 0.75, -D / 2 + 0.75, PI, 0.45, "sofa")].legroom = 0.6;
  l.prop("coffeeTable", 0.5, -1.42, { w: 1.1, d: 0.46 });
  l.solid(0.5, -1.6, 1.1, 0.6);

  l.prop("fireplace", W / 2 - 0.45, 0.6, { yaw: FACE.east });
  l.solid(W / 2 - 0.45, 0.6, 0.9, 1.8);
  l.light(W / 2 - 1.0, 0.9, 0.6, "#ff8a2a", 5, 8, "flicker");

  l.prop("window", 0.6, D / 2 - 0.05, { yaw: 0, y: 1.0, w: 1.2, h: 1.1 });
  l.prop("window", 2.6, D / 2 - 0.05, { yaw: 0, y: 1.0, w: 1.2, h: 1.1 });
  l.point("window", 1.3, D / 2 - 0.8, 1.0, "Look out of the window");
  l.light(0, H - 0.4, 0, "#ffd29a", 3.5, 10);

  l.room("Sauna", SX0, SZ0, SX1, SZ1, SAUNA_H, "#6a4a30", "#c08850", "#a87040", LOG_ROOM);
  l.door(SAUNA_DOOR_X, SZ1, "x", 0.8, "#b07a40");
  l.openings[l.openings.length - 1].swing = 1;
  const benchX = SX0 + BENCH_W / 2;
  l.prop("lauteet", benchX, SZ0 + 1.0, { w: BENCH_W, d: 2.0 });
  l.solid(benchX, SZ0 + 0.85, BENCH_W, 1.7);
  for (const [i, off] of [0, -BENCH_STEP, BENCH_STEP].entries()) {
    const seat = l.seat(benchX + off, SZ0 + 0.8, PI, 0.95, "bench");
    Object.assign(l.seats[seat], { feet: 0.46, lauteet: i, pull: 0.7 });
  }
  for (const [i, off] of [-BENCH_STEP / 2, BENCH_STEP / 2].entries()) l.seats[l.seat(benchX + off, SZ0 + 1.7, PI, 0.45, "bench")].lauteet = i + 1;
  const kx = SX1 - 0.52,
    kz = SZ0 + 0.7;
  l.prop("kiuas", kx, kz, { yaw: PI });
  l.solid(kx, kz - 0.1, 0.9, 1.0);
  l.prop("bucket", kx + 0.3, kz + 0.75, {});
  l.point("kiuas", kx - 0.23, kz + 0.9, 1.6, "Heat the sauna and throw löyly");
  l.light(kx - 0.1, 1.5, kz + 0.7, "#ff7a2a", 4, 6, "flicker");

  if (has("rug")) l.prop("rug", 0.5, 0.3, { w: 2.6, d: 1.8, c: "#3a6a9a", c2: "#e8dcc4", y: 0.005 });
  if (has("plant")) {
    l.prop("plant", -W / 2 + 0.4, D / 2 - 0.4, {});
    l.solid(-W / 2 + 0.4, D / 2 - 0.4, 0.5, 0.5);
  }
  if (has("lamp")) l.prop("lamp", -1.9, -D / 2 + 0.3, { y: 0.55 });
  if (has("skis")) l.prop("wallSkis", -W / 2 + 0.06, 1.6, { yaw: FACE.west, c: "#b5733a" });
  if (has("pelt")) l.prop("pelt", -W / 2 + 0.06, 0.2, { yaw: FACE.west, y: 1.9 });
  if (has("antlers")) l.prop("antlers", 0.5, -D / 2 + 0.06, { y: 2.1, yaw: FACE.south });
  if (has("lights")) l.prop("stringLights", 0, 0, { y: H - 0.15, w: W - 0.6, d: D - 0.6, n: 2, c: "#ffd08a" });
  if (has("armchair")) {
    l.prop("armchair", 2.4, 1.3, { yaw: FACE.west, c: "#7a3a2a" });
    l.solid(2.4, 1.3, 0.8, 0.8);
    l.seat(2.4, 1.3, FACE.west, 0.45, "armchair");
  }
  if (has("bookshelf")) {
    l.prop("bookshelf", W / 2 - 0.2, -D / 2 + 1.0, { yaw: FACE.east });
    l.solid(W / 2 - 0.25, -D / 2 + 1.0, 0.45, 1.45);
  }
  if (has("bear")) {
    l.prop("bear", W / 2 - 0.55, D / 2 - 0.55, { yaw: -PI * 0.75 });
    l.solid(W / 2 - 0.55, D / 2 - 0.55, 0.85, 0.85);
  }

  if (finds.length || tinWire) {
    l.prop("findShelf", SHELF_AT.x, D / 2 - 0.13, { yaw: FACE.north, s: (tinWire ? [...finds, tinToken(tinWire)] : finds).join(" ") });
    l.solid(SHELF_AT.x, D / 2 - 0.13, 1.55, 0.26);
  }

  const knotsX = benchX + 0.12;
  l.prop("benchKnots", knotsX, SZ0 + 1.45, { y: 0.46 });
  l.point("knots", knotsX, SZ0 + 2.05, 0.65, ADMIRE);
  l.points[l.points.length - 1].along = { x0: SX0 + 0.6, x1: SX0 + 2.5, r: 0.8, once: true };

  const lay = l.build("hotel", id, name, `${guest ? "Your friend's" : "Your"} cabin. It smells of pine and old sauna.`, seed, {
    hemi: { sky: "#ffd6a8", ground: "#3a2416", i: 0.85 },
    background: "#0e0804",
    spawn: { x: -2.5, z: D / 2 - 1.2, yaw: 0 },
    music: "",
  });
  standFurniture(lay);
  return lay;
}
