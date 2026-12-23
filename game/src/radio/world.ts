import type { SimState } from "../sim/types";
import { findTagged } from "../place/venues";
import type { World } from "../types";
import { fellY } from "../world/fell";
import { weather } from "../render/weather";
import { wx as air } from "../weather/state";
import { season as seasonNow } from "../season";
import { marketNews, marketStands } from "../season/market";
import { wantedOf } from "../sim/wanted";
import { mmToClock, auroraForecast, type Happening } from "../events/schedule";
import { COMPANY, COMPANY_SLOGAN, TOURS, hoursText } from "../../../places/levi/content/tours/defs";
import { onScore } from "../scores/report";
import { boardOf } from "../scores/boards";
import { venueStyle } from "../sim/venueStyle";
import { paletteFor } from "../audio/playlist";
import type { RadioWorld } from "./scripts";
import { doneEncounters } from "../events/done";
import { surpriseNews } from "./surprises";
import { place as placeConfig } from "../place/index.ts";

export interface RadioWiring {
  toast?: (t: string) => void;
  net?: {
    remotes?: {
      map: Map<
        number,
        {
          cur: { mode: string; veh: number; x: number; y: number; z: number; flags: number; interior?: string } | null;
          look?: { jacket?: { getHex(): number } };
        }
      >;
    };
    onScores?: (m: unknown[]) => void;
  };
  events?: { rules: { plan(day: number): Happening[] }; liftHold?(s: SimState): boolean };
  npcs?: { stats(): { reindeer: number; groomers: number }; deerCrash?: { hits: number } };
  jacket?: () => number | null;
  onCrash?: () => void;
}

type WxApi = () => {
  event: null | { kind: string; name: string; phase: string };
  tempC: number;
  windMs: number;
  today: string;
  tomorrow: string;
  upperLiftsClosed: boolean;
  closingInMin: number | null;
  season: { id: string };
};
let wxReport: WxApi | null = null;
const wxMods = import.meta.glob("../weather/report.ts");
for (const k in wxMods)
  void wxMods[k]()
    .then((m) => (wxReport = (m as { wxReport?: WxApi }).wxReport ?? null))
    .catch(() => undefined);

interface Logged {
  what: string;
  who: string;
  t: number;
}
const crashLog: Logged[] = [];
const crimeLog: Logged[] = [];
const resultLog: { what: string; value: string; who: string }[] = [];
const lostLog: string[] = [];
let lastReason = "";
let lastCrashes = -1;
let lastFlip = false;
let scoreHooked = false;
let wrapped: ((m: unknown[]) => void) | null = null;

const COLOURS: [number, string][] = [
  [0xc23a2c, "red"],
  [0xd8662a, "orange"],
  [0xff5a1f, "orange"],
  [0xd9a92e, "yellow"],
  [0x2e8cc0, "blue"],
  [0x24509e, "navy"],
  [0x3a8a58, "green"],
  [0xa8336a, "pink"],
  [0x5c3f96, "purple"],
  [0xe6e4de, "white"],
  [0x17807c, "teal"],
  [0x1c1f26, "black"],
  [0x2b3a52, "dark blue"],
  [0x8a2a2e, "maroon"],
  [0x46525e, "grey"],
  [0x3a4436, "khaki"],
  [0xb8ae98, "beige"],
];
export function colourName(hex: number): string {
  let best = "dark",
    bd = 1e9;
  const r = (hex >> 16) & 255,
    g = (hex >> 8) & 255,
    b = hex & 255;
  for (const [c, n] of COLOURS) {
    const d = ((c >> 16) & 255) - r,
      e = ((c >> 8) & 255) - g,
      f = (c & 255) - b;
    const dd = d * d + e * e + f * f;
    if (dd < bd) (bd = dd), (best = n);
  }
  return best;
}
const tourist = (w: RadioWiring) => {
  const j = w.jacket?.();
  return j === null || j === undefined ? "a tourist" : `a tourist in a${/^[aeiou]/.test(colourName(j)) ? "n" : ""} ${colourName(j)} jacket`;
};

const push = <T>(a: T[], x: T, n = 6) => {
  a.unshift(x);
  if (a.length > n) a.length = n;
};

/** Joining a room can set the clock back: news from ahead of it would be told as fresh once the clock gets there again. */
const forgetAhead = (log: Logged[], now: number): void => {
  while (log.length && log[0].t > now) log.shift();
};

export function watch(w: RadioWiring, s: SimState): void {
  forgetAhead(crashLog, s.time);
  forgetAhead(crimeLog, s.time);
  if (!scoreHooked) {
    scoreHooked = true;
    onScore((r) => {
      const b = boardOf(r.board);
      if (!b) return;
      const v = `${b.digits ? r.value.toFixed(b.digits) : Math.round(r.value)}${b.unit === "time" ? " s" : " " + b.unit}`;
      push(resultLog, { what: b.title, value: v, who: tourist(w) }, 4);
    });
  }
  const net = w.net;
  if (net && net.onScores !== wrapped) {
    const prev = net.onScores;
    wrapped = (m: unknown[]) => {
      prev?.(m);
      const b = boardOf(m[1]);
      if (b && typeof m[3] === "number")
        push(
          resultLog,
          {
            what: `${b.title} (new number one)`,
            value: `${b.digits ? (m[3] as number).toFixed(b.digits) : Math.round(m[3] as number)} ${b.unit}`,
            who: "a visitor",
          },
          4,
        );
    };
    net.onScores = wrapped;
  }
  const cr = s.record?.crashes ?? 0;
  const d = s.drive;
  const v = d && d.current >= 0 ? d.vehicles.find((q) => q.id === d.current) : undefined;
  if (lastCrashes >= 0 && cr > lastCrashes && s.player.mode === "drive" && v)
    push(crashLog, { what: `a ${v.name} has hit something near ${place(s)}`, who: tourist(w), t: s.time });
  lastCrashes = cr;
  const flip = !!v?.flip;
  if (flip && !lastFlip) push(crashLog, { what: `a ${v!.name} is on its roof near ${place(s)}`, who: tourist(w), t: s.time });
  lastFlip = flip;
  const reason = (wantedOf(s).reason as string | undefined) ?? "";
  if (reason && reason !== lastReason) push(crimeLog, { what: `reports of ${reason} near ${place(s)}`, who: tourist(w), t: s.time });
  lastReason = reason;
  if (d?.skis && !lostLog.includes(d.skis.label)) push(lostLog, `${d.skis.label}, "borrowed" from a rack`, 3);
}

