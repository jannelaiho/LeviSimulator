import type { SimState } from "../sim";
import type { StyleState } from "../sim/tricks";

const earlier = (times: Record<string, number> | undefined, minutes: number): void => {
  for (const k in times) times[k] -= minutes;
};

/** Joining a room can set the clock back by hours. Everything that waits for a time, or counts from one, moves along so that it lasts as long as before. */
export function turnClockBack(s: SimState, minutes: number): void {
  s.time -= minutes;
  const { brawl, crime, carry, drive, ice, minigames, rep, things } = s;
  const { style } = s as SimState & { style?: StyleState };
  earlier(brawl?.bans, minutes);
  earlier(brawl?.barOut, minutes);
  earlier(crime?.tills, minutes);
  earlier(crime?.taken, minutes);
  earlier(things?.fed, minutes);
  earlier(things?.lit, minutes);
  earlier(s.press?.sold, minutes);
  earlier(carry?.bum?.asked, minutes);
  if (carry?.bum) carry.bum.moochT -= minutes;
  for (const g of carry?.ground ?? []) g.t -= minutes;
  for (const g of crime?.ground ?? []) g.t -= minutes;
  for (const h of ice?.holes ?? []) h.t0 -= minutes;
  for (const w of ice?.wrecks ?? []) w.t0 -= minutes;
  for (const k in rep?.venues) rep.venues[k].t -= minutes;
  if (rep?.police) rep.police.t -= minutes;
  if (drive?.licenceUntil) drive.licenceUntil -= minutes;
  if (minigames) minigames.showT -= minutes;
  if (style) style.lastT -= minutes;
  if (s.cooldown.hop !== undefined) s.cooldown.hop -= minutes;
}
