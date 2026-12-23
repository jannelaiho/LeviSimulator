import { HeardLimit } from "../net/heard";
import * as THREE from "three";
import { audio } from "../audio";
import { CABINS, DECOR, shownDecor, toggleDecor } from "../cabins/catalogue";
import { cabinOfRoom } from "../cabins/guests";
import { type Actor, Actors } from "../events/actors";
import { doneEncounters } from "../events/done";
import { seedDay, type Happening } from "../events/schedule";
import { type AppContext, defineFeature } from "../features/context";
import { cueHand } from "../hands/cue";
import { runIdle } from "../idle";
import { waitsForSharedClock } from "../lastParcels/rules";
import type { IndoorFigure } from "../interiors";
import { worldMinutes } from "../net/worldMinutes";
import { type Ctx, unseen } from "../npc/common";
import { FEAT, type Look } from "../npc/rig";
import { angDiff } from "../npc/rng";
import { wallsOf } from "../npc/walls";
import { PRIORITY, registerAction } from "../player/actions";
import { onFoot } from "../player/onFoot";
import { DOOR_REACH } from "../player/reach";
import { quality } from "../render/quality";
import { season } from "../season";
import { clamp } from "../sim/state";
import { TIME_SCALE } from "../sim/timeScale";
import type { SimState } from "../sim/types";
import { Costumes, MASK, type MaskKind, woolOf } from "./costume";
import { goatAt, goatRoute, isIndoors, PACE, phaseAt, RoutePlan, type Phase, type Spot } from "./route";
import {
  BUS_FARE,
  DANCE_S,
  DOOR_M,
  END_H,
  FRIEND_M,
  GOATS,
  KNOCK_AGAIN_S,
  type Leftover,
  leftoverOf,
  LINES,
  newEvening,
  type NuuttiState,
  REACH_M,
  readEvening,
  SHARE,
  START_H,
  takeLeftover,
} from "./rules";
import { NUUTTI_QID, validNuutti, WORN_EVERY_S, WORN_KEEP_S } from "./wire";

declare module "../features/context" {
  interface Handles {
    nuutti: NuuttiGoats;
  }
}

const OWNER = "nuutti";
const TALK_M = 13;
const TALK_EVERY_S = 11;
const KNOCK_EVERY_S = 7;
const EVENING_S = ((END_H - START_H) * 60) / TIME_SCALE;
const TURN_RATE = 5;
const WALL_CLEAR_M = 0.6;
const HIDE_AT_FIRST_S = 20;
const DOOR_HEARD_S = 2;
const COAT_SEEN_M = 180;
const LANTERN_NEAR_M = 20;
const ROOM_GLOW = 0.08;

const KEYS = ["goat-bark", "goat-sack", "goat-straw", "goat-soot"];
const MASKS: Record<string, MaskKind> = { "goat-bark": MASK.bark, "goat-sack": MASK.sack, "goat-straw": MASK.straw, "goat-soot": MASK.soot };
const BUILD: { trousers: string; scale: number; bulk: number; stoop: number }[] = [
  { trousers: "#3d3a36", scale: 1.06, bulk: 1.1, stoop: 0.02 },
  { trousers: "#5b4a35", scale: 0.93, bulk: 1.28, stoop: 0.12 },
  { trousers: "#7d6a3c", scale: 1.13, bulk: 0.95, stoop: 0 },
  { trousers: "#26282c", scale: 0.98, bulk: 1.15, stoop: 0.2 },
];

function dress(goat: number): (l: Look) => void {
  return (l) => {
    const b = BUILD[goat];
    l.jacket = woolOf(goat as MaskKind);
    l.scarf = l.jacket;
    l.accent = l.jacket;
    l.pants = new THREE.Color(b.trousers);
    l.glove = new THREE.Color("#5c4128");
    l.boot = new THREE.Color("#3a2c20");
    l.scale = b.scale;
    l.bulk = b.bulk;
    l.stoop = b.stoop;
    l.hatless = true;
    l.feat = FEAT.MITTEN;
  };
}
const DRESS = BUILD.map((_, i) => dress(i));

