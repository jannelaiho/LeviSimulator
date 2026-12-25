export const BTN = {
  south: 0,
  east: 1,
  west: 2,
  north: 3,
  l1: 4,
  r1: 5,
  l2: 6,
  r2: 7,
  view: 8,
  menu: 9,
  l3: 10,
  r3: 11,
  up: 12,
  down: 13,
  left: 14,
  right: 15,
  touchpad: 17,
} as const;
export const BUTTONS = 18;

/** foot: also on skis and seated. keys: a list or room that listens to the arrow keys itself. panel: buttons on the page, reached by moving the focus. */
export type PadMode =
  | "film"
  | "wheel"
  | "choice"
  | "map"
  | "panel"
  | "keys"
  | "camera"
  | "webcams"
  | "pick"
  | "karaoke"
  | "game"
  | "darts"
  | "molkky"
  | "conga"
  | "derby"
  | "drive"
  | "heli"
  | "mount"
  | "gun"
  | "foot";

type Keys = Partial<Record<number, string>>;

const ARROWS: Keys = { [BTN.up]: "ArrowUp", [BTN.down]: "ArrowDown", [BTN.left]: "ArrowLeft", [BTN.right]: "ArrowRight" };
const STEER: Keys = { [BTN.up]: "KeyW", [BTN.down]: "KeyS", [BTN.left]: "KeyA", [BTN.right]: "KeyD" };
const POWER: Keys = { [BTN.up]: "KeyW", [BTN.down]: "KeyS" };
const GAME: Keys = { ...STEER, [BTN.south]: "Space", [BTN.r2]: "Space", [BTN.west]: "KeyE", [BTN.east]: "Escape", [BTN.menu]: "Escape" };
const LIST: Keys = { ...ARROWS, [BTN.south]: "Enter", [BTN.east]: "Escape", [BTN.menu]: "Escape" };
const FOOT: Keys = {
  [BTN.south]: "Space",
  [BTN.east]: "KeyQ",
  [BTN.west]: "KeyE",
  [BTN.north]: "KeyC",
  [BTN.l1]: "Tab",
  [BTN.r1]: "KeyR",
  [BTN.l2]: "KeyG",
  [BTN.r2]: "KeyF",
  [BTN.view]: "KeyM",
  [BTN.touchpad]: "KeyM",
  [BTN.menu]: "Escape",
  [BTN.r3]: "KeyV",
  [BTN.up]: "KeyP",
  [BTN.down]: "KeyY",
  [BTN.left]: "KeyJ",
};
const without = (keys: Keys, ...gone: number[]): Keys => Object.fromEntries(Object.entries(keys).filter(([b]) => !gone.includes(Number(b))));
const ANY = "Space";

const KEYS: Record<PadMode, Keys> = {
  film: { [BTN.south]: ANY, [BTN.east]: ANY, [BTN.west]: ANY, [BTN.north]: ANY, [BTN.menu]: ANY },
  wheel: { ...LIST, [BTN.north]: "KeyQ", [BTN.r1]: "KeyQ", [BTN.l1]: "Tab", [BTN.l2]: "KeyG" },
  choice: LIST,
  map: { [BTN.north]: "KeyC", [BTN.east]: "Escape", [BTN.menu]: "Escape", [BTN.view]: "Escape", [BTN.touchpad]: "Escape" },
  panel: {},
  keys: LIST,
  webcams: { ...ARROWS, [BTN.east]: "Escape", [BTN.menu]: "Escape", [BTN.north]: "KeyC" },
  camera: {
    [BTN.south]: "Space",
    [BTN.r2]: "Space",
    [BTN.east]: "Escape",
    [BTN.menu]: "Escape",
    [BTN.north]: "KeyV",
    [BTN.west]: "KeyF",
    [BTN.r1]: "KeyZ",
    [BTN.l1]: "Tab",
    [BTN.up]: "KeyG",
    [BTN.down]: "KeyY",
  },
  pick: {
    [BTN.south]: "Digit1",
    [BTN.west]: "Digit2",
    [BTN.north]: "Digit3",
    [BTN.r1]: "Digit4",
    [BTN.l1]: "Digit5",
    [BTN.east]: "Escape",
    [BTN.menu]: "Escape",
  },
  karaoke: {
    ...ARROWS,
    [BTN.west]: "ArrowLeft",
    [BTN.south]: "ArrowDown",
    [BTN.north]: "ArrowUp",
    [BTN.east]: "ArrowRight",
    [BTN.menu]: "Escape",
  },
  game: GAME,
  darts: GAME,
  molkky: GAME,
  conga: { [BTN.south]: "Space", [BTN.west]: "KeyE", [BTN.east]: "Escape", [BTN.menu]: "Escape" },
  derby: { ...STEER, [BTN.r2]: "KeyW", [BTN.l2]: "KeyS", [BTN.west]: "KeyE", [BTN.menu]: "Escape" },
  drive: { ...without(FOOT, BTN.l2, BTN.r2), [BTN.north]: "KeyV", [BTN.left]: "KeyK" },
  heli: { ...without(FOOT, BTN.r1), [BTN.r2]: "Space", [BTN.l2]: "ShiftLeft", [BTN.l3]: "ShiftLeft" },
  mount: without(FOOT, BTN.l2, BTN.r2),
  gun: without(FOOT, BTN.l2, BTN.r2, BTN.r3),
  foot: FOOT,
};

