import type { Controls } from "../player/controls";
import { padClose, padLeave, padMove, padPanels, padPress, padReached, padScroll } from "../ui/panelKeys";
import { isTextField } from "../ui/typing";
import {
  BTN,
  BUTTONS,
  directionOf,
  gameAimSpeed,
  keyFor,
  lookCurve,
  movesBody,
  type PadMode,
  Repeater,
  shapeStick,
  stepsByStick,
  stickKeysOf,
  trigger,
} from "./layout";

const LOOK_PX_S = 1150;
const AIM_LOOK = 0.55;
const MAP_PX_S = 700;
const MAP_ZOOM_S = 1.8;
const SCROLL_PX_S = 900;
const PRESSED = 0.5;
const PANELS_EVERY_S = 0.1;
const LONGEST_FRAME_S = 0.1;
const STICK_KEY = 0.5;

export interface PadGuns {
  readonly aim: number;
  aimButton(down: boolean): void;
  fireOnce(): boolean;
  setBreath(on: boolean): void;
  secondary(): void;
}

export interface PadGame {
  controls: Controls;
  /** `front`: the panel of the page that is in front */
  mode(front: Element | undefined): PadMode;
  askedCard(): boolean;
  /** what waits for an answer: a place to meet can also be beamed to, a call is picked up */
  invite(): "meet" | "other" | "call" | null;
  talk(on: boolean): void;
  aimWheel(x: number, y: number): void;
  aimChoice(x: number, y: number): void;
  /** moves the aim of a game in a room, in pixels of mouse */
  aimGame(dx: number, dy: number): void;
  panMap(dx: number, dy: number): void;
  zoomMap(f: number): void;
  pickOnMap(): void;
  teleportOnMap(): void;
  guns: PadGuns;
  used(id: string): void;
}

const HOLD_TALK = "talk";

/** Turns a controller into what the game already takes: the touch stick, the mouse's movement and key presses. */
export class Pad {
  private readonly was = new Uint8Array(BUTTONS);
  /** What each button that is down has to let go of, whatever is open by then. */
  private readonly held: (string | null)[] = new Array(BUTTONS).fill(null);
  private readonly move = { x: 0, y: 0 };
  private readonly look = { x: 0, y: 0 };
  private readonly pushedTo = [0, 0];
  private readonly crossedAt = [-1, -1];
  private readonly stick = { x: 0, y: 0, run: false };
  private readonly steps = new Repeater();
  private readonly stickKeys: (string | null)[] = [null, null];
  private panels: Element[] = [];
  private panelsAge = Infinity;
  private running = false;
  /** A stick still pushed from walking picks nothing in what has just opened. */
  private centred = false;
  /** The same for the cross. */
  private crossFree = false;
  private mode: PadMode = "foot";

  constructor(private readonly g: PadGame) {}

  letGo(): void {
    for (let b = 0; b < BUTTONS; b++) this.release(b);
    this.was.fill(0);
    this.steer(0, null);
    this.steer(1, null);
    this.steps.step(-1, 0);
    this.running = false;
    if (this.g.controls.stick === this.stick) this.g.controls.stick = null;
  }

  frame(pad: Gamepad, elapsed: number): void {
    const dt = Math.min(elapsed, LONGEST_FRAME_S);
    const { axes, buttons } = pad;
    const pushed = shapeStick(axes[0] ?? 0, axes[1] ?? 0, this.move);
    const looked = shapeStick(axes[2] ?? 0, axes[3] ?? 0, this.look);
    let pressed = false;
    for (let b = 0; b < BUTTONS && b < buttons.length; b++) pressed ||= this.isDown(buttons[b]) && !this.was[b];
    if (pressed || pushed > STICK_KEY || looked > STICK_KEY) this.g.used(pad.id);
    this.readMode(pressed, dt);

    for (let b = 0; b < BUTTONS && b < buttons.length; b++) {
      const down = this.isDown(buttons[b]);
      if (down === !!this.was[b]) continue;
      this.was[b] = down ? 1 : 0;
      if (!down) this.release(b);
      else {
        this.press(b);
        // what a button opened or closed decides what the next one means
        this.readMode(true, 0);
      }
    }
    this.walk(pushed, trigger(buttons[BTN.r2]?.value ?? 0), trigger(buttons[BTN.l2]?.value ?? 0));
    this.point(pushed, looked, dt, trigger(buttons[BTN.r2]?.value ?? 0) - trigger(buttons[BTN.l2]?.value ?? 0));
  }

  private isDown(b: GamepadButton): boolean {
    return b.pressed || b.value > PRESSED;
  }

  private readMode(now: boolean, dt: number): void {
    this.panelsAge += dt;
    if (now || this.panelsAge > PANELS_EVERY_S) {
      this.panels = padPanels(this.g.askedCard());
      this.panelsAge = 0;
    }
    const mode = this.g.mode(this.panels[0]);
    if (mode === this.mode) return;
    if (this.mode === "gun") this.g.guns.setBreath(false), this.held[BTN.l2] === "aim" && this.release(BTN.l2);
    this.running = false;
    this.centred = this.crossFree = false;
    this.mode = mode;
    if (mode === "map") padLeave(this.panels);
  }

