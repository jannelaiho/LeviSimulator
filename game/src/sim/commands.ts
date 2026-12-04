/** Command layer: every player intent goes through applyCommand (later: also run on a server). */
import { DANCE_LINES, ITEMS, KARAOKE_DRUNK, KARAOKE_SOBER, KARAOKE_TIPSY, SAUNA_LINES, VENUE_GREETING } from "./items";
import { clamp, pick, toast } from "./state";
import { sleep } from "./stats";
import type { Command, ItemId, SimState, SimWorld } from "./types";

export function applyCommand(s: SimState, cmd: Command, w: SimWorld): void {
  if (s.blackout) return;
  const p = s.player;
  const st = s.stats;
  switch (cmd.type) {
    case "buy":
      buy(s, cmd.item);
      break;

    case "enter": {
      if (p.mode !== "walk") return;
      const v = w.features.venues.find((q) => q.id === cmd.venueId);
      if (!v || Math.hypot(v.door[0] - p.x, v.door[1] - p.z) > 8) return;
      if (v.kind === "club" && st.intox > 78) {
        toast(s, `Bouncer at ${v.name}: "Not tonight, reindeer." You are turned away.`, "bad");
        return;
      }
      p.mode = "inside";
      p.venueId = v.id;
      p.vx = p.vy = p.vz = 0;
      p.speed = 0;
      s.venueLine = VENUE_GREETING[v.kind];
      break;
    }

    case "leave":
      if (p.mode !== "inside") return;
      p.mode = "walk";
      p.venueId = null;
      break;

    case "toggleSkis":
      if (p.mode === "ski") {
        p.mode = "walk";
        p.vx = p.vy = p.vz = 0;
        toast(s, "Skis off. Ski boots: the worst shoes ever invented.");
      } else if (p.mode === "walk") {
        if (!st.hasSkis) {
          toast(s, "You have no skis. Rent some at Rent-a-Ski or the lift ticket booth.", "bad");
          return;
        }
        p.mode = "ski";
        p.vx = p.vy = p.vz = 0;
        p.steer = 0;
        toast(s, "Skis on! W push · A/D carve · S plough · Space jump.");
      }
      break;

    case "rideLift": {
      if (p.mode !== "walk" && p.mode !== "ski") return;
      const path = w.liftPath(cmd.liftId);
      if (!path) return;
      const b = path.points[0];
      if (Math.hypot(b.x - p.x, b.z - p.z) > 25) return;
      if (!st.hasLiftPass) {
        toast(s, "The gate beeps angrily. No lift pass!", "bad");
        return;
      }
      p.mode = "lift";
      p.liftId = cmd.liftId;
      p.liftS = 0;
      p.fastForward = false;
      p.vx = p.vy = p.vz = 0;
      toast(s, `Riding ${path.name}. Hold F to fast-forward.`);
      break;
    }

    case "fastForward":
      p.fastForward = cmd.on;
      break;

    case "act":
      act(s, cmd.action);
      break;

    case "teleport":
      p.mode = p.mode === "ski" ? "ski" : "walk";
      p.liftId = null;
      p.venueId = null;
      p.x = cmd.x;
      p.z = cmd.z;
      p.y = w.heightAt(cmd.x, cmd.z);
      p.vx = p.vy = p.vz = 0;
      p.grounded = true;
      break;
  }
}

function buy(s: SimState, id: ItemId): void {
  const st = s.stats;
  const def = ITEMS[id];
  if (!def) return;
  if (id === "liftpass" && st.hasLiftPass) return say(s, "You already have a lift pass. The cashier admires your enthusiasm.");
  if (id === "rental" && st.hasSkis) return say(s, "You already have skis. Two pairs would be greedy.");
  if (st.money < def.price) return say(s, "Card declined. The bartender looks at you with deep Nordic pity.", "bad");
  st.money -= def.price;
  const before = st.intox;
  st.intox = clamp(st.intox + (def.intox ?? 0), 0, 100);
  st.warmth = clamp(st.warmth + (def.warmth ?? 0), 0, 100);
  st.energy = clamp(st.energy + (def.energy ?? 0) * (1 - 0.3 * (st.hangover / 100)), 0, 100);
  st.fun += def.fun ?? 0;
  if ((def.intox ?? 0) > 0) s.record.drinks++;
  if (id === "liftpass") st.hasLiftPass = true;
  if (id === "rental") st.hasSkis = true;
  let line = pick(s, def.lines);
  if (before < 50 && st.intox >= 50) line += " You feel AMAZING. Your skiing is probably fine. (It is not.)";
  else if (before < 75 && st.intox >= 75) line += " The room is doing a slow-motion slalom.";
  say(s, line, (def.intox ?? 0) > 0 ? "drunk" : "good");
}

function act(s: SimState, action: string): void {
  const st = s.stats;
  if (s.player.mode !== "inside") return;
  switch (action) {
    case "dance":
      if (st.energy < 8) return say(s, "Too tired to dance. You sway in place like a sad birch.", "bad");
      st.energy -= 8;
      st.fun += 4 + st.intox * 0.08;
      s.time += 15;
      return say(s, pick(s, DANCE_LINES), "good");
    case "karaoke": {
      s.time += 10;
      if (st.intox < 25) {
        st.fun += 1;
        return say(s, pick(s, KARAOKE_SOBER));
      }
      if (st.intox < 55) {
        st.fun += 5;
        return say(s, pick(s, KARAOKE_TIPSY), "good");
      }
      st.fun += 12;
      return say(s, pick(s, KARAOKE_DRUNK), "drunk");
    }
    case "sauna":
      st.warmth = 100;
      st.energy = clamp(st.energy + 5, 0, 100);
      st.intox = clamp(st.intox - 3, 0, 100);
      st.fun += 3;
      s.time += 20;
      return say(s, pick(s, SAUNA_LINES), "good");
    case "sleep":
      return sleep(s);
  }
}

function say(s: SimState, text: string, kind: "info" | "good" | "bad" | "drunk" = "info"): void {
  s.venueLine = text;
  toast(s, text, kind);
}
