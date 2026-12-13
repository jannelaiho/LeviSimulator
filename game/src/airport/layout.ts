/**
 * Kittilä airport's arrivals hall as plain layout data: one high hall with belt 1 in the middle, the lost-luggage desk
 * on the right, benches on the left and the glass doors out to the buses and taxis at the front. The same id always
 * lays out the same hall, so two new players arriving together stand where they do on each other's screens.
 * Only the airport props (props.ts) need the room builder; this file is a few hundred bytes of numbers.
 */
import { FACE, hashStr, L, Rand, type InteriorLayout } from "../interiors/layout";
import { AIRPORT_ID, LINES } from "./model";

/** hall, metres: x runs east, z south; the doors out are on the south wall */
const W = 24,
  D = 16,
  H = 4.4;
const WALL = 0.08;

/** belt 1: the centre of its oval, its length (x) and width (z) */
export const BELT = { x: -1, z: -2.2, w: 7, d: 2.6 } as const;
/** where E reaches the lost-luggage desk */
export const DESK_AT = { x: 8.7, z: -3.4, r: 1.7 } as const;
/** where E reaches the doors out to the buses and taxis */
export const DOORS_AT = { x: 3, z: D / 2 - 1.1, r: 2.0 } as const;
/** how close to the belt's edge E reaches it */
export const BELT_REACH = 1.7;

/** Metres from a point to the edge of belt 1's oval (0 inside it). */
export function beltDistance(x: number, z: number): number {
  const half = (BELT.w - BELT.d) / 2;
  const dx = Math.max(0, Math.abs(x - BELT.x) - half);
  const dz = z - BELT.z;
  return Math.max(0, Math.hypot(dx, dz) - BELT.d / 2);
}

