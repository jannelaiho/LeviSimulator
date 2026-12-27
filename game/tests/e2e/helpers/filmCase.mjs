// The cases of film.mjs and how one is written: `name@key=value&key=value`.
export const CELL = { width: 220, height: 290 };
const WIDE_CELL = { width: 440, height: 290 };
const BEHIND_M = 6;
const TAP_STEPS = 4;

const DEFAULTS = {
  /** Where the player stands: x,z or x,z,yaw. With several, parted by `;`, the first where nothing hides the person is used. */
  at: "-1433.3,-1826.6,0;-1433.3,-1826.6,3.14",
  time: "12:00",
  /** Run in the page with the debug handle `L`, once the player stands there. */
  do: "",
  /** Keys as in `keys`, pressed after `do` and before the film, which starts at the last step named. A name without a step, first, is tapped. */
  before: "",
  /** `me`, `villager`: the nearest one who walks where nothing hides them, or `traffic`: a vehicle put on `at`, driving the way `at` faces. */
  who: "me",
  /** Real keys by step, 60 a second: `0:W+Shift,60:` runs and lets go after a second. */
  keys: "",
  from: "60",
  every: "4",
  frames: "8",
  /** With `who=traffic`: car, taxi, van, pickup, bus, plow, snowmobile, snowcat or police. */
  kind: "",
  /** With `who=traffic`: metres a second. */
  speed: "",
  /** With `who=traffic`: degrees a second to the left, from the start. */
  turn: "",
  /** Where the camera stands, in degrees round the person as they set out: 0 behind, 90 their right, 180 in front. Round traffic it turns with the vehicle. */
  angle: "90",
  dist: "7.2",
  /** How far the camera stands above their feet, in metres. */
  up: "1",
  /** 0 films also when something seems to hide the person. */
  clear: "1",
  /** x,y,z in the world, as `look.mjs --cam`: the camera stands there and follows nobody. A y of `+3` is 3 m above the ground there. */
  cam: "",
  /** x,y,z that a camera at `cam` looks at. */
  look: "",
  /** The camera's height of view in degrees; a fixed camera has 45 without it. */
  fov: "",
};

/** Say how a camera follows a person, so a fixed one takes none of them. */
const FOLLOWING = ["who", "angle", "dist", "up", "clear"];
const TRAFFIC_ONLY = ["kind", "speed", "turn"];
const TRAFFIC = { kind: "plow", speed: "7", turn: "0", fov: "30", dist: "13", up: "2.5", angle: "50" };

const STREETS = "-1560,-1845,0;-1595,-1705,0;-1460,-1930,0;-1690,-1692,0";

export const CASES = {
  me: { keys: "0:W" },
  villager: { who: "villager", at: STREETS },
  villagerfront: { who: "villager", at: STREETS, angle: "160" },
  footprints: { at: "-1560,-1845,0;-1500,-1500,0", keys: "0:W", from: "150", every: "10", angle: "20", dist: "9", up: "8" },
  stairs: { at: "-1785,-2291.7,1.56;-1640.9,-2122.3,1.61;-1724.4,-2176.3,1.77", keys: "0:W", from: "30", every: "8", angle: "-90", up: "1.6" },
  skiturn: {
    at: "429.4,-444.4,-0.893",
    do: "L.setup.ski()",
    keys: "0:W,200:W+A,250:W+D,300:W+A,350:W+D",
    from: "291",
    every: "12",
    angle: "0",
    dist: "8",
    up: "2.5",
    clear: "0",
  },
  deck: { at: "-1362,-1618,3.14", keys: "0:W", from: "0", every: "10", angle: "90", up: "1.6" },
  plough: { who: "traffic", at: "-1191.5,-1810.1,-1.197" },
  ploughturn: { who: "traffic", at: "-1191.5,-1810.1,-1.197", speed: "5", turn: "14", from: "0", every: "15", angle: "150", dist: "15" },
  ploughhill: { who: "traffic", at: "-117.2,-107.2,-1.89", angle: "90" },
  road: { cam: "-1549,216,-1848", look: "-1533,207,-1885", every: "12", frames: "6" },
  derby: { cam: "-1222,208,-1648", look: "-1213,202,-1664", time: "11:00", do: "L.setup.derby(1, 0)", from: "1", every: "20", frames: "6" },
};

const CODES = { Shift: "ShiftLeft", Space: "Space" };

function readKeys(option, text) {
  const script = new Map();
  for (const part of text.split(",").filter(Boolean)) {
    const [at, held, ...rest] = part.split(":");
    const names = (held ?? "").split("+").filter(Boolean);
    if (!/^\d+$/.test(at) || held === undefined || rest.length || names.some((k) => !(Object.hasOwn(CODES, k) || /^[A-Z]$/.test(k))))
      throw new Error(`${option}=${text} should look like 0:W+Shift,60: with letters, Shift and Space`);
    script.set(
      Number(at),
      names.map((k) => CODES[k] ?? `Key${k}`),
    );
  }
  return script;
}

function readBefore(text) {
  const [first, ...rest] = text.split(",");
  if (!first || first.includes(":")) return readKeys("before", text);
  const script = readKeys("before", [`0:${first}`, `${TAP_STEPS}:`, ...rest].join(","));
  if (rest.some((part) => Number.parseInt(part, 10) <= TAP_STEPS))
    throw new Error(`before=${text} should go on after step ${TAP_STEPS}, where ${first} is let go`);
  return script;
}

