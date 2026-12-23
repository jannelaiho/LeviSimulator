import { CLUB_ROOM, exitDoor, FACE, L, LOG_ROOM, STOOL_Y, TILED_ROOM } from "./layoutKit";
import type { Rand } from "./layout";
import type { InteriorLayout, LayoutInput, Spot } from "./layoutTypes";
import type { ClubConcept } from "../sim/clubs";

const PI = Math.PI;
const H_PI = PI / 2;

type Builder = (inp: LayoutInput, r: Rand, seed: number) => InteriorLayout;

function toilets(l: L, r: Rand, side: "east" | "west", wallX: number, z0: number, z1: number, doorZ: number, outfit: () => Spot["outfit"], nQueue = 6): void {
  const s = side === "east" ? 1 : -1;
  const x0 = side === "east" ? wallX : wallX - 3.2,
    x1 = side === "east" ? wallX + 3.2 : wallX;
  l.room("Toilets", x0, z0, x1, z1, 3.0, "#2a2a30", "#3a3f48", "#202024", TILED_ROOM);
  l.door(wallX, doorZ, "z", 1.0, "#303030");
  l.prop("sign", wallX - s * 0.06, doorZ - 1.0, { y: 2.0, yaw: side === "east" ? FACE.east : FACE.west, s: "WC", c: "#ffffff", c2: "#222", w: 0.5, h: 0.3 });
  const far = side === "east" ? x1 : x0;
  for (let i = 0; i < 2; i++) {
    const sz = z0 + 0.7 + i * 1.3;
    l.prop("stall", far - s * 0.8, sz, { yaw: side === "east" ? FACE.east : FACE.west, s: i === 0 ? "OCCUPIED" : "OUT OF ORDER" });
    l.solid(far - s * 0.8, sz, 1.6, 1.25);
  }
  const mx = wallX + s * 1.1;
  l.point("toilet", mx, z0 + 1.3, 1.1, "Knock on the toilet door");
  l.point("toilet", mx, doorZ, 0.9, "Join the toilet queue");
  for (let i = 0; i < nQueue; i++)
    l.spot(mx - s * 0.1 + (i % 2) * 0.15 * s, z0 + 2.1 + i * 0.6, 0, "queue", i < 2 ? 0 : 0.1 + i * 0.12, "toilet queue", { outfit: outfit() });
  l.prop("mirror", wallX + s * 0.03, z0 + 0.8, { y: 1.5, yaw: side === "east" ? FACE.west : FACE.east });
  l.prop("tubeLights", (x0 + x1) / 2, (z0 + z1) / 2, { y: 2.98, w: 2.4, d: z1 - z0, n: 2 });
}

function coatSouth(l: L, D: number, x0: number, x1: number, c: string, c2: string, sign: string, neon: string): void {
  const cx = (x0 + x1) / 2,
    cz = D / 2 - 1.45;
  l.prop("counter", cx, cz, { w: x1 - x0, d: 0.6, h: 1.05, yaw: PI, c, c2 });
  l.solid(cx, cz, x1 - x0, 0.65);
  l.solid(x0 - 0.15, (cz + D / 2) / 2, 0.3, D / 2 - cz);
  l.solid(x1 + 0.15, (cz + D / 2) / 2, 0.3, D / 2 - cz);
  l.prop("coatRack", cx, D / 2 - 0.35, { yaw: H_PI, n: Math.max(4, Math.floor((x1 - x0) / 0.45)) });
  l.prop("neon", cx, D / 2 - 0.07, { y: 2.55, s: sign, c: neon, w: Math.min(2.6, x1 - x0), h: 0.38, yaw: 0 });
  l.spot(cx + 0.4, D / 2 - 0.8, 0, "stand", 0, "coat check", { outfit: "dark" });
  l.point("coat", cx, cz - 0.8, 1.0, "Hand in your jacket at the coat check");
}

function coatWest(l: L, W: number, z0: number, z1: number, c: string, c2: string, sign: string, neon: string): void {
  const cx = -W / 2 + 1.45,
    cz = (z0 + z1) / 2;
  l.prop("counter", cx, cz, { w: z1 - z0, d: 0.6, h: 1.05, yaw: H_PI, c, c2 });
  l.solid(cx, cz, 0.65, z1 - z0);
  l.solid((-W / 2 + cx) / 2, z0 - 0.15, cx + W / 2, 0.3);
  l.prop("coatRack", -W / 2 + 0.35, cz, { yaw: 0, n: Math.max(4, Math.floor((z1 - z0) / 0.45)) });
  l.prop("neon", -W / 2 + 0.07, cz, { y: 2.6, s: sign, c: neon, w: 1.9, h: 0.38, yaw: FACE.west });
  l.spot(-W / 2 + 0.8, cz - 0.3, -H_PI, "stand", 0, "coat check", { outfit: "dark" });
  l.point("coat", cx + 0.8, cz, 1.0, "Hand in your jacket at the coat check");
}

function wpick<T>(r: Rand, opts: [T, number][]): T {
  let x = r.next() * opts.reduce((a, o) => a + o[1], 0);
  for (const [v, w] of opts) if ((x -= w) <= 0) return v;
  return opts[0][0];
}

