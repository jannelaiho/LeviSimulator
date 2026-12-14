/** Stats, clock, ski patrol, blackouts, sleeping. */
import { dreaming, rollDream, type DreamEnd } from "./dream";
import { PATROL_LINES } from "./items";
import { clamp, day, hourOfDay, pick, rand, toast, TIME_SCALE, skipTime } from "./state";
import type { SimState, SimWorld } from "./types";

export const BLACKOUT_AT = 85;
export const BLACKOUT_FADE = 1.5; // seconds to black
export const BLACKOUT_TOTAL = 4.5;

/** Advance clock and stats by dt real seconds. */
export function tickStats(s: SimState, w: SimWorld, dt: number): void {
  // stat rates and cooldowns are tuned per real second; only the clock follows the longer game day
  const m = dt;
  const p = s.player;
  const st = s.stats;
  s.time += dt * TIME_SCALE;
  checkNewDay(s);

  const inside = p.mode === "inside";
  const h = hourOfDay(s);
  const night = h < 9.5 || h > 15;

  if (inside) st.warmth += 3 * m;
  else {
    let loss = 0.12 + (night ? 0.08 : 0);
    if (p.mode === "ski") loss += p.speed * 0.006;
    if (p.mode === "lift") loss += 0.1;
    st.warmth -= loss * m;
  }

  if (p.mode === "ski") st.energy -= 0.1 * m;
  else if (p.mode === "walk") st.energy -= (p.speed > 4 ? 0.08 : 0.03) * m;
  else if (p.mode === "lift") st.energy += 0.02 * m;
  else if (inside) st.energy += 0.01 * m;
  if (st.warmth <= 0) {
    st.energy -= 0.8 * m;
    s.cooldown.cold -= m;
    if (s.cooldown.cold <= 0) {
      toast(
        s,
        pick(s, [
          "Your toes have filed a formal complaint. Get inside!",
          "You can no longer feel your face. Glögi or sauna, now!",
          "Frostbite is knocking. It's −25 °C, genius.",
        ]),
        "bad",
      );
      s.cooldown.cold = 20;
    }
  }
  if (st.energy <= 3 && !inside) {
    s.cooldown.tired -= m;
    if (s.cooldown.tired <= 0) {
      toast(s, "You are exhausted. Food, coffee or a bed would be nice.", "bad");
      s.cooldown.tired = 30;
    }
  }

  st.intox -= 0.25 * m;
  st.hangover -= 0.12 * m;

  st.warmth = clamp(st.warmth, 0, 100);
  st.energy = clamp(st.energy, 0, 100);
  st.intox = clamp(st.intox, 0, 100);
  st.hangover = clamp(st.hangover, 0, 100);

  for (const k of ["patrol", "stumbleMsg"] as const) s.cooldown[k] -= m;
  if (s.cooldown.quip) s.cooldown.quip = Math.max(0, s.cooldown.quip - m);

  if (p.mode === "ski" && p.pisteId && st.intox > 60 && s.cooldown.patrol <= 0) {
    if (rand(s) < m * (0.06 + 0.25 * ((st.intox - 60) / 40))) skiPatrol(s);
  }

  if (!s.blackout && st.intox >= BLACKOUT_AT && p.mode !== "lift") {
    s.blackout = { t: 0, applied: false };
    toast(s, "Everything is spinning…", "drunk");
  }
}

function checkNewDay(s: SimState): void {
  const d = day(s);
  if (d <= s.lastDay) return; // "<=": the online clock may step back a few minutes when it syncs; never re-run a day
  s.lastDay = d;
  if (s.stats.hasLiftPass) {
    s.stats.hasLiftPass = false;
    // a season pass (src/shop) hands out today's pass on the next step and says so itself
    if (!(s as { shop?: { season?: boolean } }).shop?.season)
      toast(s, `Day ${d}: your lift pass expired. Your rental skis didn't: they're yours for the trip.`);
  }
}

function skiPatrol(s: SimState): void {
  const st = s.stats;
  s.cooldown.patrol = 15;
  const fine = Math.min(50, st.money);
  st.money -= fine;
  if (st.hasLiftPass) {
    st.hasLiftPass = false;
    toast(s, pick(s, PATROL_LINES), "bad");
  } else {
    toast(s, "SKI PATROL: 'No lift pass AND drunk? Impressive.' €50 fine.", "bad");
    s.cooldown.patrol = 45;
  }
  s.player.vx = s.player.vy = s.player.vz = 0;
}

export function stepBlackout(s: SimState, w: SimWorld, dt: number): void {
  const b = s.blackout;
  // a running dream holds the blackout where it is; tickDream walks the player meanwhile
  if (!b || dreaming(s)) return;
  b.t += dt;
  const p = s.player;
  p.vx = p.vy = p.vz = 0;
  p.speed = 0;
  if (!b.applied && b.t >= BLACKOUT_FADE) {
    if (b.dream === undefined) {
      b.dream = rollDream(s, w);
      // the dream runs until it ends, then the wake-up below takes over
      if (b.dream) return;
    }
    b.applied = true;
    wakeSomewhereFunny(s, w, b.dream?.end ?? null, b.dream?.home ?? "");
  }
  if (b.t >= BLACKOUT_TOTAL) s.blackout = null;
}

