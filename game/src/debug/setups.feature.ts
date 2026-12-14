/**
 * Instant game states for look.mjs `--do` and for hand checks (window.__levi.setup, dev builds and ?debug only).
 * On software WebGL, playing to a state costs tens of minutes; each call here puts the game in it at once and
 * changes nothing a player can reach. Each returns true when it worked, or a short reason when it could not.
 */
import { defineFeature } from "../features/context";
import type { AppContext } from "../features/context";
import { GUN_IDS, type GunId } from "../combat/weapons";
import { crimeOf } from "../sim/crime";
import { QUEST_BY_ID } from "../quests/defs";
import type { Group } from "../quests/coop";
import type { VehicleKind } from "../sim/driveTypes";
import { sampleFrom, type RemotePlayer } from "../net/remotes";
import { yawToWire } from "../net/protocol";

type Result = true | string;

/** a flat grey-blue test photo for the Frostagram sheet */
function testPhoto(): string {
  const c = document.createElement("canvas");
  c.width = c.height = 96;
  const g = c.getContext("2d")!;
  const k = g.createLinearGradient(0, 0, 96, 96);
  k.addColorStop(0, "#6d8aa5");
  k.addColorStop(1, "#e8eef3");
  g.fillStyle = k;
  g.fillRect(0, 0, 96, 96);
  return c.toDataURL("image/jpeg", 0.8);
}

/** a point `dist` metres ahead of the player (negative: behind), sideways by `side` */
function ahead(ctx: AppContext, dist: number, side = 0): { x: number; z: number; yaw: number } {
  const p = ctx.state().player;
  const fx = -Math.sin(p.yaw);
  const fz = -Math.cos(p.yaw);
  return { x: p.x + fx * dist - fz * side, z: p.z + fz * dist + fx * side, yaw: p.yaw };
}

