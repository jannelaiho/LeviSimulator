export type TakeableKind = "car" | "van" | "pickup" | "snowmobile" | "kicksled" | "skis" | "board" | "mound";

export type KnockKind = "bench" | "bin" | "snowman" | "sign" | "rack" | "fence" | "sledge" | "heater" | "lamp";

/** Where the record of a thing lies that has a number but was left out of the village. */
export const OFF_MAP = 1e5;
export const isLeftOut = (thing: { x: number }): boolean => thing.x === OFF_MAP;
