import { dropNote, readNote, writeNote } from "../deviceNote";
import { LOW_END, TOUCH } from "../ui/device";
import { addSettingToggle, settingGroup } from "../ui/settingToggle";
import { adaptiveQuiet, EARLY_FPS, quietDpr } from "./adaptiveQuiet";
import { PaceWatch } from "./paceWatch";
import { stylePrefs } from "./style";
import { forgetSmoothTrouble } from "./smoothEdges";
import { FPS_CHOICES, type FpsChoice, frameCap } from "./frameCap";

export type Tier = "low" | "medium" | "high";
export type TierSetting = Tier | "auto";

export interface TierSpec {
  dpr: number;
  post: boolean;
  bloom: boolean;
  msaa: number;
  shadow: number;
  shadowRange: number;
  shadowRadius: number;
  aniso: number;
  yardRange: number;
  ao: number;
  outlines: boolean;
  styleLight: boolean;
  nearSnow: boolean;
}

export const TIERS: Record<Tier, TierSpec> = {
  low: {
    dpr: 1,
    post: false,
    bloom: false,
    msaa: 0,
    shadow: 0,
    shadowRange: 0,
    shadowRadius: 0,
    aniso: 1,
    yardRange: 0.5,
    ao: 0,
    outlines: false,
    styleLight: false,
    nearSnow: false,
  },
  medium: {
    dpr: 1.25,
    post: true,
    bloom: true,
    msaa: 4,
    shadow: 1024,
    shadowRange: 45,
    shadowRadius: 2.5,
    aniso: 1,
    yardRange: 0.8,
    ao: 0,
    outlines: false,
    styleLight: false,
    nearSnow: false,
  },
  high: {
    dpr: 1.5,
    post: true,
    bloom: true,
    msaa: 4,
    shadow: TOUCH ? 2048 : 4096,
    shadowRange: 70,
    shadowRadius: TOUCH ? 2.5 : 4,
    aniso: 8,
    yardRange: 1,
    ao: 0.5,
    outlines: true,
    styleLight: true,
    nearSnow: true,
  },
};

const KEY = "levisim.gfx";
const AUTO_KEY = "levisim.gfx.auto";
const AUTO_TOP_KEY = "levisim.gfx.auto.top";
const AUTO_FAILS_KEY = "levisim.gfx.auto.fails";

const ORDER: readonly Tier[] = ["low", "medium", "high"];
const SLOW_WINDOWS_TO_LOWER = 3;
export const RAISE_AFTER_MS = 5 * 60_000;

const isTier = (s: string | null): s is Tier => s === "low" || s === "medium" || s === "high";

type Listener = (t: Tier) => void;

class Quality {
  setting: TierSetting;
  tier: Tier;
  private listeners: Listener[] = [];
  private readonly pace = new PaceWatch();
  private judged = readNote(AUTO_KEY) !== null;
  private earned: Tier | null = null;

  constructor() {
    const s = readNote(KEY);
    this.setting = isTier(s) ? s : "auto";
    this.tier = this.setting === "auto" ? this.autoGuess() : this.setting;
    // looking at the card stops the picture for a moment, so not first when a raise is due during play
    if (this.setting === "auto" && !LOW_END && this.tier !== "high") deviceGuess();
  }

  get spec(): TierSpec {
    return TIERS[this.tier];
  }

  get dpr(): number {
    return quietDpr(this.spec.dpr, adaptiveQuiet.step);
  }

  onChange(fn: Listener): void {
    this.listeners.push(fn);
  }

  onScale(fn: () => void): void {
    adaptiveQuiet.onChange(fn);
  }

  set(s: TierSetting): void {
    adaptiveQuiet.reset();
    forgetSmoothTrouble();
    this.setting = s;
    writeNote(KEY, s);
    this.pace.restart();
    this.earned = null;
    if (s === "auto") {
      for (const key of [AUTO_KEY, AUTO_TOP_KEY, AUTO_FAILS_KEY]) dropNote(key);
      this.judged = false;
    }
    this.apply(s === "auto" ? this.autoGuess() : s);
  }

  private apply(t: Tier): void {
    if (t === this.tier) return;
    this.tier = t;
    console.info("[gfx] quality", t);
    for (const f of this.listeners) f(t);
  }

  private autoGuess(): Tier {
    if (LOW_END) return "low";
    const saved = readNote(AUTO_KEY);
    return isTier(saved) ? saved : deviceGuess();
  }

  /** Call once per drawn frame. `active` is false while a menu, a loading screen or another window has the player's attention. */
  watchPace(elapsedMs: number, active: boolean, limit: number): void {
    if (LOW_END || this.setting !== "auto") return;
    if (!active) return this.pace.rest();
    if (!this.pace.sample(elapsedMs, limit)) return;
    if (!this.judged) {
      if (limit === 0 || limit >= EARLY_FPS) this.judgeFirst(limit);
      else this.pace.steadyMs = 0;
    }
    if (this.pace.slowWindows >= SLOW_WINDOWS_TO_LOWER) this.lower();
    else if (!this.earned && this.pace.steadyMs >= RAISE_AFTER_MS * 2 ** Math.max(0, fails() - 1)) this.earnRaise();
  }

