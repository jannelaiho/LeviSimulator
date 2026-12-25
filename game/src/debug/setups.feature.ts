import { defineFeature } from "../features/context";
import type { AppContext } from "../features/context";
import * as THREE from "three";
import { IDLE_CALM, IDLE_CHAT, idlePose } from "../npc/anim";
import { makeLook, type Outfit } from "../npc/look";
import { boardUnderArm, skisOnShoulder } from "../npc/equipment";
import { FEAT, newPose, type Pose } from "../npc/rig";
import { Rng } from "../npc/rng";
import { GUN_IDS, type GunId } from "../combat/weapons";
import { crimeOf } from "../sim/crime";
import { carryOf } from "../sim/carryState";
import { ITEMS } from "../sim/items";
import type { ItemId } from "../sim/itemTypes";
import { QUEST_BY_ID } from "../quests/defs";
import type { Group } from "../quests/coop";
import type { VehicleKind, VehicleState } from "../sim/driveTypes";
import { currentVehicle } from "../sim/vehicle";
import { sampleFrom, type RemotePlayer } from "../net/remotes";
import { CarPuffs } from "../drive/puffs";
import { Roost } from "../fx/roost";
import { SkiSpray } from "../fx/skiSpray";
import { VehicleAir } from "../fx/vehicleAir";
import { yawToWire } from "../net/protocol";

type Result = true | string;

function testPhoto(): string {
  const c = document.createElement("canvas");
  c.width = c.height = 320;
  const g = c.getContext("2d")!;
  const k = g.createLinearGradient(0, 0, 320, 320);
  k.addColorStop(0, "#6d8aa5");
  k.addColorStop(1, "#e8eef3");
  g.fillStyle = k;
  g.fillRect(0, 0, 320, 320);
  return c.toDataURL("image/jpeg", 0.8);
}

/** One of each thing that a style draws its own way: the jacket colours, a two-coloured jacket, hat, helmet and fur, a child. */
const ROW: readonly [Outfit, string, number][] = [
  ["street", "#5e636b", 0],
  ["local", "#b8ae98", FEAT.FUR_TRIM],
  ["ski", "#2e8cc0", FEAT.TWO_TONE],
  ["street", "#24509e", 0],
  ["local", "#1f3550", 0],
  ["ski", "#c23a2c", FEAT.TWO_TONE],
  ["kid", "#d9a92e", 0],
];

/** Beside the row, turned so that what they carry shows from the side. */
const CARRIERS: readonly [Outfit, string, number, (p: Pose) => void][] = [
  ["ski", "#4c8a4a", 0, skisOnShoulder],
  ["ski", "#c9773a", FEAT.BACKPACK, boardUnderArm],
];
const CARRIER_GAP = 1.15;
const CARRIER_TURN = 1.2;

const SNOW_STEPS = 45;
const SNOW_DT = 1 / 60;

/** A car at speed with spinning wheels, stopped in time: nothing moves these copies of the game's effects afterwards. */
function frozenSnow(ctx: AppContext, x: number, z: number, yaw: number): THREE.Group {
  const group = new THREE.Group();
  const scene = new THREE.Scene();
  group.add(scene);
  const world = ctx.simWorld;
  const y = world.heightAt(x, z);
  const fx = -Math.sin(yaw);
  const fz = -Math.cos(yaw);
  const speed = 9;
  const car = { kind: "car", name: "", color: "#b02a2a", x, y, z, yaw, vx: fx * speed, vz: fz * speed, speed, wspin: 4, drift: 0, sink: 0 } as VehicleState;
  const roost = new Roost(group);
  const puffs = new CarPuffs(group);
  const spray = new SkiSpray(scene, (px, pz) => world.heightAt(px, pz));
  const air = new VehicleAir();
  air.spray = spray;
  air.mount(scene);
  const wheel = new THREE.Vector3();
  const hood = new THREE.Vector3();
  const height = ctx.renderer.domElement.height;
  const step = () => {
    spray.update(SNOW_DT, ctx.state(), ctx.camera, height);
    air.update(SNOW_DT, ctx.camera, height, false);
  };
  step();
  for (let i = 0; i < SNOW_STEPS; i++) {
    // the car drives up to where it stands, so what it threw lies behind it
    const back = speed * (SNOW_STEPS - 1 - i) * SNOW_DT;
    car.x = x - fx * back;
    car.z = z - fz * back;
    wheel.set(car.x - fx * 1.4, y + 0.3, car.z - fz * 1.4);
    hood.set(car.x + fx * 1.6, y + 1.2, car.z + fz * 1.6);
    roost.emit(car, SNOW_DT, world, false, false);
    if (i % 6 === 0) puffs.blownOff(wheel, car.vx, car.vz);
    if (i % 15 === 0) puffs.smoke(hood, 0x6a6d72);
    air.run("car", car.x, y, car.z, yaw, 1, false, SNOW_DT);
    air.run("snowmobile", car.x, y, car.z, yaw, speed, true, SNOW_DT);
    air.run("bus", car.x, y, car.z, yaw, speed, false, SNOW_DT);
    roost.update(SNOW_DT);
    puffs.update(SNOW_DT);
    step();
  }
  return group;
}

