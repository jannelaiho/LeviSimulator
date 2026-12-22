/** The cuts that tell whose reindeer it is: per ear the tip and both edges, four ways each. Saved and sent, so never renumber. */
export interface EarCuts {
  tip: number;
  front: number;
  back: number;
}

const WAYS = 4;
const EAR = WAYS ** 3;
export const MARKS = EAR * EAR;

const cuts = (n: number): EarCuts => ({ tip: n % WAYS, front: Math.floor(n / WAYS) % WAYS, back: Math.floor(n / WAYS ** 2) });

export function earCuts(mark: number): [EarCuts, EarCuts] {
  const left = cuts(mark % EAR);
  // an uncut pair of ears would belong to nobody
  if (mark === 0) left.tip = 1;
  return [left, cuts(Math.floor(mark / EAR))];
}
