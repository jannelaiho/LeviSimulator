/** Command layer: every player intent goes through applyCommand (later: also run on a server). */
import { applyLootCommand } from "../loot/sim"; // (loot)
import { DROPS_ENABLED, LOOT_ENABLED, THINGS_ENABLED } from "../flags";
import { applyDropCommand } from "../drops/sim";
import { applyThingsCommand } from "../things/sim";
import { wx } from "../weather/state"; // (wx) braver avanto at −30
import { applyClimbCommand } from "./climb"; // (climb)
import { DANCE_LINES, ITEMS, KARAOKE_DRUNK, KARAOKE_SOBER, KARAOKE_TIPSY, SAUNA_LINES, VENUE_GREETING } from "./items";
import { clamp, pick, toast, quip, skipTime } from "./state"; // (clock) skipTime
import { sleep } from "./stats";
import { applyDriveCommand } from "./vehicle";
import { applyBrawlCommand, bannedAt, thrownOutOf } from "./brawl"; // (barfight) thrownOutOf
import { applyCarryCommand, buyToHand, noteHand } from "./carry";
import { consumeKind } from "../hands/timing";
import { applyCrimeCommand } from "./crime";
import { applyPeeCommand } from "./pee";
import { applyMinigameCommand } from "./minigames"; // (outgames)
import { applyBarGameCommand } from "./bargames"; // (bargames)
import { applyShotSkiCommand } from "./shotski"; // (shotski)
import { applyCongaCommand } from "./conga"; // (conga)
import { applyXcCommand } from "./xc"; // (xc)
import { XC_ENABLED } from "../flags";
import { applyCoatCommand, coatAfterAct, coatStopsLeave } from "./coat"; // (coat) narikka
import { CLUB_DOOR, clubConcept } from "./clubs"; // (clubs) door policy per club
import { onBought, partyAct, priceOf, type PartyAction } from "./party";
import { applySkiHireCommand, noteRental } from "./skiHire"; // (skis)
import { exitLift } from "./liftExit"; // (liftexit)
import { applySit } from "./sit"; // (sit)
import { hopStart } from "./hop";
import { hotspotById, landingAt } from "./hopSpots";
import type { Command, ItemId, SimState, SimWorld } from "./types";
import { LIFT_BOARD_M } from "../world/spots";

/** (sweepfix) somewhere worth sliding down on your butt: off the streets, on a piste or a slope of ≈ 6° or more */
export function buttSlope(w: Pick<SimWorld, "heightAt" | "pisteAt" | "isOnRoad">, x: number, z: number): boolean {
  if (w.isOnRoad(x, z)) return false;
  if (w.pisteAt(x, z)) return true;
  const gx = (w.heightAt(x + 1.5, z) - w.heightAt(x - 1.5, z)) / 3;
  const gz = (w.heightAt(x, z + 1.5) - w.heightAt(x, z - 1.5)) / 3;
  return Math.hypot(gx, gz) > 0.1;
}

