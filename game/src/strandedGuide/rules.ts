export type Stage = "fetch" | "fit";

export const FEE = 60;
export const REACH = 3.5;
export const SHOP_REACH = 4;

export const LINES = {
  ask: '"My spark plug is cooked. A shop in the village has them. Be quick, my group is getting cold!"',
  part: "The shop hands over a spark plug in a paper bag and a receipt that is longer than the plug.",
  fit: (eur: number) => `The engine coughs, then roars. The guide waves a glove and rides off. "Take this for the plug, and the speed." €${eur}.`,
  wait: ['"Spark plug? Shop? Please?"', '"My clients are making snow angels out of boredom."'],
} as const;
