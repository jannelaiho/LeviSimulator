import { baseTemp, eventAt, eventOfDay, fmtTemp, forcedEvent, forecastLine, stillNight, WARN_LEAD, type WxEvent, type WxKind } from "./events";
import { seasonFrame } from "../season";
import { lightNight } from "../season/evening";
import { eveBustle, EVE_SHUT_H } from "../season/christmasEve";
import { clearSkies } from "../season/firstSunrise";
import { worldMinutes } from "../net/worldClock";
import { stillness } from "../coldspot/rules";
import type { SimState } from "../sim/types";
import type { LiftData } from "../types";
import { wx, wxBareU, wxPowderU } from "./state";
import { liveWx } from "./live";
export { wx } from "./state";

const NAMES: Record<WxKind | "powder", string> = { blizzard: "Blizzard", cold: "Cold snap", bluebird: "Bluebird day", powder: "Fresh powder" };

let forced: WxEvent | null = null;
let forcedKind: WxKind | "powder" | null = null;
let urlChecked = false;
let calm = false;
let toastKey = "";
let warnKey = "";
let lastDay = -1;
let lastDate = "";
let debugMounted = false;

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
const sm = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

export function worldNow(s: SimState, wallMs: number): number {
  if (s.clockShared) {
    const clock = typeof window !== "undefined" ? (window as { __leviClock?: { debugOffsetMs?: number } }) : null;
    const dbg = clock?.__leviClock?.debugOffsetMs ?? 0;
    const w = worldMinutes(wallMs + dbg);
    const k = Math.round((w - s.time) / 1440);
    return s.time + k * 1440;
  }
  return s.time;
}

export const stillNightNow = (s: SimState, wallMs: number): number => (calm ? 0 : stillNight(worldNow(s, wallMs)));

export function forceWx(kind: WxKind | "powder" | null, now = wx.now, lead?: number): void {
  forcedKind = kind;
  if (!kind) forced = null;
  else if (kind === "powder") {
    const f = forcedEvent("blizzard", now - 300, 0);
    forced = { ...f, warn: now - 300, start: now - 300, end: now - 1, powderEnd: now + 600 };
  } else forced = forcedEvent(kind, now, lead ?? (kind === "blizzard" ? WARN_LEAD + 2 : 0));
  toastKey = warnKey = "";
}

interface AmbientIn {
  snow: number;
  cloud: number;
  activity: number;
  windX: number;
  windZ: number;
}

type LiveWx = ReturnType<typeof eventAt>;
type SeasonFrame = ReturnType<typeof seasonFrame>;

function applyUrlForce(now: number): void {
  if (!urlChecked && typeof location !== "undefined") {
    urlChecked = true;
    const q = new URLSearchParams(location.search);
    const k = q.get("wx");
    if (k === "calm") calm = true;
    else if (k === "blizzard" || k === "cold" || k === "bluebird" || k === "powder") forceWx(k, now, q.has("wxlead") ? Number(q.get("wxlead")) : undefined);
  }
}

function mountDebug(): void {
  if (!debugMounted && typeof window !== "undefined" && (import.meta.env.DEV || location.search.includes("debug"))) {
    debugMounted = true;
    Object.assign(window, {
      __leviWx: {
        wx,
        force: (k: WxKind | "powder" | null, lead?: number) => {
          calm = false;
          forceWx(k, wx.now, lead);
        },
        get calm() {
          return calm;
        },
        set calm(v: boolean) {
          calm = v;
        },
        get forced() {
          return forcedKind;
        },
        next: (kind: WxKind, from = Math.floor(wx.now / 1440) + 1) => {
          for (let d = from; d < from + 400; d++) {
            const e = eventOfDay(d, wx.season.id);
            if (e && e.kind === kind) return e;
          }
          return null;
        },
      },
    });
  }
}

