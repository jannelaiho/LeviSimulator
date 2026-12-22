import type { Prop } from "../../../../game/src/interiors/layoutTypes";
import { onWall, type MainRoom, type VenueLook } from "../../../../game/src/interiors/venueLook";

/** Metres of wall left and right of the bar's name, above the bottles. */
function besideTheName(room: MainRoom, y: number, thing: (x: number, w: number) => Prop): Prop[] {
  const [shelf] = room.usual("backbar");
  const half = (shelf.w ?? 3) / 2,
    name = 1.45;
  const w = half - name;
  return w < 0.7 ? [] : [-1, 1].map((s) => ({ ...thing(shelf.x + s * (name + w / 2), w), y }));
}

const bars: Record<string, VenueLook> = {
  v0: {
    paint: "frost",
    counter: ["#e6dfcd", "#2f5f86"],
    seats: "#b5382c",
    without: ["wallSkis", "pelt", "neon:APRÈS!"],
    things: (room) => {
      const [bar] = room.usual("counter");
      return [
        { t: "skiFence", x: bar.x, z: bar.z + 0.36, yaw: Math.PI, y: 0.05, w: (bar.w ?? 4) - 0.1, h: 0.9 },
        onWall(room, "west", room.z0 + 3.5, "skiFence", { w: 2.3, h: 2.3, y: 0.5 }),
        onWall(room, "east", room.z0 + 3.9, "skiFence", { w: 1.8, h: 1.15, y: 0.4 }),
      ];
    },
  },
  v12: {
    paint: "brewery",
    counter: ["#4f6b56", "#c08a52"],
    seats: "#8d4a38",
    without: ["fireplace", "antlers", "wallSkis", "taps"],
    things: (room) => {
      const [fire] = room.usual("fireplace");
      const [taps] = room.usual("taps");
      const x = taps.x - 2.4;
      return [
        { ...taps, x },
        { t: "kettles", x: fire.x + 0.05, z: fire.z, yaw: fire.yaw, h: room.h, w: x - fire.x - 0.11, d: taps.z - fire.z },
      ];
    },
  },
  v26: {
    paint: "local",
    counter: ["#6b2f2c", "#2c2420"],
    seats: "#6b2f2c",
    without: ["wallSkis", "antlers"],
    things: (room) => [
      ...besideTheName(room, 2.42, (x, w) => ({ t: "cups", x, z: room.z0 + 0.25, yaw: Math.PI, w })),
      onWall(room, "west", room.z0 + 3.3, "notice", { y: 1.95, w: 1.8, h: 0.9, s: "PUB QUIZ|2ND PLACE|1987–2026", c: "#f2e6c8", c2: "#6b2f2c" }),
    ],
  },
  v28: {
    paint: "parlour",
    counter: ["#3f4f45", "#c9a25a"],
    seats: "#3f4f45",
    without: ["wallSkis", "antlers"],
    things: (room) => [
      ...besideTheName(room, 2.89, (x, w) => ({ t: "portraits", x, z: room.z0 + 0.05, yaw: Math.PI, w, h: 0.78, n: Math.round(x + 20) })),
      onWall(room, "west", room.z0 + 3.2, "portraits", { y: 2.05, w: 1.8, h: 0.7, n: 3, s: "KALEVI|(LATE)" }),
      onWall(room, "west", room.z0 + 3.2, "portraits", { y: 1.3, w: 1.8, h: 0.7, n: 11 }),
    ],
  },
  v33: {
    paint: "falu",
    counter: ["#d8c9a4", "#5b4632"],
    seats: "#3f5f78",
    without: ["window", "stringLights", "antlers", "pelt", "wallSkis"],
    things: (room) => {
      const [bar] = room.usual("counter");
      const across = (room.x1 - room.x0 - 4) / 4;
      const sacks: Prop[] = [];
      for (let row = 0; row < 3; row++)
        for (let i = 0; i < 4; i++)
          sacks.push({
            t: "lightSack",
            x: room.x0 + 2 + (i + (row % 2 ? 0.85 : 0.35)) * across,
            z: bar.z + 1.5 + row * 2,
            y: 2.5 + 0.1 * ((i + row) % 3),
            h: room.h - 0.1,
          });
      return [
        ...sacks,
        onWall(room, "west", room.z0 + 2.9, "notice", {
          y: 2.1,
          w: 1.7,
          h: 0.9,
          s: "NO WINDOWS.|LIGHT IS CARRIED IN|BY THE SACK.",
          c: "#3a2416",
          c2: "#e8dcc0",
        }),
      ];
    },
  },
};

