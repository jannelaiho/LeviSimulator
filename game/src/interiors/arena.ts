/**
 * The arena (the big après hall, "… Areena"): a concert hall with a raised stage for the live band
 * (src/interiors/band.ts), a standing floor in front of it, a long bar on the east wall and high
 * tables at the back. Plain data like the other layouts (layout.ts).
 */
import { exitDoor, FACE, L, type InteriorLayout, type LayoutInput, type Rand } from "./layout";

const PI = Math.PI;
/** stage top height (band spots stand on it) */
export const STAGE_H = 1.1;

export function arena(inp: LayoutInput, r: Rand, seed: number): InteriorLayout {
  const l = new L(r);
  const W = 26,
    D = 20,
    h = 7.5;
  l.room("Areena", -W / 2, -D / 2, W / 2, D / 2, h, "#1a1618", "#241c24", "#0b090b");
  const doorX = -W / 2 + 4;
  exitDoor(l, doorX, D, 2.0, "#202020");
  l.prop("neon", doorX, D / 2 - 0.07, { y: 3.0, s: "EXIT → SNOW", c: "#36ff7a", w: 1.8, h: 0.4, yaw: 0 });

  // --- stage (north wall), solid so nobody climbs up (except crowd-surfers, briefly)
  const sz0 = -D / 2,
    sz1 = -D / 2 + 5;
  l.prop("stage", 0, (sz0 + sz1) / 2, { w: 16, d: sz1 - sz0, h: STAGE_H });
  l.solid(0, (sz0 + sz1) / 2, 16, sz1 - sz0);
  l.prop("ledWall", 0, -D / 2 + 0.06, { y: STAGE_H + 0.4, w: 14, h: 4.6 });
  l.prop("neon", 0, -D / 2 + 0.05, { y: 6.6, s: "PERTTI PONTIKKA & THE LUMIHANKI EXPRESS", c: "#ffd23a", w: 11, h: 0.75, yaw: 0 });
  l.prop("beams", 0, -6.5, { y: h - 0.3, n: 8 });
  for (const s of [-1, 1]) {
    l.prop("speaker", s * 7.2, -D / 2 + 0.7, { y: STAGE_H, h: 2.2, yaw: PI });
    l.prop("speaker", s * 9.6, sz1 + 0.6, { h: 3.4, yaw: PI });
    l.solid(s * 9.6, sz1 + 0.6, 0.8, 0.7);
  }
  // the band (render: life.ts poses, band.ts instruments / schedule)
  const y = STAGE_H;
  l.prop("micStand", 0, sz1 - 0.45, { y });
  l.spot(0, sz1 - 0.95, PI, "mic", 0, "band singer", { y, outfit: "street" });
  l.spot(-3.4, sz1 - 1.6, PI - 0.25, "guitar", 0, "guitarist", { y, outfit: "dark" });
  l.prop("guitar", -3.4, sz1 - 1.6, { y, yaw: PI - 0.25, c: "#c8202a" });
  l.spot(3.4, sz1 - 1.6, PI + 0.25, "bass", 0, "bassist", { y, outfit: "dark" });
  l.prop("guitar", 3.4, sz1 - 1.6, { y, yaw: PI + 0.25, c: "#2a5ad8", s: "bass" });
  l.prop("drumKit", 0, -D / 2 + 2.1, { y, yaw: PI });
  l.spot(0, -D / 2 + 1.25, PI, "drums", 0, "drummer", { y: y + 0.05, outfit: "street" });
  l.prop("keyboard", -6.0, sz1 - 2.6, { y, yaw: PI + 0.35 });
  l.spot(-6.0, sz1 - 2.6, PI + 0.35, "keys", 0, "keyboardist", { y, outfit: "street" });
  l.point("band", 5.6, sz1 + 0.9, 1.3, "Request a song (€20 tip to the band)");

  // --- standing floor: the crowd (fills up for the gig)
  l.point("mosh", 0, sz1 + 1.8, 2.6, "Mosh at the front (crowd-surf when drunk enough)");
  for (let i = 0; i < 34; i++) {
    const row = Math.floor(i / 7);
    const x = -6.5 + (i % 7) * 2.1 + r.range(-0.5, 0.5);
    const z = sz1 + 1.2 + row * 1.4 + r.range(-0.4, 0.4);
    l.spot(x, z, r.range(-0.5, 0.5), "dance", i < 4 ? 0.05 : 0.2 + (i / 34) * 0.75, "dancer", { outfit: r.chance(0.6) ? "ski" : "street" });
  }

  // --- long bar on the east wall
  const bx = W / 2 - 2.0,
    bz0 = -3.5,
    bz1 = D / 2 - 2.5;
  l.prop("counter", bx, (bz0 + bz1) / 2, { w: bz1 - bz0, d: 0.7, h: 1.1, yaw: FACE.west, c: "#2a2026", c2: "#ffd23a" });
  l.solid(bx, (bz0 + bz1) / 2, 0.75, bz1 - bz0);
  l.solid((W / 2 + bx) / 2, bz0 - 0.2, W / 2 - bx, 0.4);
  l.solid((W / 2 + bx) / 2, bz1 + 0.2, W / 2 - bx, 0.4);
  l.prop("backbar", W / 2 - 0.25, (bz0 + bz1) / 2, { w: bz1 - bz0 - 0.6, h: 2.4, yaw: FACE.east, c2: "#4a2a10" });
  l.prop("neon", W / 2 - 0.07, (bz0 + bz1) / 2, { y: 3.3, s: "KIPPIS!", c: "#ff3b3b", w: 2.4, h: 0.6, yaw: FACE.east });
  l.point("bar", bx - 0.9, (bz0 + bz1) / 2, (bz1 - bz0) / 2, "Order at the bar");
  l.spot(W / 2 - 1.1, (bz0 + bz1) / 2, FACE.east, "staff", 0, "bartender", { outfit: "staff" });
  l.spot(W / 2 - 1.1, bz0 + 1.5, FACE.east, "staff", 0.4, "bartender", { outfit: "staff" });
  for (let i = 0; i < 6; i++)
    l.spot(bx - 0.8, bz0 + 0.8 + i * 1.6, FACE.west, i % 2 ? "drink" : "talk", 0.15 + i * 0.12, "clubber", { outfit: r.chance(0.5) ? "street" : "ski" });

  // --- high tables at the back
  for (let i = 0; i < 4; i++) {
    const x = -7 + i * 3.6,
      z = D / 2 - 3.2;
    l.prop("highTable", x, z, {});
    l.solid(x, z, 0.6, 0.6);
    l.spot(x + 0.5, z + 0.2, PI * 0.5 + 0.3, "drink", 0.25 + i * 0.15, "clubber", { outfit: "ski" });
    l.spot(x - 0.5, z - 0.1, -PI * 0.5, "talk", 0.35 + i * 0.15, "clubber", { outfit: "street" });
  }
  l.spot(W / 2 - 3, D / 2 - 1.2, PI * 0.8, "stand", 0, "bouncer", { outfit: "dark" });

  l.light(-4, 5.5, -5, "#ff2fae", 14, 22, "disco");
  l.light(4, 5.5, -5, "#2fd6ff", 14, 22, "disco");
  l.light(0, 5, 2, "#ffb060", 10, 24, "pulse");
  l.light(bx - 1, 3.2, (bz0 + bz1) / 2, "#ffd8a0", 6, 12);
  return l.build(
    "club",
    inp.id,
    inp.name,
    "A hall the size of a hangar. A stage, a light rig, two hundred people in ski boots and a smell of wet wool and beer.",
    seed,
    {
      hemi: { sky: "#8a6c9a", ground: "#2a1c24", i: 0.95 },
      background: "#050304",
      spawn: { x: doorX, z: D / 2 - 2.2, yaw: 0 },
      music: "arena",
    },
  );
}