function blendAmbient(w: AmbientIn, kind: WxKind | "powder" | null, k: number, live: LiveWx, now: number): void {
  if (kind === "blizzard") {
    w.snow = lerp(w.snow, 1, k);
    w.cloud = lerp(w.cloud, 1, k);
    const len = Math.hypot(w.windX, w.windZ) || 1;
    const gust = 11 + 3 * Math.sin(now * 0.9) * Math.sin(now * 0.37);
    w.windX = lerp(w.windX, (w.windX / len) * gust, k);
    w.windZ = lerp(w.windZ, (w.windZ / len) * gust, k);
    w.activity *= 1 - k;
  } else if (kind === "cold") {
    w.snow *= 1 - k;
    w.cloud *= 1 - k;
    w.windX *= 1 - 0.9 * k;
    w.windZ *= 1 - 0.9 * k;
    w.activity = lerp(w.activity, Math.max(w.activity, 0.9), k);
  } else if (kind === "bluebird") {
    w.snow *= 1 - k;
    w.cloud *= 1 - k;
    w.windX *= 1 - 0.7 * k;
    w.windZ *= 1 - 0.7 * k;
  } else if (kind === "powder") {
    w.snow *= 0.3;
    w.cloud *= 0.6;
  } else if (live?.phase === "warning" && live.ev.kind === "blizzard") {
    const t = clamp01((now - live.ev.warn) / WARN_LEAD);
    w.cloud = lerp(w.cloud, 0.9, t);
    w.snow = lerp(w.snow, 0.35, t * t);
  }
}

function setDerived(sea: SeasonFrame, w: AmbientIn, live: LiveWx, kind: WxKind | "powder" | null, k: number, now: number, hour: number, temp: number): void {
  wx.daylight = Math.max(kind === "bluebird" ? k : 0, Math.min(1, sea.daylight * 1.6) * (1 - w.cloud * 0.55));
  wx.dayLen = sea.daylight;
  wx.sunNoon = sea.sun.noon;
  wx.sunHalf = sea.sun.half;
  wx.sunElev = sea.sun.maxElev;

  wx.upperClosed = !!live && live.ev.kind === "blizzard" && (live.phase === "on" || live.phase === "easing");
  wx.closingIn = live?.phase === "warning" && live.ev.kind === "blizzard" ? Math.max(0, Math.ceil(live.ev.start - now)) : null;

  const afternoon = sm((hour - 11.5) / 2) * (1 - sm((hour - 18) / 2));
  wx.slush = clamp01((temp + 1) / 4) * afternoon;
  wx.ice = sea.id === "spring" || sea.id === "vappu" ? clamp01((-temp - 2) / 6) * (1 - afternoon) * sm((12 - hour) / 3) : 0;
  wx.powder = kind === "blizzard" ? k : kind === "powder" ? wx.k : 0;
  wxPowderU.value = wx.powder;
  wxBareU.value = 1 - sea.snowCover;
  let mu = 1;
  mu *= 1 + 2.2 * wx.powder;
  if (kind === "bluebird") mu *= 1 - 0.25 * k;
  if (kind === "cold") mu *= 1 + 0.35 * k;
  mu *= 1 + 1.6 * wx.slush;
  mu *= 1 - 0.3 * wx.ice;
  wx.skiMu = mu;
  wx.traffic = kind === "blizzard" ? lerp(1, 0.55, k) : kind === "powder" ? 0.8 : kind === "cold" ? 0.92 : 1;
  wx.barFill = kind === "blizzard" ? 1 + 0.7 * k : kind === "cold" ? 1 + 0.35 * k : kind === "bluebird" && hour > 10 && hour < 17 ? 0.8 : 1;
  wx.barFill *= sea.crowd * (sea.christmasEve ? eveBustle(now) : 1);
  wx.wildlife = kind === "blizzard" ? 1 - k : kind === "cold" ? 1 - 0.5 * k : 1;
  wx.carSnow = kind === "blizzard" ? 1 + 9 * k : 1;
  wx.carFrost = kind === "cold" ? 1 + 4 * k : 1;
  wx.windGain = 1 + 3.2 * (kind === "blizzard" ? k : 0) - 0.7 * (kind === "cold" ? k : 0);
  wx.squeak = kind === "cold" ? k > 0.3 : temp < -22;
}

