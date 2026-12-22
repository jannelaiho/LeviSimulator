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

export const VENUE_LOOKS: Record<string, VenueLook> = { ...bars };
