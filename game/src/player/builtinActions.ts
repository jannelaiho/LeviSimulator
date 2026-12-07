/**
 * The built-in E / Q context actions (see src/player/actions.ts for the registry and the priority table).
 * main.ts calls registerBuiltinActions() once; everything here only wraps existing systems.
 *
 *   E: walkable interiors · get out of a vehicle · pick up · vehicles / skis / hop in (hold: brush / dig) ·
 *      join a happening · talk · venue doors · lifts · lift ticket booths
 *   Q: at the wheel: horn (hold: max wipers) · drink / cigarette in hand (hold: put it down) ·
 *      skis on / off, butt-slide, get up (hold, empty hands: light a cigarette, else put the skis down)
 */
import { buttSlope } from "../sim/commands"; // (sweepfix) Q = butt-slide on a slope without skis
import { liftClosedReason, liftGateNote } from "../weather/runtime"; // (wx) upper lifts close in a blizzard
import { reachable, groundLabel, drinkName, type Command, type SimState } from "../sim";
import type { LiftData, World } from "../types";
import type { NpcSystem } from "../npc";
import type { DriveSystem } from "../drive";
import type { EventSystem } from "../events";
import type { InteriorSystem } from "../interiors";
import { escapeHtml } from "../ui/hud";
import { registerAction, PRIORITY, aimAt, currentViewYaw } from "./actions";
import { ARRIVING_SPEED, interactionSpots, liftEntrySpot, SpotReach, type InteractionSpot } from "../world/spots";
import { visibilityLoss } from "../sim/vehicle";
import { livePos } from "../events/rules"; // (prompt2)
import { stashCommand, stashLabel } from "./skiStash"; // (skistash) Hold Q: stash the skis in a rack / the snow
import { DOOR_REACH } from "./reach";

export interface BuiltinDeps {
  /** placement: where buildings stand, so a lift's entrance is not inside one */
  world: World & { placement?: { nearBuilding(x: number, z: number, margin: number): boolean } };
  npcs: NpcSystem;
  drive: DriveSystem;
  events: EventSystem;
  interiors: InteriorSystem;
  /** open the lift ticket booth menu (no lift pass) */
  openBooth: (liftName: string) => void;
}

/** (prompt2) happenings whose E radius is around the moving group (livePos), not a fixed stand */
const MOVING = new Set(["polttarit", "celeb", "santa", "torch"]);
const onFoot = (s: SimState) => s.player.mode === "walk" || s.player.mode === "ski";