function tickBattery(s: SimState, dt: number, temp: number): void {
  const outside = !s.interior && s.player.mode !== "inside";
  if (outside && temp < -20) wx.battery = Math.max(0, wx.battery - dt * (-temp - 18) * 0.012);
  else if (!outside) wx.battery = Math.min(100, wx.battery + dt * 0.6);
  else if (wx.battery < 5) wx.battery += dt * 0.05;
}

function announce(s: SimState, live: LiveWx, kind: WxKind | "powder" | null, now: number): void {
  if (live && live.phase === "warning" && live.ev.kind === "blizzard") {
    const left = live.ev.start - now;
    const step = left <= 10 ? "10" : left <= WARN_LEAD ? "30" : "";
    const key = `${live.ev.day}:${live.ev.start}:${step}`;
    if (step && key !== warnKey) {
      warnKey = key;
      s.events.push({
        text:
          step === "10"
            ? "📢 Lift announcement: upper lifts closing in 10 minutes, blizzard incoming. Riders on the lifts will be brought up."
            : "📢 Blizzard warning: upper lifts close in 30 minutes. The lower lifts keep running for now.",
        kind: "info",
      });
    }
  }
  if (kind && kind !== "powder" && live && live.phase === "on") {
    const key = `${live.ev.kind}:${live.ev.start}`;
    if (key !== toastKey) {
      toastKey = key;
      const t =
        kind === "blizzard"
          ? "🌨️ BLIZZARD. Upper lifts closed, the wind is horizontal and so is the snow. Bars are filling up."
          : kind === "cold"
            ? "🥶 Cold snap: −30 °C. Your nostrils freeze shut on the first breath. Crystal clear: aurora tonight."
            : "☀️ Bluebird day! Not a cloud, the sun skims the fells. Everyone is out. Sunscreen is a joke until it isn't.";
      s.events.push({ text: t, kind: kind === "blizzard" ? "bad" : "good" });
    }
  }
}

export function wxFrame(s: SimState, dt: number, wallMs: number, w: AmbientIn, active: boolean): void {
  const sea = seasonFrame(wallMs, dt);
  wx.season = sea;
  const now = worldNow(s, wallMs);
  wx.now = now;
  applyUrlForce(now);
  mountDebug();
  const day = Math.floor(now / 1440) + 1;
  if (day !== lastDay || sea.dateKey !== lastDate) {
    lastDay = day;
    lastDate = sea.dateKey;
    wx.today = forecastLine(day, sea.id);
    wx.tomorrow = forecastLine(day + 1, sea.id);
  }
  const live = !calm ? eventAt(now, sea.id, forced) : null;
  const kind = live ? (live.phase === "powder" ? "powder" : live.phase === "warning" ? null : live.ev.kind) : null;
  wx.ev = live?.ev ?? null;
  wx.phase = live?.phase ?? null;
  wx.kind = kind;
  wx.k = live ? (live.phase === "powder" ? live.k : live.k) : 0;
  const k = kind && kind !== "powder" ? wx.k : 0;
  const hour = (((now % 1440) + 1440) % 1440) / 60;

  let temp = baseTemp(now, sea.id);
  if (liveWx.data && liveWx.blend > 0) temp = lerp(temp, liveWx.data.tempC, liveWx.blend);
  if (kind === "cold") temp = lerp(temp, -30 - 3 * Math.cos(((hour - 14) / 24) * Math.PI * 2), k);
  if (kind === "blizzard") temp = lerp(temp, -7, k);
  if (kind === "bluebird") temp = lerp(temp, -11 + 3 * sm((hour - 10) / 4), k);
  wx.tempC = temp;

  blendAmbient(w, kind, k, live, now);
  if (sea.firstSunrise && !forced) {
    const murk = 1 - clearSkies(hour);
    w.snow *= murk;
    w.cloud *= murk;
  }
  wx.windMs = Math.hypot(w.windX, w.windZ);
  if (wx.windMs > 1e-3) (wx.windX = w.windX / wx.windMs), (wx.windZ = w.windZ / wx.windMs);

  setDerived(sea, w, live, kind, k, now, hour, temp);
  wx.still = stillness(w.cloud, wx.windMs, hour, wx.daylight);
  wx.hereC = s.interior ? temp : temp + wx.hereOffset;

  if (!active) return;
  tickBattery(s, dt, wx.hereC);
  announce(s, live, kind, now);
}

