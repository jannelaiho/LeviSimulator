/**
 * (conga) Sim side of conga lines (the line itself is render-side: src/player/conga.ts). Only the rewards live
 * here, so fun / dignity keep going through commands like everything else:
 *   kick  a Space press right on the kick beat (combo = kicks in a row on the beat)
 *   end   a conga line you were in is over (len = people in it at its longest, secs = how long you were in it)
 */
import { clamp, toast } from "./state";
import { brawlState } from "./brawl";
import type { SimState } from "./types";
import { reportScore } from "../scores/report"; // (scores) longest conga line led

export type CongaCommand =
  | { type: "conga"; a: "kick"; combo: number; great?: boolean } // (congamusic) great = right on the beat
  | { type: "conga"; a: "end"; led: boolean; len: number; secs: number };

export function applyCongaCommand(s: SimState, c: CongaCommand): void {
  if (s.player.mode !== "walk" && s.player.mode !== "inside" && c.a === "kick") return;
  const st = s.stats;
  if (c.a === "kick") {
    const combo = clamp(Math.floor(c.combo) || 1, 1, 99);
    st.fun += 0.4 + Math.min(combo, 8) * 0.08 + (c.great ? 0.2 : 0); // (congamusic) a little extra for a great kick
    // the conga gives back a little dignity. Very little.
    const b = brawlState(s);
    b.dignity = clamp(b.dignity + 0.25, 0, 100);
    if (combo === 8) toast(s, "💃 Eight kicks on the beat! The line is in awe of your hips.", "good");
    else if (combo === 24) toast(s, "💃 24 in a row. Somebody's grandmother is filming this.", "good");
    return;
  }
  const secs = clamp(c.secs || 0, 0, 3600);
  const len = clamp(Math.floor(c.len) || 0, 0, 40);
  if (secs < 15) return;
  if (c.led) {
    if (secs >= 30) reportScore("town.conga", len, secs >= 90 ? `${Math.round(secs / 60)} min of it` : ""); // (scores) a real line, not a flash mob
    const fun = Math.min(40, len * 2 + secs / 8);
    st.fun += fun;
    const mins = secs >= 90 ? `${Math.round(secs / 60)} minutes` : `${Math.round(secs)} seconds`;
    toast(
      s,
      len >= 10
        ? `💃 Conga over: ${len} people, ${mins}. The village will talk about this for weeks.`
        : len >= 4
          ? `💃 Conga over: ${len} people, ${mins}. Respectable. Mildly legendary.`
          : `💃 Conga over: ${len <= 1 ? "just you" : `${len} people`}, ${mins}. A conga of the mind.`,
      "good",
    );
  } else st.fun += Math.min(12, 2 + secs / 12);
}