const pick = <T>(lines: readonly T[]): T => lines[Math.floor(Math.random() * lines.length)];

export class NuuttiGoats {
  evening: NuuttiState | null = null;
  today: Happening | null = null;
  readonly phase: Phase = { leg: 0, t: 0, atDoor: false };
  readonly spots: Spot[] = Array.from({ length: GOATS }, () => ({ x: 0, z: 0, yaw: 0, walking: false }));
  /** other players out in the coat: id to the real second they last said so */
  readonly friends = new Map<number, number>();
  readonly costumes = new Costumes();
  /** the coats of whoever is in the same room, made when the first one is worn there */
  indoors: Costumes | null = null;
  readonly actors = new Actors();
  private readonly events;
  private readonly net;
  private readonly cabins;
  private readonly target = { x: 0, z: 0, label: "Goats: the next door", icon: "🐐" };
  private readonly at = new THREE.Vector3();
  private readonly food: Leftover = { name: "", hand: null, pocket: -1 };
  private readonly fedFriends = new Set<number>();
  private readonly fedBy = new Set<number>();
  private lastState: SimState | null = null;
  private lastMinute = -1;
  private lastShared = false;
  private waiting = false;
  private planning = false;
  private pointedLeg = -1;
  private pinned = false;
  private readonly light = { x: 0, y: 0, z: 0, color: new THREE.Color("#ffa64d"), intensity: 7, distance: 9 };
  private secs = 0;
  private dance = 0;
  private hush = 2;
  private knockWait = 0;
  private knockLeft = 0;
  private heard = -1;
  private saidWorn = false;
  private saidWornAt = 0;
  private fedDay = -1;
  private offstage = false;
  private haveSetOut = false;
  private players = 0;

  constructor(private readonly ctx: AppContext) {
    this.events = ctx.get("events");
    this.net = ctx.get("net");
    this.cabins = ctx.get("cabins");
    ctx.scene.add(this.costumes.group);
    this.actors.onDrawn = this.mask;
    ctx.npcs.extras.push(this.drawGoats);
  }

  private get day(): number {
    return this.today ? seedDay(this.today) : -1;
  }
  private get mine(): NuuttiState | null {
    return this.evening && this.evening.day === this.day ? this.evening : null;
  }
  get inCoat(): boolean {
    return !!this.mine?.coat;
  }

  /** the cabin the goats stand at now, as an index in the doors, or -1 */
  get doorNow(): number {
    const r = goatRoute.now;
    return r && this.today && this.phase.atDoor ? r.stops[this.phase.leg + 1].cabin : -1;
  }

  private readonly mask = (key: string, a: Actor, pose: Parameters<Costumes["put"]>[5]): void => {
    this.costumes.put(MASKS[key], a.x, a.y, a.z, a.yaw, pose, a.look);
  };

  private readonly drawGoats = (c: Ctx): void => {
    this.costumes.begin();
    this.costumes.glow.value = c.batch.glow.value;
    this.actors.begin();
    if (this.today && goatRoute.now) this.stand(c);
    this.actors.end();
    this.actors.draw(c);
    this.costumes.keep();
  };

  private stand(c: Ctx): void {
    this.offstage = false;
    const route = goatRoute.now!;
    // without a house to come out of they appear unseen at first; later on, after a load, they are simply there
    const atOnce = c.fill || route.porch || this.secs > HIDE_AT_FIRST_S;
    for (let i = 0; i < GOATS; i++) {
      const p = this.spots[i];
      const y = c.world.heightAt(p.x, p.z);
      const fresh = !this.actors.placed(KEYS[i]);
      if (isIndoors(route, this.phase, i)) {
        this.offstage = true;
        continue;
      }
      if (fresh && !atOnce && !unseen(c, p.x, y, p.z, 160)) {
        this.offstage = true;
        continue;
      }
      const a = this.actors.get(KEYS[i], "local", "local", DRESS[i]);
      a.noTalk = true;
      const yaw = fresh ? p.yaw : a.yaw + angDiff(a.yaw, p.yaw) * Math.min(1, c.dt * TURN_RATE);
      const act = this.dance > 0 ? "dance" : p.walking ? "walk" : i === 0 && this.knockLeft > 0 ? "point" : "idle";
      this.actors.set(a, p.x, y, p.z, yaw, act, p.walking ? PACE : 0);
    }
  }