/** Metres of wall above the hatch to the kitchen: the first thing seen from the door. */
function overTheHatch(room: MainRoom): { x: number; w: number } {
  const [hatch] = room.usual("pass");
  return { x: hatch.x, w: (hatch.x - room.x0) * 2 };
}
/** The hearth's place against the east wall. */
const hearth = (room: MainRoom): Prop => room.usual("fireplace")[0];
/** Middle of a thing `w` metres wide on the east wall, right beside the hearth. */
const byTheHearth = (w: number): number => w / 2 - 0.7;

const label = (room: MainRoom, side: "north" | "south" | "east" | "west", at: number, y: number, s: string): Prop =>
  onWall(room, side, at, "notice", { y, w: 0.3 + s.length * 0.13, h: 0.34, s, c: "#22262a", c2: "#f1eee2" });

const restaurants: Record<string, VenueLook> = {
  v1: {
    paint: "home",
    counter: ["#6d8ea0", "#e2d9c2"],
    seats: "#6d8ea0",
    without: ["fireplace", "antlers", "stringLights"],
    things: (room) => {
      const w = room.x1 - room.x0;
      return [
        ...[-1.5, 0.1, 1.7].map((z): Prop => ({ t: "breadPole", x: 0.2, z, w: w - 1.6, y: 2.72, h: room.h })),
        { ...hearth(room), t: "bakeOven", h: room.h },
        { t: "ragRug", x: -0.6, z: 1.35, w: w - 2.4, d: 0.75 },
        { t: "ragRug", x: 1.6, z: -1.25, w: 4.6, d: 0.75, n: 3 },
      ];
    },
  },
  v5: {
    paint: "spruce",
    counter: ["#8c2f2f", "#d2a03a"],
    seats: "#8c2f2f",
    without: ["stringLights"],
    things: (room) => {
      const w = room.x1 - room.x0;
      return [
        ...[-2.2, -0.7, 0.9].map((z): Prop => ({ t: "ties", x: 0, z, w: w - 2, y: room.h - 0.2 })),
        onWall(room, "north", overTheHatch(room).x, "notice", { y: 2.6, w: 2.8, h: 0.7, s: "NO TIES.|WE HAVE SCISSORS." }),
      ];
    },
  },
  v6: {
    paint: "local",
    counter: ["#3c4043", "#c79a5b"],
    seats: "#b5382c",
    without: ["fireplace", "antlers", "pelt", "stringLights"],
    things: (room) => [
      { ...hearth(room), t: "bullwheel", h: room.h, w: room.x1 - room.x0 - 1.4 },
      onWall(room, "north", overTheHatch(room).x, "notice", {
        y: 2.6,
        w: 3.2,
        h: 0.7,
        s: "THE LIFT IS CLOSED.|THE KITCHEN IS NOT.",
        c: "#f1eee2",
        c2: "#b5382c",
      }),
    ],
  },
  v7: {
    paint: "rust",
    built: { wall: "plaster", ceil: "plaster" },
    counter: ["#e2ddcd", "#2f5f86"],
    seats: "#2f5f86",
    without: ["stringLights"],
    things: (room) => [{ t: "crabLift", x: 0, z: -1.2, w: room.x1 - room.x0, y: room.h - 0.12 }],
  },
  v9: {
    paint: "frost",
    counter: ["#d8b98a", "#3d4a50"],
    seats: "#3d6079",
    without: ["antlers", "pelt"],
    things: (room) => {
      const { x, w } = overTheHatch(room);
      return [
        onWall(room, "north", x, "fellMural", { y: 2.62, w: w - 0.2, h: 1.0 }),
        onWall(room, "east", byTheHearth(4.4), "fellMural", { y: 1.9, w: 4.4, h: 1.3 }),
      ];
    },
  },
  v11: {
    paint: "chalk",
    built: { wall: "plaster", ceil: "plaster" },
    counter: ["#9ba3a6", "#c9ced0"],
    seats: "#7a2f2c",
    without: ["antlers", "pelt", "fur"],
    things: (room) => {
      const { x, w } = overTheHatch(room);
      const s = "Aujourd'hui|-Oysters|-Soufflé|-Duck à l'orange|-Snails|-Bouillabaisse|-Crêpes|-Frogs|Reindeer|-Champagne";
      return [
        onWall(room, "north", x, "dishes", { y: 2.62, w: Math.min(6.2, w - 0.4), h: 0.95, s }),
        onWall(room, "east", byTheHearth(3.4), "dishes", { y: 1.75, w: 3.4, h: 1.7, s: "Les vins|-Rouge|-Blanc|-Rosé|Brown" }),
      ];
    },
  },
  v13: {
    paint: "heaven",
    built: { wall: "plaster", ceil: "plaster" },
    counter: ["#d8cfb8", "#d9ab3c"],
    seats: "#d8cfb8",
    without: ["antlers", "pelt", "stringLights"],
    things: (room) => [{ t: "starCeiling", x: 0, z: 0, w: room.x1 - room.x0 - 0.6, d: room.z1 - room.z0 - 0.6, h: room.h }],
  },
  v16: {
    paint: "tar",
    counter: ["#8a6f4a", "#d8b35a"],
    seats: "#8a6f4a",
    without: ["antlers", "pelt", "stringLights"],
    things: (room) => {
      const { x, w } = overTheHatch(room);
      return [
        { t: "himmeli", x: 2.2, z: 0.2, y: 2.35, w: 1.25, h: room.h },
        { t: "himmeli", x: -0.7, z: -0.9, y: 2.5, w: 0.9, h: room.h },
        { t: "himmeli", x: -3.4, z: 1.2, y: 2.45, w: 1.05, h: room.h },
        onWall(room, "north", x, "sheaves", { y: 2.2, w: w - 0.8 }),
        onWall(room, "east", byTheHearth(3.6), "sheaves", { y: 1.75, w: 3.6 }),
      ];
    },
  },
  v19: {
    paint: "barn",
    counter: ["#6e5338", "#a5a097"],
    seats: "#4f6b7a",
    without: ["fireplace", "antlers"],
    things: (room) => [
      { ...hearth(room), t: "mill", h: room.h },
      onWall(room, "north", overTheHatch(room).x, "notice", { y: 2.62, w: 3.4, h: 0.72, s: "GRANDPA GRINDS SLOWLY.|SO DOES THE KITCHEN." }),
    ],
  },
  v27: {
    paint: "harbour",
    counter: ["#c4392a", "#e2ddcd"],
    seats: "#c4392a",
    without: ["stringLights"],
    things: (room) => [
      onWall(room, "north", overTheHatch(room).x + 0.9, "crabQueen", { y: 2.55, w: 2.7 }),
      onWall(room, "east", byTheHearth(2.2) + 1.6, "crabQueen", { y: 2, w: 2.2 }),
    ],
  },
  v30: {
    paint: "parlour",
    counter: ["#e4dcc8", "#4a2f2a"],
    seats: "#e4dcc8",
    without: ["antlers", "pelt", "stringLights"],
    things: (room) => [
      { t: "bones", x: 1, z: -0.95, y: 2.55, h: room.h },
      onWall(room, "north", overTheHatch(room).x, "notice", { y: 2.6, w: 3.0, h: 0.7, s: "YESTERDAY'S SPECIAL" }),
    ],
  },
  v31: {
    paint: "brewery",
    counter: ["#d5d2c6", "#57524a"],
    seats: "#57705a",
    without: ["antlers", "pelt"],
    things: (room) => {
      const { x } = overTheHatch(room);
      const [bar] = room.usual("counter");
      const fire = hearth(room);
      return [
        label(room, "north", x, 2.3, "KITCHEN"),
        label(room, "east", 1, 1.8, "WALL"),
        label(room, "west", 0.4, 2.55, "OTHER WALL"),
        label(room, "south", -1, 2.6, "WINDOW"),
        { ...label(room, "north", bar.x, 0.62, "COUNTER"), z: bar.z + 0.36 },
        { ...label(room, "east", fire.z, 2.1, "CHIMNEY"), x: fire.x + 0.08 },
        { ...label(room, "east", fire.z, 1.1, "FIRE"), x: fire.x - 0.28 },
      ];
    },
  },
  v36: {
    paint: "chalk",
    built: { wall: "plaster" },
    counter: ["#b58a55", "#2a2622"],
    seats: "#2a2622",
    tables: "#b58a55",
    without: ["antlers", "pelt", "fur", "stringLights"],
    things: (room) => {
      const { x } = overTheHatch(room);
      return [
        onWall(room, "east", byTheHearth(2.3), "paperMoon", { y: 1.75, w: 2.3 }),
        ...[-2.3, 0, 2.3].map((dx): Prop => ({ t: "paperLantern", x: x + dx, z: room.z0 + 1.1, y: room.h })),
      ];
    },
  },
  v41: {
    paint: "falu",
    counter: ["#2f2b28", "#c79a5b"],
    seats: "#2f2b28",
    without: ["pelt"],
    things: (room) => [
      onWall(room, "east", byTheHearth(3.5), "steer", { y: 1.85, w: 3.5 }),
      onWall(room, "north", overTheHatch(room).x, "steer", { y: 2.62, w: 1.85 }),
    ],
  },
};

