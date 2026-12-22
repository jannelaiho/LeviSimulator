import { FACE, hashStr, L, LOG_ROOM, Rand } from "../interiors/layoutKit";
import type { InteriorLayout } from "../interiors/layoutTypes";
import { DOOR_X, HUT_NAME } from "./place";
import { HUT_ID } from "./proto";

const W = 4.4;
const D = 3.6;
const H = 2.25;
const PLATFORM_D = 1.15;

export const STOVE_AT = { x: 1.55, z: 1.1, r: 1.25 } as const;
export const BOX_AT = { x: 1.85, z: -0.2, r: 1.1 } as const;
export const BOOK_AT = { x: -1.8, z: 0.05, r: 1.15 } as const;

export function hutLayout(wood: number, lit: boolean): InteriorLayout {
  const seed = hashStr(HUT_ID);
  const l = new L(new Rand(seed));
  l.room(HUT_NAME, -W / 2, -D / 2, W / 2, D / 2, H, "#6e5a45", "#8d7256", "#6b543e", LOG_ROOM);
  l.door(DOOR_X, D / 2, "x", 0.85, "#6f2f24", true);
  l.point("exit", DOOR_X, D / 2 - 0.35, 0.7, "Go back outside");
  l.prop("doormat", DOOR_X, D / 2 - 0.45, { w: 0.8, d: 0.5 });

  l.prop("hutPlatform", 0, -D / 2 + PLATFORM_D / 2, { w: W, d: PLATFORM_D, h: 0.5 });
  l.solid(0, -D / 2 + PLATFORM_D / 2, W, PLATFORM_D);
  for (const x of [-1.3, -0.2, 0.9]) l.seat(x, -D / 2 + PLATFORM_D - 0.2, Math.PI, 0.5, "bench");

  l.prop("hutStove", STOVE_AT.x, STOVE_AT.z, { yaw: FACE.east, h: H, s: lit ? "lit" : "" });
  l.solid(STOVE_AT.x + 0.1, STOVE_AT.z, 0.75, 0.6);
  l.prop("hutLine", 1.2, 0.5, { y: H - 0.28, w: W / 2 - 0.4 });
  l.prop("hutWoodBox", BOX_AT.x, BOX_AT.z, { yaw: FACE.east, n: wood });
  l.solid(BOX_AT.x, BOX_AT.z, 0.55, 0.85);
  l.prop("hutTable", BOOK_AT.x, BOOK_AT.z, { yaw: FACE.west, s: lit ? "lit" : "" });
  l.solid(BOOK_AT.x, BOOK_AT.z, 0.6, 0.9);
  l.prop("window", 0.45, D / 2 - 0.05, { yaw: 0, y: 1.0, w: 0.6, h: 0.6, s: "view" });
  l.prop("hutBroom", -W / 2 + 0.12, D / 2 - 0.35, {});

  if (lit) {
    l.light(STOVE_AT.x - 0.55, 0.7, STOVE_AT.z - 0.05, "#ff8a34", 5.5, 7, "flicker");
    l.light(BOOK_AT.x + 0.1, 1.15, BOOK_AT.z - 0.25, "#ffc67a", 1.6, 4, "flicker");
  } else l.light(0.45, 1.4, D / 2 - 0.6, "#9db8d8", 2.2, 6);

  const greeting = lit ? "Somebody has been here. It is warm." : "It is exactly as cold inside as outside, but without the wind.";
  return l.build("hotel", HUT_ID, HUT_NAME, greeting, seed, {
    hemi: lit ? { sky: "#ffcf9a", ground: "#3a2416", i: 0.75 } : { sky: "#a9bdd6", ground: "#2a2c33", i: 0.8 },
    background: "#0a0a0c",
    spawn: { x: DOOR_X, z: D / 2 - 0.95, yaw: 0 },
    music: "",
  });
}
