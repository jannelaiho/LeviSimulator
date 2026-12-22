/** Paint a venue chose for its own room. An art style may mix each one its own way, by name. */
export const ROOM_PAINTS = {
  brewery: { wall: "#b9c4ad", floor: "#8d9389", ceil: "#d9dacb" },
  local: { wall: "#b89a52", floor: "#747a68", ceil: "#a8976c" },
  parlour: { wall: "#7d3b3c", floor: "#74573c", ceil: "#d8cbb0" },
  falu: { wall: "#94473a", floor: "#8a7352", ceil: "#5b4632" },
  frost: { wall: "#7f9cab", floor: "#a08a68", ceil: "#c9ccc3" },
} as const satisfies Record<string, { wall: string; floor: string; ceil: string }>;

export type RoomPaint = keyof typeof ROOM_PAINTS;