  private press(b: number): void {
    const { g, mode } = this;
    if (mode === "panel") {
      if (b === BTN.south) padPress(this.panels);
      else if (b === BTN.east || b === BTN.menu) padClose(this.panels);
      return;
    }
    if (mode === "map" && b === BTN.south) return padReached(this.panels) ? padPress(this.panels) : g.pickOnMap();
    if (mode === "map" && b === BTN.west) return g.teleportOnMap();
    if (mode === "gun") {
      if (b === BTN.r2) return void g.guns.fireOnce();
      if (b === BTN.r3) return g.guns.secondary();
      if (b === BTN.l2) {
        this.held[b] = "aim";
        return g.guns.aimButton(true);
      }
      if (b === BTN.l3) g.guns.setBreath(true);
    }
    if (movesBody(mode) && mode !== "camera") {
      const invite = g.invite();
      const call = invite === "call";
      const answer =
        b === BTN.right ? (call ? "Enter" : "KeyU") : b === BTN.left ? (call ? "Backspace" : "KeyK") : b === BTN.up && invite === "meet" ? "KeyB" : null;
      if (answer && invite) return this.hold(b, answer);
      if (b === BTN.right) {
        this.held[b] = HOLD_TALK;
        return g.talk(true);
      }
      if (b === BTN.l3) this.running = !this.running;
    }
    const code = keyFor(mode, b);
    if (code) this.hold(b, code);
  }

  private hold(b: number, code: string): void {
    this.held[b] = code;
    send(code, true);
  }

  private release(b: number): void {
    const what = this.held[b];
    this.held[b] = null;
    if (what === HOLD_TALK) this.g.talk(false);
    else if (what === "aim") this.g.guns.aimButton(false);
    else if (what) send(what, false);
    if (b === BTN.l3 && this.mode === "gun") this.g.guns.setBreath(false);
  }

  private walk(pushed: number, gas: number, brake: number): void {
    const { mode, stick, move, g } = this;
    const keys = stickKeysOf(mode);
    this.steer(0, keys && Math.abs(move.x) > STICK_KEY ? (keys[move.x > 0 ? BTN.right : BTN.left] ?? null) : null);
    this.steer(1, keys && Math.abs(move.y) > STICK_KEY ? (keys[move.y > 0 ? BTN.down : BTN.up] ?? null) : null);
    if (!pushed) this.running &&= !!this.was[BTN.l3];
    stick.x = this.throughCentre(0, move.x);
    stick.y = mode === "drive" ? gas - brake : -this.throughCentre(1, move.y);
    stick.run = this.running || (mode === "mount" && gas > PRESSED);
    if (mode === "mount" && stick.run && !stick.y) stick.y = 1;
    const active = movesBody(mode) && (stick.x !== 0 || stick.y !== 0 || stick.run);
    if (active) g.controls.stick = stick;
    else if (g.controls.stick === stick) g.controls.stick = null;
  }

  /** A quick flick from side to side rests in the middle until the game has read it: a trick in the air starts only once the stick was let go. */
  private throughCentre(axis: 0 | 1, now: number): number {
    const { sampled } = this.g.controls;
    if (this.pushedTo[axis] && this.pushedTo[axis] * now <= 0) this.crossedAt[axis] = sampled;
    this.pushedTo[axis] = now;
    return this.crossedAt[axis] === sampled ? 0 : now;
  }

  private steer(axis: 0 | 1, code: string | null): void {
    const was = this.stickKeys[axis];
    if (was === code) return;
    this.stickKeys[axis] = code;
    if (was) send(was, false);
    if (code) send(code, true);
  }

  private crossWay(): number {
    for (let b: number = BTN.up; b <= BTN.right; b++) if (this.was[b]) return this.crossFree ? b : -1;
    this.crossFree = true;
    return -1;
  }

  private point(pushed: number, looked: number, dt: number, zoom: number): void {
    const { mode, g, move, look } = this;
    let way = -1;
    if (!pushed) this.centred = true;
    const moved = this.centred ? pushed : 0;
    const by = looked > STICK_KEY || looked > moved ? look : move;
    const far = by === look ? looked : moved;
    if (mode === "wheel" || mode === "choice") {
      if (far > STICK_KEY) mode === "wheel" ? g.aimWheel(by.x, by.y) : g.aimChoice(by.x, by.y);
    } else if (mode === "map") {
      if (far) {
        padLeave(this.panels);
        g.panMap(-by.x * MAP_PX_S * dt, -by.y * MAP_PX_S * dt);
      }
      if (zoom) g.zoomMap(Math.exp(-zoom * MAP_ZOOM_S * dt));
      way = this.crossWay();
    } else if (stepsByStick(mode)) {
      way = moved ? directionOf(move.x, move.y) : -1;
      if (way < 0) way = this.crossWay();
      if (mode === "panel" && look.y) padScroll(this.panels, look.y * SCROLL_PX_S * dt);
    } else if (gameAimSpeed(mode)) {
      const px = gameAimSpeed(mode) * lookCurve(far) * dt;
      if (far) g.aimGame(by.x * px, by.y * px);
    } else if (looked) {
      const px = LOOK_PX_S * lookCurve(looked) * dt * (mode === "gun" && g.guns.aim > PRESSED ? AIM_LOOK : 1);
      g.controls.mouseDX += look.x * px;
      g.controls.mouseDY += look.y * px;
    }
    if (!this.steps.step(way, dt)) return;
    if (mode === "panel" || mode === "map")
      padMove(this.panels, way === BTN.right ? 1 : way === BTN.left ? -1 : 0, way === BTN.down ? 1 : way === BTN.up ? -1 : 0);
    else if (!this.held[way]) {
      const code = keyFor(mode, way);
      if (code) send(code, true), send(code, false);
    }
  }
}

function send(code: string, down: boolean): void {
  const typing = document.activeElement;
  // on the body, like a real key: an event sent to the window itself skips the capture order the menus rely on
  const to = typing && isTextField(typing) && (code === "Escape" || code === "Enter") ? typing : document.body;
  const key = code === "Space" ? " " : code;
  to.dispatchEvent(new KeyboardEvent(down ? "keydown" : "keyup", { code, key, bubbles: true, cancelable: true }));
}