export function airportLayout(): InteriorLayout {
  const seed = hashStr(AIRPORT_ID + ":hall");
  const l = new L(new Rand(seed));
  const PI = Math.PI;
  l.room("Kittilä Airport · Arrivals", -W / 2, -D / 2, W / 2, D / 2, H, "#aeb3b8", "#ecebe6", "#d6b48a");

  // the doors out: glass, with the buses' and taxis' sign above them. Drawn on the wall, not cut into it, so
  // walking at them never leaves the room: only the rides at the doors do (the fare, the bag, the welcome)
  l.prop("slidingDoor", DOORS_AT.x, D / 2 - WALL, { yaw: 0, w: 2.6 });
  l.prop("doormat", DOORS_AT.x, D / 2 - 0.8, { w: 2.8, d: 1.0 });
  l.prop("sign", DOORS_AT.x, D / 2 - WALL, { yaw: 0, y: 3.2, w: 3.6, h: 0.5, s: "BUSSIT · TAKSIT · LEVI  →", c: "#ffffff", c2: "#1d4f8a" });
  l.prop("exitSign", DOORS_AT.x, D / 2 - 0.06, { y: 2.6, yaw: 0 });
  for (const x of [-8.5, -4, 8.5]) l.prop("window", x, D / 2 - 0.05, { yaw: 0, y: 0.5, w: 3.0, h: 2.6 });

  // where you came in from the gates, behind the spawn: closed for good, as airports are
  l.prop("slidingDoor", -9, -D / 2 + WALL, { yaw: PI, w: 2.2, s: "shut" });
  l.prop("sign", -9, -D / 2 + WALL, { yaw: PI, y: 3.0, w: 2.6, h: 0.45, s: "SAAPUVAT · ARRIVALS", c: "#ffd23a", c2: "#1a1f26" });
  l.prop("sign", BELT.x, -D / 2 + WALL, {
    yaw: PI,
    y: 3.3,
    w: 6.4,
    h: 0.7,
    s: "TERVETULOA LAPPIIN · WELCOME TO LAPLAND",
    c: "#ffffff",
    c2: "#1d4f8a",
  });

  // belt 1, fed from a chute in the north wall
  l.prop("carousel", BELT.x, BELT.z, { w: BELT.w, d: BELT.d });
  l.solid(BELT.x, BELT.z, BELT.w + 0.2, BELT.d + 0.2);
  l.prop("chute", BELT.x, (BELT.z - BELT.d / 2 + -D / 2) / 2, { w: 1.5, d: -D / 2 - (BELT.z - BELT.d / 2) });
  l.solid(BELT.x, (BELT.z - BELT.d / 2 + -D / 2) / 2, 1.7, -D / 2 - (BELT.z - BELT.d / 2));
  l.prop("sign", BELT.x + 1.4, -D / 2 + WALL, { yaw: PI, y: 2.2, w: 1.2, h: 0.5, s: "1", c: "#1a1f26", c2: "#ffd23a" });

  // the arrivals board on the west wall
  l.prop("arrivalsBoard", -W / 2 + WALL, -2.5, { yaw: FACE.west, y: 1.7, w: 2.8, h: 1.4 });

  // lost luggage on the east wall: a counter, a clerk, the unclaimed pile
  l.prop("counter", DESK_AT.x + 1.0, DESK_AT.z, { yaw: FACE.east, w: 2.4, d: 0.7, c: "#3a4a5a", c2: "#20262c" });
  l.solid(DESK_AT.x + 1.0, DESK_AT.z, 0.8, 2.5);
  l.prop("sign", W / 2 - WALL, DESK_AT.z, { yaw: FACE.east, y: 2.5, w: 3.0, h: 0.45, s: "LÖYTÖTAVARAT · LOST LUGGAGE", c: "#1a1f26", c2: "#ffd23a" });
  l.spot(W / 2 - 1.1, DESK_AT.z, FACE.east, "staff", 0, "lost luggage", { outfit: "staff" });
  l.prop("bagPile", W / 2 - 0.9, DESK_AT.z - 2.3, {});
  l.solid(W / 2 - 0.9, DESK_AT.z - 2.3, 1.6, 1.4);

  // a café corner by the doors
  l.prop("counter", W / 2 - 1.4, 3.6, { yaw: FACE.east, w: 2.2, d: 0.7, c: "#8a6a4a", c2: "#3b2414" });
  l.solid(W / 2 - 1.4, 3.6, 0.8, 2.3);
  l.prop("coffeeMachine", W / 2 - 0.5, 3.2, { yaw: FACE.east, y: 0.9 });
  l.prop("sign", W / 2 - WALL, 3.6, { yaw: FACE.east, y: 2.5, w: 2.0, h: 0.45, s: "KAHVILA · CAFÉ", c: "#ffffff", c2: "#5a3a22" });
  l.spot(W / 2 - 0.6, 4.0, FACE.east, "staff", 0, "barista", { outfit: "staff" });
  l.prop("bear", W / 2 - 1.2, D / 2 - 1.0, { yaw: PI * 0.8 });
  l.solid(W / 2 - 1.2, D / 2 - 1.0, 0.9, 0.9);

  // benches along the west wall, facing into the hall
  const bx = -W / 2 + 1.2;
  for (const z of [1.5, 5.0]) {
    l.prop("bench", bx, z, { yaw: FACE.west, w: 3.0, d: 0.5 });
    l.solid(bx, z, 0.5, 3.0);
  }
  l.seatNpc(bx, 0.7, FACE.west, 0.45, "bench", 0, "traveller", "sit", "street");
  l.seat(bx, 2.3, FACE.west, 0.45, "bench");
  l.seatNpc(bx, 5.8, FACE.west, 0.45, "bench", 0, "traveller", "sit", "ski");
  l.seat(bx, 4.2, FACE.west, 0.45, "bench");

  // trolleys and plants
  for (const [x, z] of [
    [-6.2, -7.2],
    [-5.0, -7.2],
    [7.2, 7.0],
  ] as const) {
    l.prop("luggageCart", x, z, {});
    l.solid(x, z, 1.1, 0.7);
  }
  for (const [x, z] of [
    [-W / 2 + 0.5, -D / 2 + 0.5],
    [-W / 2 + 0.5, D / 2 - 0.5],
    [-1.2, D / 2 - 0.5],
  ] as const) {
    l.prop("plant", x, z, {});
    l.solid(x, z, 0.5, 0.5);
  }

  // the people waiting at the belt, a taxi driver with a name board and a guide counting heads
  l.spot(BELT.x - 2.6, BELT.z + BELT.d / 2 + 0.7, 0, "stand", 0, "traveller", { outfit: "ski" });
  l.spot(BELT.x + 1.5, BELT.z + BELT.d / 2 + 0.8, 0.2, "stand", 0, "traveller", { outfit: "street", lowOff: true });
  l.spot(BELT.x + BELT.w / 2 + 0.7, BELT.z - 0.4, FACE.east, "stand", 0, "traveller", { outfit: "ski" });
  l.spot(BELT.x - BELT.w / 2 - 0.7, BELT.z - 0.2, FACE.west, "phone", 0, "traveller", { outfit: "street", lowOff: true });
  l.spot(DOORS_AT.x + 2.6, D / 2 - 1.6, 0, "stand", 0, "driver", { outfit: "local" });
  l.prop("nameBoard", DOORS_AT.x + 2.6, D / 2 - 1.6, { yaw: 0 });
  l.spot(-3.5, 4.2, -0.6, "talk", 0, "tour guide", { outfit: "ski", lowOff: true });

  l.prop("tubeLights", 0, 0, { y: H, w: W - 2, d: D - 2, n: 4 });
  l.light(-5, H - 0.6, -3, "#f2f6ff", 2.6, 16);
  l.light(5, H - 0.6, -3, "#f2f6ff", 2.6, 16);
  l.light(-5, H - 0.6, 4, "#fff2dc", 2.4, 16);
  l.light(6, H - 0.6, 4, "#fff2dc", 2.4, 16);

  return l.build("hotel", AIRPORT_ID, "Kittilä Airport", LINES.arrive, seed, {
    hemi: { sky: "#f2f6ff", ground: "#8a8480", i: 1.25 },
    background: "#04070d",
    // just out of the gate doors, looking past belt 1 towards the doors out
    spawn: { x: -8.6, z: -5.4, yaw: -1.85 },
    music: "",
  });
}