function place(s: SimState): string {
  const p = s.player;
  const dv = Math.hypot(p.x - placeConfig.core.x, p.z - placeConfig.core.z);
  if (dv < 600) return "the village";
  if (p.y > fellY(380)) return "the top of the fell";
  if (dv < 2000) return "the front slopes";
  return "the back roads";
}

export function gatherWorld(w: RadioWiring, s: SimState, world: World | null, hour: number, _prog: number, season: string): RadioWorld {
  const wx = wxReport?.() ?? null;
  const now = s.time;
  const day = Math.floor(now / 1440) + 1;
  let plan: Happening[] = [];
  let yesterday: Happening[] = [];
  try {
    plan = w.events?.rules.plan(day) ?? [];
    yesterday = w.events?.rules.plan(day - 1) ?? [];
  } catch {
    plan = [];
  }
  const events = plan
    .filter((h) => h.end > now && h.start < now + 6 * 60 && !h.surprise)
    .slice(0, 3)
    .map((h) => ({ title: h.title, place: h.place, at: mmToClock(h.start), kind: h.kind }));
  const lifts = (world?.features.lifts ?? []).map((l) => l.name).filter((n) => n && n.length > 3);
  const bars: RadioWorld["bars"] = [];
  for (const v of world?.features.venues ?? []) {
    const st = venueStyle(v.kind, v.name);
    if (st !== "apres" && st !== "pub" && st !== "karaoke" && st !== "club") continue;
    const pal = paletteFor(st, v.name, v.id);
    bars.push({ name: v.name, style: st, open: `${String(pal?.open[0] ?? 12).padStart(2, "0")}:00` });
  }
  const ago = (t: number) => (t > now ? Infinity : now - t);
  const st = (() => {
    try {
      return w.npcs?.stats();
    } catch {
      return undefined;
    }
  })();
  const crimes = crimeLog.map((c) => ({ what: c.what, who: c.who, ago: ago(c.t) }));
  const rm = w.net?.remotes?.map;
  if (rm)
    for (const rp of rm.values()) {
      const f = rp.cur?.flags ?? 0;
      if (((f >>> 20) & 15) === 10) {
        const j = rp.look?.jacket?.getHex();
        crimes.unshift({
          what: "a visitor is helping the poliisi with their enquiries",
          who: j !== undefined ? `a tourist in a${/^[aeiou]/.test(colourName(j)) ? "n" : ""} ${colourName(j)} jacket` : "a tourist",
          ago: 0,
        });
        break;
      }
    }
  return {
    clock: `${String(Math.floor(hour)).padStart(2, "0")}:${String(Math.floor((hour % 1) * 60)).padStart(2, "0")}`,
    hour,
    tempC: wx?.tempC ?? Math.round(air.tempC),
    windMs: wx?.windMs ?? Math.hypot(weather.windX, weather.windZ),
    snow: weather.snow,
    cloud: weather.cloud,
    aurora: weather.aurora,
    wx: wx?.event ? { kind: wx.event.kind, name: wx.event.name, phase: wx.event.phase } : null,
    today: wx?.today ?? "",
    tomorrow: wx?.tomorrow ?? "",
    upperClosed: !!wx?.upperLiftsClosed,
    closingIn: wx?.closingInMin ?? null,
    liftHold: !!w.events?.liftHold?.(s),
    season: wx?.season.id === "xmas" || wx?.season.id === "nye" ? wx.season.id : season,
    market: marketStands(seasonNow()) ? marketNews(seasonNow(), hour) : "",
    lifts: lifts.length ? [...new Set(lifts)] : ["Gondoli 2000", "Levi Six"],
    events,
    surprises: surpriseNews([...yesterday, ...plan], now, doneEncounters),
    auroraLine: plan.length ? auroraForecast(plan) : "",
    crashes: crashLog.map((c) => ({ what: c.what, who: c.who, ago: ago(c.t) })),
    crimes,
    reindeer: st?.reindeer ?? 0,
    deerHits: w.npcs?.deerCrash?.hits ?? 0,
    results: resultLog.slice(),
    lost: lostLog.slice(),
    bars: bars.length ? bars : [{ name: findTagged(world?.features.venues ?? [], "fallbackBar")?.name ?? "The bar", style: "apres", open: "12:00" }],
    tours: Object.values(TOURS).map((t) => ({ name: t.name, price: t.price, hours: hoursText(t) })),
    company: COMPANY,
    slogan: COMPANY_SLOGAN.replace(/^"|"$/g, ""),
    groomers: st?.groomers ?? 0,
  };
}