export function trafficSpeedAt(now: number): number {
  const live = !calm ? eventAt(now, wx.season.id, forced) : null;
  const kind = live ? (live.phase === "powder" ? "powder" : live.phase === "warning" ? null : live.ev.kind) : null;
  const k = live?.k ?? 0;
  return kind === "blizzard" ? lerp(1, 0.55, k) : kind === "powder" ? 0.8 : kind === "cold" ? 0.92 : 1;
}

export function trafficCrowdAt(now: number): number {
  const live = !calm ? eventAt(now, wx.season.id, forced) : null;
  const kind = live ? (live.phase === "powder" ? "powder" : live.phase === "warning" ? null : live.ev.kind) : null;
  const k = kind && kind !== "powder" ? (live?.k ?? 0) : 0;
  let m = wx.season.crowd;
  if (kind === "blizzard") m *= 1 - 0.4 * k;
  else if (kind === "cold") m *= 1 - 0.45 * k;
  else if (kind === "bluebird") m *= 1 + 0.25 * k;
  if (wx.season.christmasEve) m *= eveBustle(now);
  return m;
}

export function wxCrowd(what: "ped" | "ski" | "traffic"): number {
  const k = wx.kind && wx.kind !== "powder" ? wx.k : 0;
  let m = wx.season.crowd;
  if (wx.kind === "blizzard") m *= what === "ski" ? 1 - 0.85 * k : what === "ped" ? 1 - 0.5 * k : 1 - 0.4 * k;
  else if (wx.kind === "cold") m *= what === "ski" ? 1 - 0.4 * k : 1 - 0.45 * k;
  else if (wx.kind === "bluebird") m *= what === "ski" ? 1 + 0.6 * k : 1 + 0.25 * k;
  else if (wx.kind === "powder") m *= what === "ski" ? 1.3 : 1;
  if (wx.season.christmasEve && what !== "ski") m *= eveBustle(wx.now);
  return m;
}

interface LiftInfo {
  top: number;
  bottom: number;
  upper: boolean;
  early: boolean;
  seg: number[];
}
const liftInfo = new Map<string, LiftInfo>();
let liftList: LiftData[] = [];
let heightAt: ((x: number, z: number) => number) | null = null;
export const UPPER_TOP_M = 440;

export function wxBindWorld(lifts: LiftData[], h: (x: number, z: number) => number): void {
  liftList = lifts;
  heightAt = h;
  liftInfo.clear();
}

function info(l: LiftData): LiftInfo {
  let i = liftInfo.get(l.id);
  if (!i) {
    const a = l.points[0],
      b = l.points[l.points.length - 1];
    const top = heightAt ? heightAt(b[0], b[1]) : 0;
    const bottom = heightAt ? heightAt(a[0], a[1]) : 0;
    const len = l.points.reduce((acc, p, j) => (j ? acc + Math.hypot(p[0] - l.points[j - 1][0], p[1] - l.points[j - 1][1]) : 0), 0);
    let h = 0;
    for (let j = 0; j < l.id.length; j++) h = (h * 31 + l.id.charCodeAt(j)) >>> 0;
    const early = l.type === "gondola" || len > 1100 || h % 5 === 0;
    const seg: number[] = [];
    for (const p of l.points) seg.push(p[0], p[1]);
    i = { top, bottom, upper: top > UPPER_TOP_M && l.type !== "magic_carpet", early, seg };
    liftInfo.set(l.id, i);
  }
  return i;
}