async function until(ok: () => boolean, ms: number): Promise<boolean> {
  for (const t0 = performance.now(); !ok(); await new Promise((r) => setTimeout(r, 50))) if (performance.now() - t0 > ms) return false;
  return true;
}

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
    let drawRow: AppContext["npcs"]["extras"][number] | null = null;
    let snow: THREE.Group | null = null;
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
      app(id = "home"): Result {
        phone.open(id as never);
        return phone.isOpen || "the phone would not open";
      },
      closeApp(): Result {
        phone.close();
        return true;
      },
      postSheet(suggestion = ""): Result {
        const ok = phone.feed.offer(
          testPhoto(),
          { nick: net.id.nick, col: 0x6d8aa5, filter: "none", place: "Sirkka", gtime: "12:00" },
          null,
          [],
          suggestion,
          false,
        );
        if (ok) phone.revealSheet();
        return ok || "offline or post prompts are switched off";
      },
      async post(caption = ""): Promise<Result> {
        const offered = setup.postSheet(caption);
        if (offered !== true) return offered;
        const sheet = document.querySelector(".fg-sheet")!;
        sheet.querySelector<HTMLButtonElement>("[data-a=post]")!.click();
        for (let i = 0; i < 100 && sheet.classList.contains("show"); i++) {
          const refused = sheet.querySelector(".st.bad")?.textContent;
          if (refused) return refused;
          await new Promise((r) => setTimeout(r, 100));
        }
        return sheet.classList.contains("show") ? "the server did not answer in 10 s" : true;
      },
      gun(id: GunId = "rifle", draw = true): Result {
        if (!GUN_IDS.includes(id)) return `unknown gun ${id}`;
        ((crimeOf(ctx.state()).guns ??= {}) as Partial<Record<GunId, number>>)[id] ??= 20;
        ctx.push({ type: "crime", cmd: { a: "gun", op: "loadAll", w: id } });
        ctx.push({ type: "crime", cmd: { a: "gun", op: draw ? "draw" : "holster", w: id } });
        return true;
      },
      hold(item: ItemId, sips = 5): Result {
        if (!ITEMS[item]) return `unknown item ${item}`;
        carryOf(ctx.state()).hand = { item, sips, total: sips };
        return true;
      },
      remote(dist = 4, side = 0, nick = "Testi"): number {
        const id = fakeId(fakes.size + 1);
        const p = ahead(ctx, dist, side);
        fakes.set(id, { x: p.x, z: p.z, yaw: p.yaw + Math.PI });
        net.remotes.add(id, nick, net.id.look);
        return id;
      },
      row(dist = 4, gap = 0.95, carriers = false): Result {
        const mid = ahead(ctx, dist);
        const rng = new Rng(7);
        const end = ((ROW.length - 1) / 2) * gap;
        const stand = (outfit: Outfit, jacket: string, feat: number, side: number, carry?: (p: Pose) => void) => {
          const look = makeLook(rng, outfit);
          const p = ahead(ctx, dist, side);
          const y = ctx.simWorld.heightAt(p.x, p.z);
          const yaw = mid.yaw + Math.PI + (carry ? CARRIER_TURN : 0);
          return { ...p, y, yaw, carry, pose: newPose(), look: { ...look, jacket: new THREE.Color(jacket), feat: (look.feat ?? 0) | feat } };
        };
        const people = ROW.map(([outfit, jacket, feat], i) => stand(outfit, jacket, feat, i * gap - end));
        if (carriers) people.push(...CARRIERS.map(([outfit, jacket, feat, carry], i) => stand(outfit, jacket, feat, end + (i + 1) * CARRIER_GAP, carry)));
        const { extras } = ctx.npcs;
        if (drawRow) extras.splice(extras.indexOf(drawRow), 1);
        drawRow = (c) => {
          for (let i = 0; i < people.length; i++) {
            const p = people[i];
            idlePose(p.pose, 2 + i, p.carry ? IDLE_CALM : IDLE_CHAT, i);
            p.carry?.(p.pose);
            c.batch.add(p.x, p.y, p.z, p.yaw, p.pose, p.look, 0);
          }
        };
        extras.push(drawRow);
        return true;
      },
      chaser(dist = 4, side = 1): Result {
        const s = ctx.state();
        if (!s.drive) return "nothing was driven yet";
        const { x, z } = ahead(ctx, dist, side);
        s.stats.hasSkis = true;
        s.drive.skis = { itemId: 9001, kind: "race", label: "skis" };
        s.drive.chaser = { x, z, t: 0, itemId: 9001, shout: "HEI!" };
        return true;
      },
      clearRemotes(): void {
        for (const id of fakes.keys()) net.remotes.remove(id);
        fakes.clear();
      },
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
          holderGuessed: false,
          passes: 0,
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
          rosterAt: 0,
          leaderAt: t,
          seen: t,
          started: true,
          doneSent: false,
          doneT: 0,
          away: new Map(),
          rejoinT: 0,
          joinedAt: new Map([self, ...ids].map((id) => [id, t])),
          newT: -99,
          backAt: -99,
        };
        quests.coop.groups.set(g.key, g);
        return true;
      },
      bear(dist = 30): Result {
        return !!ctx.npcs.spawnBear(dist) || "no room for a bear here";
      },
      moose(dist = 30): Result {
        return !!ctx.npcs.spawnMoose(dist) || "no room for a moose here";
      },
      ski(on = true): Result {
        const s = ctx.state();
        if (on) s.stats.hasSkis = true;
        const skiing = s.player.mode === "ski";
        if (on !== skiing && (s.player.mode === "walk" || skiing)) ctx.push({ type: "toggleSkis" });
        return s.player.mode === "walk" || skiing || `cannot change skis while ${s.player.mode}`;
      },
      async vehicle(kind: VehicleKind = "car", dist = 0): Promise<Result> {
        const s = ctx.state();
        const p = ahead(ctx, dist);
        const before = currentVehicle(s);
        if (before) {
          before.speed = before.vx = before.vz = 0;
          ctx.push({ type: "drive", cmd: { a: "exit" } });
          if (!(await until(() => s.player.mode === "walk", 5000))) throw new Error(`could not get out of the ${before.kind}`);
          s.drive!.vehicles.splice(s.drive!.vehicles.indexOf(before), 1);
        }
        const mode = s.player.mode;
        ctx.push({ type: "drive", cmd: { a: "enterNpc", kind, x: p.x, z: p.z, yaw: p.yaw, color: "#b02a2a" } });
        const seated = () => {
          const v = currentVehicle(s);
          return s.player.mode === "drive" && v?.kind === kind && v !== before;
        };
        if (!(await until(seated, 5000))) throw new Error(`could not get into the ${kind} ${dist} m ahead (player mode: ${mode})`);
        return true;
      },
      traffic(x: number | null, z = 0, yaw = 0): Result {
        ctx.npcs.traffic.pose(x === null ? null : { x, z, yaw });
        return true;
      },
      wheelSnow(x: number | null, z = 0, yaw = 0): Result {
        snow?.removeFromParent();
        snow = x === null ? null : frozenSnow(ctx, x, z, yaw);
        if (snow) ctx.scene.add(snow);
        return true;
      },
      async interior(venueId: string, pointKind = ""): Promise<Result> {
        const door = ctx.simWorld.features.venues.find((v) => v.id === venueId)?.door ?? null;
        if (!door) return `unknown venue ${venueId}`;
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
