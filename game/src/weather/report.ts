/**
 * (wx) (season) Small read API for other systems (radio, NPC seating, info boards). Read-only, cheap: call it
 * whenever; values update once per frame in weatherFrame (render/weather.ts).
 */
import { wx, WX_NAMES } from "./runtime";
import type { SeasonId } from "../season/calendar";

export interface WxReport {
  event: null | {
    kind: "blizzard" | "cold" | "bluebird" | "powder";
    name: string;
    phase: "warning" | "on" | "easing" | "powder";
    k: number;
    startMin: number;
    endMin: number;
  };
  tempC: number;
  windMs: number;
  today: string;
  tomorrow: string;
  upperLiftsClosed: boolean;
  closingInMin: number | null;
  season: { id: SeasonId; name: string; dateKey: string; offSeason: boolean };
}

export function wxReport(): WxReport {
  const ev = wx.ev;
  const kind = wx.kind ?? (wx.phase === "warning" && ev ? ev.kind : null);
  return {
    event:
      ev && kind && wx.phase
        ? { kind, name: WX_NAMES[kind], phase: wx.phase, k: wx.k, startMin: ev.start, endMin: kind === "powder" ? ev.powderEnd : ev.end }
        : null,
    tempC: Math.round(wx.tempC),
    windMs: Math.round(wx.windMs * 10) / 10,
    today: wx.today,
    tomorrow: wx.tomorrow,
    upperLiftsClosed: wx.upperClosed,
    closingInMin: wx.closingIn,
    season: { id: wx.season.id, name: wx.season.name, dateKey: wx.season.dateKey, offSeason: wx.season.offSeason },
  };
}
