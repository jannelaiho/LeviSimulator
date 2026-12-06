// Graphics quality tiers (Low / Medium / High / Auto), persisted in localStorage.
// Auto picks a tier from the GPU string, then a short frame-time probe once gameplay starts.
import { LOW_END, TOUCH } from "../ui/device"; // (mobile)
import { addSettingToggle } from "../ui/audioSettings"; // (style)
import { stylePrefs } from "./style"; // (style)

export type Tier = "low" | "medium" | "high";
export type TierSetting = Tier | "auto";

export interface TierSpec {
  /** max device pixel ratio */
  dpr: number;
  /** HDR render target + bloom + grade (else direct render) */
  post: boolean;
  bloom: boolean;
  /** MSAA samples on the HDR target */
  msaa: number;
  /** directional shadow map size, 0 = no shadows */
  shadow: number;
  /** half-size (m) of the shadow box around the player */
  shadowRange: number;
  /** view-distance multiplier for yard props (yards.ts: 280 / 750 / 450 m at 1) */
  yardRange: number;
  /** (style) screen-space AO resolution scale (0 = off, 0.5 = half res) */
  ao: number;
  /** (style) ink outlines in post */
  outlines: boolean;
  /** (style) toon ramp + character rim light (shader-only, nearly free) */
  styleLight: boolean;
  /** (style) layered snowfall: big soft flakes near the lens */
  nearSnow: boolean;
}

export const TIERS: Record<Tier, TierSpec> = {
  // (style) ao / outlines / styleLight / nearSnow: High only for now (Low / Medium / phones look and run as before)
  low: { dpr: 1, post: false, bloom: false, msaa: 0, shadow: 0, shadowRange: 0, yardRange: 0.5, ao: 0, outlines: false, styleLight: false, nearSnow: false },
  medium: {
    dpr: 1.25,
    post: true,
    bloom: true,
    msaa: 4,
    shadow: 1024,
    shadowRange: 45,
    yardRange: 0.8,
    ao: 0,
    outlines: false,
    styleLight: false,
    nearSnow: false,
  },
  high: { dpr: 1.5, post: true, bloom: true, msaa: 4, shadow: 2048, shadowRange: 70, yardRange: 1, ao: 0.5, outlines: true, styleLight: true, nearSnow: true },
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
    return TIERS[this.tier];
  }

  onChange(fn: Listener): void {
    this.listeners.push(fn);
  }

  set(s: TierSetting): void {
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

  /** Remembered probe result, else a guess from the GPU string. */
  private autoGuess(): Tier {
    if (LOW_END) return "low"; // (mobile) phones / iOS / ≤ 4 GB: Low + the phone budget (render/budget.ts)
    const saved = localStorage.getItem(AUTO_KEY);
    if (saved === "low" || saved === "medium" || saved === "high") return saved;
    const g = gpuGuess();
    if (TOUCH && g === "high") return "medium"; // (mobile) phones / tablets start at Medium; the probe can drop to Low
    return g;
  }

  // ---- frame-time probe (auto only): call every frame while playing
  private probeT = 0;
  private probeN = 0;
  private probeSum = 0;
  private probeDone = false;
  probe(dtMs: number, active: boolean): void {
    if (this.probeDone || this.setting !== "auto" || !active) return;
    this.probeT += dtMs;
    if (this.probeT < 2500) return; // let shaders compile / caches warm first
    if (dtMs > 200) return; // hitch
    this.probeSum += dtMs;
    if (++this.probeN < 150) return;
    const avg = this.probeSum / this.probeN;
    this.probeN = 0;
    this.probeSum = 0;
    let t = this.tier;
    if (avg > 36)
      t = t === "high" ? "medium" : "low"; // ~30 fps is fine; only step down below ~28 fps
    else if (avg < 22 && t === "medium" && localStorage.getItem(AUTO_KEY) !== "medium" && !TOUCH)
      t = "high"; // (mobile) never auto-raise on battery
    else this.probeDone = true;
    console.info(`[gfx] auto probe ${avg.toFixed(1)} ms -> ${t}`);
    localStorage.setItem(AUTO_KEY, t);
    if (t === this.tier) this.probeDone = true;
    this.apply(t);
    this.probeT = 1500; // re-measure the new tier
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

/** Add a "Graphics" select row to the Sound & settings panel (if mounted). */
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
  box.prepend(l);
  // (style) player switches for the stylised render layer (render/style.ts); Low has no outlines to turn off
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

/**
 * (hdport) High-only world detail: extra building trim, ploughed-road ground and snow-loaded trees.
 * Never on touch devices (phones keep their look and cost) and off under `?hd` (that slice has its own models).
 */
export function hiDetail(): boolean {
  return quality.tier === "high" && !TOUCH && !(typeof location !== "undefined" && new URLSearchParams(location.search).has("hd"));
}
