const LISTS = new Set(["do", "hide", "only"]);
const ONE_PICTURE = ["hide", "only", "crop", "film"];

/**
 * Groups look.mjs's ordered steps ([option, value]) into pictures: each --shot takes the steps given since the one before
 * it, and only --date, --time, --weather and --cam hold until they are given again. With one --shot the order does not matter.
 */
export function readPictures(steps) {
  const pictures = groupPictures(steps);
  // the second sheet of a long film called ride is ride-2, and a new film clears those
  const taken = pictures.find((p) => p.film && /-\d+$/.test(p.shot));
  if (taken) throw new Error(`a film cannot be called ${taken.shot}: a name that ends in -<number> is for the further sheets of a long film`);
  return pictures;
}

function groupPictures(steps) {
  const pictures = [];
  let next = { do: [] };
  let trailing = "";
  let camEnded = false;
  for (const [option, value] of steps) {
    // a print is a step among the --do steps, so it keeps its place in their order
    const [k, v] = option === "print" ? ["do", `print:${value}`] : [option, value];
    if (k === "shot") {
      if (pictures.some((p) => p.shot === v)) throw new Error(`two pictures are called ${v}`);
      pictures.push({ ...next, shot: v });
      next = { ...next, do: [] };
      for (const one of ONE_PICTURE) delete next[one];
      trailing = "";
      camEnded = false;
      continue;
    }
    trailing = option;
    if (k === "cam") camEnded = v === "off";
    if (camEnded && k === "cam") delete next.cam;
    else if (LISTS.has(k)) next[k] = [...(next[k] ?? []), v];
    else next[k] = v;
  }
  if (pictures.length > 1) {
    if (trailing) throw new Error(`--${trailing} after the last --shot does nothing: put it before the picture it is for`);
    return pictures;
  }
  if (camEnded && pictures[0]?.cam) throw new Error("--cam off after the only --shot does nothing: leave out --cam");
  const picture = { ...pictures[0], ...next };
  for (const k of LISTS) if (picture[k]) picture[k] = [...(pictures[0]?.[k] ?? []), ...(next[k] ?? [])];
  const given = ONE_PICTURE.find((k) => picture[k]);
  if (given && !picture.shot) throw new Error(`--${given} changes a picture: give a --shot too`);
  return [picture];
}

/**
 * --crop x,y,w,h (CSS pixels of the whole picture) drawn as large as the viewport allows: the part of the view to render,
 * which has the viewport's shape, and the part of that to save.
 */
export function readCrop(text, view) {
  const [x, y, w, h] = text.split(",").map(Number);
  if (text.split(",").length !== 4 || !(x >= 0 && y >= 0 && w > 0 && h > 0 && x + w <= view.width && y + h <= view.height))
    throw new Error(`--crop is x,y,width,height within the ${view.width}x${view.height} picture`);
  const scale = Math.min(view.width / w, view.height / h);
  const [width, height] = [view.width / scale, view.height / scale];
  const [left, top] = [(width - w) / 2, (height - h) / 2];
  return {
    offset: [view.width, view.height, x - left, y - top, width, height],
    clip: { x: left * scale, y: top * scale, width: w * scale, height: h * scale },
  };
}

export function readCam(text, separator) {
  const parts = (text ?? "").split(separator);
  if (parts.length !== 6 || parts.some((n) => n.trim() === "" || !Number.isFinite(Number(n))))
    throw new Error(`${separator === "/" ? "a stop's @cam=" : "--cam"} is ${["x", "y", "z", "lookX", "lookY", "lookZ"].join(separator)}, not "${text ?? ""}"`);
  return parts.map(Number);
}

/** A fixed camera holds in a still only with --freeze, and in a film only without: the film puts it back every frame itself. */
export function checkCams(pictures, stops, freeze) {
  const fixed = (p) => p.cam || stops.some((s) => s.cam);
  if (freeze) {
    if (pictures.some((p) => p.film)) throw new Error("--film lets the game run: leave out --freeze (--cam and @cam= go with --film as they are)");
    return;
  }
  const still = pictures.find((p) => !p.film && fixed(p));
  if (!still) return;
  throw new Error(
    `--cam and @cam= need --freeze or --film, or --cam off before a still: the game moves the camera again on the next frame${still.shot ? ` (picture ${still.shot})` : ""}`,
  );
}

export function savesNothing(pictures, opt) {
  if (opt.title || opt.roots || opt.draws || opt.against !== null || opt.switch !== null) return false;
  return !pictures.some((p) => p.shot || p.do.length) && !Number(opt.perf) && !Number(opt.profile);
}

const FEWEST_EVERY = 2;

/** `--film 15` or `--film 15x20`: a picture every so many frames, and how many of them. */
export function readFilm(text) {
  const [, every, pictures = "12"] = /^(\d+)(?:x([1-9]\d*))?$/.exec(text) ?? [];
  if (!(Number(every) >= FEWEST_EVERY))
    throw new Error(`--film is the frames from one picture to the next, ${FEWEST_EVERY} or more, and how many pictures: --film 15 or --film 15x20`);
  return { every: Number(every), pictures: Number(pictures) };
}

/** At the next stop the first picture would inherit a date, time or weather that only a later one sets. */
export function checkScenes(pictures, stopCount) {
  if (stopCount < 2) return;
  for (const k of ["date", "time", "weather"])
    if (!pictures[0][k] && pictures.some((p) => p[k])) throw new Error(`with several stops, give --${k} before the first --shot too`);
}

const FAR_CAM_M = 60;

export function farCamWarning(shot, cam, player) {
  if (!cam || player.indoors) return null;
  const away = Math.hypot(cam[0] - player.x, cam[2] - player.z);
  if (away <= FAR_CAM_M) return null;
  const [x, z] = [Math.round(cam[0]), Math.round(cam[2])];
  return `look: picture ${shot}: the camera is ${Math.round(away)} m from the player, so ladders and yard things may be missing from it: bring the player near with --at ${x},${z} or --do 'L.commands.push({type:"teleport",x:${x},z:${z}})'`;
}
