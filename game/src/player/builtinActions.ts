import { buttSlope } from "../sim/commands";
import { liftClosedReason, liftGateNote } from "../weather/runtime";
import { reachable, groundLabel, type Command, type SimState } from "../sim";
import type { LiftData, World } from "../types";
import type { NpcSystem } from "../npc";
import type { DriveSystem } from "../drive";
import type { EventSystem } from "../events";
import type { InteriorSystem } from "../interiors";
import { escapeHtml } from "../ui/hud";
import { PEOPLE, registerAction, PRIORITY, aimAt, currentViewYaw } from "./actions";
import { ARRIVING_SPEED, interactionSpots, liftEntrySpot, SpotReach, type InteractionSpot } from "../world/spots";
import { driveOf, visibilityLoss } from "../sim/vehicle";
import { livePos } from "../events/rules";
import { stashCommand, stashLabel } from "./skiStash";
import { DOOR_REACH } from "./reach";
import { sledSim } from "../sledhill/simHook";
import { onBoard } from "../sim/board";

export interface BuiltinDeps {
  world: World & { placement?: { nearBuilding(x: number, z: number, margin: number): boolean } };
  npcs: NpcSystem;
  drive: DriveSystem;
  events: EventSystem;
  interiors: InteriorSystem;
  openBooth: (liftName: string) => void;
}

const MOVING = new Set(["polttarit", "celeb", "santa", "torch"]);
const onFoot = (s: SimState) => s.player.mode === "walk" || s.player.mode === "ski";

export function registerBuiltinActions(d: BuiltinDeps): void {
  registerEntryActions(d);
  registerPeopleActions(d);
  registerLiftActions(d);
  registerRideKeyActions(d);
}

function registerEntryActions(d: BuiltinDeps): void {
  const { drive, interiors } = d;

  registerAction({
    id: "interior",
    standing: (s) => interiors.standing(s),
    kind: (s) => interiors.eKind(s),
    priority: PRIORITY.interior,
    where: "indoors",
    raw: true,
    label: (s) => interiors.prompt(s),
    run: (s) => interiors.interact(s),
    at: (s) => {
      const t = interiors.touchTargets(s, 4).find((q) => q.top);
      return t ? { x: t.x, z: t.z } : null;
    },
  });

  registerAction({
    id: "seat",
    standing: true,
    priority: PRIORITY.seat,
    label: (s) => (s.player.mode === "drive" ? drive.eLabel(s) : null),
    kind: (s) => drive.eKind(s),
    run: (s, c) => drive.eRun(s, c),
  });

  registerAction({
    id: "pickUp",
    priority: PRIORITY.pickUp,
    label: (s) => {
      const g = onFoot(s) ? reachable(s) : null;
      return g ? `Pick up ${groundLabel(g)}` : null;
    },
    run: (s, c) => void c.push({ type: "carry", cmd: { a: "drop" } }),
  });

  registerAction({
    id: "vehicle",
    priority: PRIORITY.vehicle,
    label: (s) => {
      if (!onFoot(s)) return null;
      const e = drive.eLabel(s);
      return e === null && drive.brushLabel(s) !== null ? "" : e;
    },
    kind: (s) => drive.eKind(s),
    run: (s, c) => drive.eRun(s, c),
    holdLabel: (s) => drive.brushLabel(s),
    longHold: (s) => drive.longBrush(s),
    at: (s) => drive.targetAt(s),
    waitsFor: { ids: ["nuutti.meet"], when: (s) => drive.eKind(s) === "theft" },
    hold: (s, c) => drive.startBrush(s, c),
    latches: (s) => (driveOf(s).brushing ?? -1) >= 0 || drive.brushLabel(s) !== null,
  });
}