export function applyCommand(s: SimState, cmd: Command, w: SimWorld): void {
  if (s.blackout) return;
  const p = s.player;
  const st = s.stats;
  switch (cmd.type) {
    case "buy":
      buy(s, cmd.item, w);
      break;

    case "enter": {
      if (p.mode !== "walk") return;
      const v = w.features.venues.find((q) => q.id === cmd.venueId);
      const iw = w.interior?.(cmd.venueId) ?? null;
      const door = v ? v.door : iw ? [iw.door.x, iw.door.z] : null;
      if (!door || Math.hypot(door[0] - p.x, door[1] - p.z) > 8) return;
      if (v && thrownOutOf(s, v.id)) {
        // (barfight) thrown out earlier tonight
        toast(s, `${v.kind === "club" ? "The bouncer" : "The staff"} at ${v.name} fold${v.kind === "club" ? "s his" : " their"} arms. "You again? Ei."`, "bad");
        return;
      }
      if (v && v.kind === "club" && /areena|arena/i.test(v.name) && st.intox > 78) {
        toast(s, `Bouncer at ${v.name}: "Not tonight, reindeer." You are turned away.`, "bad");
        return;
      }
      // (clubs) each club's own door policy (sim/clubs.ts): Taiga's strict techno door, the lodge lets nearly anyone in
      if (v && v.kind === "club" && !/areena|arena/i.test(v.name)) {
        const door = CLUB_DOOR[clubConcept(v.name)];
        if (st.intox > door.maxIntox) {
          toast(s, `Bouncer at ${v.name}: ${pick(s, door.refuse)} You are turned away.`, "bad");
          return;
        }
      }
      p.mode = "inside";
      p.venueId = cmd.venueId;
      p.vx = p.vy = p.vz = 0;
      p.speed = 0;
      s.venueLine = iw ? iw.greeting : v ? VENUE_GREETING[v.kind] : "";
      if (iw) {
        s.interior = { id: cmd.venueId, x: iw.spawn.x, y: iw.floorAt(iw.spawn.x, iw.spawn.z), z: iw.spawn.z, yaw: iw.spawn.yaw, seat: -1 };
        p.stumbleX = p.stumbleZ = 0;
        toast(s, iw.greeting);
      }
      break;
    }

    case "leave": {
      if (p.mode !== "inside") return;
      if (coatStopsLeave(s, w)) return; // (coat) jacket still in the narikka: warned once at the door
      const iw = s.interior ? (w.interior?.(s.interior.id) ?? null) : null;
      if (iw) p.yaw = iw.door.yaw;
      p.mode = "walk";
      p.venueId = null;
      p.vx = p.vy = p.vz = 0;
      s.interior = null;
      break;
    }

    case "interiorWarp": {
      const it = s.interior;
      if (p.mode !== "inside" || !it) return;
      it.x = cmd.x;
      it.z = cmd.z;
      it.yaw = cmd.yaw;
      it.seat = -1;
      it.y = w.interior?.(it.id)?.floorAt(cmd.x, cmd.z) ?? 0;
      p.vx = p.vz = 0;
      break;
    }

    case "benchSit": // (sit) outdoor seats (sim/sit.ts)
      applySit(s, cmd, w);
      break;

    case "sit": {
      const it = s.interior;
      if (p.mode !== "inside" || !it) return;
      const seat = cmd.seat >= 0 ? w.interior?.(it.id)?.seats[cmd.seat] : undefined;
      if (cmd.seat >= 0 && (!seat || Math.hypot(seat.x - it.x, seat.z - it.z) > 2.5)) return;
      it.seat = seat ? cmd.seat : -1;
      p.vx = p.vz = 0;
      break;
    }

    case "toggleSkis":
      if (p.mode === "ski" && p.butt) {
        p.mode = "walk";
        p.butt = false;
        p.vx = p.vy = p.vz = 0;
      } else if (p.mode === "ski") {
        p.mode = "walk";
        p.vx = p.vy = p.vz = 0;
      } else if (p.mode === "walk") {
        if (!st.hasSkis && !cmd.butt && !buttSlope(w, p.x, p.z)) return; // (sweepfix) plain Q without skis: only on a slope (Shift+Q / the wheel: anywhere)
        if (!st.hasSkis || cmd.butt) {
          // no skis (or Shift+Q): sit down and slide on your butt
          p.mode = "ski";
          p.butt = true;
          p.buttMoved = false;
          p.buttStill = 0;
          p.steer = 0;
          p.vx *= 0.5;
          p.vz *= 0.5;
          p.vy = 0;
          quip(s, "A/D steer · S brake · Q stand up", "info", 900); // controls hint, rarely
          return;
        }
        p.mode = "ski";
        p.vx = p.vy = p.vz = 0;
        p.steer = 0;
        if (st.xcSkis)
          quip(
            s,
            st.xcSkis === "skate"
              ? "Tap W in rhythm to skate · Space double-pole · S plough"
              : "Tap W in rhythm to kick · Space double-pole · hold A/D to step out of the tracks",
            "info",
            900,
          ); // (xc)
        else quip(s, s.drive?.skis?.kind === "board" ? "W push · A/D carve · S brake · Space jump" : "W pole · A/D carve · S plough · Space jump", "info", 900); // controls hint, rarely
      }
      break;

    case "rideLift": {
      if (p.mode !== "walk" && p.mode !== "ski") return;
      const path = w.liftPath(cmd.liftId);
      if (!path) return;
      const b = path.points[0];
      // wherever the entrance is offered: down the queue below the station (world/spots.ts liftReachMax)
      if (Math.hypot(b.x - p.x, b.z - p.z) > LIFT_BOARD_M) return;
      if (!st.hasLiftPass) {
        toast(s, "The gate beeps angrily. No lift pass!", "bad");
        return;
      }
      p.mode = "lift";
      p.liftId = cmd.liftId;
      p.liftS = 0;
      p.fastForward = false;
      p.vx = p.vy = p.vz = 0;
      break;
    }

    case "liftExit": // (liftexit) leave the lift mid-ride (sim/liftExit.ts)
      exitLift(s, w);
      break;

    case "fastForward":
      p.fastForward = cmd.on;
      break;

    case "act":
      act(s, cmd.action, w);
      coatAfterAct(s, cmd.action, w); // (coat) dance bonus without the jacket / sweating in it
      break;

    case "coat": // (coat) sim/coat.ts
      applyCoatCommand(s, cmd.cmd, w);
      break;

    case "drive":
      applyDriveCommand(s, cmd.cmd, w);
      break;

    case "brawl":
      applyBrawlCommand(s, cmd.cmd, w);
      break;

    case "carry":
      applyCarryCommand(s, cmd.cmd, w);
      break;

    case "crime":
      applyCrimeCommand(s, cmd.cmd, w);
      break;

    case "loot": // (loot) src/loot/sim.ts
      if (LOOT_ENABLED) applyLootCommand(s, cmd.cmd, w);
      break;

    case "things": {
      if (!THINGS_ENABLED) break;
      const got = applyThingsCommand(s, cmd.cmd);
      if (got) buy(s, got, w);
      break;
    }

    case "pee": // (pee) sim/pee.ts
      applyPeeCommand(s, cmd);
      break;

    case "minigame": // (outgames) sim/minigames.ts
      applyMinigameCommand(s, cmd.cmd);
      break;

    case "bargame": // (bargames) darts / arm wrestling result, sim/bargames.ts
      applyBarGameCommand(s, cmd);
      break;

    case "shotski": // (shotski) sim/shotski.ts
      applyShotSkiCommand(s, cmd.cmd, w);
      break;

    case "conga": // (conga) sim/conga.ts
      applyCongaCommand(s, cmd);
      break;

    case "xc": // (xc) sim/xc.ts
      if (XC_ENABLED) applyXcCommand(s, cmd.cmd, w); // (xc) feature flag
      break;

    case "skiHire": // (skis) sim/skiHire.ts
      applySkiHireCommand(s, cmd, w);
      break;

    case "climbSeen": // (climb) sim/climb.ts
      applyClimbCommand(s, cmd);
      break;

    case "hop": {
      const h = hotspotById(w, cmd.id);
      if (!h || !hopStart(s)) break;
      const at = landingAt(w, h, s.drive?.vehicles ?? [], LAND);
      teleport(s, { x: at[0], z: at[1], yaw: h.yaw }, w);
      break;
    }

    case "drops":
      if (DROPS_ENABLED) applyDropCommand(s, cmd.cmd);
      break;

    case "teleport":
      teleport(s, cmd, w);
      break;
  }
}