const DREAM_WAKE: Record<DreamEnd, string> = {
  home: "",
  caught: "Something with antlers breathed down your neck. ",
  time: "You ran from it all night. ",
};

function wakeSomewhereFunny(s: SimState, w: SimWorld, dream: DreamEnd | null = null, home = ""): void {
  const p = s.player;
  const st = s.stats;
  const f = w.features;
  const skip = 60 + Math.floor(rand(s) * 120);
  const shared = !skipTime(s, skip);
  let x = p.x;
  let z = p.z;
  let msg: string;
  const drinkingVenues = f.venues.filter((v) => (v.kind === "bar" || v.kind === "club" || v.kind === "restaurant") && (v.door[0] !== v.x || v.door[1] !== v.z));
  if (dream === "home") {
    // the dream's light was a real door, and the body walked there: wake where it stands, wallet intact
    msg = `You wake up on the doorstep of ${home}, hugging the door handle. You made it home. It is not your home.`;
  } else if (drinkingVenues.length) {
    const v = pick(s, drinkingVenues);
    const dx = v.door[0] - v.x;
    const dz = v.door[1] - v.z;
    const distance = Math.hypot(dx, dz);
    x = v.door[0] + (dx / distance) * 3;
    z = v.door[1] + (dz / distance) * 3;
    msg = `You wake up outside ${v.name}, wearing someone else's hat.`;
  } else {
    const sp = f.spawns.find((q) => q.id === "village") ?? f.spawns[0];
    if (sp) {
      x = sp.x;
      z = sp.z;
    }
    msg = "You wake up at the hotel door. Your phone has 47 photos of a snowman.";
  }
  if (dream) msg = DREAM_WAKE[dream] + msg;
  const lost = dream === "home" ? 0 : Math.min(st.money, Math.floor(rand(s) * 40));
  st.money -= lost;
  if (lost > 5) msg += ` Your wallet is €${lost} lighter. Receipt says: "Glögi ×14".`;
  p.x = x;
  p.z = z;
  p.y = w.heightAt(x, z);
  p.mode = "walk";
  p.liftId = null;
  p.venueId = null;
  st.intox = clamp(st.intox - 0.25 * skip, 30, 70);
  st.hangover = clamp(st.hangover + 15, 0, 100);
  st.energy = clamp(st.energy - 15, 0, 100);
  st.warmth = clamp(st.warmth - 20, 0, 100);
  st.fun += dream ? 15 : 10;
  toast(s, shared ? `BLACKOUT. The night went on without your memory. ${msg}` : `BLACKOUT (${Math.round(skip / 60)} h gone). ${msg}`, "drunk");
}

export function sleep(s: SimState): void {
  if (s.clockShared) return nap(s);
  const st = s.stats;
  const h = hourOfDay(s);
  let target = (day(s) - 1) * 1440 + 9 * 60;
  if (h >= 4) target += 1440;
  s.time = target;
  st.hangover = clamp(st.intox * 1.1 + st.hangover * 0.3, 0, 100);
  st.intox = 0;
  st.warmth = 100;
  st.energy = clamp(100 - st.hangover * 0.5, 0, 100);
  checkNewDay(s);
  if (st.hangover > 30) {
    toast(s, "Good morning! Your head is a drum and someone is playing it. HANGOVER. Water helps. Probably.", "drunk");
    s.venueLine = "You wake up face-down. The minibar is suspiciously empty.";
  } else {
    toast(s, `Day ${day(s)}, 09:00. You wake up fresh as Lappish snow.`, "good");
    s.venueLine = "Rested. The bed was a cloud.";
  }
}

function nap(s: SimState): void {
  const st = s.stats;
  const h = hourOfDay(s);
  const night = h >= 22 || h < 6;
  const k = night ? 1 : 0.5;
  const slept = st.intox * k;
  st.hangover = clamp(st.hangover * (night ? 0.3 : 0.7) + slept * 1.1, 0, 100);
  st.intox = clamp(st.intox - slept, 0, 100);
  st.warmth = 100;
  const rested = clamp(100 - st.hangover * 0.5, 0, 100);
  st.energy = clamp(Math.max(st.energy, st.energy + (rested - st.energy) * (night ? 1 : 0.6)), 0, 100);
  if (st.hangover > 30) {
    toast(s, "A power nap. The party never stopped without you. Your head disagrees: HANGOVER. Water helps.", "drunk");
    s.venueLine = "You wake up face-down. The minibar is suspiciously empty.";
  } else {
    toast(s, night ? "A proper night's nap. The party never stopped without you." : "A power nap. The party never stopped without you.", "good");
    s.venueLine = "Rested. The bed was a cloud.";
  }
}