/** Middle of the bare east wall of a café, between the counter and the door. */
const cafeWall = (room: MainRoom): number => (room.z0 + 2.4 + room.z1 - 0.5) / 2;
/** Middle and length of the wall above the booths of a grill. */
const overTheBooths = (room: MainRoom): { z: number; w: number } => ({ z: (room.z0 + 2.4 + room.z1 - 0.1) / 2, w: room.z1 - room.z0 - 2.5 });

const cafes: Record<string, VenueLook> = {
  v4: {
    paint: "heaven",
    counter: ["#e9e6da", "#c9a24a"],
    seats: "#8a2f2c",
    without: ["stringLights"],
    things: (room) => [
      onWall(room, "east", cafeWall(room) - 0.5, "guardedPot"),
      onWall(room, "north", room.usual("pass")[0].x, "notice", { y: 2.55, w: 2.6, h: 0.7, s: "THE POT IS WATCHED.|SO ARE THE BUNS." }),
    ],
  },
  v24: {
    paint: "rust",
    counter: ["#e6dfcd", "#2f5f86"],
    seats: "#2f5f86",
    things: (room) => [onWall(room, "east", cafeWall(room), "mugWall", { y: 1.95, w: room.z1 - room.z0 - 3.4, h: 1.75 })],
  },
  v25: {
    paint: "frost",
    counter: ["#e9e6da", "#b5382c"],
    seats: "#e9e6da",
    things: (room) => [onWall(room, "east", cafeWall(room) - 0.8, "zeroMeter", { y: 1.85, w: 2.3 })],
  },
  v32: {
    paint: "falu",
    built: { wall: "panels" },
    counter: ["#e2d8c2", "#8f5c34"],
    seats: "#e2d8c2",
    things: (room) => [
      onWall(room, "east", cafeWall(room) - 1.35, "horse", { s: "LETTU", n: 1 }),
      onWall(room, "east", cafeWall(room) + 0.55, "horse", { s: "OHUKAINEN", n: -1 }),
    ],
  },
};