export function registerBuiltinActions(d: BuiltinDeps): void {
  const { world, npcs, drive, events, interiors } = d;

  // ------------------------------------------------------------------ E
  registerAction({
    id: "interior",
    priority: PRIORITY.interior,
    where: "indoors",
    raw: true,
    label: (s) => interiors.prompt(s),
    run: (s) => interiors.interact(s),
    at: (s) => {
      // (prompt2) the counter / seat / person the room prompt points at (room coords)
      const t = interiors.touchTargets(s, 4).find((q) => q.top);
      return t ? { x: t.x, z: t.z } : null;
    },
  });

  registerAction({
    id: "seat",
    priority: PRIORITY.seat,
    label: (s) => (s.player.mode === "drive" ? drive.eLabel(s) : null),
    run: (s, c) => drive.eRun(s, c),
  });

  registerAction({
    id: "pickUp",
    priority: PRIORITY.pickUp,
    label: (s) => {
      const g = onFoot(s) ? reachable(s) : null;
      return g ? `Pick up ${groundLabel(g)}` : null;
    },
    run: (s, c) => void c.push({ type: "carry", cmd: { a: "drop" } }), // "drop" picks up whatever is in reach first
  });

  registerAction({
    id: "vehicle",
    priority: PRIORITY.vehicle,
    label: (s) => {
      if (!onFoot(s)) return null;
      const e = drive.eLabel(s);
      return e === null && drive.brushLabel(s) !== null ? "" : e;
    },
    run: (s, c) => drive.eRun(s, c),
    holdLabel: (s) => drive.brushLabel(s),
    at: (s) => drive.targetAt(s), // (prompt2) competing targets: measured to the car's side
    hold: (s, c) => drive.startBrush(s, c), // brushing continues while E is held (main.ts → SimInput.brush)
  });

  registerAction({
    id: "event",
    priority: PRIORITY.event,
    label: (s) => (onFoot(s) ? (events.rules.action(s)?.label ?? null) : null),
    run: (s, c) => events.rules.act(s, c),
    at: (s) => {
      // (prompt2) moving happenings (stag party, celebrity, Santa, torch run): where the group is now
      const a = onFoot(s) ? events.rules.action(s) : null;
      if (!a || !MOVING.has(a.h.kind)) return null;
      const q = livePos(events.rules.P, a.h, s.time);
      if (a.h.kind === "celeb") events.rules.starAt(a.h, q); // where this client draws the celebrity
      return { x: q[0], z: q[1], r: 1 };
    },
  });

  registerAction({
    id: "talk",
    priority: PRIORITY.talk,
    label: (s) => {
      const p = s.player;
      if (!onFoot(s) || world.venueNear(p.x, p.z, 1.5)) return null;
      const n = npcs.talkTarget(p.x, p.z, p.yaw); // (interact) sticky pick (was nearestTalkable)
      if (n?.role === "game") return "Take your kill"; // (hunt) src/player/hunting.ts
      return n ? `Talk to the ${escapeHtml(n.label)}` : null;
    },
    run: (s) => !!npcs.talk(s.player.x, s.player.z, s.player.yaw),
    // (interact) walking NPCs don't steal the prompt from doors / lifts / minigames unless you look right at them
    focus: "mobile",
    aim: (s) => {
      const p = s.player;
      const n = npcs.talkTarget(p.x, p.z, p.yaw);
      return n ? aimAt(p.x, p.z, p.yaw, n.body.x, n.body.z) : 0;
    },
    at: (s) => {
      // (touch3) world tag over the person
      const n = npcs.talkTarget(s.player.x, s.player.z, s.player.yaw);
      return n ? { x: n.body.x, y: n.body.y, z: n.body.z } : null;
    },
  });

  registerAction({
    id: "door",
    priority: PRIORITY.door,
    focus: "static", // (interact)
    label: (s) => {
      const v = onFoot(s) ? interiors.doorNear(s.player.x, s.player.z, DOOR_REACH) : null;
      return v ? `Enter ${escapeHtml(v.name)}` : null;
    },
    at: (s) => {
      // (touch3) world tag over the door
      const v = interiors.doorNear(s.player.x, s.player.z, DOOR_REACH);
      return v?.door ? { x: v.door[0], z: v.door[1] } : null;
    },
    run: (s, c) => {
      const v = interiors.doorNear(s.player.x, s.player.z, DOOR_REACH);
      if (!v) return false;
      if (s.player.mode === "ski") c.push({ type: "toggleSkis" });
      interiors.requestEnter(v.id);
    },
  });

  // a lift is boarded at its station's entrance, from the queue in front of it; tickets at the booth's window
  const liftById = new Map<string, LiftData>();
  const building = world.placement?.nearBuilding;
  for (const l of world.features.lifts) {
    liftById.set(l.id, l);
    if (l.points.length >= 2) interactionSpots.add(liftEntrySpot(l, building && ((x, z) => building(x, z, 0.3))));
  }
  const liftSpots = interactionSpots.of("lift");
  const boothSpots = interactionSpots.of("booth");
  const liftReach = new SpotReach(() => liftSpots);
  const boothReach = new SpotReach(() => boothSpots);
  const liftEntry = (s: SimState): InteractionSpot | null => {
    const p = s.player;
    return onFoot(s) ? liftReach.pick(p.x, p.z, p.yaw, currentViewYaw(), p.speed > ARRIVING_SPEED) : null;
  };
  const liftHere = (s: SimState): LiftData | null => {
    const sp = liftEntry(s);
    return sp ? (liftById.get(sp.ref) ?? null) : null;
  };
  const boothHere = (s: SimState): InteractionSpot | null => (onFoot(s) ? boothReach.pick(s.player.x, s.player.z, s.player.yaw, currentViewYaw()) : null);
  registerAction({
    id: "lift",
    priority: PRIORITY.lift,
    focus: "static",
    label: (s) => {
      const lift = liftHere(s);
      return lift ? `Ride ${escapeHtml(lift.name)}${s.stats.hasLiftPass ? "" : " (buy a lift pass)"}${escapeHtml(liftGateNote(lift))}` : null;
    },
    // the touch tag and the competing-targets rule: the station's entrance
    at: (s) => liftEntry(s),
    run: (s, c) => {
      const lift = liftHere(s);
      if (!lift) return false;
      if (events.liftHold(s)) return;
      // a blizzard on the upper fell or the early season: a clear reason at the gate
      const closed = liftClosedReason(lift);
      if (closed) {
        s.events.push({ text: `⛔ ${closed}`, kind: "bad" });
        return;
      }
      if (!s.stats.hasLiftPass) d.openBooth(lift.name);
      else c.push({ type: "rideLift", liftId: lift.id });
    },
  });
  registerAction({
    id: "lift:booth",
    priority: PRIORITY.door + 10,
    focus: "static",
    label: (s) => (boothHere(s) ? "Lift tickets · ticket booth" : null),
    at: (s) => boothHere(s),
    run: (s) => {
      const sp = boothHere(s);
      if (!sp) return false;
      d.openBooth(sp.name);
    },
  });

  // ------------------------------------------------------------------ Q
  registerAction({
    id: "drive",
    key: "Q",
    priority: PRIORITY.drive,
    label: (s) => (drive.driving(s) ? "Horn" : null),
    run: (s) => drive.hornNow(s),
    holdLabel: (s) => {
      const v = drive.driving(s);
      return v && visibilityLoss(v) > 0.05 ? "max wipers" : "";
    },
    hold: () => {}, // SimInput.brush while held (main.ts)
  });

  /** both a drink and a cigarette: Q alternates sip / drag */
  let nextDrag = false;
  const handsUse = (s: SimState): "sip" | "drag" | "glass" | null => {
    const c = s.carry;
    if (!c || s.player.mode === "drive" || s.player.mode === "crashed") return null;
    const sip = !!c.hand && c.hand.sips > 0;
    if (sip && c.smoke) return nextDrag ? "drag" : "sip";
    if (sip) return "sip";
    if (c.smoke) return "drag";
    return c.hand ? "glass" : null;
  };
  registerAction({
    id: "hands",
    key: "Q",
    priority: PRIORITY.hands,
    where: "both",
    label: (s) => {
      const u = handsUse(s);
      const c = s.carry!;
      if (u === "sip") return `Sip your ${drinkName(c.hand!.item)} (${c.hand!.sips}/${c.hand!.total})`;
      if (u === "drag") return `Drag (${c.smoke!.drags} left)`;
      if (u === "glass") return "Put the empty glass down";
      return null;
    },
    run: (s, c) => {
      const u = handsUse(s);
      if (!u) return false;
      if (u === "glass") c.push({ type: "carry", cmd: { a: "drop", put: true } });
      else c.push({ type: "carry", cmd: { a: "use", smoke: u === "drag" } });
      if (s.carry?.hand && s.carry.smoke) nextDrag = u === "sip";
    },
    holdLabel: (s) => {
      const c = s.carry;
      if (!c || (!c.hand && !c.smoke) || s.player.mode === "drive" || s.player.mode === "lift") return null;
      return c.hand ? (c.hand.sips ? `put the ${drinkName(c.hand.item)} down` : null) : "stub it out";
    },
    hold: (s, c) => void c.push({ type: "carry", cmd: { a: "drop", put: true } }),
  });

  registerAction({
    id: "skis",
    key: "Q",
    priority: PRIORITY.skis,
    label: (s) => {
      const p = s.player;
      const board = s.drive?.skis?.kind === "board";
      if (p.mode === "ski") return p.butt ? "Get up" : p.speed < 0.5 ? (board ? "Snowboard off" : "Skis off") : "";
      if (p.mode !== "walk") return null;
      if (!s.stats.hasSkis) return buttSlope(world, p.x, p.z) ? "Butt-slide" : ""; // (sweepfix) no skis on a slope: say what Q does ("" keeps hold Q = light up)
      return p.onRoad === false || p.onPath ? (board ? "Snowboard on" : s.stats.xcSkis ? "XC skis on" : "Skis on") : ""; // (xc) (pathski) footpaths are ski snow too
    },
    run: (s, c) => void c.push({ type: "toggleSkis" }),
    holdLabel: (s) => {
      const p = s.player;
      if (p.butt || (p.mode === "ski" && p.speed > 1.5)) return null;
      const stash = stashLabel(s); // (skistash) a rack here / snow underfoot: stash the skis (before lighting up)
      if (stash) return stash;
      // light a cigarette / put the skis down: quiet (it's in the help and in the "you bought smokes" line)
      return (s.carry?.cigs ?? 0) > 0 || s.stats.hasSkis ? "" : null;
    },
    hold: (s, c) => {
      const stash = stashCommand(s); // (skistash)
      if (stash) return void c.push(stash);
      if ((s.carry?.cigs ?? 0) > 0) c.push({ type: "carry", cmd: { a: "use", smoke: true } });
      else c.push({ type: "carry", cmd: { a: "drop", put: true } });
    },
  });
}

/** For main.ts: Shift+Q = butt-slide (even with skis on), or get up. */
export function buttSlide(s: SimState, commands: Command[]): boolean {
  const p = s.player;
  if (p.mode !== "walk" && p.mode !== "ski") return false;
  if (p.mode === "ski" && !p.butt) commands.push({ type: "toggleSkis" }); // skis off first, then sit
  commands.push({ type: "toggleSkis", butt: true });
  return true;
}