const disco: Builder = (inp, r, seed) => {
  const l = new L(r);
  const W = 20,
    D = 15,
    h = 4.8;
  l.room("Club", -W / 2, -D / 2, W / 2, D / 2, h, "#24142e", "#4a2470", "#1a0e24", CLUB_ROOM);
  const doorX = -W / 2 + 3;
  exitDoor(l, doorX, D, 1.6, "#3a1030");
  l.prop("neon", doorX, D / 2 - 0.07, { y: 2.85, s: "EXIT → SNOW", c: "#36ff7a", w: 1.6, h: 0.35, yaw: 0 });
  const crowd = (): Spot["outfit"] =>
    wpick<Spot["outfit"]>(r, [
      ["haalari", 0.55],
      ["retro", 0.3],
      ["street", 0.15],
    ]);
  l.prop("neonBands", 0, 0, { w: W, d: D, y: 3.1, c: "#ff2fae", c2: "#2fe6ff" });
  l.prop("pigNeon", -W / 2 + 0.08, -3.6, { y: 2.9, yaw: FACE.west, c: "#ff5ab4" });
  l.prop("neon", -W / 2 + 0.07, -3.6, { y: 4.15, s: "HULLU PORSAS", c: "#ff5ab4", w: 3.8, h: 0.6, yaw: FACE.west });

  const fx0 = -4,
    fx1 = 4,
    fz0 = -4.6,
    fz1 = 1.4;
  const fcx = (fx0 + fx1) / 2,
    fcz = (fz0 + fz1) / 2;
  l.prop("discoFloor", fcx, fcz, { w: fx1 - fx0, d: fz1 - fz0 });
  l.point("dance", fcx, fcz, 3.0, "Hit the light-up dance floor");
  const nD = 24;
  for (let i = 0; i < nD; i++) {
    l.spot(
      r.range(fx0 + 0.5, fx1 - 0.5),
      r.range(fz0 + 0.5, fz1 - 0.5),
      r.range(-PI, PI),
      "dance",
      i < 4 ? 0.08 + i * 0.05 : 0.25 + (i / nD) * 0.72,
      "dancer",
      {
        outfit: crowd(),
        dance: wpick(r, [
          [4, 0.42],
          [1, 0.28],
          [0, 0.22],
          [2, 0.08],
        ]),
      },
    );
  }
  l.prop("mirrorBall", fcx, fcz, { y: h - 1.0, w: 0.6 });
  l.prop("ballSpecks", fcx, fcz, { y: h - 1.0, w: W, d: D, h, n: 170 });
  l.prop("spotBeams", fcx, fcz, { y: h - 0.15, n: 6, s: "retro", w: 7, d: 5 });

  l.prop("danceRing", 0, 3.0, { c: "#ffd23a" });
  l.prop("neon", 0, 3.0, { y: 3.9, s: "★ DANCE-OFF ★", c: "#ffd23a", w: 2.6, h: 0.5, yaw: 0 });
  l.point("danceoff", 0, 3.0, 1.0, "Challenge someone to a dance-off");

  const sx0 = -4.2,
    sx1 = 4.2,
    sz1 = -D / 2 + 2.4;
  l.platforms.push({ x0: sx0, z0: -D / 2, x1: sx1, z1: sz1, h: 0.55 });
  l.prop("stage", 0, (-D / 2 + sz1) / 2, { w: sx1 - sx0, d: sz1 + D / 2, h: 0.55 });
  l.prop("karaokeScreen", -1.2, -D / 2 + 0.13, { y: 1.15, w: 4.2, h: 2.0, yaw: PI });
  l.prop("lyricScreen", -1.2, -D / 2 + 0.1, { y: 1.15, w: 4.2, h: 2.0, yaw: PI });
  l.prop("micStand", -1.2, sz1 - 0.6, { y: 0.55 });
  l.spot(-1.2, sz1 - 1.0, PI, "sing", 0.35, "singer", { y: 0.55, outfit: "retro" });
  l.point("stage", -1.2, sz1 + 0.2, 1.3, "Grab the mic (karaoke-disco)");
  l.prop("retroDj", 2.7, -D / 2 + 1.1, { y: 0.55 });
  l.solid(2.7, -D / 2 + 1.1, 2.2, 1.0);
  l.spot(2.7, -D / 2 + 0.45, PI, "dj", 0, "DJ", { y: 0.55, outfit: "retro" });
  l.point("dj", 2.7, sz1 + 0.3, 1.0, "Request a song from the DJ");
  for (const s of [-1, 1]) {
    l.prop("speaker", s * 5.0, -D / 2 + 0.6, { h: 2.2, yaw: PI });
    l.solid(s * 5.0, -D / 2 + 0.6, 0.6, 0.5);
  }
  l.prop("stageLights", 0, -D / 2 + 2.2, { y: h - 0.1, w: 8 });

  const bx = W / 2 - 2.0,
    bz0 = -0.4,
    bz1 = 5.6;
  l.prop("counter", bx, (bz0 + bz1) / 2, { w: bz1 - bz0, d: 0.7, h: 1.1, yaw: -H_PI, c: "#3a1048", c2: "#ff2fae" });
  l.solid(bx, (bz0 + bz1) / 2, 0.75, bz1 - bz0);
  l.solid((W / 2 + bx) / 2, bz0 - 0.2, W / 2 - bx, 0.4);
  l.solid((W / 2 + bx) / 2, bz1 + 0.2, W / 2 - bx, 0.4);
  l.prop("backbar", W / 2 - 0.25, (bz0 + bz1) / 2, { w: bz1 - bz0 - 0.6, h: 2.4, yaw: FACE.east, c: "#4e1a48", c2: "#5a1a6a" });
  l.prop("neon", W / 2 - 0.07, (bz0 + bz1) / 2, { y: 3.3, s: "HAPPY HOUR ALL NIGHT*", c: "#2fe6ff", w: 4.2, h: 0.5, yaw: FACE.east });
  l.prop("neon", W / 2 - 0.07, (bz0 + bz1) / 2 + 1.2, { y: 2.95, s: "*for students", c: "#ff5ab4", w: 1.6, h: 0.25, yaw: FACE.east });
  l.prop("menuBoard", 6.4, D / 2 - 0.06, { y: 1.5, s: "club:disco", w: 2.6, h: 1.4, yaw: 0, c2: "lit", c: "#ff2fae" });
  const nSt = Math.floor((bz1 - bz0 - 0.6) / 0.85);
  for (let i = 0; i < nSt; i++) {
    const z = bz0 + 0.5 + i * 0.85;
    l.prop("stool", bx - 0.75, z, { c: "#ff5ab4" });
    l.seatNpc(bx - 0.75, z, FACE.west, STOOL_Y, "stool", 0.1 + r.next() * 0.75, "clubber", "sit", crowd());
  }
  l.point("bar", bx - 0.9, (bz0 + bz1) / 2, (bz1 - bz0) / 2, "Order at the bar (student prices)");
  l.spot(W / 2 - 1.1, (bz0 + bz1) / 2, H_PI, "staff", 0, "bartender", { outfit: "staff" });
  l.spot(W / 2 - 1.1, bz0 + 1.2, H_PI, "staff", 0.45, "bartender", { outfit: "staff" });

  for (const [i, bz] of [-5.6, -1.6].entries()) {
    const x = -W / 2 + 1.45;
    l.prop("retroBooth", x, bz, { yaw: FACE.west, c: i ? "#ff3a8a" : "#2fb3e8" });
    l.solid(x - 0.35, bz, 1.5, 2.6);
    for (let k = 0; k < 3; k++) {
      const a = PI * 0.7 + k * PI * 0.3;
      const sx = x + 0.15 + Math.cos(a) * 0.95,
        sz = bz + Math.sin(a) * 0.95;
      l.seatNpc(sx, sz, Math.atan2(Math.cos(a), Math.sin(a)), 0.45, "sofa", 0.15 + r.next() * 0.7, "clubber", "sit", crowd());
    }
  }

  l.prop("photoBooth", -W / 2 + 0.85, 2.4, { yaw: FACE.west });
  l.solid(-W / 2 + 0.8, 2.4, 1.5, 1.4);
  l.prop("neon", -W / 2 + 0.07, 2.4, { y: 2.65, s: "FROSTA-BOOTH", c: "#ffd23a", w: 1.9, h: 0.38, yaw: FACE.west });
  l.point("photo", -W / 2 + 2.0, 2.4, 0.9, "Pose in the photo booth");
  l.spot(-W / 2 + 2.3, 3.4, -2.2, "phone", 0.3, "clubber", { outfit: "retro" });

  coatSouth(l, D, -5.0, -1.9, "#3a1048", "#ffd23a", "NARIKKA €3", "#ffd23a");

  for (let i = 0; i < 3; i++) {
    const x = 2.6 + i * 1.9,
      z = D / 2 - 2.4 - (i % 2) * 0.5;
    l.prop("highTable", x, z, {});
    l.solid(x, z, 0.6, 0.6);
    l.spot(x + 0.5, z + 0.2, H_PI + 0.3, "drink", 0.2 + i * 0.2, "clubber", { outfit: crowd() });
    l.spot(x - 0.5, z - 0.1, -H_PI, "talk", 0.3 + i * 0.2, "clubber", { outfit: crowd() });
  }
  l.spot(doorX + 1.6, D / 2 - 1.2, PI * 0.9, "stand", 0, "bouncer", { outfit: "dark" });

  toilets(l, r, "east", W / 2, -D / 2 + 0.3, -1.4, -2.4, crowd, 5);

  l.light(-3.5, h - 0.4, fcz, "#ff2fae", 7, 13, "disco");
  l.light(3.5, h - 0.4, fcz, "#2fd6ff", 7, 13, "disco");
  l.light(0, h - 1.2, -5.2, "#fff0d8", 6, 12, "pulse");
  l.light(bx - 0.6, 2.7, (bz0 + bz1) / 2, "#ff9ad8", 3.5, 8);
  return l.build(
    "club",
    inp.id,
    inp.name,
    "Mirror ball, light-up floor, a pink neon pig and two hundred students in overalls. It's 1994 in here and it always will be.",
    seed,
    {
      hemi: { sky: "#9a6cc8", ground: "#2c1436", i: 1.05 },
      background: "#07030a",
      spawn: { x: doorX, z: D / 2 - 2.1, yaw: 0 },
      music: "eurodance",
    },
  );
};

