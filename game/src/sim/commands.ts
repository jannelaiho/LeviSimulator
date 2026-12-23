import { stepOutside } from "./doorstep";
import { applyLootCommand } from "../loot/sim";
import { venueHasTag } from "../place/venues";
import { onBoard, ownsBoard } from "./board";
import { applyDropCommand } from "../drops/sim";
import { applyEncounterCommand } from "../encounters/sim";
import { applyColdCommand } from "../coldspot/rules";
import { applyFishnetCommand } from "../fishnet/rules";
import { applyHutCommand } from "../hut/rules";
import { applyPrizeDeerCommand } from "../prizeDeer/rules";
import { applyRoofCommand } from "../roofload/book";
import { applyPikeCommand } from "../pikefrenzy/sim";
import { applyThingsCommand } from "../things/sim";
import { wx } from "../weather/state";
import { applyClimbCommand } from "./climb";
import { DANCE_LINES, ITEMS, KARAOKE_DRUNK, KARAOKE_SOBER, KARAOKE_TIPSY, SAUNA_LINES, VENUE_GREETING } from "./items";
import { clamp, day, pick, toast, quip, skipTime } from "./state";
import { sleep } from "./stats";
import { applyDriveCommand } from "./vehicle";
import { applyBrawlCommand, bannedAt, thrownOutOf } from "./brawl";
import { doorLine, reopens, venueStrikes } from "./rep";
import { applyCarryCommand, buyToHand, noteHand } from "./carry";
import { consumeKind } from "../hands/timing";
import { eatSoup } from "../peasoup/sim";
import { applyCrimeCommand } from "./crime";
import { applyPeeCommand } from "./pee";
import { applyMinigameCommand } from "./minigames";
import { applyBarGameCommand } from "./bargames";
import { applyShotSkiCommand } from "./shotski";
import { applyCongaCommand } from "./conga";
import { applyXcCommand } from "./xc";
import { applyCoatCommand, coatAfterAct, coatStopsLeave } from "./coat";
import { clubsClosed } from "./closing";
import { grantLiftPass } from "./liftPass";
import { CLUB_DOOR, CLUB_OPEN_H, clubConcept } from "./clubs";
import { onBought, partyAct, priceOf, type PartyAction } from "./party";
import { applySkiHireCommand, noteRental } from "./skiHire";
import { exitLift } from "./liftExit";
import { applySit } from "./sit";
import { hopStart } from "./hop";
import { hotspotById, landingAt } from "./hopSpots";
import type { Command, ItemId, SimState, SimWorld } from "./types";
import { LIFT_BOARD_M } from "../world/spots";

export function buttSlope(w: Pick<SimWorld, "heightAt" | "pisteAt" | "isOnRoad">, x: number, z: number): boolean {
  if (w.isOnRoad(x, z)) return false;
  if (w.pisteAt(x, z)) return true;
  const gx = (w.heightAt(x + 1.5, z) - w.heightAt(x - 1.5, z)) / 3;
  const gz = (w.heightAt(x, z + 1.5) - w.heightAt(x, z - 1.5)) / 3;
  return Math.hypot(gx, gz) > 0.1;
}

/** A place says its line once a game day, and again when the line itself has changed. */
function greet(s: SimState, id: string, line: string): void {
  const today = day(s);
  if (s.greeted?.day !== today) s.greeted = { day: today, lines: {} };
  if (s.greeted.lines[id] === line) return;
  s.greeted.lines[id] = line;
  toast(s, line);
}