function readPoint(key, text) {
  const written = text.split(",").map((n) => n.trim());
  const numbers = written.map((n) => (n ? Number(n) : Number.NaN));
  if (numbers.length !== 3 || !numbers.every(Number.isFinite)) throw new Error(`${key}=${text} should be x,y,z`);
  return { at: numbers, overGround: written[1].startsWith("+") };
}

function behindCamera({ at: [x, , z] }, { at: [lx, , lz] }) {
  const yaw = Math.atan2(x - lx, z - lz);
  return [{ x: x + Math.sin(yaw) * BEHIND_M, z: z + Math.cos(yaw) * BEHIND_M, yaw }];
}

function readPlaces(text) {
  return text.split(";").map((one) => {
    const numbers = one.split(",").map((n) => (n.trim() ? Number(n) : Number.NaN));
    if (![2, 3].includes(numbers.length) || !numbers.every(Number.isFinite)) throw new Error(`at=${text} should be x,z or x,z,yaw, several parted by ;`);
    const [x, z, yaw = 0] = numbers;
    return { x, z, yaw };
  });
}

/** Where the player waits while traffic is filmed: behind the camera, out of the picture and near enough for the road to be drawn. */
export function besideCamera({ x, z, yaw }, { angle, dist }) {
  const round = yaw + angle;
  return { x: x + Math.sin(round) * (dist + BEHIND_M), z: z + Math.cos(round) * (dist + BEHIND_M), yaw: round };
}

export function checkSetup(answer) {
  if (typeof answer === "string") throw new Error(`setup refused: ${answer}`);
}

export function readCase(spec) {
  const cut = spec.indexOf("@");
  const name = cut < 0 ? spec : spec.slice(0, cut);
  if (!Object.hasOwn(CASES, name)) throw new Error(`no case "${name}": ${Object.keys(CASES).join(", ")}`);
  const given = { ...CASES[name] };
  const written = [...new URLSearchParams(cut < 0 ? "" : spec.slice(cut + 1).replaceAll("+", "%2B"))];
  for (const [key, value] of written) {
    if (!Object.hasOwn(DEFAULTS, key)) throw new Error(`no option "${key}": ${Object.keys(DEFAULTS).join(", ")}`);
    given[key] = value;
  }
  const traffic = (given.who ?? DEFAULTS.who) === "traffic";
  const ask = { ...DEFAULTS, ...(traffic ? TRAFFIC : {}), ...given };
  const number = (key, least, most, whole = false) => {
    const n = Number(ask[key]);
    if (!ask[key].trim() || !(n >= least && n <= most) || (whole && !Number.isInteger(n)))
      throw new Error(`${key}=${ask[key]} should be a ${whole ? "whole " : ""}number from ${least} to ${most}`);
    return n;
  };
  const fixed = ask.cam !== "" || ask.look !== "";
  if (fixed && !(ask.cam && ask.look)) throw new Error("cam and look go together: cam=x,y,z&look=x,y,z");
  if (fixed) {
    const follows = written.map(([key]) => key).filter((key) => FOLLOWING.includes(key));
    if (ask.who !== "me") follows.push(`who=${ask.who}`);
    if (follows.length) throw new Error(`a camera at cam follows nobody: leave out ${follows.join(", ")}`);
  }
  if (!["me", "villager", "traffic"].includes(ask.who)) throw new Error(`who=${ask.who} should be me, villager or traffic`);
  const strays = TRAFFIC_ONLY.filter((key) => !traffic && ask[key] !== "");
  if (strays.length) throw new Error(`${strays.join(", ")} need who=traffic`);
  if (traffic && !/^[a-z]+$/.test(ask.kind)) throw new Error(`kind=${ask.kind} should be a kind of traffic, such as plow or bus`);
  if (!/^\d\d:\d\d$/.test(ask.time)) throw new Error(`time=${ask.time} should be HH:MM`);
  if (ask.who !== "me" && (ask.keys || ask.before)) throw new Error(`keys move the player: leave out keys and before with who=${ask.who}`);
  const cam = fixed ? readPoint("cam", ask.cam) : null;
  const look = fixed ? readPoint("look", ask.look) : null;
  if (fixed && cam.overGround === look.overGround && cam.at.every((n, i) => n === look.at[i])) throw new Error("cam and look are the same place");
  return {
    spec,
    name,
    who: ask.who,
    time: ask.time,
    do: ask.do,
    places: fixed && given.at === undefined ? behindCamera(cam, look) : readPlaces(ask.at),
    cam,
    look,
    fov: ask.fov ? number("fov", 1, 120) : fixed ? 45 : 20,
    cell: fixed || traffic ? WIDE_CELL : CELL,
    kind: ask.kind,
    speed: traffic ? number("speed", 0, 40) : 0,
    turn: traffic ? (number("turn", -90, 90) * Math.PI) / 180 : 0,
    keys: readKeys("keys", ask.keys),
    before: readBefore(ask.before),
    from: number("from", 0, 3600, true),
    every: number("every", 1, 600, true),
    frames: number("frames", 1, 24, true),
    angle: (number("angle", -360, 360) * Math.PI) / 180,
    dist: number("dist", 1, 60),
    up: number("up", 0, 60),
    clear: number("clear", 0, 1, true) === 1,
  };
}
