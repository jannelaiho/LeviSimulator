import { stepOutside } from "./doorstep";
import { applyBrawlCommand } from "./brawl";
import { CLUB_CLOSE_H, CLUB_OPEN_H } from "./clubs";
import { giveJacketBack } from "./coat";
import { hourOfDay, pick, TIME_SCALE, toast } from "./state";
import type { SimState, SimWorld } from "./types";

export function clubsClosed(s: SimState): boolean {
  const h = hourOfDay(s);
  return h >= CLUB_CLOSE_H && h < CLUB_OPEN_H;
}

const HOME_LINES = [
  "The lights are on, the music is off and a broom is sweeping towards your feet. Out you go.",
  "The bouncer says one word: valomerkki. Everybody shuffles out into the snow, you included.",
  "The DJ has already gone home. The staff walk the last of you to the door, politely and quickly.",
];

const FIGHT_QUIET_S = 3;
const FIGHT_LIMIT_S = 20;
const FIGHT_BEFORE_S = 15;

const sinceClosing = (s: SimState): number => ((hourOfDay(s) - CLUB_CLOSE_H) * 60) / TIME_SCALE;

const owesThrowOut = (s: SimState): boolean => {
  const blow = s.brawl?.barBlow;
  return !!blow && blow.venueId === s.player.venueId && blow.since < sinceClosing(s) + FIGHT_BEFORE_S;
};

const fighting = (s: SimState): boolean => !!s.brawl && (!!s.brawl.swing || s.brawl.calm < FIGHT_QUIET_S || owesThrowOut(s));

const midway = (s: SimState): boolean =>
  !!((fighting(s) && sinceClosing(s) < FIGHT_LIMIT_S) || s.blackout || s.shotski?.run || s.party?.contest || s.brawl?.eject || (s.brawl?.downT ?? 0) > 0);

export function tickClosing(s: SimState, w: SimWorld): void {
  const p = s.player;
  if (p.mode !== "inside" || !p.venueId || !clubsClosed(s) || midway(s)) return;
  const venues = w.features.venues;
  let i = 0;
  while (i < venues.length && venues[i].id !== p.venueId) i++;
  const v = venues[i];
  if (v?.kind !== "club") return;
  if (owesThrowOut(s)) return applyBrawlCommand(s, { a: "eject", why: "for fighting past closing time" }, w);
  const jacket = giveJacketBack(s, v.id);
  const iw = s.interior ? (w.interior?.(s.interior.id) ?? null) : null;
  if (iw) stepOutside(p, iw.door, w);
  p.mode = "walk";
  p.venueId = null;
  p.vx = p.vy = p.vz = p.speed = 0;
  s.interior = null;
  if (s.brawl) s.brawl.swing = null;
  toast(s, `${v.name} closes. ${pick(s, HOME_LINES)}${jacket ? " Somebody hands you your jacket at the door." : ""}`, "info");
}
