/**
 * (tuikku) Inside Tuikkuu, laid out like the real fell restaurant: you come up into the panorama hall (upper
 * floor) under the octagon's timber rafters converging on a round centre post. The far wall is glass from sill to
 * ceiling with the actual view out (world/tuikkuView.ts: the fells to the west and north-west, Pallas on the
 * horizon, the village lights below at night); a window bar with stools runs along it. The self-service food line
 * (doughnuts, soup, burgers, coffee) is on the left, the après-ski bar with the DJ corner on the right, a fieldstone
 * fireplace in the corner where the chimney is outside. Stairs by the door go down to the quieter fell buffet on the
 * stone ground floor. Menus: generic names for what the place is known for (munkki, soup lunch, burgers, hot
 * chocolate, glögi), see tuikkuMenu().
 *
 * Local frame as every interior (layout.ts): the door is in the south wall, walking in faces north (-z); the
 * window wall therefore looks the way you walk into the real building from its road-side door (WNW, the Pallas
 * side), and the panorama cylinder is turned by the same yaw so every window shows its real direction.
 */
import * as THREE from "three";
import { L, type Rand, FACE, exitDoor, STOOL_Y, type InteriorLayout, type LayoutInput, type Prop } from "./layout";
import { plane, shade, type Ctx } from "./build";
import { ITEMS, type MenuEntry } from "../sim/items";
import type { ItemId } from "../sim/types";
import { wx } from "../weather/state";
import { weather } from "../render/weather";
import { PANO, panoramaMaterial } from "../world/tuikkuView";
import { TUIKKU_NAME } from "../world/tuikkuPlan";

const PI = Math.PI,
  H_PI = PI / 2;

export const isTuikku = (name: string): boolean => name === TUIKKU_NAME;

// ------------------------------------------------------------------ menu
/** A menu row in the place's own words; the wheel shows the price the till charges (counterChoices). */
const it = (id: ItemId, label: string): MenuEntry => ({ kind: "item", id, label, price: ITEMS[id].price });
const COUNTER_LINES = [
  "Tray, cutlery, a doughnut still warm from the fryer. The queue moves at exactly ski-boot speed.",
  '"Soup\'s on, burgers in five, munkki fresh out." Behind you, the whole of western Lapland in the window.',
  'The cashier nods at the window: "Pallas is out today. You picked a good day."',
];
const BAR_LINES = [
  'The bartender over the after-ski bass: "Glögi, hot chocolate or the coffee with the green stuff in it?"',
  '"After-ski starts when the sun goes behind the fell. In December that\'s 13:00. Ish."',
  "Someone in ski boots is standing on a bench conducting the DJ. The bartender doesn't even look up.",
];
/**
 * The two menus: the self-service food line and the après-ski bar (generic names; game items and prices). The
 * venue is a restaurant, so its till has no happy hour and the rows carry list prices.
 */
export function tuikkuMenu(kind: "bar" | "counter", pick: (n: number) => number): { sub: string; items: MenuEntry[]; line: string } {
  if (kind === "counter") {
    return {
      sub: "self-service line",
      items: [
        it("munkki", "Fresh munkki (sugar doughnut), still warm"),
        it("coffee", "Coffee & a cinnamon bun"),
        it("kaakao", "Hot chocolate with whipped cream"),
        { ...it("lohikeitto", "Soup lunch: today salmon soup & rye bread"), short: "Salmon soup" },
        it("burger", "Fell-top burger & fries"),
        it("poropizza", "Pizza (reindeer & chanterelle)"),
        it("makkaraperunat", "Loaded fries with sausage"),
        it("mustikkapiirakka", "Blueberry pie & vanilla sauce"),
        it("glogi", "Glögi (alcohol-free)"),
        it("water", ITEMS.water.name),
      ],
      line: COUNTER_LINES[pick(COUNTER_LINES.length)],
    };
  }
  return {
    sub: "at the bar",
    items: [
      it("beer", "Draught beer"),
      it("lonkero", "Long drink (lonkero)"),
      it("cider", "Cider"),
      it("teraglogi", "Hot spiked glögi"),
      it("minttu", "After-ski coffee kicker (Mynttu shot)"),
      it("kossu", "Shot of Finnish vodka"),
      it("jager", "Jägerhirvi shot"),
      it("kuohari", "Sparkling wine"),
      it("kaakao", "Hot chocolate"),
      it("water", ITEMS.water.name),
      { kind: "action", id: "kippis", label: "Round for the whole terrace! (€40)", short: "Round for the terrace", price: 40 },
    ],
    line: BAR_LINES[pick(BAR_LINES.length)],
  };
}