const techno: Builder = (inp, r, seed) => {
  const l = new L(r);
  const W = 22,
    D = 17,
    h = 6.5;
  l.room("Club", -W / 2, -D / 2, W / 2, D / 2, h, "#38383a", "#46464a", "#0b0b0d", CLUB_ROOM);
  const doorX = W / 2 - 3.2;
  exitDoor(l, doorX, D, 1.6, "#111111");
  l.prop("neon", doorX, D / 2 - 0.07, { y: 2.75, s: "EXIT", c: "#ff2a2a", w: 0.9, h: 0.32, yaw: 0 });
  const blk = (): Spot["outfit"] => (r.chance(0.9) ? "black" : "dark");
  l.prop("concrete", 0, 0, { w: W, d: D, h });
  l.prop("truss", 0, -1.5, { y: h - 0.6, w: W - 3, d: D - 5 });

  for (const [x, z] of [
    [-6.5, -3.5],
    [-6.5, 3.0],
    [0, 4.6],
    [5.0, 3.0],
    [-2.5, -0.2],
    [2.8, -0.6],
  ] as const) {
    l.prop("birchPillar", x, z, { h, c: "#b35cff" });
    l.solid(x, z, 0.5, 0.5);
  }

  const dz = -D / 2 + 1.6;
  l.prop("scaffold", 0, dz, { w: 5.6, d: 3.0, h: 1.5 });
  l.solid(0, dz, 5.8, 3.2);
  l.prop("technoWall", 0, -D / 2 + 0.07, { y: 1.6, w: 13, h: 4.4 });
  l.spot(0, dz - 0.5, PI, "dj", 0, "DJ", { y: 1.5, outfit: "black" });
  l.point("dj", 0, dz + 2.1, 1.2, "Request a song from the DJ (brave)");
  for (const s of [-1, 1]) {
    l.prop("bassStack", s * 4.6, -D / 2 + 1.0, { h: 3.2 });
    l.solid(s * 4.6, -D / 2 + 1.0, 1.5, 1.3);
  }
  l.point("bassbin", -4.6, -D / 2 + 2.35, 1.0, "Hug the bass bin");
  l.prop("lasers", 0, -D / 2 + 0.5, { y: h - 1.0, yaw: PI, n: 14 });
  l.prop("strobes", 0, -1.5, { y: h - 0.7, w: 12, d: 8, n: 6 });
  l.prop("spotBeams", 0, -1.5, { y: h - 0.7, n: 8, s: "techno", w: 12, d: 8 });
  l.prop("haze", 0, -1.0, { w: 16, d: 10, n: 9 });

  l.point("dance", 0, 0, 3.6, "Dance (facing the DJ, obviously)");
  const nD = 30;
  for (let i = 0; i < nD; i++) {
    const row = Math.floor(i / 7);
    const x = -5.6 + (i % 7) * 1.6 + r.range(-0.4, 0.4) + (row % 2) * 0.7;
    const z = -3.8 + row * 1.5 + r.range(-0.35, 0.35);
    if (Math.abs(x + 2.5) < 0.6 && Math.abs(z + 0.2) < 0.6) continue;
    if (Math.abs(x - 2.8) < 0.6 && Math.abs(z + 0.6) < 0.6) continue;
    l.spot(x, z, r.range(-0.35, 0.35), "dance", i < 5 ? 0.06 + i * 0.04 : 0.22 + (i / nD) * 0.75, "dancer", {
      outfit: blk(),
      dance: wpick(r, [
        [3, 0.78],
        [0, 0.14],
        [2, 0.08],
      ]),
    });
  }

  const bx = -W / 2 + 2.2,
    bz0 = -1.6,
    bz1 = 6.2;
  l.prop("counter", bx, (bz0 + bz1) / 2, { w: bz1 - bz0, d: 0.75, h: 1.12, yaw: H_PI, c: "#56565a", c2: "#ff2a2a" });
  l.solid(bx, (bz0 + bz1) / 2, 0.8, bz1 - bz0);
  l.solid((-W / 2 + bx) / 2, bz0 - 0.2, bx + W / 2, 0.4);
  l.solid((-W / 2 + bx) / 2, bz1 + 0.2, bx + W / 2, 0.4);
  l.prop("backbar", -W / 2 + 0.25, (bz0 + bz1) / 2, { w: bz1 - bz0 - 0.6, h: 2.4, yaw: FACE.west, c: "#3c0e0e", c2: "#1a1a1c" });
  l.prop("menuBoard", -W / 2 + 0.06, (bz0 + bz1) / 2, { y: 2.75, s: "club:techno", w: 2.8, h: 1.3, yaw: FACE.west, c2: "lit", c: "#ff2a2a" });
  const nSt = Math.floor((bz1 - bz0 - 0.6) / 0.85);
  for (let i = 0; i < nSt; i++) {
    const z = bz0 + 0.5 + i * 0.85;
    l.prop("stool", bx + 0.8, z, { c: "#111" });
    l.seatNpc(bx + 0.8, z, FACE.east, STOOL_Y, "stool", 0.12 + r.next() * 0.8, "clubber", "sit", blk());
  }
  l.point("bar", bx + 0.95, (bz0 + bz1) / 2, (bz1 - bz0) / 2, "Order at the bar");
  l.spot(-W / 2 + 1.1, (bz0 + bz1) / 2, -H_PI, "staff", 0, "bartender", { outfit: "black" });
  l.spot(-W / 2 + 1.1, bz0 + 1.2, -H_PI, "staff", 0.5, "bartender", { outfit: "black" });

  const gx0 = W / 2 - 4.8,
    gz0 = -D / 2,
    gz1 = -1.4,
    gh = 1.2;
  l.platforms.push({ x0: gx0, z0: gz0, x1: W / 2, z1: gz1, h: gh });
  const stX0 = W / 2 - 1.9;
  for (let k = 0; k < 3; k++) l.platforms.push({ x0: stX0, z0: gz1 + k * 0.7, x1: W / 2, z1: gz1 + (k + 1) * 0.7, h: gh - (k + 1) * 0.3 });
  l.prop("vipGallery", (gx0 + W / 2) / 2, (gz0 + gz1) / 2, { w: W / 2 - gx0, d: gz1 - gz0, h: gh, n: stX0 });
  l.prop("mirrorCeiling", (gx0 + W / 2) / 2, (gz0 + gz1) / 2, { y: 4.4, w: W / 2 - gx0, d: gz1 - gz0 });
  l.solid(gx0 - 0.1, (gz0 + gz1) / 2, 0.25, gz1 - gz0 + 0.2);
  l.solid((gx0 + stX0) / 2, gz1 + 0.1, stX0 - gx0, 0.25);
  l.solid(stX0 - 0.12, gz1 + 1.05, 0.2, 2.1);
  l.solid((stX0 + W / 2) / 2, gz1 + 2.2, W / 2 - stX0, 0.25);
  l.prop("velvetRope", (stX0 + W / 2) / 2, gz1 + 2.25, { w: W / 2 - stX0 });
  l.spot(stX0 - 0.6, gz1 + 2.6, PI * 0.8, "stand", 0, "bouncer", { outfit: "black" });
  l.point("bottle", (stX0 + W / 2) / 2, gz1 + 2.9, 1.0, "Order VIP bottle service (€120)");
  l.point("lift", (stX0 + W / 2) / 2, gz1 - 0.5, 0.8, "Leave the VIP gallery (past the rope)", { x: (stX0 + W / 2) / 2 - 0.4, z: gz1 + 3.2, yaw: PI }, true);
  for (const [i, z] of [-D / 2 + 1.5, -D / 2 + 4.4].entries()) {
    const x = W / 2 - 1.3;
    l.prop("vipBooth", x, z, { y: gh, yaw: FACE.east, c: i ? "#1a1a1a" : "#2a0a14" });
    for (let k = 0; k < 3; k++) {
      const sz = z - 0.8 + k * 0.8;
      l.seats[l.seat(W / 2 - 0.75, sz, FACE.east, gh + 0.45, "sofa")].legroom = 0.73;
      l.spot(W / 2 - 0.75, sz, FACE.east, "sit", 0.12 + r.next() * 0.6, "VIP", { seat: l.seats.length - 1, outfit: "glam", y: gh });
    }
    l.solid(W / 2 - 0.65, z, 0.9, 2.6);
    l.solid(x - 0.75, z, 0.8, 0.8);
  }
  l.prop("neon", W / 2 - 0.07, -D / 2 + 3.0, { y: gh + 2.3, s: "VIP", c: "#ffd27a", w: 1.4, h: 0.55, yaw: FACE.east });
  l.spot(gx0 + 0.8, -D / 2 + 3.0, -H_PI + 0.4, "drink", 0.4, "VIP", { outfit: "glam", y: gh });

  coatSouth(l, D, 1.2, 5.6, "#1a1a1c", "#ff2a2a", "NARIKKA · NO PHOTOS", "#ffffff");
  l.spot(doorX - 1.0, D / 2 - 1.3, PI * 1.05, "stand", 0, "bouncer", { outfit: "black" });

  toilets(l, r, "west", -W / 2, -D / 2 + 0.6, -2.6, -3.6, blk, 6);
  l.prop("bench", -4.0, D / 2 - 0.55, { w: 5.0, yaw: PI, c: "#222" });
  for (let i = 0; i < 4; i++) l.seatNpc(-5.9 + i * 1.25, D / 2 - 0.6, FACE.north, 0.45, "bench", 0.3 + i * 0.15, "clubber", "sit", blk());
  l.solid(-4.0, D / 2 - 0.55, 5.0, 0.5);

  l.light(0, h - 0.8, -0.5, "#ffffff", 9, 20, "strobe");
  l.light(-3.5, h - 0.8, -2.5, "#ff1a1a", 9, 16, "sweep");
  l.light(3, 4.0, 3.5, "#8a3aff", 6, 18, "pulse");
  l.light(W / 2 - 2.4, 3.6, -D / 2 + 3, "#ffc070", 4, 8);
  return l.build(
    "club",
    inp.id,
    inp.name,
    "Concrete, birch trunks, smoke and one kick drum that started in 2019 and never stopped. Nobody talks. Everybody is wearing black.",
    seed,
    {
      hemi: { sky: "#50506a", ground: "#121216", i: 0.6 },
      background: "#020203",
      spawn: { x: doorX, z: D / 2 - 2.1, yaw: 0 },
      music: "techno",
    },
  );
};

