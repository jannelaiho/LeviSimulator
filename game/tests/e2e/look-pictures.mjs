/**
 * Groups look.mjs's ordered steps ([option, value]) into pictures: each --shot takes the steps given since the one before
 * it, and --time, --weather and --cam hold until they are given again. With one --shot the order does not matter.
 */
export function readPictures(steps) {
  const pictures = [];
  let next = { do: [] };
  let trailing = "";
  for (const [k, v] of steps) {
    if (k === "shot") {
      if (pictures.some((p) => p.shot === v)) throw new Error(`two pictures are called ${v}`);
      pictures.push({ ...next, shot: v });
      next = { ...next, do: [] };
      trailing = "";
      continue;
    }
    trailing = k;
    if (k === "do") next.do.push(v);
    else next[k] = v;
  }
  if (pictures.length > 1) {
    if (trailing) throw new Error(`--${trailing} after the last --shot does nothing: put it before the picture it is for`);
    return pictures;
  }
  const [only] = pictures;
  return [{ ...next, do: [...(only?.do ?? []), ...next.do], ...(only ? { shot: only.shot } : {}) }];
}

/** At the next stop the first picture would inherit a time or weather that only a later one sets. */
export function checkScenes(pictures, stopCount) {
  if (stopCount < 2) return;
  for (const k of ["time", "weather"])
    if (!pictures[0][k] && pictures.some((p) => p[k])) throw new Error(`with several stops, give --${k} before the first --shot too`);
}