  update(dt: number, s: SimState): void {
    if (s !== this.lastState) {
      this.lastState = s;
      this.lastMinute = -1;
      this.heard = -1;
      this.dance = 0;
      this.fedFriends.clear();
      this.fedBy.clear();
      this.evening = readEvening(s.nuutti);
    }
    const minute = Math.floor(s.time);
    const shared = !!s.clockShared;
    if (minute !== this.lastMinute || shared !== this.lastShared) {
      this.lastMinute = minute;
      const connected = shared && !this.lastShared;
      this.lastShared = shared;
      this.readClock(s, shared, connected);
    }
    const r = goatRoute.now;
    if (this.today && r) {
      this.secs = (s.time - this.today.start) / TIME_SCALE;
      phaseAt(r, this.secs, this.phase);
      if (this.phase.leg !== this.pointedLeg) this.point();
      for (let i = 0; i < GOATS; i++) goatAt(r, this.phase, i, this.spots[i]);
      this.makeNoise(dt, s);
    }
    this.dance = Math.max(0, this.dance - dt);
    this.knockWait = Math.max(0, this.knockWait - dt);
    this.tellOthers();
  }

  private readClock(s: SimState, shared: boolean, connected: boolean): void {
    const mine = this.mine;
    this.waiting = waitsForSharedClock(this.evening, shared, worldMinutes(Date.now()));
    const before = this.today;
    this.today = this.events.rules.active(s.time, "nuutti");
    this.planAhead();
    if (connected && mine && this.today && mine.day !== this.day) {
      mine.day = this.day;
      this.save(s, mine);
    }
    const over = before && !this.today && !this.waiting && (s.time >= before.end || !season().nuutti);
    if (over && this.evening?.coat && this.evening.day === seedDay(before)) this.ctx.toast(LINES.gone, "info");
    if (before?.id !== this.today?.id) this.heard = -1;
    if (shared && this.today && this.day !== this.fedDay) {
      this.fedDay = this.day;
      this.fedFriends.clear();
      this.fedBy.clear();
    }
    this.markDone();
    this.point();
  }

  /** Done as soon as it is the day, so the goats are ready before they are due. */
  planAhead(): void {
    const doors = this.cabins.doors;
    if (this.planning || !season().nuutti || !doors.length) return;
    this.planning = true;
    const plan = new RoutePlan(
      this.ctx.world.features.roads,
      doors,
      EVENING_S,
      (x, z) => !wallsOf(this.ctx.world).pushOut(x, z, WALL_CLEAR_M),
      this.ctx.world.doors,
    );
    runIdle(() => {
      goatRoute.now = plan.step();
      return goatRoute.now !== null;
    });
  }

  private markDone(): void {
    if (!this.today) return;
    if (this.mine?.met === 1) doneEncounters.add(this.today.id);
    else doneEncounters.delete(this.today.id);
  }

  private point(): void {
    const r = goatRoute.now;
    this.pointedLeg = this.phase.leg;
    const next = r && this.inCoat ? r.stops[this.phase.leg + 1] : null;
    if (!next || this.mine!.asked & (1 << next.cabin)) {
      this.events.setErrand(OWNER, null);
      return;
    }
    this.target.x = next.x;
    this.target.z = next.z;
    this.events.setErrand(OWNER, this.target);
  }