const lodge: Builder = (inp, r, seed) => {
  const c = lodgeCtx(inp, r, seed);
  lodgeGondola(c);
  lodgeDanceFloor(c);
  lodgeLongTable(c);
  lodgeFireside(c);
  lodgeLiftChairs(c);
  lodgeBar(c);
  lodgeWallDecor(c);
  lodgeIceBar(c);
  lodgeToiletsAndLights(c);
  return lodgeFinish(c);
};

function lodgeCtx(inp: LayoutInput, r: Rand, seed: number) {
  const l = new L(r);
  const W = 16,
    D = 12.5,
    h = 3.8;
  l.room("Hissi", -W / 2, -D / 2, W / 2, D / 2, h, "#6a4a2e", "#7a5232", "#4a3220", LOG_ROOM);
  const doorX = -W / 2 + 3.2;
  exitDoor(l, doorX, D, 1.6, "#5a3a22");
  l.prop("neon", doorX, D / 2 - 0.07, { y: 2.65, s: "ULOS · OUT", c: "#36ff7a", w: 1.4, h: 0.32, yaw: 0 });
  const ski = (): Spot["outfit"] =>
    wpick<Spot["outfit"]>(r, [
      ["ski", 0.7],
      ["local", 0.15],
      ["street", 0.15],
    ]);

  const fz = -0.6;
  const bx = W / 2 - 2.0,
    bz0 = -0.2,
    bz1 = 5.2;
  const ix0 = W / 2,
    ix1 = W / 2 + 5.0,
    iz0 = -D / 2,
    iz1 = -0.9;
  return { l, r, inp, seed, W, D, h, doorX, ski, fz, bx, bz0, bz1, ix0, ix1, iz0, iz1 };
}