  /** Changing the level stops the picture for a moment, so a level that was earned back waits for a time when nobody sees it. */
  raiseUnseen(): void {
    if (!this.earned) return;
    const t = this.earned;
    this.earned = null;
    this.pace.restart();
    this.apply(t);
  }

  private judgeFirst(limit: number): void {
    this.judged = true;
    const uncapped = limit === 0 || limit >= 60;
    const raise = this.tier === "medium" && !TOUCH && uncapped && this.pace.steadyMs > 0;
    writeNote(AUTO_KEY, raise ? "high" : this.tier);
    if (!raise) return;
    this.pace.restart();
    this.apply("high");
  }

  private lower(): void {
    const at = ORDER.indexOf(this.tier);
    if (at === 0) return;
    this.judged = true;
    if (at > hadRank()) writeNote(AUTO_TOP_KEY, this.tier);
    writeNote(AUTO_FAILS_KEY, String(fails() + 1));
    writeNote(AUTO_KEY, ORDER[at - 1]);
    this.earned = null;
    this.pace.restart();
    this.apply(ORDER[at - 1]);
  }

  private earnRaise(): void {
    const next = ORDER.indexOf(this.tier) + 1;
    this.pace.steadyMs = 0;
    if (next >= ORDER.length || (next > hadRank() && next > ORDER.indexOf(deviceGuess()))) return;
    this.earned = ORDER[next];
    writeNote(AUTO_KEY, this.earned);
  }
}

function fails(): number {
  return Math.max(0, Math.floor(Number(readNote(AUTO_FAILS_KEY)) || 0));
}

/** The best level this device has been lowered from, -1 for none. */
function hadRank(): number {
  return ORDER.indexOf(readNote(AUTO_TOP_KEY) as Tier);
}

let guessed: Tier | null = null;

function deviceGuess(): Tier {
  guessed ??= gpuGuess();
  return TOUCH && guessed === "high" ? "medium" : guessed;
}

function gpuGuess(): Tier {
  try {
    const c = document.createElement("canvas");
    const gl = c.getContext("webgl2");
    if (!gl) return "low";
    const ext = gl.getExtension("WEBGL_debug_renderer_info");
    const name = String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)).toLowerCase();
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    if (/swiftshader|llvmpipe|software|basic render/.test(name)) return "low";
    if (/apple m\d|apple gpu|nvidia|geforce|rtx|radeon rx|radeon pro|arc/.test(name)) return "high";
    if (/intel|mali|adreno|powervr/.test(name)) return "medium";
    return "medium";
  } catch {
    return "medium";
  }
}

export const quality = new Quality();

export function mountQualitySetting(): void {
  const box = settingGroup("picture");
  if (!box || box.querySelector(".gfx-q")) return;
  const l = document.createElement("label");
  l.className = "gfx-q";
  l.textContent = "Graphics";
  const sel = document.createElement("select");
  const label = () => `Auto (${quality.tier[0].toUpperCase() + quality.tier.slice(1)})`;
  for (const [v, t] of [
    ["auto", label()],
    ["low", "Low"],
    ["medium", "Medium"],
    ["high", "High"],
  ]) {
    const o = document.createElement("option");
    o.value = v;
    o.textContent = t;
    sel.append(o);
  }
  sel.value = quality.setting;
  sel.addEventListener("change", () => quality.set(sel.value as TierSetting));
  quality.onChange(() => ((sel.options[0] as HTMLOptionElement).textContent = label()));
  l.append(sel);
  box.prepend(l, frameRateSetting());
  addSettingToggle(
    "picture",
    "Quiet mode: auto",
    () => adaptiveQuiet.enabled,
    (on) => adaptiveQuiet.setEnabled(on),
  );
  addSettingToggle(
    "picture",
    "Cap fast screens at 40 fps",
    () => frameCap.capFast,
    (on) => frameCap.setCapFast(on),
  );
  addSettingToggle(
    "picture",
    "Outlines",
    () => stylePrefs.outlines,
    (on) => stylePrefs.setOutlines(on),
  );
}

function frameRateSetting(): HTMLLabelElement {
  const l = document.createElement("label");
  l.className = "gfx-fps";
  l.textContent = "Frame rate";
  const sel = document.createElement("select");
  for (const v of FPS_CHOICES) {
    const o = document.createElement("option");
    o.value = String(v);
    o.textContent = v === 0 ? "Screen rate" : `${v} fps`;
    sel.append(o);
  }
  sel.value = String(frameCap.fps);
  sel.addEventListener("change", () => frameCap.set(Number(sel.value) as FpsChoice));
  l.append(sel);
  return l;
}

/** Phones and other weak devices on low graphics: the map of pistes, roads and paths goes to the graphics card at half size. The lamp light map does not: small pools of light would get weaker. */
export function smallGroundMap(): boolean {
  return LOW_END && quality.tier === "low";
}

export function hiDetail(): boolean {
  return quality.tier === "high" && !TOUCH && !(typeof location !== "undefined" && new URLSearchParams(location.search).has("hd"));
}