  private makeNoise(dt: number, s: SimState): void {
    const setOut = !!goatRoute.now?.porch && this.phase.leg === 0 && this.spots[0].walking;
    if (setOut && !this.haveSetOut && this.secs < DOOR_HEARD_S && !s.interior) this.sound("door", this.spots[0].x, this.spots[0].z);
    this.haveSetOut = setOut;
    this.knockLeft -= dt;
    this.hush -= dt;
    const door = this.doorNow;
    const inside = s.interior ? cabinOfRoom(s.interior.id) : null;
    const atMine = door >= 0 && inside === this.cabins.doors[door].id;
    if (door >= 0 && this.knockLeft < -KNOCK_EVERY_S) {
      this.knockLeft = 1.2;
      const d = this.cabins.doors[door];
      if (atMine) {
        audio.play("woodKnock", null, { gain: 0.9 });
        if (this.heard !== door) {
          this.heard = door;
          audio.play("bleat", null, { gain: 0.5 });
          this.ctx.toast(LINES.heardBand, "info");
        }
      } else if (!s.interior) this.sound("woodKnock", d.door[0], d.door[1]);
    }
    const lead = this.spots[0];
    if (this.hush > 0 || this.offstage || s.interior || Math.hypot(s.player.x - lead.x, s.player.z - lead.z) > TALK_M) return;
    this.hush = TALK_EVERY_S;
    const lines = this.mine?.met === 1 ? LINES.fed : this.phase.atDoor ? LINES.door : LINES.walk;
    const speaker = this.spots[Math.floor(Math.random() * GOATS)];
    this.sound("bleat", speaker.x, speaker.z);
    this.ctx.npcs.bubbles.say(pick(lines), this.at.set(speaker.x, this.ctx.world.heightAt(speaker.x, speaker.z) + 2.5, speaker.z), { who: "Goat" });
  }

  private sound(name: string, x: number, z: number): void {
    audio.playOutdoors(name, x, this.ctx.world.heightAt(x, z) + 1.3, z, { gain: 0.8, variant: Math.floor(Math.random() * 4) });
  }

  private ready(s: SimState): boolean {
    return !!this.today && s === this.lastState && !!s.clockShared === this.lastShared && !this.waiting && onFoot(s);
  }

  nearestGoat(s: SimState): Spot | null {
    if (this.offstage || !this.ready(s)) return null;
    let best: Spot | null = null;
    let bd = REACH_M;
    for (const p of this.spots) {
      const d = Math.hypot(p.x - s.player.x, p.z - s.player.z);
      if (d < bd) {
        bd = d;
        best = p;
      }
    }
    return best;
  }

  meetLabel(s: SimState): string | null {
    if (!this.nearestGoat(s)) return null;
    const m = this.mine;
    if (m?.met !== 1) {
      if (leftoverOf(s, this.food)) return `Give the goats your ${this.food.name}`;
      return m?.met === 2 ? null : "Tell the goats there is nothing left";
    }
    return m.coat ? "Give the goat coat back" : "Put on the spare goat coat";
  }

  meet(s: SimState): boolean {
    const goat = this.nearestGoat(s);
    if (!goat) return false;
    const m = this.mine ?? newEvening(this.day);
    if (m.met === 1) {
      m.coat = !m.coat;
      this.ctx.toast(m.coat ? LINES.coat : LINES.off, "info");
    } else if (leftoverOf(s, this.food)) this.feed(s, m, goat);
    else if (m.met === 0) this.nothingLeft(s, m);
    else return false;
    this.save(s, m);
    return true;
  }

  private feed(s: SimState, m: NuuttiState, goat: Spot): void {
    const what = this.food.name;
    this.handOver(s, goat);
    m.met = 1;
    const door = this.doorNow;
    if (door >= 0) m.asked |= 1 << door;
    const back = m.took && shownDecor(s).every((d) => d !== m.took) && toggleDecor(s, m.took) ? DECOR.find((d) => d.id === m.took) : null;
    if (back) this.cabins.refreshRooms();
    this.ctx.toast(back ? LINES.back(what, back.name.toLowerCase()) : LINES.gave(what), "good");
    m.took = "";
    s.stats.fun = clamp(s.stats.fun + 8, 0, 100);
    this.dance = DANCE_S;
    this.hush = 3;
    this.sound("bleat", goat.x, goat.z);
  }