// ------------------------------------------------------------------ layout
const WALL = "#4e3626",
  FLOOR = "#8a6440",
  CEIL = "#3e2a1c";
export function tuikkuLayout(inp: LayoutInput, r: Rand, seed: number): InteriorLayout {
  const l = new L(r);
  const W = 18,
    D = 14,
    h = 3.6;
  l.room("Panorama hall", -W / 2, -D / 2, W / 2, D / 2, h, FLOOR, WALL, CEIL);
  const doorX = 5.2;
  exitDoor(l, doorX, D, 1.5, "#2a1e16");

  // ---- the window wall (north) and the north halves of the side walls: glass, mullions, a window bar
  const g0 = 0.72,
    g1 = 3.3;
  const nX0 = -3.9,
    nX1 = W / 2 - 0.15;
  l.hatch((nX0 + nX1) / 2, -D / 2, "x", nX1 - nX0, g0, g1);
  l.hatch(-W / 2, -3.6, "z", 6.0, g0, g1);
  l.hatch(W / 2, -4.0, "z", 5.2, g0, g1);
  l.prop("tkPanorama", 0, 0);
  l.prop("tkGlassWall", (nX0 + nX1) / 2, -D / 2, { yaw: 0, w: nX1 - nX0, y: g0, h: g1 - g0 });
  l.prop("tkGlassWall", -W / 2, -3.6, { yaw: H_PI, w: 6.0, y: g0, h: g1 - g0 });
  l.prop("tkGlassWall", W / 2, -4.0, { yaw: -H_PI, w: 5.2, y: g0, h: g1 - g0 });
  // window bar along the north glass: a high counter with stools, everyone facing the view
  const wbx0 = nX0 + 0.3,
    wbx1 = nX1 - 0.4,
    wbz = -D / 2 + 0.42;
  l.prop("tkWindowBar", (wbx0 + wbx1) / 2, wbz, { w: wbx1 - wbx0, yaw: 0 });
  l.solid((wbx0 + wbx1) / 2, wbz - 0.05, wbx1 - wbx0, 0.55);
  for (let x = wbx0 + 0.45; x < wbx1 - 0.2; x += 0.78) {
    l.prop("stool", x, wbz + 0.62, { c: "#3a2416" });
    l.seatNpc(x, wbz + 0.62, FACE.north, STOOL_Y, "stool", 0.08 + r.next() * 0.75, "skier", "sit", r.chance(0.7) ? "ski" : undefined);
  }
  l.point("window", (wbx0 + wbx1) / 2, wbz + 1.3, (wbx1 - wbx0) / 2, "Look at the view");
  // the east glass: a short window bar too
  const ez0 = -6.4,
    ez1 = -1.6,
    ebx = W / 2 - 0.42;
  l.prop("tkWindowBar", ebx, (ez0 + ez1) / 2, { w: ez1 - ez0, yaw: H_PI });
  l.solid(ebx + 0.05, (ez0 + ez1) / 2, 0.55, ez1 - ez0);
  for (let z = ez0 + 0.5; z < ez1 - 0.2; z += 0.8) {
    l.prop("stool", ebx - 0.62, z, { c: "#3a2416" });
    l.seatNpc(ebx - 0.62, z, FACE.east, STOOL_Y, "stool", 0.15 + r.next() * 0.7, "skier", "sit", "ski");
  }
  // the west glass: two tables right at the window
  for (const z of [-5.4, -2.4]) l.table(-W / 2 + 1.5, z, 2, { round: false, top: "#6b4428", chair: "#4a2e1a", pBase: 0.1 });

  // ---- fieldstone fireplace in the north-west corner (the chimney stands outside on the west wall)
  const fx = -6.4,
    fz = -D / 2 + 0.45;
  l.prop("tkStoneWall", fx, -D / 2 + 0.06, { w: 3.6, h, yaw: PI });
  l.prop("fireplace", fx, fz, { yaw: PI });
  l.solid(fx, fz, 1.8, 0.9);
  l.light(fx, 0.9, fz + 0.8, "#ff8a2a", 5, 9, "flicker");
  l.prop("rug", fx, fz + 2.0, { w: 2.6, d: 1.8, c: "#5a2a22", c2: "#c49a5a", y: 0.005 });
  for (const [ax, yaw] of [
    [fx - 1.1, PI * 0.82],
    [fx + 1.1, -PI * 0.82],
  ] as const) {
    l.prop("armchair", ax, fz + 2.3, { yaw, c: "#6b2f2a" });
    l.prop("fur", ax, fz + 2.3, { yaw, y: 0.45 });
    l.solid(ax, fz + 2.3, 0.75, 0.75);
    l.seatNpc(ax, fz + 2.3, yaw, 0.45, "armchair", 0.25 + r.next() * 0.5, "local");
  }
  l.prop("wallSkis", -W / 2 + 0.08, 1.6, { y: 2.3, yaw: FACE.west, c: "#8a5a2a" });
  l.prop("pelt", -W / 2 + 0.05, -0.2, { y: 2.2, yaw: FACE.west, w: 1.4 });

  // ---- the octagon: rafters converging on a round centre post with a standing shelf
  l.prop("tkBeams", 0, 0, { y: h, w: W, d: D });
  l.prop("tkColumn", 0, -0.6, { h });
  l.solid(0, -0.6, 1.5, 1.5);
  for (let k = 0; k < 5; k++) {
    const a = (k / 5) * PI * 2 + 0.3;
    l.spot(Math.sin(a) * 1.15, -0.6 + Math.cos(a) * 1.15, a + PI, k % 2 ? "drink" : "talk", 0.2 + k * 0.15, "skier", { outfit: "ski" });
  }
  // tables in the middle of the room
  for (const [x, z] of [
    [-2.6, -3.7],
    [2.6, -3.7],
    [5.6, -3.5],
    [-4.2, 0.2],
    [3.4, 0.6],
  ] as const) {
    l.table(x, z, 4, { round: true, top: "#7a5230", chair: "#4a2e1a", pBase: 0.12 });
    l.prop("pendant", x, z, { y: h, c: "#ffcf80" });
  }

  // ---- self-service food line along the west wall (south half): soup, burgers, a tray of munkki, coffee
  const cx = -W / 2 + 1.7,
    cz0 = 0.9,
    cz1 = 6.0;
  l.prop("counter", cx, (cz0 + cz1) / 2, { w: cz1 - cz0, d: 0.75, h: 1.0, yaw: H_PI, c: "#5a3a22", c2: "#2c1a0e" });
  l.solid(cx, (cz0 + cz1) / 2, 0.8, cz1 - cz0);
  l.solid((-W / 2 + cx) / 2, cz0 - 0.2, cx + W / 2, 0.4);
  l.prop("tkTrayRail", cx + 0.55, (cz0 + cz1) / 2, { w: cz1 - cz0 - 0.2 });
  l.prop("hotCase", cx, cz0 + 0.8, { y: 1.0 });
  l.prop("tkSoup", cx, cz0 + 1.9, { y: 1.0 });
  l.prop("tkMunkki", cx, cz0 + 3.0, { y: 1.0 });
  l.prop("pastryCase", cx, cz0 + 4.2, { y: 1.0 });
  l.prop("coffeeMachine", -W / 2 + 0.4, cz0 + 2.5, { y: 0.9, yaw: FACE.west });
  l.prop("backShelf", -W / 2 + 0.25, (cz0 + cz1) / 2, { w: cz1 - cz0 - 0.4, h: 0.9, yaw: FACE.west });
  l.prop("tkMenuBoard", -W / 2 + 0.07, (cz0 + cz1) / 2, { y: 2.05, yaw: FACE.west, w: 2.8, h: 1.25 });
  l.point("counter", cx + 1.0, (cz0 + cz1) / 2, (cz1 - cz0) / 2, "Self-service: munkki, soup, burgers, coffee");
  l.light(cx + 0.6, 2.6, (cz0 + cz1) / 2, "#ffc890", 3.5, 8);
  l.spot(-W / 2 + 0.85, cz0 + 1.6, -H_PI, "staff", 0, "cook", { outfit: "staff" });
  l.spot(-W / 2 + 0.85, cz0 + 3.9, -H_PI, "staff", 0.3, "cashier", { outfit: "staff" });
  for (let k = 0; k < 4; k++) l.spot(cx + 1.05, cz1 - 0.6 - k * 1.0, PI, "queue", 0.15 + k * 0.2, "hungry skier", { outfit: "ski", lowOff: k >= 2 });

  // ---- après-ski bar along the east wall (south half), the DJ corner by it
  const bx = W / 2 - 2.0,
    bz0 = 0.4,
    bz1 = 5.4;
  l.prop("counter", bx, (bz0 + bz1) / 2, { w: bz1 - bz0, d: 0.75, h: 1.12, yaw: -H_PI, c: "#5a3a22", c2: "#2c1a0e" });
  l.solid(bx, (bz0 + bz1) / 2, 0.8, bz1 - bz0);
  l.solid((W / 2 + bx) / 2, bz0 - 0.2, W / 2 - bx, 0.4);
  l.prop("backbar", W / 2 - 0.25, (bz0 + bz1) / 2, { w: bz1 - bz0 - 0.6, yaw: FACE.east, c2: "#3b2414" });
  l.prop("taps", bx, (bz0 + bz1) / 2 + 0.6, { y: 1.12, yaw: -H_PI, n: 4 });
  l.prop("neon", W / 2 - 0.06, (bz0 + bz1) / 2, { y: 2.95, s: "TUIKKUU", c: "#5aa8ff", w: 2.4, h: 0.55, yaw: FACE.east });
  for (let z = bz0 + 0.5; z < bz1 - 0.2; z += 0.85) {
    l.prop("stool", bx - 0.8, z, { c: "#2b2b2b" });
    l.seatNpc(bx - 0.8, z, FACE.east, STOOL_Y, "stool", 0.1 + r.next() * 0.8, "après-skier", "sit", "ski");
  }
  l.point("bar", bx - 0.95, (bz0 + bz1) / 2, (bz1 - bz0) / 2, "After-ski bar");
  l.spot(W / 2 - 1.1, (bz0 + bz1) / 2, H_PI, "staff", 0, "bartender", { outfit: "staff" });
  l.spot(W / 2 - 1.1, bz0 + 1.0, H_PI, "staff", 0.45, "bartender", { outfit: "staff" });
  l.light(bx, 2.6, (bz0 + bz1) / 2, "#ffb870", 3.5, 8);
  // DJ booth in the south-east corner between the bar and the door, a small floor in front
  const dj = -0.6;
  l.prop("djBooth", dj, D / 2 - 1.1, { w: 3.0, d: 1.6 });
  l.solid(dj, D / 2 - 1.0, 3.0, 1.6);
  l.spot(dj, D / 2 - 1.2, PI, "dj", 0.25, "after-ski DJ", { outfit: "street" });
  l.point("dj", dj, D / 2 - 2.4, 1.0, "Request a song");
  l.point("dance", dj, D / 2 - 3.6, 1.6, "Dance in ski boots");
  // the dance floor fills only when the place is packed (after-ski); at lunch the tables have the room. Low graphics
  // keeps the first four dancers and the head of each queue: the room is drawn as one batch of characters
  for (let k = 0; k < 8; k++)
    l.spot(dj - 1.6 + (k % 4) * 1.05, D / 2 - 3.2 - Math.floor(k / 4) * 1.1, PI + r.range(-0.4, 0.4), "dance", 0.8 + k * 0.025, "après-skier", {
      outfit: "ski",
      dance: k % 3 ? 0 : 5,
      lowOff: k >= 4,
    });
  l.prop("speaker", dj - 1.8, D / 2 - 0.4, { yaw: 0 });
  l.prop("speaker", dj + 1.8, D / 2 - 0.4, { yaw: 0 });

  // ---- stairs down to the fell buffet, just west of the door
  const sx = 3.0,
    sz = D / 2 - 1.2;
  l.prop("tkStairwell", sx, sz, { w: 1.4, d: 2.2 });
  l.solid(sx, sz, 1.6, 2.4);
  const BX = 0,
    BZ = 46,
    BW = 16,
    BD = 12,
    bh = 2.9;
  l.point("lift", sx, sz - 1.55, 0.9, "Stairs down to the fell buffet", { x: BX + BW / 2 - 2.6, z: BZ + BD / 2 - 3.1, yaw: 0 });

  // ---- lighting: the hall
  l.light(0, h - 0.4, -1.0, "#ffc890", 5.5, 16);

  // ================================================================ downstairs: the fell buffet (stone ground floor)
  l.room("Fell buffet", BX - BW / 2, BZ - BD / 2, BX + BW / 2, BZ + BD / 2, bh, "#6d5038", "#86817a", "#4a3424");
  const z0 = BZ - BD / 2,
    z1 = BZ + BD / 2,
    x0 = BX - BW / 2,
    x1 = BX + BW / 2;
  for (const z of [BZ - 3, BZ + 1]) {
    l.hatch(x0, z, "z", 1.6, 0.95, 2.2);
    l.prop("tkGlassWall", x0, z, { yaw: H_PI, w: 1.6, y: 0.95, h: 1.25 });
    l.hatch(x1, z, "z", 1.6, 0.95, 2.2);
    l.prop("tkGlassWall", x1, z, { yaw: -H_PI, w: 1.6, y: 0.95, h: 1.25 });
  }
  l.prop("tkStoneWall", BX, z0 + 0.06, { w: BW, h: bh, yaw: PI });
  // the buffet island along the north wall
  l.prop("tkBuffet", BX - 1.0, z0 + 1.4, { w: 7.0 });
  l.solid(BX - 1.0, z0 + 1.4, 7.2, 1.1);
  l.point("counter", BX - 1.0, z0 + 2.4, 3.4, "Fell buffet: salads, soup, hot dishes, pizza");
  l.spot(BX - 3.5, z0 + 0.45, PI, "staff", 0.2, "cook", { outfit: "staff" });
  for (let k = 0; k < 3; k++) l.spot(BX - 3.6 + k * 1.3, z0 + 2.3, 0, "queue", 0.2 + k * 0.25, "hungry skier", { outfit: "ski", lowOff: k >= 1 });
  // long tables with benches
  for (const [x, z] of [
    [BX - 4.2, BZ + 0.6],
    [BX + 0.2, BZ + 0.6],
    [BX - 4.2, BZ + 3.6],
    [BX + 0.2, BZ + 3.6],
  ] as const) {
    l.prop("longTable", x, z, { w: 3.0, d: 0.85, c: "#7a5230" });
    l.solid(x, z, 3.0, 0.85);
    for (const s of [-1, 1]) {
      l.prop("bench", x, z + s * 0.75, { w: 2.8, d: 0.35 });
      l.solid(x, z + s * 0.78, 2.8, 0.3);
      for (const o of [-0.9, 0.9])
        l.seatNpc(
          x + o,
          z + s * 0.72,
          s > 0 ? FACE.north : FACE.south,
          0.45,
          "bench",
          0.12 + r.next() * 0.7,
          "patron",
          "sit",
          r.chance(0.6) ? "ski" : undefined,
        );
    }
    l.prop("pendant", x, z, { y: bh, c: "#ffd8a0" });
  }
  l.prop("wallSkis", x1 - 0.08, BZ + 3.2, { y: 2.0, yaw: FACE.east, c: "#2a6fdb" });
  // the stairs back up
  l.prop("tkStairwell", x1 - 2.6, z1 - 1.3, { w: 1.4, d: 2.0 });
  l.solid(x1 - 2.6, z1 - 1.3, 1.6, 2.2);
  l.point("lift", x1 - 2.6, z1 - 2.7, 0.9, "Stairs up to the panorama hall", { x: sx, z: sz - 1.9, yaw: 0 });
  l.light(BX, bh - 0.4, BZ, "#ffd0a0", 4.5, 14);

  return l.build(
    "restaurant",
    inp.id,
    inp.name,
    "Warm air, steamed-up goggles and a wall of glass: the fells of western Lapland to the horizon, Pallas far off on the right. Someone at the window is on their third munkki.",
    seed,
    {
      hemi: { sky: "#ffdcb0", ground: "#3a2818", i: 0.85 },
      background: "#0b1224",
      spawn: { x: doorX, z: D / 2 - 2.1, yaw: 0 },
      music: "schlager",
    },
  );
}