/** where a hop lands (reused) */
const LAND: [number, number] = [0, 0];

function teleport(s: SimState, cmd: { x: number; z: number; yaw?: number }, w: SimWorld): void {
  const p = s.player;
  p.mode = p.mode === "ski" ? "ski" : "walk";
  p.clm = p.perch = null; // (climb)
  p.liftId = null;
  p.venueId = null;
  s.interior = null;
  p.x = cmd.x;
  p.z = cmd.z;
  p.y = w.heightAt(cmd.x, cmd.z);
  p.vx = p.vy = p.vz = 0;
  p.grounded = true;
  p.trick = null; // set down on the ground: a trick begun in the air ends here, unscored
  if (cmd.yaw !== undefined) p.yaw = cmd.yaw;
}

function buy(s: SimState, id: ItemId, w: SimWorld): void {
  const st = s.stats;
  const def = ITEMS[id];
  if (!def) return;
  if (id === "liftpass" && st.hasLiftPass) return say(s, "You already have a lift pass. The cashier admires your enthusiasm.");
  if (id === "rental" && st.hasSkis && !st.xcSkis) return say(s, "You already have skis. Two pairs would be greedy.");
  if (!XC_ENABLED && (id === "xcclassic" || id === "xcskate")) return; // (xc) feature flag off
  const xcKind = id === "xcclassic" ? "classic" : id === "xcskate" ? "skate" : null; // (xc) cross-country rental
  if (xcKind && st.hasSkis && st.xcSkis === xcKind) return say(s, "You already have those. The teenager suggests 'actually using them'.");
  if (id !== "liftpass" && id !== "rental" && !xcKind && bannedAt(s, s.player.venueId))
    return say(s, '"You\'re the one who was punching people outside. Not tonight." The bartender serves the next person.', "bad");
  const price = priceOf(s, id, w); // happy hour / regulars (sim/party.ts)
  if (st.money < price) return say(s, "Card declined. The bartender looks at you with deep Nordic pity.", "bad");
  if (buyToHand(s, id, price)) return onBought(s, id, w); // take-away drinks / smokes (sim/carry.ts)
  st.money -= price;
  let line0 = ""; // (xc)
  const before = st.intox;
  st.intox = clamp(st.intox + (def.intox ?? 0), 0, 100);
  st.warmth = clamp(st.warmth + (def.warmth ?? 0), 0, 100);
  st.energy = clamp(st.energy + (def.energy ?? 0) * (1 - 0.3 * (st.hangover / 100)), 0, 100);
  st.fun += def.fun ?? 0;
  if ((def.intox ?? 0) > 0) s.record.drinks++;
  if (id === "liftpass") st.hasLiftPass = true;
  if (id === "carrot") st.carrots = (st.carrots ?? 0) + 1; // (carrot) pocketed, not eaten
  if (id === "rental") {
    if (st.xcSkis) line0 = "You hand back the skinny skis for proper downhill ones. "; // (xc) swap
    st.hasSkis = true;
    st.xcSkis = undefined; // (xc)
    noteRental(s, "downhill"); // (skis) yours for the trip
  }
  if (xcKind) {
    // (xc) one pair at a time: the shop takes back whatever you had
    if (st.hasSkis) line0 = "You swap your skis at the counter. ";
    st.hasSkis = true;
    st.xcSkis = xcKind;
    noteRental(s, xcKind); // (skis)
  }
  noteHand(s, consumeKind(id) ?? "take", id);
  let line = line0 + pick(s, def.lines); // (xc) line0: ski swap note
  if (before < 50 && st.intox >= 50) line += " You feel AMAZING. Your skiing is probably fine. (It is not.)";
  else if (before < 75 && st.intox >= 75) line += " The room is doing a slow-motion slalom.";
  say(s, line, (def.intox ?? 0) > 0 ? "drunk" : "good");
  onBought(s, id, w);
}