const grills: Record<string, VenueLook> = {
  v17: {
    paint: "brewery",
    things: (room) => {
      const { z, w } = overTheBooths(room);
      return [onWall(room, "west", z, "pizzaLine", { y: 1.85, w })];
    },
  },
  v20: {
    paint: "spruce",
    counter: ["#b5382c", "#e6dfcd"],
    things: (room) => [onWall(room, "west", 0, "burgerTrain", { y: 1.95, w: room.z1 - room.z0 })],
  },
  v23: {
    paint: "parlour",
    counter: ["#c9a24a", "#8f2830"],
    things: (room) => [
      onWall(room, "west", overTheBooths(room).z - 0.5, "kingPortrait", { y: 2.15, w: 1.2 }),
      { t: "redCarpet", x: room.x1 - 2, z: (room.z1 + room.z0 + 2.4) / 2, w: 1.5, d: room.z1 - room.z0 - 2.4 },
    ],
  },
  v29: {
    paint: "chalk",
    things: (room) => {
      const { z, w } = overTheBooths(room);
      return [onWall(room, "west", z, "metro", { y: 2.2, w: Math.min(4.2, w - 0.4) })];
    },
  },
  v21: {
    paint: "home",
    counter: ["#2f5f86", "#e6dfcd"],
    things: (room) => {
      const { z, w } = overTheBooths(room);
      return [onWall(room, "west", z, "tyres", { y: 2.15, w: w - 0.4 }), onWall(room, "east", 0.75, "coffeePump")];
    },
  },
};

/** Middle and length of the free north wall of a lobby, right of the reception. */
const byTheReception = (room: MainRoom): { x: number; w: number } => ({ x: (2.75 + room.x1) / 2, w: room.x1 - 2.75 - 0.3 });