type LodgeCtx = ReturnType<typeof lodgeCtx>;

function lodgeGondola(c: LodgeCtx): void {
  const { l, W, D, h } = c;
  l.prop("gondola", 0, -D / 2 + 1.0, { yaw: PI, c: "#d8202a" });
  l.solid(0, -D / 2 + 1.0, 2.8, 1.9);
  l.spot(0, -D / 2 + 1.05, PI, "dj", 0, "DJ", { y: 0.35, outfit: "ski" });
  l.point("dj", 0, -D / 2 + 2.5, 1.1, "Request a song from the gondola DJ");
  l.prop("neon", 0, -D / 2 + 0.07, { y: 3.15, s: "HISSI ▲ APRÈS", c: "#ffd23a", w: 3.6, h: 0.5, yaw: 0 });
  l.prop("liftCable", 0, -2.2, { y: h - 0.25, w: W, n: 3 });
  l.prop("stringLights", 0, 0, { y: h - 0.15, w: W - 1, d: D - 2, n: 4 });
  l.prop("spotBeams", 0, -2.2, { y: h - 0.2, n: 4, s: "warm", w: 5, d: 3 });
}

function lodgeDanceFloor(c: LodgeCtx): void {
  const { l, r, ski } = c;
  const fx0 = -3,
    fx1 = 3.2,
    fz0 = -4.4,
    fz1 = 0.2;
  l.point("dance", (fx0 + fx1) / 2, (fz0 + fz1) / 2, 2.6, "Dance (humppa house, ski boots on)");
  for (let i = 0; i < 16; i++) {
    l.spot(r.range(fx0 + 0.4, fx1 - 0.4), r.range(fz0 + 0.4, fz1 - 0.4), r.range(-PI, PI), "dance", i < 3 ? 0.1 + i * 0.06 : 0.3 + (i / 16) * 0.65, "dancer", {
      outfit: ski(),
      dance: wpick(r, [
        [5, 0.5],
        [0, 0.3],
        [1, 0.2],
      ]),
    });
  }
}