function enterVenue(s: SimState, cmd: Extract<Command, { type: "enter" }>, w: SimWorld): void {
  const p = s.player;
  const st = s.stats;
  if (p.mode !== "walk") return;
  const v = w.features.venues.find((q) => q.id === cmd.venueId);
  const iw = w.interior?.(cmd.venueId) ?? null;
  const door = v ? v.door : iw ? [iw.door.x, iw.door.z] : null;
  if (!door || Math.hypot(door[0] - p.x, door[1] - p.z) > 8) return;
  if (v && thrownOutOf(s, v.id)) {
    toast(
      s,
      `${v.kind === "club" ? "The bouncer" : "The staff"} at ${v.name} fold${v.kind === "club" ? "s his" : " their"} arms. "${doorLine(venueStrikes(s, v.id))}" Come back after ${reopens(s, s.brawl?.barOut?.[v.id] ?? s.time)}.`,
      "bad",
    );
    return;
  }
  if (v?.kind === "club" && clubsClosed(s)) {
    toast(s, `${v.name} is closed for the night. Come back after 0${CLUB_OPEN_H}:00.`, "info");
    return;
  }
  if (v && v.kind === "club" && venueHasTag(v.id, "arena") && st.intox > 78) {
    toast(s, `Bouncer at ${v.name}: "Not tonight, reindeer."`, "bad");
    return;
  }
  if (v && v.kind === "club" && !venueHasTag(v.id, "arena")) {
    const door = CLUB_DOOR[clubConcept(v.name, v.id)];
    if (st.intox > door.maxIntox) {
      toast(s, `Bouncer at ${v.name}: ${pick(s, door.refuse)}`, "bad");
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
    greet(s, cmd.venueId, iw.greeting);
  }
  return;
}

function leaveVenue(s: SimState, w: SimWorld): void {
  const p = s.player;
  if (p.mode !== "inside") return;
  if (coatStopsLeave(s, w)) return;
  const iw = s.interior ? (w.interior?.(s.interior.id) ?? null) : null;
  if (iw) stepOutside(p, iw.door, w);
  p.mode = "walk";
  p.venueId = null;
  p.vx = p.vy = p.vz = 0;
  s.interior = null;
  return;
}

function interiorWarp(s: SimState, cmd: Extract<Command, { type: "interiorWarp" }>, w: SimWorld): void {
  const p = s.player;
  const it = s.interior;
  if (p.mode !== "inside" || !it) return;
  it.x = cmd.x;
  it.z = cmd.z;
  it.yaw = cmd.yaw;
  it.seat = -1;
  it.y = w.interior?.(it.id)?.floorAt(cmd.x, cmd.z) ?? 0;
  p.vx = p.vz = 0;
  return;
}

type Step = readonly [ahead: number, aside: number];
const BESIDE: readonly Step[] = [
  [0.55, 0],
  [0.3, 0.5],
  [0.3, -0.5],
  [0, 0.6],
  [0, -0.6],
  [-0.2, 0.7],
  [-0.2, -0.7],
  [0.2, 0.8],
  [0.2, -0.8],
  [0.2, 1.1],
  [0.2, -1.1],
  [0.2, 1.4],
  [0.2, -1.4],
  [0.2, 1.7],
  [0.2, -1.7],
];
const BEHIND: Step = [-0.75, 0];
const FROM_STOOL = [BEHIND, ...BESIDE];
const FROM_CHAIR = [...BESIDE, BEHIND];
const BODY_R = 0.3;
const SEAT_APART = 0.45;
const OWN_APART = 0.4;
const OWN_BENCH_APART = 0.7;
const _spot = { x: 0, y: 0, z: 0 };

/** Up from a chair there is a place to stand next to it: on the seat itself you would stand in the chair. */
function standBeside(it: NonNullable<SimState["interior"]>, w: SimWorld): void {
  const room = w.interior?.(it.id);
  const seat = room?.seats[it.seat];
  if (!room || !seat || seat.type === "bed") return;
  const single = seat.type === "chair" || seat.type === "stool";
  const fx = -Math.sin(seat.yaw),
    fz = -Math.cos(seat.yaw);
  const level = room.floorAt(seat.x, seat.z);
  const put = (ahead: number, aside: number): typeof _spot => {
    _spot.x = seat.x + fx * ahead - fz * aside;
    _spot.z = seat.z + fz * ahead + fx * aside;
    return _spot;
  };
  const apart = single ? OWN_APART : OWN_BENCH_APART;
  const inFront = single ? 0.3 : 0.2;
  const clearWay = (ahead: number, aside: number): boolean =>
    [0.25, 0.5, 0.75].every((k) => !room.collide(put(inFront + (ahead - inFront) * k, aside * k), 0.02));
  for (const step of seat.type === "stool" ? FROM_STOOL : single ? FROM_CHAIR : BESIDE) {
    const [ahead, aside] = step;
    if (step !== BEHIND && !clearWay(ahead, aside)) continue;
    const at = put(ahead, aside);
    for (let i = 0; i < 3 && room.collide(at, BODY_R); i++);
    const front = (at.x - seat.x) * fx + (at.z - seat.z) * fz;
    if (room.collide(at, BODY_R - 0.001) || (!single && front < -0.3)) continue;
    if ((front < OWN_APART && Math.hypot(at.x - seat.x, at.z - seat.z) < apart) || Math.abs(room.floorAt(at.x, at.z) - level) > 0.3) continue;
    if (room.seats.some((q) => q !== seat && Math.hypot(q.x - at.x, q.z - at.z) < SEAT_APART)) continue;
    it.x = at.x;
    it.z = at.z;
    return;
  }
}

function sitInterior(s: SimState, cmd: Extract<Command, { type: "sit" }>, w: SimWorld): void {
  const p = s.player;
  const it = s.interior;
  if (p.mode !== "inside" || !it) return;
  const seat = cmd.seat >= 0 ? w.interior?.(it.id)?.seats[cmd.seat] : undefined;
  if (cmd.seat >= 0 && (!seat || Math.hypot(seat.x - it.x, seat.z - it.z) > 2.5)) return;
  if (!seat && it.seat >= 0) standBeside(it, w);
  it.seat = seat ? cmd.seat : -1;
  p.vx = p.vz = 0;
  return;
}

function toggleSkis(s: SimState, cmd: Extract<Command, { type: "toggleSkis" }>, w: SimWorld): void {
  const p = s.player;
  const st = s.stats;
  if (p.mode === "ski" && p.butt) {
    p.mode = "walk";
    p.butt = false;
    p.vx = p.vy = p.vz = 0;
  } else if (p.mode === "ski") {
    p.mode = "walk";
    p.vx = p.vy = p.vz = 0;
  } else if (p.mode === "walk") {
    if (!st.hasSkis && !cmd.butt && !buttSlope(w, p.x, p.z)) return;
    if (!st.hasSkis || cmd.butt) {
      p.mode = "ski";
      p.butt = true;
      p.buttMoved = false;
      p.buttStill = 0;
      p.steer = 0;
      p.vx *= 0.5;
      p.vz *= 0.5;
      p.vy = 0;
      quip(s, "A/D steer · S brake · C stand up", "info", 900);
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
      );
    else quip(s, onBoard(s) ? "W push · A/D carve · S brake · Space jump" : "W pole · A/D carve · S plough · Space jump", "info", 900);
  }
  return;
}

function rideLift(s: SimState, cmd: Extract<Command, { type: "rideLift" }>, w: SimWorld): void {
  const p = s.player;
  const st = s.stats;
  if (p.mode !== "walk" && p.mode !== "ski") return;
  const path = w.liftPath(cmd.liftId);
  if (!path) return;
  const b = path.points[0];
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
  return;
}

function hopTo(s: SimState, cmd: Extract<Command, { type: "hop" }>, w: SimWorld): void {
  const h = hotspotById(w, cmd.id);
  if (!h || !hopStart(s)) return;
  const at = landingAt(w, h, s.drive?.vehicles ?? [], LAND);
  teleport(s, { x: at[0], z: at[1], yaw: h.yaw }, w);
  return;
}

export function applyCommand(s: SimState, cmd: Command, w: SimWorld): void {
  if (s.blackout) return;
  const p = s.player;
  switch (cmd.type) {
    case "buy":
      buy(s, cmd.item, w);
      break;

    case "enter":
      return enterVenue(s, cmd, w);

    case "leave":
      return leaveVenue(s, w);

    case "interiorWarp":
      return interiorWarp(s, cmd, w);

    case "benchSit":
      applySit(s, cmd, w);
      break;

    case "sit":
      return sitInterior(s, cmd, w);

    case "toggleSkis":
      return toggleSkis(s, cmd, w);

    case "rideLift":
      return rideLift(s, cmd, w);

    case "liftExit":
      exitLift(s, w);
      break;

    case "fastForward":
      p.fastForward = cmd.on;
      break;

    case "act":
      act(s, cmd.action, w);
      coatAfterAct(s, cmd.action, w);
      break;

    case "coat":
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

    case "loot":
      applyLootCommand(s, cmd.cmd, w);
      break;

    case "things": {
      const got = applyThingsCommand(s, cmd.cmd);
      if (got) buy(s, got, w);
      break;
    }

    case "pee":
      applyPeeCommand(s, cmd);
      break;

    case "minigame":
      applyMinigameCommand(s, cmd.cmd);
      break;

    case "fishnet":
      applyFishnetCommand(s, cmd.cmd);
      break;

    case "cold":
      applyColdCommand(s, cmd.cmd);
      break;

    case "hut":
      applyHutCommand(s, cmd.cmd);
      break;

    case "prizeDeer":
      applyPrizeDeerCommand(s, cmd.cmd);
      break;

    case "roofload":
      applyRoofCommand(s, cmd.cmd);
      break;

    case "bargame":
      applyBarGameCommand(s, cmd);
      break;

    case "shotski":
      applyShotSkiCommand(s, cmd.cmd, w);
      break;

    case "conga":
      applyCongaCommand(s, cmd);
      break;

    case "xc":
      applyXcCommand(s, cmd.cmd, w);
      break;

    case "skiHire":
      applySkiHireCommand(s, cmd, w);
      break;

    case "climbSeen":
      applyClimbCommand(s, cmd);
      break;

    case "hop":
      return hopTo(s, cmd, w);

    case "drops":
      applyDropCommand(s, cmd.cmd);
      break;

    case "encounter":
      applyEncounterCommand(s, cmd.cmd);
      break;

    case "pike":
      applyPikeCommand(s, cmd);
      break;

    case "teleport":
      teleport(s, cmd, w);
      break;
  }
}

const LAND: [number, number] = [0, 0];

function teleport(s: SimState, cmd: { x: number; z: number; yaw?: number }, w: SimWorld): void {
  const p = s.player;
  p.mode = p.mode === "ski" ? "ski" : "walk";
  p.clm = p.perch = null;
  p.liftId = null;
  p.venueId = null;
  s.interior = null;
  p.x = cmd.x;
  p.z = cmd.z;
  p.y = w.heightAt(cmd.x, cmd.z);
  p.vx = p.vy = p.vz = 0;
  p.grounded = true;
  p.trick = null;
  if (cmd.yaw !== undefined) p.yaw = cmd.yaw;
}

function buy(s: SimState, id: ItemId, w: SimWorld): void {
  const st = s.stats;
  const def = ITEMS[id];
  if (!def) return;
  if (id === "liftpass" && st.hasLiftPass) return say(s, "You already have a lift pass.");
  const xcKind = id === "xcclassic" ? "classic" : id === "xcskate" ? "skate" : null;
  if ((id === "rental" || id === "boardrental" || xcKind) && s.drive?.skis)
    return say(s, `"Whose are those?" No rental while you carry the ${s.drive.skis.label}. Lose them first.`, "bad");
  if (id === "rental" && st.hasSkis && !st.xcSkis && !ownsBoard(st)) return say(s, "You already have skis. Two pairs would be greedy.");
  if (id === "boardrental" && ownsBoard(st)) return say(s, "You already have a board.");
  if (xcKind && st.hasSkis && st.xcSkis === xcKind) return say(s, "You already have those.");
  if (id !== "liftpass" && id !== "rental" && id !== "boardrental" && !xcKind && bannedAt(s, s.player.venueId))
    return say(s, '"You\'re the one who was punching people outside. Not tonight."', "bad");
  const price = priceOf(s, id, w);
  if (st.money < price) return say(s, "Card declined. The bartender looks at you with deep pity.", "bad");
  if (buyToHand(s, id, price)) return onBought(s, id, w);
  st.money -= price;
  let line0 = "";
  const before = st.intox;
  st.intox = clamp(st.intox + (def.intox ?? 0), 0, 100);
  st.warmth = clamp(st.warmth + (def.warmth ?? 0), 0, 100);
  st.energy = clamp(st.energy + (def.energy ?? 0) * (1 - 0.3 * (st.hangover / 100)), 0, 100);
  st.fun += def.fun ?? 0;
  if ((def.intox ?? 0) > 0) s.record.drinks++;
  if (id === "liftpass") grantLiftPass(s);
  if (id === "hernekeitto") line0 = eatSoup(s);
  if (id === "carrot") st.carrots = (st.carrots ?? 0) + 1;
  if (id === "rental") {
    if (st.xcSkis) line0 = "You hand back the skinny skis. ";
    else if (ownsBoard(st)) line0 = "You hand back the board for two planks. ";
    st.hasSkis = true;
    st.xcSkis = undefined;
    st.board = undefined;
    noteRental(s, "downhill");
  }
  if (id === "boardrental") {
    if (st.hasSkis) line0 = "You swap your skis for a board. ";
    st.hasSkis = true;
    st.xcSkis = undefined;
    st.board = true;
    noteRental(s, "board");
  }
  if (xcKind) {
    if (st.hasSkis) line0 = "You swap your skis. ";
    st.hasSkis = true;
    st.xcSkis = xcKind;
    st.board = undefined;
    noteRental(s, xcKind);
  }
  noteHand(s, consumeKind(id) ?? "take", id);
  let line = line0 + pick(s, def.lines);
  if (id === "liftpass" && st.passNextDay) line += " It is good all of tomorrow too.";
  if (before < 50 && st.intox >= 50) line += " Your skiing is probably fine. (It is not.)";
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
      skipTime(s, 15);
      return say(s, pick(s, DANCE_LINES), "good");
    case "karaoke": {
      skipTime(s, 10);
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
      skipTime(s, 20);
      return say(s, pick(s, SAUNA_LINES), "good");
    case "sleep":
      return sleep(s);
    case "avanto":
      s.dips = (s.dips ?? 0) + 1;
      st.warmth = clamp(st.warmth - 45, 0, 100);
      st.energy = clamp(st.energy + 12, 0, 100);
      st.intox = clamp(st.intox - 6, 0, 100);
      st.hangover = clamp(st.hangover - 20, 0, 100);
      st.fun += 8;
      skipTime(s, 5);
      if (wx.kind === "cold" && wx.k > 0.4) {
        st.fun += 10;
        return say(s, "AVANTO AT −30. Your hair freezes into a helmet.", "good");
      }
      return say(s, pick(s, AVANTO_LINES), "good");
    case "avantoWin":
      st.money += AVANTO_PRIZE;
      st.fun += 15;
      skipTime(s, 5);
      return say(s, pick(s, AVANTO_WIN_LINES), "good");
    default:
      return partyAct(s, action as PartyAction, w);
  }
}

const AVANTO_PRIZE = 20;
const AVANTO_WIN_LINES = [
  'You are the last one in the ice hole. The Finns pay the €20 bet. "Jääkarhu," says Veikko.',
  "Everyone else has gone to the sauna to complain. You float on alone, a very cold winner. €20 and a title nobody can pronounce.",
];

const AVANTO_LINES = [
  "Your soul briefly leaves your body.",
  "AVANTO! You make a sound only dolphins can hear.",
  "Every hangover cell in your body evacuates at once.",
];

function say(s: SimState, text: string, kind: "info" | "good" | "bad" | "drunk" = "info"): void {
  s.venueLine = text;
  toast(s, text, kind);
}