function act(s: SimState, action: string, w: SimWorld): void {
  const st = s.stats;
  if (s.player.mode !== "inside") return;
  switch (action) {
    case "dance":
      if (st.energy < 8) return say(s, "Too tired to dance. You sway in place like a sad birch.", "bad");
      st.energy -= 8;
      st.fun += 4 + st.intox * 0.08;
      skipTime(s, 15); // (clock) no-op online (shared clock)
      return say(s, pick(s, DANCE_LINES), "good");
    case "karaoke": {
      skipTime(s, 10); // (clock)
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
      skipTime(s, 20); // (clock)
      return say(s, pick(s, SAUNA_LINES), "good");
    case "sleep":
      return sleep(s);
    case "avanto":
      st.warmth = clamp(st.warmth - 45, 0, 100);
      st.energy = clamp(st.energy + 12, 0, 100);
      st.intox = clamp(st.intox - 6, 0, 100);
      st.hangover = clamp(st.hangover - 20, 0, 100);
      st.fun += 8;
      skipTime(s, 5); // (clock)
      if (wx.kind === "cold" && wx.k > 0.4) {
        // (wx) −30: the hole freezes over while you stand there
        st.fun += 10;
        return say(
          s,
          "AVANTO AT −30. The hole has to be re-chopped first. You go in, your hair freezes into a helmet on the way out, the locals nod: you are one of them now.",
          "good",
        );
      }
      return say(s, pick(s, AVANTO_LINES), "good");
    default:
      return partyAct(s, action as PartyAction, w); // kippis, contest, roulette, mosh, surf, request (sim/party.ts)
  }
}

const AVANTO_LINES = [
  "You lower yourself into the ice hole. Your soul briefly leaves your body and files a complaint.",
  'AVANTO! You make a sound only dolphins can hear. A Finn nods: "Good for the blood."',
  "Into the black water at 0 °C. Every hangover cell in your body evacuates at once.",
];

function say(s: SimState, text: string, kind: "info" | "good" | "bad" | "drunk" = "info"): void {
  s.venueLine = text;
  toast(s, text, kind);
}