// ------------------------------------------------------------------ props
type PropFn = (c: Ctx, p: Prop) => void;
const DARK = "#2a1a10",
  OAK = "#7a5634";
/** the glare streaks are added to the view behind them: a dim colour keeps them a hint, not white bars */
const GLARE = "#28323e";

function menuBoardTexture(): THREE.CanvasTexture {
  const cv = document.createElement("canvas");
  cv.width = 512;
  cv.height = 230;
  const g = cv.getContext("2d")!;
  g.fillStyle = "#1c1a18";
  g.fillRect(0, 0, 512, 230);
  g.strokeStyle = "#c9a25a";
  g.lineWidth = 4;
  g.strokeRect(6, 6, 500, 218);
  g.fillStyle = "#5aa8ff";
  g.font = "bold 34px 'Trebuchet MS', sans-serif";
  g.textAlign = "center";
  g.fillText("TUIKKUU", 256, 44);
  g.textAlign = "left";
  g.font = "21px 'Trebuchet MS', sans-serif";
  const rows = tuikkuMenu("counter", () => 0)
    .items.filter((m) => m.id !== "water")
    .slice(0, 7);
  rows.forEach((m, i) => {
    g.fillStyle = "#f2ead8";
    const label = m.label.length > 36 ? m.label.slice(0, 35) + "…" : m.label;
    g.fillText(label, 22, 78 + i * 21);
    g.textAlign = "right";
    g.fillStyle = "#ffd27a";
    g.fillText(`${m.price} €`, 490, 78 + i * 21);
    g.textAlign = "left";
  });
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export const TUIKKU_PROPS: Record<string, PropFn> = {
  /** the view: a cylinder around the room carrying the painted panorama (world/tuikkuView.ts) */
  tkPanorama(c) {
    const pm = panoramaMaterial();
    if (!pm) return;
    const g = new THREE.CylinderGeometry(PANO.R, PANO.R, PANO.y1 - PANO.y0, 160, 1, true);
    g.translate(0, (PANO.y0 + PANO.y1) / 2, 0);
    const mesh = new THREE.Mesh(g, pm.mat);
    mesh.name = "tuikku-panorama";
    mesh.renderOrder = -1;
    c.root.add(mesh);
    c.geos.push(g);
    c.materials.push(pm.mat);
    let t = 0;
    const set = () => {
      const hr = (((wx.now % 1440) + 1440) % 1440) / 60;
      const x = 1 - (Math.abs(hr - 12) - 1.8) / 2.6; // same curve as the outdoor sky (world/sky.ts)
      const tw = Math.min(1, Math.max(0, x));
      const day = tw * tw * (3 - 2 * tw);
      pm.u.uN.value = 1 - day;
      pm.u.uSun.value = wx.daylight;
      pm.u.uCloud.value = weather.cloud;
      pm.u.uAurora.value = weather.aurora;
      pm.u.uWhite.value = wx.kind === "blizzard" ? wx.k * 0.85 : Math.min(0.5, weather.snow * 0.5);
    };
    set();
    c.anims.push(({ dt }) => {
      t -= dt;
      if (t > 0) return;
      t = 0.5;
      set();
    });
  },
  /** glass wall: slim timber mullions every ~1.2 m, a deep sill, the head beam; faint glare streaks on the glass */
  tkGlassWall(c, p) {
    const b = c.b;
    const w = p.w ?? 4,
      y = p.y ?? 0.75,
      h = p.h ?? 2.5;
    b.push(p.x, 0, p.z, p.yaw);
    const n = Math.max(1, Math.round(w / 1.2));
    for (let k = 0; k <= n; k++) b.box(-w / 2 + (k * w) / n, y, 0, 0.09, h, 0.16, DARK);
    b.box(0, y - 0.06, 0.05, w + 0.1, 0.06, 0.38, OAK); // sill
    b.box(0, y + h - 0.02, 0, w + 0.1, 0.14, 0.2, DARK); // head
    b.box(0, y + h * 0.82, -0.01, w, 0.04, 0.05, DARK); // transom
    for (let k = 0; k < n; k++) {
      const x = -w / 2 + ((k + 0.5) * w) / n;
      b.box(x - 0.15, y + 0.3, 0.0, 0.05, h * 0.5, 0.005, GLARE, "additive", 0, 0, 0.5);
    }
    b.pop();
  },
  /** high window counter on slim legs (the view stays open under it) */
  tkWindowBar(c, p) {
    const b = c.b;
    const w = p.w ?? 4;
    b.push(p.x, 0, p.z, p.yaw);
    b.box(0, 1.02, 0, w, 0.06, 0.48, OAK);
    for (let x = -w / 2 + 0.2; x < w / 2; x += 1.6) b.box(x, 0, 0.1, 0.06, 1.02, 0.06, DARK);
    b.box(0, 0.25, 0.1, w, 0.04, 0.04, "#b08a40"); // foot rail
    for (let x = -w / 2 + 0.5; x < w / 2; x += 0.78) {
      if (c.r.chance(0.5)) {
        b.cyl(x, 1.08, 0.05, 0.045, 0.1, "#f4f0e8", 8); // mug
        if (c.r.chance(0.5)) b.cyl(x + 0.14, 1.08, -0.02, 0.07, 0.035, "#c8843a", 8, "solid", 0.9); // munkki
      }
    }
    b.pop();
  },
  /** the octagon's rafters radiating from the centre post, a ring purlin */
  tkBeams(c, p) {
    const b = c.b;
    const h = p.y ?? 3.6,
      W = p.w ?? 18,
      D = p.d ?? 14;
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2 + Math.PI / 8;
      const ex = Math.sin(a),
        ez = Math.cos(a);
      const len = Math.min(Math.abs(W / 2 / (ex || 1e-3)), Math.abs(D / 2 / (ez || 1e-3))) - 0.1;
      b.push(p.x, 0, p.z, a);
      b.box(0, h - 0.32, len / 2, 0.22, 0.3, len, DARK);
      b.pop();
    }
    for (let k = 0; k < 8; k++) {
      const a0 = (k / 8) * Math.PI * 2 + Math.PI / 8,
        a1 = a0 + Math.PI / 4;
      const R = 4.2,
        mx = ((Math.sin(a0) + Math.sin(a1)) / 2) * R,
        mz = ((Math.cos(a0) + Math.cos(a1)) / 2) * R;
      b.push(p.x + mx, 0, p.z + mz, (a0 + a1) / 2 + Math.PI / 2);
      b.box(0, h - 0.5, 0, 2 * R * Math.sin(Math.PI / 8), 0.2, 0.18, DARK);
      b.pop();
    }
  },
  /** round timber centre post with a standing shelf round it and a lamp ring */
  tkColumn(c, p) {
    const b = c.b;
    const h = p.h ?? 3.6;
    b.cyl(p.x, 0, p.z, 0.28, h, "#6a4a30", 12);
    b.cyl(p.x, 1.08, p.z, 0.72, 0.06, OAK, 16);
    b.cyl(p.x, 0, p.z, 0.36, 0.12, DARK, 12);
    b.cyl(p.x, h - 0.7, p.z, 0.55, 0.08, DARK, 12);
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2;
      b.sphere(p.x + Math.sin(a) * 0.5, h - 0.74, p.z + Math.cos(a) * 0.5, 0.06, "#ffd890", 6, "glow");
    }
  },
  /** fieldstone wall cladding (the fireplace wall upstairs, the ground floor's walls) */
  tkStoneWall(c, p) {
    const b = c.b;
    const w = p.w ?? 3,
      h = p.h ?? 3;
    const stones = ["#8e8a84", "#7a756f", "#9b958c", "#6c6862", "#857a6c", "#77716a"];
    b.push(p.x, 0, p.z, p.yaw);
    b.box(0, 0, 0.02, w, h, 0.03, "#3e3a36");
    for (let y = 0.05; y < h - 0.15; y += 0.26) {
      let x = -w / 2 + c.r.next() * 0.2;
      while (x < w / 2 - 0.15) {
        const sw = 0.25 + c.r.next() * 0.35;
        b.box(Math.min(x + sw / 2, w / 2 - sw / 2), y, -0.02, sw - 0.04, 0.22, 0.06 + c.r.next() * 0.04, c.r.pick(stones));
        x += sw;
      }
    }
    b.pop();
  },
  /** tray rail on the customer side of the food line */
  tkTrayRail(c, p) {
    const b = c.b;
    const w = p.w ?? 4;
    b.push(p.x, 0, p.z, Math.PI / 2);
    b.box(0, 0.86, 0, w, 0.04, 0.3, "#b8bcc0");
    for (let x = -w / 2 + 0.3; x < w / 2; x += 1.2) b.box(x, 0, 0, 0.04, 0.86, 0.04, "#8a8e92");
    for (let k = 0; k < 6; k++) b.box(-w / 2 + 0.4, 0.9 + k * 0.02, 0, 0.45, 0.018, 0.32, k % 2 ? "#2a6fdb" : "#d8dcdf");
    b.pop();
  },
  /** soup kettles with ladles */
  tkSoup(c, p) {
    const b = c.b,
      y = p.y ?? 1.0;
    for (const o of [-0.3, 0.3]) {
      b.cyl(p.x, y, p.z + o, 0.2, 0.32, "#3a3a3e", 12);
      b.cyl(p.x, y + 0.32, p.z + o, 0.21, 0.03, "#e8a050", 12);
      b.box(p.x + 0.08, y + 0.3, p.z + o, 0.03, 0.35, 0.03, "#c0c4c8", "solid", 0, 0, 0.5);
    }
    b.box(p.x, y, p.z - 0.6, 0.35, 0.18, 0.3, "#c8a070"); // rye bread basket
  },
  /** a big tray of fresh sugar doughnuts under a dome */
  tkMunkki(c, p) {
    const b = c.b,
      y = p.y ?? 1.0;
    b.box(p.x, y, p.z, 0.55, 0.03, 0.75, "#d8dcdf");
    for (let i = 0; i < 4; i++)
      for (let j = 0; j < 5; j++) {
        const x = p.x - 0.18 + i * 0.12,
          z = p.z - 0.28 + j * 0.14;
        b.cyl(x, y + 0.03, z, 0.055, 0.05, "#c8843a", 8, "solid", 0.85);
        b.cyl(x, y + 0.08, z, 0.045, 0.006, "#fbf6ec", 8);
      }
    b.sphere(p.x, y + 0.03, p.z, 0.42, "#dcefff", 10, "glass", 0.5);
  },
  /** the Tuikkuu menu board over the food line */
  tkMenuBoard(c, p) {
    const w = p.w ?? 2.6,
      h = p.h ?? 1.2;
    c.b.push(p.x, p.y ?? 2, p.z, p.yaw);
    c.b.box(0, -h / 2 - 0.05, -0.01, w + 0.1, h + 0.1, 0.04, DARK);
    c.b.pop();
    const yaw = p.yaw ?? 0;
    const x = p.x - Math.sin(yaw) * 0.04,
      z = p.z - Math.cos(yaw) * 0.04;
    plane(c, menuBoardTexture(), x, p.y ?? 2, z, yaw, w, h);
  },
  /** a stair opening with a railing, steps going down into the dark */
  tkStairwell(c, p) {
    const b = c.b;
    const w = p.w ?? 1.4,
      d = p.d ?? 2.2;
    b.box(p.x, -0.02, p.z, w + 0.2, 0.03, d + 0.2, DARK);
    for (let k = 0; k < 6; k++) b.box(p.x, -0.01, p.z - d / 2 + 0.2 + (k * (d - 0.4)) / 6, w - 0.1, 0.02, 0.3, shade("#6d4a2e", 1 - k * 0.13));
    // railing on three sides, open to the north (the way in)
    for (const s of [-1, 1]) {
      b.box(p.x + s * (w / 2 + 0.05), 0, p.z, 0.05, 1.0, d, OAK);
      b.box(p.x + s * (w / 2 + 0.05), 0.95, p.z, 0.08, 0.06, d + 0.05, DARK);
    }
    b.box(p.x, 0, p.z + d / 2 + 0.05, w + 0.15, 1.0, 0.05, OAK);
    b.box(p.x, 0.95, p.z + d / 2 + 0.05, w + 0.2, 0.06, 0.08, DARK);
  },
  /** the fell buffet: a long hot table with kettles, salad bowls, pizza trays and a sneeze guard */
  tkBuffet(c, p) {
    const b = c.b;
    const w = p.w ?? 6;
    b.push(p.x, 0, p.z, 0);
    b.box(0, 0, 0, w, 0.88, 0.9, "#5a3a22");
    b.box(0, 0.88, 0, w + 0.1, 0.04, 1.0, "#c0c4c8");
    b.box(0, 1.35, 0.15, w, 0.02, 0.5, "#dcefff", "glass");
    for (const s of [-1, 1]) b.box(s * (w / 2 - 0.05), 0.9, 0.15, 0.03, 0.45, 0.03, "#c0c4c8");
    for (let x = -w / 2 + 0.45; x < w / 2 - 0.3; x += 0.7) {
      const k = Math.floor((x + w / 2) / 0.7) % 4;
      if (k === 0) b.cyl(x, 0.92, 0, 0.2, 0.3, "#3a3a3e", 12);
      else if (k === 1) {
        b.cyl(x, 0.92, 0, 0.24, 0.1, "#f4f4f0", 12);
        b.sphere(x, 1.0, 0, 0.16, "#5aa84a", 8, "solid", 0.4);
      } else if (k === 2) {
        b.box(x, 0.92, 0, 0.5, 0.03, 0.4, "#c0c4c8");
        b.box(x, 0.95, 0, 0.44, 0.02, 0.34, "#d8a050");
      } else {
        b.cyl(x, 0.92, 0, 0.22, 0.12, "#f4f4f0", 12);
        b.sphere(x, 1.02, 0, 0.14, "#e8b060", 8, "solid", 0.5);
      }
    }
    b.box(0, 1.6, 0.4, w * 0.6, 0.02, 0.06, "#ffd890", "glow");
    b.pop();
  },
};