function registerPeopleActions(d: BuiltinDeps): void {
  const { world, npcs, events, interiors } = d;

  registerAction({
    id: "event",
    priority: PRIORITY.event,
    label: (s) => (onFoot(s) ? (events.rules.action(s)?.label ?? null) : null),
    run: (s, c) => events.rules.act(s, c),
    at: (s) => {
      const a = onFoot(s) ? events.rules.action(s) : null;
      if (!a || !MOVING.has(a.h.kind)) return null;
      const q = livePos(events.rules.P, a.h, s.time);
      if (a.h.kind === "celeb") events.rules.starAt(a.h, q);
      return { x: q[0], z: q[1], r: 1 };
    },
  });

  registerAction({
    id: "talk",
    priority: PRIORITY.talk,
    label: (s) => {
      const p = s.player;
      if (!onFoot(s) || world.venueNear(p.x, p.z, 1.5)) return null;
      const n = npcs.talkTarget(p.x, p.z, p.yaw);
      if (n?.role === "game") return "Take your kill";
      return n ? `Talk to the ${escapeHtml(n.label)}` : null;
    },
    run: (s) => !!npcs.talk(s.player.x, s.player.z, s.player.yaw),
    waitsFor: {
      ids: ["ride:mount"],
      when: (s) => {
        const role = npcs.talkTarget(s.player.x, s.player.z, s.player.yaw)?.role;
        return role === "reindeer" || role === "herder";
      },
    },
    // walking NPCs don't steal the prompt from doors / lifts / minigames unless you look right at them
    focus: "mobile",
    aim: (s) => {
      const p = s.player;
      const n = npcs.talkTarget(p.x, p.z, p.yaw);
      return n ? aimAt(p.x, p.z, p.yaw, n.body.x, n.body.z) : 0;
    },
    at: (s) => {
      const n = npcs.talkTarget(s.player.x, s.player.z, s.player.yaw);
      return n ? { x: n.body.x, y: n.body.y, z: n.body.z } : null;
    },
  });

  registerAction({
    id: "door",
    priority: PRIORITY.door,
    focus: "static",
    label: (s) => {
      const v = onFoot(s) ? interiors.doorNear(s.player.x, s.player.z, DOOR_REACH) : null;
      return v ? `Enter ${escapeHtml(v.name)}` : null;
    },
    at: (s) => {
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
}

function registerLiftActions(d: BuiltinDeps): void {
  const { world, events } = d;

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
    beats: PEOPLE,
    label: (s) => {
      const lift = liftHere(s);
      return lift
        ? `Ride ${escapeHtml(lift.name)}${s.stats.hasLiftPass || liftClosedReason(lift) ? "" : " (buy a lift pass)"}${escapeHtml(liftGateNote(lift))}`
        : null;
    },
    at: (s) => liftEntry(s),
    run: (s, c) => {
      const lift = liftHere(s);
      if (!lift) return false;
      if (events.liftHold(s)) return;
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
    label: (s) => (boothHere(s) ? "Buy a lift pass at the ticket booth" : null),
    at: (s) => boothHere(s),
    run: (s) => {
      const sp = boothHere(s);
      if (!sp) return false;
      d.openBooth(sp.name);
    },
  });
}

function registerRideKeyActions(d: BuiltinDeps): void {
  const { world, drive } = d;
  const blurred = (s: SimState): boolean => {
    const v = drive.driving(s);
    return !!v && visibilityLoss(v) > 0.05;
  };

  registerAction({
    id: "drive",
    key: "Q",
    priority: PRIORITY.drive,
    label: (s) => (drive.driving(s) ? "Horn" : null),
    run: (s) => drive.hornNow(s),
    holdLabel: (s) => {
      return blurred(s) ? "max wipers" : "";
    },
    hold: () => {},
    latches: blurred,
  });

  registerAction({
    id: "skis",
    key: "C",
    priority: PRIORITY.skis,
    label: (s) => {
      const p = s.player;
      const board = onBoard(s);
      if (sledSim.riding) return null;
      if (p.mode === "ski") return p.butt ? "Get up" : p.speed < 0.5 ? (board ? "Snowboard off" : "Skis off") : "";
      if (p.mode !== "walk") return null;
      if (!s.stats.hasSkis) return buttSlope(world, p.x, p.z) ? "Butt-slide" : "";
      return p.onRoad === false || p.onPath ? (board ? "Snowboard on" : s.stats.xcSkis ? "XC skis on" : "Skis on") : "";
    },
    kind: (s) => {
      const p = s.player;
      if (p.mode === "ski") return p.butt ? "getUp" : p.speed < 0.5 ? "skisOff" : null;
      return p.mode === "walk" && s.stats.hasSkis && (p.onRoad === false || p.onPath) ? "skisOn" : null;
    },
    run: (s, c) => void c.push({ type: "toggleSkis" }),
    holdLabel: (s) => {
      const p = s.player;
      if (p.butt || (p.mode === "ski" && p.speed > 1.5)) return null;
      const stash = stashLabel(s);
      if (stash) return stash;
      return null;
    },
    hold: (s, c) => {
      const stash = stashCommand(s);
      if (stash) return void c.push(stash);
      c.push({ type: "toggleSkis" });
    },
  });
}

export function buttSlide(s: SimState, commands: Command[]): boolean {
  const p = s.player;
  if (p.mode !== "walk" && p.mode !== "ski") return false;
  if (p.mode === "ski" && !p.butt) commands.push({ type: "toggleSkis" });
  commands.push({ type: "toggleSkis", butt: true });
  return true;
}
