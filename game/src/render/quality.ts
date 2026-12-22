import { CARTOON } from "./cartoon";
import { LOW_END, TOUCH } from "../ui/device";
import { addSettingToggle } from "../ui/settingToggle";
import { adaptiveQuiet, quietDpr } from "./adaptiveQuiet";
import { stylePrefs } from "./style";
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

const TOON_TIERS: Record<Tier, TierSpec> = {
  low: { ...TIERS.low, styleLight: true },
  medium: { ...TIERS.medium, styleLight: true },
  high: { ...TIERS.high, ao: 0, outlines: false },
};

const KEY = "levisim.gfx";
const AUTO_KEY = "levisim.gfx.auto";

type Listener = (t: Tier) => void;

class Quality {
  setting: TierSetting;
  tier: Tier;
  private listeners: Listener[] = [];

  constructor() {
    const s = (typeof localStorage !== "undefined" && localStorage.getItem(KEY)) || "auto";
    this.setting = s === "low" || s === "medium" || s === "high" ? s : "auto";
    this.tier = this.setting === "auto" ? this.autoGuess() : this.setting;
  }

  get spec(): TierSpec {
    return CARTOON ? TOON_TIERS[this.tier] : TIERS[this.tier];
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
    this.setting = s;
    localStorage.setItem(KEY, s);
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
    const saved = localStorage.getItem(AUTO_KEY);
    if (saved === "low" || saved === "medium" || saved === "high") return saved;
    const g = gpuGuess();
    if (TOUCH && g === "high") return "medium";
    return g;
  }

  private probeT = 0;
  private probeN = 0;
  private probeSum = 0;
  private probeDone = false;
  probe(dtMs: number, active: boolean): void {
    if (this.probeDone || this.setting !== "auto" || !active) return;
    this.probeT += dtMs;
    if (this.probeT < 2500) return;
    if (dtMs > 200) return;
    this.probeSum += dtMs;
    if (++this.probeN < 150) return;
    const avg = this.probeSum / this.probeN;
    this.probeN = 0;
    this.probeSum = 0;
    let t = this.tier;
    if (avg > 36) t = t === "high" ? "medium" : "low";
    else if (avg < 22 && t === "medium" && localStorage.getItem(AUTO_KEY) !== "medium" && !TOUCH)
      t = "high"; // never auto-raise on battery
    else this.probeDone = true;
    console.info(`[gfx] auto probe ${avg.toFixed(1)} ms -> ${t}`);
    localStorage.setItem(AUTO_KEY, t);
    if (t === this.tier) this.probeDone = true;
    this.apply(t);
    this.probeT = 1500;
  }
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
  const box = document.querySelector(".snd-panel .extra");
  if (!box || box.querySelector(".gfx-q")) return;
  const l = document.createElement("label");
  l.className = "gfx-q";
  l.textContent = "Graphics";
  const sel = document.createElement("select");
  sel.style.cssText = "background:#16233a;color:#e8f1ff;border:1px solid rgba(255,255,255,.25);border-radius:5px;padding:2px 4px;font:inherit";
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
    "Quiet mode: auto",
    () => adaptiveQuiet.enabled,
    (on) => adaptiveQuiet.setEnabled(on),
  );
  addSettingToggle(
    "Cap fast screens at 40 fps",
    () => frameCap.capFast,
    (on) => frameCap.setCapFast(on),
  );
  addSettingToggle(
    "Outlines",
    () => stylePrefs.outlines,
    (on) => stylePrefs.set("outlines", on),
  );
  addSettingToggle(
    "Stylised lighting",
    () => stylePrefs.lighting,
    (on) => stylePrefs.set("lighting", on),
  );
}

function frameRateSetting(): HTMLLabelElement {
  const l = document.createElement("label");
  l.className = "gfx-fps";
  l.textContent = "Frame rate";
  const sel = document.createElement("select");
  sel.style.cssText = "background:#16233a;color:#e8f1ff;border:1px solid rgba(255,255,255,.25);border-radius:5px;padding:2px 4px;font:inherit";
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

export function hiDetail(): boolean {
  return quality.tier === "high" && !TOUCH && !(typeof location !== "undefined" && new URLSearchParams(location.search).has("hd"));
}