const hotels: Record<string, VenueLook> = {
  v2: {
    paint: "piglet",
    built: { wall: "plaster" },
    counter: ["#7a3330", "#e6dfcd"],
    seats: "#7a3330",
    cloth: ["#7a3330", "#e6c9b8"],
    things: (room) => {
      const { x } = byTheReception(room);
      return [
        onWall(room, "north", x, "savingsPig"),
        onWall(room, "north", x, "notice", { y: 2.35, w: 1.9, h: 0.7, s: "IN CASE OF MINIBAR|BREAK PIG", c: "#7a2226", c2: "#f1e6c8" }),
      ];
    },
  },
  v10: {
    paint: "spruce",
    counter: ["#7a3330", "#d8c48c"],
    seats: "#7a3330",
    cloth: ["#7a3330", "#d8c48c"],
    things: (room) => {
      const { x, w } = byTheReception(room);
      return [{ t: "mazeCarpet", x: 0.75, z: 0.9, w: 2.8, d: room.z1 - room.z0 - 5 }, onWall(room, "north", x, "signs", { y: 2.05, w: Math.min(3.4, w) })];
    },
  },
  v14: {
    paint: "local",
    counter: ["#33512a", "#e6dfcd"],
    seats: "#33512a",
    cloth: ["#4f6b3a", "#e2d3a0"],
    things: (room) => [onWall(room, "north", byTheReception(room).x, "cricket", { y: 1.75 })],
  },
  v15: {
    paint: "frost",
    built: { wall: "plaster" },
    counter: ["#24272b", "#e6dfcd"],
    seats: "#b5382c",
    cloth: ["#33475a", "#e6dfcd"],
    things: (room) => {
      const { x } = byTheReception(room);
      return [onWall(room, "north", x, "clocks", { y: 1.95, w: 3.2 })];
    },
  },
  v35: {
    paint: "heaven",
    built: { wall: "plaster" },
    counter: ["#c9a24a", "#24272b"],
    seats: "#c9a24a",
    cloth: ["#24385a", "#d9b13c"],
    things: (room) => {
      const { x } = byTheReception(room);
      return [
        {
          t: "fame",
          x: 0,
          z: 0.7,
          w: 1.75,
          d: room.z1 - room.z0 - 4.2,
          s: "KALEVI, bingo (third)|AINO, parked it in one go|ESKO, met a president's dog|SISKO, 11 grandchildren|YOU, checked in",
        },
        onWall(room, "north", x, "portraits", { y: 2.1, w: 3.6, h: 1.05, n: 4 }),
      ];
    },
  },
  v37: {
    paint: "parlour",
    built: { wall: "plaster" },
    counter: ["#3a2c24", "#c9a24a"],
    seats: "#3f4f45",
    cloth: ["#3f4f45", "#c9a24a"],
    things: (room) => [onWall(room, "north", byTheReception(room).x, "viewStage", { w: 4.8, h: 2.4 })],
  },
  v38: {
    paint: "home",
    counter: ["#8a3b34", "#e6dfcd"],
    seats: "#8a3b34",
    cloth: ["#8a3b34", "#efe3c4"],
    things: (room) => [onWall(room, "north", byTheReception(room).x, "cuckooClock", { y: 1.3 })],
  },
  v42: {
    paint: "barn",
    counter: ["#2f5f86", "#d8c9a4"],
    seats: "#b5382c",
    cloth: ["#2f5f86", "#e6dfcd"],
    things: (room) => {
      const { x, w } = byTheReception(room);
      return [
        onWall(room, "north", x, "map", { y: 2.05, w: Math.min(3.1, w) }),
        onWall(room, "east", (room.z0 - 0.6) / 2, "mittens", { y: 2.5, w: -0.9 - room.z0 }),
      ];
    },
  },
};

const services: Record<string, VenueLook> = {
  v39: {
    paint: "brewery",
    things: (room) => [
      { t: "soupTins", x: 4.6, z: -2.2, n: 6 },
      onWall(room, "east", 0.6, "kickSleds", { n: 5 }),
      onWall(room, "east", 0.6, "notice", { y: 1.5, w: 2.2, h: 0.42, s: "CUSTOMER PARKING", c: "#f3efe2", c2: "#2f5f86" }),
      onWall(room, "east", -3.6, "notes", { y: 1.95, w: 2.6 }),
    ],
  },
  v43: {
    paint: "rust",
    counter: ["#2a5a8a", "#f0f0f0"],
    things: (room) => [onWall(room, "north", room.x1 - 1.1, "crutchRack", { w: 1.8 })],
  },
  v44: {
    paint: "barn",
    without: ["towels"],
    things: (room) => [
      ...room.usual("towels").map((towels): Prop => ({ ...onWall(room, "south", room.x0 + 1.05, "towels", { y: towels.y, n: towels.n }) })),
      onWall(room, "north", (room.x0 - 0.95) / 2, "whisks", { y: 2.25, w: 2.3 }),
      onWall(room, "north", 1.5, "saunaHats", { y: 1.85, w: 2.5 }),
    ],
  },
};

export const VENUE_LOOKS: Record<string, VenueLook> = { ...bars, ...restaurants, ...cafes, ...grills, ...hotels, ...services };
