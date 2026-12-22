/** Paint a venue chose for its own room. An art style may mix each one its own way, by name. */
export const ROOM_PAINTS = {
  brewery: { wall: "#b9c4ad", floor: "#8d9389", ceil: "#d9dacb" },
  local: { wall: "#b89a52", floor: "#747a68", ceil: "#a8976c" },
  parlour: { wall: "#7d3b3c", floor: "#74573c", ceil: "#d8cbb0" },
  falu: { wall: "#94473a", floor: "#8a7352", ceil: "#5b4632" },
  frost: { wall: "#7f9cab", floor: "#a08a68", ceil: "#c9ccc3" },
  home: { wall: "#cdb988", floor: "#8a6a48", ceil: "#ddd6c2" },
  spruce: { wall: "#4f6b54", floor: "#8a7352", ceil: "#b9b49c" },
  rust: { wall: "#b8683f", floor: "#7d6a55", ceil: "#d6c6a6" },
  chalk: { wall: "#cfccc0", floor: "#57524a", ceil: "#dedbd0" },
  heaven: { wall: "#38557c", floor: "#8b7a63", ceil: "#22365c" },
  tar: { wall: "#51443a", floor: "#94805f", ceil: "#3d332b" },
  barn: { wall: "#979084", floor: "#a08d6c", ceil: "#6f675a" },
  piglet: { wall: "#b98078", floor: "#86705a", ceil: "#e0d2c0" },
  harbour: { wall: "#3f6f78", floor: "#9a8a6e", ceil: "#c6cbc4" },
} as const satisfies Record<string, { wall: string; floor: string; ceil: string }>;

export type RoomPaint = keyof typeof ROOM_PAINTS;