function lodgeLongTable(c: LodgeCtx): void {
  const { l, r, ski } = c;
  const tx = 1.0,
    tz = 3.0,
    tw = 4.6;
  l.prop("longTable", tx, tz, { w: tw, d: 0.85 });
  l.solid(tx, tz, tw, 0.85);
  for (const s of [-1, 1]) {
    l.prop("bench", tx, tz + s * 0.72, { w: tw, yaw: s > 0 ? PI : 0 });
    l.solid(tx, tz + s * 0.72, tw, 0.35);
    for (let k = 0; k < 4; k++) {
      const x = tx - tw / 2 + 0.6 + k * 1.15;
      if ((k + (s > 0 ? 1 : 0)) % 2) l.seatNpc(x, tz + s * 0.7, s > 0 ? 0 : PI, 0.45, "bench", 0.12 + r.next() * 0.7, "skier", "sit", ski());
      else l.spot(x, tz + s * 0.72, s > 0 ? 0 : PI, "dance", 0.45 + r.next() * 0.4, "dancer", { y: 0.45, outfit: ski(), dance: r.chance(0.5) ? 0 : 1 });
    }
  }
}

function lodgeFireside(c: LodgeCtx): void {
  const { l, W, fz } = c;
  l.prop("fireplace", -W / 2 + 0.5, fz, { yaw: FACE.west });
  l.solid(-W / 2 + 0.55, fz, 1.0, 2.1);
  l.prop("rug", -W / 2 + 2.3, fz, { w: 1.8, d: 2.6, c: "#7a2a22" });
  for (const s of [-1, 1]) {
    const z = fz + s * 1.15;
    l.prop("armchair", -W / 2 + 2.5, z, { yaw: -H_PI - s * 0.5, c: "#6a2a1a" });
    l.prop("fur", -W / 2 + 2.5, z, { yaw: -H_PI - s * 0.5 });
    l.seatNpc(-W / 2 + 2.5, z, -H_PI - s * 0.5, 0.47, "armchair", 0.2 + (s > 0 ? 0.3 : 0), "regular", "sit", "local");
    l.solid(-W / 2 + 2.5, z, 0.8, 0.8);
  }
  l.point("fire", -W / 2 + 1.7, fz, 1.0, "Warm your hands at the fire");
}