  private handOver(s: SimState, at: { x: number; z: number }): void {
    takeLeftover(s, this.food);
    cueHand({ kind: "give", item: this.food.hand ?? "sausage", at, pocket: !this.food.hand });
  }

  private nothingLeft(s: SimState, m: NuuttiState): void {
    m.met = 2;
    const decor = shownDecor(s);
    if (decor.length) {
      const id = decor[m.day % decor.length];
      toggleDecor(s, id);
      this.cabins.refreshRooms();
      m.took = id;
      this.ctx.toast(LINES.tookDecor(DECOR.find((d) => d.id === id)!.name.toLowerCase()), "bad");
      return;
    }
    const fare = Math.min(BUS_FARE, Math.floor(s.stats.money));
    if (fare > 0) this.ctx.push({ type: "crime", cmd: { a: "pay", amount: fare, text: LINES.tookFare(fare) } });
    else this.ctx.toast(LINES.broke, "info");
  }

  canAsk(s: SimState): boolean {
    const door = this.doorNow;
    if (door < 0 || !this.ready(s) || !this.inCoat || this.mine!.asked & (1 << door)) return false;
    const [x, z] = this.cabins.doors[door].door;
    return Math.hypot(s.player.x - x, s.player.z - z) < DOOR_M;
  }

  ask(s: SimState): boolean {
    if (!this.canAsk(s)) return false;
    const door = this.doorNow;
    const m = this.mine!;
    const [x, z] = this.cabins.doors[door].door;
    m.asked |= 1 << door;
    this.sound("woodKnock", x, z);
    this.sound("door", x, z);
    this.sound("bleat", s.player.x, s.player.z);
    this.ctx.push({ type: "crime", cmd: { a: "gain", amount: SHARE, text: LINES.share[door % LINES.share.length](SHARE), kind: "good" } });
    this.dance = DANCE_S / 2;
    this.save(s, m);
    return true;
  }

  /** the cabin door at hand with a friend behind it, as an index in the doors, or -1 */
  friendsDoor(s: SimState): number {
    if (this.knockWait > 0 || !this.inCoat || !this.ready(s)) return -1;
    const doors = this.cabins.doors;
    for (let i = 0; i < doors.length; i++) {
      const [x, z] = doors[i].door;
      if (Math.hypot(s.player.x - x, s.player.z - z) >= DOOR_REACH) continue;
      for (const r of this.net.remotes.map.values()) {
        const room = r.cur?.interior;
        if (room && cabinOfRoom(room) === doors[i].id) return i;
      }
    }
    return -1;
  }

  knock(s: SimState): boolean {
    const i = this.friendsDoor(s);
    if (i < 0) return false;
    const [x, z] = this.cabins.doors[i].door;
    const cabin = CABINS.findIndex((c) => c.id === this.cabins.doors[i].id);
    if (!this.net.sendQuest("open", NUUTTI_QID, [cabin])) return false;
    this.knockWait = KNOCK_AGAIN_S;
    this.sound("woodKnock", x, z);
    this.sound("bleat", s.player.x, s.player.z);
    return true;
  }

  /** a friend in the coat close enough to be fed, or 0 */
  friendAtHand(s: SimState): number {
    if (!this.friends.size || !this.ready(s) || !leftoverOf(s, this.food)) return 0;
    for (const id of this.friends.keys()) {
      const c = this.net.remotes.map.get(id)?.cur;
      if (c && !c.interior && !this.fedFriends.has(id) && Math.hypot(c.x - s.player.x, c.z - s.player.z) < FRIEND_M) return id;
    }
    return 0;
  }