export const keyFor = (mode: PadMode, button: number): string | null => KEYS[mode][button] ?? null;

/** The buttons that pick the first, second… of a short list. */
export const PICK_ORDER = ["south", "west", "north", "r1", "l1"] as const;

/** The stick stands in for these keys, one per direction, in rooms that only listen to keys. */
export const stickKeysOf = (mode: PadMode): Keys | null => (mode === "game" || mode === "derby" ? STEER : mode === "molkky" ? POWER : null);

/** How fast a stick pushed all the way moves the aim of a game, in pixels of mouse a second; 0 where nothing is aimed. */
export const gameAimSpeed = (mode: PadMode): number => (mode === "darts" ? 1300 : mode === "molkky" ? 450 : 0);

/** Modes where the stick moves a mark one step at a time. */
export const stepsByStick = (mode: PadMode): boolean => mode === "panel" || mode === "keys";

/** Modes where the player's body or vehicle takes the stick. */
export const movesBody = (mode: PadMode): boolean =>
  mode === "foot" || mode === "gun" || mode === "drive" || mode === "heli" || mode === "mount" || mode === "camera" || mode === "conga";

const DEAD = 0.16;
const FULL = 0.95;

/** Writes the stick into `out` with a round dead zone: worn sticks rest a little off centre and seldom reach the rim. */
export function shapeStick(x: number, y: number, out: { x: number; y: number }): number {
  const len = Math.hypot(x, y);
  if (len < DEAD) {
    out.x = out.y = 0;
    return 0;
  }
  const strength = Math.min(1, (len - DEAD) / (FULL - DEAD));
  out.x = (x / len) * strength;
  out.y = (y / len) * strength;
  return strength;
}

const TRIGGER_DEAD = 0.06;
export const trigger = (v: number): number => (v <= TRIGGER_DEAD ? 0 : (v - TRIGGER_DEAD) / (1 - TRIGGER_DEAD));

const LOOK_CURVE = 1.6;
/** Small movements of the camera stick stay small. */
export const lookCurve = (strength: number): number => strength ** (LOOK_CURVE - 1);

const REPEAT_AFTER_S = 0.4;
const REPEAT_EVERY_S = 0.13;

/** One step when a direction is pushed, then more of them while it is held. */
export class Repeater {
  private button = -1;
  private wait = 0;

  step(button: number, dt: number): boolean {
    if (button !== this.button) {
      this.button = button;
      this.wait = REPEAT_AFTER_S;
      return button >= 0;
    }
    if (button < 0 || (this.wait -= dt) > 0) return false;
    this.wait = REPEAT_EVERY_S;
    return true;
  }
}

const PUSHED = 0.55;
export function directionOf(x: number, y: number): number {
  if (Math.max(Math.abs(x), Math.abs(y)) < PUSHED) return -1;
  if (Math.abs(x) > Math.abs(y)) return x > 0 ? BTN.right : BTN.left;
  return y > 0 ? BTN.down : BTN.up;
}

export interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

const ASIDE_COST = 3;
const gap = (a0: number, a1: number, b0: number, b1: number): number => Math.max(0, b0 - a1, a0 - b1);

/** The nearest rectangle in a direction, or -1. */
export function nextInDirection(rects: readonly Rect[], from: Rect, dx: number, dy: number): number {
  let best = -1;
  let least = Infinity;
  const fx = (from.left + from.right) / 2;
  const fy = (from.top + from.bottom) / 2;
  for (let i = 0; i < rects.length; i++) {
    const r = rects[i];
    const ahead = dx ? ((r.left + r.right) / 2 - fx) * dx : ((r.top + r.bottom) / 2 - fy) * dy;
    if (ahead < 4) continue;
    const aside = dx ? gap(from.top, from.bottom, r.top, r.bottom) : gap(from.left, from.right, r.left, r.right);
    const cost = ahead + ASIDE_COST * aside;
    if (cost < least) {
      least = cost;
      best = i;
    }
  }
  return best;
}