function lodgeLiftChairs(c: LodgeCtx): void {
  const { l, r, D, ski } = c;
  for (const x of [-6.2, -3.7]) {
    l.prop("liftChair", x, -D / 2 + 0.75, { yaw: PI, c: "#2a5ad8" });
    l.solid(x, -D / 2 + 0.55, 1.6, 0.6);
    for (const dx of [-0.38, 0.38]) l.seatNpc(x + dx, -D / 2 + 0.95, PI, 0.48, "bench", 0.2 + r.next() * 0.6, "skier", "sit", ski());
  }
  l.prop("sign", -5.0, -D / 2 + 0.06, { y: 2.55, s: "MAX 2 HENKEÄ · 2 PERSONS", c: "#111", c2: "#ffd23a", w: 2.2, h: 0.3, yaw: 0 });
}

function lodgeBar(c: LodgeCtx): void {
  const { l, r, W, ski, bx, bz0, bz1 } = c;
  l.prop("counter", bx, (bz0 + bz1) / 2, { w: bz1 - bz0, d: 0.7, h: 1.1, yaw: -H_PI, c: "#5a3a22", c2: "#3b2414" });
  l.solid(bx, (bz0 + bz1) / 2, 0.75, bz1 - bz0);
  l.solid((W / 2 + bx) / 2, bz0 - 0.2, W / 2 - bx, 0.4);
  l.solid((W / 2 + bx) / 2, bz1 + 0.2, W / 2 - bx, 0.4);
  l.prop("backbar", W / 2 - 0.25, (bz0 + bz1) / 2, { w: bz1 - bz0 - 0.6, h: 2.4, yaw: FACE.east, c2: "#3b2414" });
  l.prop("taps", bx, bz0 + 1.6, { yaw: -H_PI, n: 5 });
  l.prop("menuBoard", W / 2 - 0.06, (bz0 + bz1) / 2, { y: 2.55, s: "club:lodge", w: 2.4, h: 0.95, yaw: FACE.east });
  const nSt = Math.floor((bz1 - bz0 - 1.2) / 0.85);
  for (let i = 0; i < nSt; i++) {
    const z = bz0 + 1.1 + i * 0.85;
    l.prop("stool", bx - 0.75, z, { c: "#6a3f22" });
    l.seatNpc(bx - 0.75, z, FACE.west, STOOL_Y, "stool", 0.1 + r.next() * 0.7, "skier", "sit", ski());
  }
  l.point("bar", bx - 0.9, (bz0 + bz1) / 2 + 0.6, (bz1 - bz0) / 2 - 0.4, "Order at the bar");
  l.spot(W / 2 - 1.1, (bz0 + bz1) / 2, H_PI, "staff", 0, "bartender", { outfit: "staff" });
  l.spot(W / 2 - 1.1, bz0 + 1.0, H_PI, "staff", 0.4, "bartender", { outfit: "staff" });
  l.prop("roundBell", bx - 0.1, bz0 + 0.35, { y: 2.2 });
  l.point("roundbell", bx - 0.85, bz0 + 0.4, 0.8, "Ring the bell and buy the whole bar a round (€40)");
}