  feedFriend(s: SimState): boolean {
    const id = this.friendAtHand(s);
    const r = id ? this.net.remotes.map.get(id) : undefined;
    if (!r?.cur || !this.net.sendQuest("done", NUUTTI_QID, [id])) return false;
    this.fedFriends.add(id);
    const what = this.food.name;
    this.handOver(s, r.cur);
    s.stats.fun = clamp(s.stats.fun + 5, 0, 100);
    this.ctx.toast(LINES.gaveFriend(what, r.nick), "good");
    return true;
  }

  private readonly knocks = new HeardLimit(2, 60);

  hear(id: number, nick: string, op: string, data: unknown[]): void {
    if (id === this.net.selfId || !season().nuutti || !validNuutti(op, data)) return;
    const v = data[0];
    const s = this.ctx.state();
    if (op === "prog") {
      if (v === 1) this.friends.set(id, performance.now() / 1000);
      else this.friends.delete(id);
    } else if (op === "open") {
      const inside = s.interior ? cabinOfRoom(s.interior.id) : null;
      if (typeof v !== "number" || !this.friends.has(id) || !inside || CABINS[v]?.id !== inside || !this.knocks.ok(id)) return;
      audio.play("woodKnock", null, { gain: 0.9 });
      audio.play("bleat", null, { gain: 0.6 });
      this.ctx.toast(LINES.heard, "info");
    } else if (op === "done" && v === this.net.selfId && this.inCoat && !this.fedBy.has(id)) {
      this.fedBy.add(id);
      s.stats.fun = clamp(s.stats.fun + 10, 0, 100);
      s.stats.energy = clamp(s.stats.energy + 10, 0, 100);
      this.ctx.toast(LINES.gotFromFriend(nick), "good");
    }
  }

  tellOthers(): void {
    const worn = this.inCoat;
    const now = performance.now() / 1000;
    for (const [id, t] of this.friends) if (now - t > WORN_KEEP_S || !this.net.remotes.map.has(id)) this.friends.delete(id);
    const players = this.net.remotes.map.size;
    const arrived = players > this.players;
    this.players = players;
    if (worn === this.saidWorn && !(worn && (arrived || now - this.saidWornAt >= WORN_EVERY_S))) return;
    if (!players) return;
    if (!this.net.sendCatchUp("prog", NUUTTI_QID, [worn ? 1 : 0])) {
      this.saidWornAt = -Infinity;
      return;
    }
    this.saidWorn = worn;
    this.saidWornAt = now;
  }

  dressPlayers(s: SimState): void {
    const c = this.costumes;
    c.rewind();
    const av = this.ctx.avatar;
    if (this.inCoat && onFoot(s) && av.root.visible) {
      av.root.updateMatrixWorld();
      c.put(MASK.spare, 0, 0, 0, av.renderedYaw, av.pose, av.renderedLook, av.root.matrixWorld);
    }
    for (const id of this.friends.keys()) {
      const r = this.net.remotes.map.get(id);
      const mode = r?.cur?.mode;
      if (!r?.visible || Math.hypot(r.held.x - s.player.x, r.held.z - s.player.z) > COAT_SEEN_M || (mode !== "walk" && mode !== "ski")) continue;
      c.put(MASK.spare, r.held.x, r.held.y, r.held.z, r.held.yaw, r.drawnPose, r.renderedLook);
    }
    c.end(!s.interior);
    const lamp = c.lantern.position;
    this.shine(!s.interior && c.lantern.visible && Math.hypot(lamp.x - s.player.x, lamp.z - s.player.z) < LANTERN_NEAR_M);
  }

  readonly dressRoom = (figures: readonly IndoorFigure[]): void => {
    if (!this.indoors && !figures.some(this.coatShows)) return;
    if (!this.indoors) {
      this.indoors = new Costumes([MASK.spare]);
      this.indoors.glow.value = ROOM_GLOW;
      this.ctx.get("interiors").scene.add(this.indoors.group);
    }
    this.indoors.begin();
    for (const f of figures) if (this.coatShows(f)) this.indoors.put(MASK.spare, f.x, f.y, f.z, f.yaw, f.pose, f.look);
    this.indoors.end(true);
  };