export default defineFeature("setups", {
  after: ["net", "phone", "quests", "interiors"],
  mount(ctx) {
    if (!ctx.debugOn) return;
    const net = ctx.get("net");
    const phone = ctx.get("phone");
    const quests = ctx.get("quests");
    const interiors = ctx.get("interiors");
    const fakes = new Map<number, { x: number; z: number; yaw: number }>();
    const fakeId = (n: number) => 9000 + n;

    // a lone sample is enough for a remote to stand where it was put, but it is re-sent so it never goes stale
    ctx.onFrame("player", () => {
      if (!fakes.size) return;
      const t = net.remotes.serverNow();
      for (const [id, f] of fakes) {
        const r: RemotePlayer | undefined = net.remotes.map.get(id);
        if (!r) continue;
        const y = ctx.simWorld.heightAt(f.x, f.z);
        r.push(sampleFrom(t, [Math.round(f.x * 100), Math.round(y * 100), Math.round(f.z * 100), yawToWire(f.yaw), 0, 0, 0, 0, 0, 0, 0, ""]), t);
      }
    });

    const setup = {
      /** Open a phone app by id (home, feed, quests, friends, selfie, taxi, ski, scores, tours, achv, guide, cabins, extra). */
      app(id = "home"): Result {
        phone.open(id as never);
        return phone.isOpen || "the phone would not open";
      },
      closeApp(): Result {
        phone.close();
        return true;
      },
      /** Frostagram post sheet over the game with a test photo. Needs an online room and posting prompts on. */
      postSheet(suggestion = ""): Result {
        const ok = phone.feed.offer(
          testPhoto(),
          { nick: net.id.nick, col: 0x6d8aa5, filter: "none", place: "Sirkka", gtime: "12:00" },
          null,
          [],
          suggestion,
          false,
        );
        return ok || "offline or post prompts are switched off";
      },
      /** Own a gun with ammo, loaded, and draw it (or holster it with draw=false). */
      gun(id: GunId = "rifle", draw = true): Result {
        if (!GUN_IDS.includes(id)) return `unknown gun ${id}`;
        ((crimeOf(ctx.state()).guns ??= {}) as Partial<Record<GunId, number>>)[id] ??= 20;
        ctx.push({ type: "crime", cmd: { a: "gun", op: "loadAll", w: id } });
        ctx.push({ type: "crime", cmd: { a: "gun", op: draw ? "draw" : "holster", w: id } });
        return true;
      },
      /** A fake remote player standing `dist` m ahead, `side` m to the right-hand side; returns its id. */
      remote(dist = 4, side = 0, nick = "Testi"): number {
        const id = fakeId(fakes.size + 1);
        const p = ahead(ctx, dist, side);
        fakes.set(id, { x: p.x, z: p.z, yaw: p.yaw + Math.PI });
        net.remotes.add(id, nick, net.id.look);
        return id;
      },
      clearRemotes(): void {
        for (const id of fakes.keys()) net.remotes.remove(id);
        fakes.clear();
      },
      /** Join a fake co-op group of the player and `others` fake remotes (adds them). Needs an online room (a self id). The group sends its roster, fake ids included, to the room: use it on a local worker only. */
      coop(qid = "group_photo", others = 2): Result {
        const def = QUEST_BY_ID.get(qid);
        if (!def?.coop) return `${qid} is not a co-op quest`;
        const self = quests.coop.self;
        if (!self) return "not in an online room yet";
        const ids = Array.from({ length: others }, (_, i) => setup.remote(5 + i * 2, 2, `Testi${i + 1}`));
        const t = performance.now() / 1000;
        const g: Group = {
          key: `${self}:${qid}`,
          qid,
          def,
          host: self,
          members: [self, ...ids],
          nicks: new Map(ids.map((id, i) => [id, `Testi${i + 1}`])),
          holder: self,
          legs: new Map(),
          myLeg: 0,
          marks: new Map(),
          prog: new Map(),
          myProg: 0,
          progT: 0,
          congaBreak: 0,
          warnT: 0,
          warned: false,
          rosterT: 0,
          seen: t,
          started: true,
          doneSent: false,
          doneT: 0,
          away: new Map(),
          rejoinT: 0,
          joinedAt: new Map([self, ...ids].map((id) => [id, t])),
        };
        quests.coop.groups.set(g.key, g);
        return true;
      },
      /** A brown bear `dist` m away (in the forest; returns false when none fits). */
      bear(dist = 30): Result {
        return !!ctx.npcs.spawnBear(dist) || "no room for a bear here";
      },
      moose(dist = 30): Result {
        return !!ctx.npcs.spawnMoose(dist) || "no room for a moose here";
      },
      /** Climb into a vehicle `dist` m ahead (hop in at once), by kind: car, van, taxi, pickup, snowmobile, kicksled, snowcat. */
      vehicle(kind: VehicleKind = "car", dist = 0): Result {
        const p = ahead(ctx, dist);
        ctx.push({ type: "drive", cmd: { a: "enterNpc", kind, x: p.x, z: p.z, yaw: p.yaw, color: "#b02a2a" } });
        return true;
      },
      /**
       * Walk through a venue's door at once and, with `pointKind` (bar, bed, stage, …), stand on that interaction point
       * so E starts its action. Resolves true, or a reason (unknown venue, no such point, the build never finished).
       */
      async interior(venueId: string, pointKind = ""): Promise<Result> {
        const door = ctx.simWorld.features.venues.find((v) => v.id === venueId)?.door ?? null;
        if (!door) return `unknown venue ${venueId}`;
        const until = async (ok: () => boolean, ms: number) => {
          for (const t0 = performance.now(); !ok(); await new Promise((r) => setTimeout(r, 50))) if (performance.now() - t0 > ms) return false;
          return true;
        };
        const inside = ctx.state().interior?.id;
        if (inside && inside !== venueId) return `already inside ${inside}; leave first`;
        if (!inside) {
          ctx.push({ type: "teleport", x: door[0], z: door[1] });
          if (!(await until(() => Math.hypot(ctx.state().player.x - door[0], ctx.state().player.z - door[1]) < 3, 10000))) return "never reached the door";
          interiors.requestEnter(venueId);
          if (!(await until(() => ctx.state().interior?.id === venueId, 15000))) return "the door would not open (thrown out, or the room never built)";
        }
        if (!pointKind) return true;
        const point = interiors.layout(venueId)?.points.find((q) => q.kind === pointKind);
        if (!point) return `no ${pointKind} point in ${venueId}`;
        ctx.push({ type: "interiorWarp", x: point.x, z: point.z, yaw: 0 });
        const near = () => {
          const it = ctx.state().interior;
          return !!it && Math.hypot(it.x - point.x, it.z - point.z) < 0.5;
        };
        return (await until(near, 5000)) || "never reached the point";
      },
    };
    ctx.debug("setup", setup);
  },
});