function lodgeWallDecor(c: LodgeCtx): void {
  const { l, W, D, doorX } = c;
  l.prop("antlers", -W / 2 + 0.06, -3.6, { y: 2.6, yaw: FACE.west });
  l.prop("antlers", -2.6, -D / 2 + 0.06, { y: 2.7, yaw: FACE.south });
  l.prop("antlers", 2.6, -D / 2 + 0.06, { y: 2.7, yaw: FACE.south });
  l.prop("antlers", W / 2 - 0.06, 5.6, { y: 2.6, yaw: FACE.east });
  l.prop("wallSkis", -W / 2 + 0.06, 1.6, { y: 2.6, yaw: FACE.west, c: "#d0302a" });
  l.prop("pelt", 5.2, D / 2 - 0.05, { y: 2.3, yaw: 0 });

  coatWest(l, W, 2.2, 5.6, "#5a3a22", "#ffd23a", "NARIKKA · BOOTS OK", "#ffd23a");
  l.prop("bootRow", doorX + 2.0, D / 2 - 0.35, { w: 2.0, n: 5, yaw: 0 });
}

function lodgeIceBar(c: LodgeCtx): void {
  const { l, r, W, ix0, ix1, iz0, iz1 } = c;
  l.room("Ice bar", ix0, iz0, ix1, iz1, 3.0, "#cfd6d8", "#9ec8e0", "#dceaf2", TILED_ROOM);
  l.door(ix0, -3.2, "z", 1.3, "#9ec8e0");
  l.prop("neon", W / 2 - 0.07, -3.2, { y: 2.55, s: "JÄÄBAARI −5°C", c: "#6ad8ff", w: 1.8, h: 0.38, yaw: FACE.east });
  l.prop("iceWalls", (ix0 + ix1) / 2, (iz0 + iz1) / 2, { w: ix1 - ix0, d: iz1 - iz0, h: 3.0 });
  const icx = ix1 - 1.3;
  l.prop("iceCounter", icx, (iz0 + iz1) / 2 + 0.3, { w: 3.2, yaw: -H_PI });
  l.solid(icx, (iz0 + iz1) / 2 + 0.3, 0.8, 3.2);
  l.prop("iceLuge", icx, (iz0 + iz1) / 2 - 0.6, { y: 1.1, yaw: -H_PI });
  l.spot(ix1 - 0.55, (iz0 + iz1) / 2 + 0.3, H_PI, "staff", 0, "ice bartender", { outfit: "local" });
  l.point("luge", icx - 0.85, (iz0 + iz1) / 2 - 0.6, 0.8, "Take an ice luge shot (€9)");
  l.point("bar", icx - 0.85, (iz0 + iz1) / 2 + 0.9, 0.8, "Order at the ice bar");
  for (const x of [ix0 + 0.9, ix0 + 2.3]) {
    l.prop("iceBench", x, iz0 + 0.5, { w: 1.2 });
    l.solid(x, iz0 + 0.5, 1.2, 0.5);
    l.prop("fur", x - 0.25, iz0 + 0.55, { y: 0.45, yaw: PI, s: "bench" });
    l.prop("fur", x + 0.3, iz0 + 0.55, { y: 0.45, yaw: PI, s: "bench" });
    l.seatNpc(x - 0.25, iz0 + 0.7, PI, 0.47, "bench", 0.25 + r.next() * 0.5, "skier", "sit", "ski");
    l.seat(x + 0.3, iz0 + 0.7, PI, 0.47, "bench");
  }
  l.spot(ix0 + 1.6, iz1 - 1.1, -H_PI + 0.5, "drink", 0.3, "skier", { outfit: "ski" });
  l.spot(ix0 + 2.1, iz1 - 0.8, H_PI + 0.6, "talk", 0.4, "skier", { outfit: "ski" });
}

function lodgeToiletsAndLights(c: LodgeCtx): void {
  const { l, r, W, D, h, ski, fz, bx, ix0, ix1, iz0, iz1 } = c;
  toilets(l, r, "west", -W / 2, -D / 2 + 0.2, -2.0, -2.9, ski, 4);

  l.light(-W / 2 + 1.4, 1.1, fz, "#ff8a3a", 4.5, 9, "flicker");
  l.light(0.1, h - 0.4, -2.2, "#ff6a2a", 6, 11, "sweep");
  l.light(bx - 0.4, 2.6, 2.6, "#ffcf8a", 3.5, 9);
  l.light((ix0 + ix1) / 2, 2.4, (iz0 + iz1) / 2, "#5ac0ff", 4.5, 8);
}

function lodgeFinish(c: LodgeCtx): InteriorLayout {
  const { l, inp, seed, D, doorX } = c;
  return l.build(
    "club",
    inp.id,
    inp.name,
    "Log walls, a fire, antlers, a gondola with a DJ in it and a room full of ski boots stomping to humppa house. Ring the bell if you're feeling rich.",
    seed,
    {
      hemi: { sky: "#d0a078", ground: "#3a2214", i: 0.7 },
      background: "#0a0604",
      spawn: { x: doorX, z: D / 2 - 2.1, yaw: 0 },
      music: "humppa",
    },
  );
}

export const CLUB_BUILDERS: Record<ClubConcept, Builder> = { disco, techno, lodge };