  private readonly coatShows = (f: IndoorFigure): boolean => !f.bare && (f.id < 0 ? this.inCoat : this.friends.has(f.id));

  private shine(on: boolean): void {
    if (on && quality.tier === "high") {
      const { x, y, z } = this.costumes.lantern.position;
      this.light.x = x;
      this.light.y = y - 0.1;
      this.light.z = z;
      this.ctx.world.pinLight?.(this.light, true);
      this.pinned = true;
    } else if (this.pinned) {
      this.ctx.world.pinLight?.(null, true);
      this.pinned = false;
    }
  }

  private save(s: SimState, m: NuuttiState): void {
    this.evening = m;
    s.nuutti = { ...m };
    this.markDone();
    this.point();
  }

  dispose(): void {
    this.events.setErrand(OWNER, null);
    const i = this.ctx.npcs.extras.indexOf(this.drawGoats);
    if (i >= 0) this.ctx.npcs.extras.splice(i, 1);
    this.ctx.scene.remove(this.costumes.group);
    this.costumes.dispose();
    this.indoors?.group.removeFromParent();
    this.indoors?.dispose();
    goatRoute.now = null;
  }
}

export default defineFeature("nuutti", {
  after: ["events", "season", "net", "cabins", "interiors"],
  mount(ctx) {
    const goats = new NuuttiGoats(ctx);
    goats.planAhead();
    const net = ctx.get("net");
    ctx.onFrame("afterNpcs", (f) => {
      if (!f.playing) return;
      if (f.paused) goats.tellOthers();
      else goats.update(f.dt, f.state);
    });
    ctx.onFrame("afterRemotes", (f) => goats.dressPlayers(f.state));

    const inRooms = ctx.get("interiors").afterDraw;
    inRooms.push(goats.dressRoom);
    ctx.onDispose(() => void inRooms.splice(inRooms.indexOf(goats.dressRoom), 1));

    ctx.onDispose(net.listenQuest(NUUTTI_QID, (id, nick, op, data) => goats.hear(id, nick, op, data)));

    ctx.onDispose(
      registerAction({
        id: "nuutti.knock",
        priority: PRIORITY.event - 9,
        blocks: true,
        label: (s) => (goats.friendsDoor(s) >= 0 ? "Knock with your horns" : null),
        run: (s) => goats.knock(s),
        at: (s) => {
          const i = goats.friendsDoor(s);
          return i < 0 ? null : { x: ctx.get("cabins").doors[i].door[0], z: ctx.get("cabins").doors[i].door[1] };
        },
      }),
    );
    ctx.onDispose(
      registerAction({
        id: "nuutti.ask",
        priority: PRIORITY.event - 10,
        blocks: true,
        label: (s) => (goats.canAsk(s) ? "Shout for leftovers with the goats" : null),
        run: (s) => goats.ask(s),
        at: (s) => goats.nearestGoat(s),
      }),
    );
    ctx.onDispose(
      registerAction({
        id: "nuutti.friend",
        priority: PRIORITY.event - 11,
        label: (s) => {
          const id = goats.friendAtHand(s);
          return id ? `Feed ${net.remotes.map.get(id)?.nick ?? "the goat"} your leftovers` : null;
        },
        run: (s) => goats.feedFriend(s),
        at: (s) => net.remotes.map.get(goats.friendAtHand(s))?.cur ?? null,
      }),
    );
    ctx.onDispose(
      registerAction({
        id: "nuutti.meet",
        priority: PRIORITY.event - 12,
        label: (s) => goats.meetLabel(s),
        run: (s) => goats.meet(s),
        at: (s) => goats.nearestGoat(s),
      }),
    );
    ctx.onDispose(() => goats.dispose());
    ctx.debug("nuutti", goats);
    return goats;
  },
});