export function liftClosedReason(l: LiftData): string | null {
  const i = info(l);
  if (wx.upperClosed && i.upper) return `${l.name} is closed: blizzard on the upper fell (wind over 20 m/s at the top). The lower lifts are running.`;
  if (wx.season.id === "early" && wx.season.snowCover < 0.6 && !i.early)
    return `${l.name} isn't open yet: early season, not enough snow. The gondola and the main lifts are running.`;
  return null;
}
export function liftGateNote(l: LiftData): string {
  if (wx.closingIn !== null && info(l).upper) return ` (closes in ${wx.closingIn} min: blizzard)`;
  return liftClosedReason(l) ? " (closed)" : "";
}

export function npcLiftClosedAt(x: number, z: number): boolean {
  if (!wx.upperClosed && wx.season.id !== "early") return false;
  for (const l of liftList) {
    if (!liftClosedReason(l)) continue;
    const s = info(l).seg;
    for (let j = 2; j < s.length; j += 2) {
      const ax = s[j - 2],
        az = s[j - 1],
        bx = s[j],
        bz = s[j + 1];
      const dx = bx - ax,
        dz = bz - az,
        L = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L));
      if (Math.hypot(ax + dx * t - x, az + dz * t - z) < 12) return true;
    }
  }
  return false;
}

export function tourWeatherBlock(id: string): string | null {
  if (id === "aurora" && lightNight(wx.season.sun)) return "No aurora hunt now: the nights are too light. Aila is asleep, with the curtains taped shut.";
  if (wx.kind === "blizzard" && wx.k > 0.2) return "Cancelled: blizzard. The dogs refuse and the guide agrees with the dogs. Come back when it has blown over.";
  if (wx.phase === "warning" && wx.ev?.kind === "blizzard") return "Not now: a blizzard is coming in. The guides are tying everything down.";
  return null;
}

export function wxPhoneLine(): string {
  const t = fmtTemp(wx.hereC);
  const now =
    wx.kind === "blizzard"
      ? "🌨️ Blizzard"
      : wx.kind === "cold"
        ? "🥶 Cold snap"
        : wx.kind === "bluebird"
          ? "☀️ Bluebird"
          : wx.kind === "powder"
            ? "❄️ Fresh powder"
            : wx.closingIn !== null
              ? `⚠️ Blizzard in ${wx.closingIn} min`
              : "";
  return `${now ? now + " · " : ""}${t}${liveWx.blend > 0.5 ? " (live)" : ""} · Tomorrow: ${wx.tomorrow}`;
}

export function wxPanelLines(): string[] {
  const out: string[] = [];
  if (wx.upperClosed) out.push("⛔ Upper lifts closed (blizzard)");
  else if (wx.closingIn !== null) out.push(`⚠️ Upper lifts close in ${wx.closingIn} min (blizzard)`);
  out.push(`🌡️ Now ${fmtTemp(wx.tempC)} · Today: ${wx.today}`);
  out.push(`Tomorrow: ${wx.tomorrow}`);
  if (wx.season.id !== "kaamos" || wx.season.offSeason) out.push(`📅 ${wx.season.name}`);
  if (wx.season.id === "nye") out.push("🎆 Every midnight: New Year countdown on the square, fireworks over the front slope (rockets at Raketti-Rasse)");
  else if (wx.season.christmasEve) out.push(`🕯️ Christmas peace from noon, the market shuts at ${EVE_SHUT_H}`);
  else if (wx.season.xmas >= 0.75) out.push("🎄 Christmas market on the square 10–21, tonttu elves with gifts");
  if (wx.season.soupDay) out.push(`🥣 Thursday: pea soup and pancake at the lunch places${wx.season.christmasEve ? ` until ${EVE_SHUT_H}` : ""}`);
  return out;
}

export { NAMES as WX_NAMES };
