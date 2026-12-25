import * as THREE from "three";
import { audio } from "../audio";
import { Actors } from "../events/actors";
import { doneEncounters } from "../events/done";
import { seedDay, type Happening } from "../events/schedule";
import { type AppContext, defineFeature } from "../features/context";
import { cueHand } from "../hands/cue";
import type { Ctx } from "../npc/common";
import { PRIORITY, registerAction } from "../player/actions";
import { worldMinutes } from "../net/worldMinutes";
import { onFoot } from "../player/onFoot";
import { SledSolids, type Stand } from "../ownsled/solid";
import { season } from "../season";
import { eveCandles } from "../season/christmasEve";
import { rocketCount } from "../season/rockets";
import { deed } from "../sim/deeds";
import type { SimState } from "../sim/types";
import { wx } from "../weather/state";
import { dressJoulupukki, freeKicksled, freeMeshes, type Kicksled, kicksledWithSack, parcelMesh, SEAT_AHEAD_M, SEAT_Y } from "./joulupukki";
import { Lanterns } from "./lanterns";
import {
  deliveredCount,
  gotAway,
  HIDE_M,
  type HouseDoor,
  isDelivered,
  KNOCK_S,
  LINES,
  isUnderWay,
  newRound,
  pay,
  pickHouses,
  readRound,
  REACH_M,
  ROCKETS,
  type Round,
  STEP_REACH_M,
  waitsForSharedClock,
} from "./rules";
import { isHome, lanternSpots } from "./spots";
import { pick } from "../math.ts";

declare module "../sim/deeds" {
  interface Deeds {
    parcels: true;
  }
}

declare module "../features/context" {
  interface Handles {
    lastParcels: LastParcels;
  }
}

const OWNER = "lastparcels";
const STEP_M = 0.9;
const TALK_M = 12;
const TALK_EVERY_S = 22;
const LANTERN_VILLAGE_M = 420;
const DRUNK = 0.7;
const SLED_GONE_M = 80;
const _free = new THREE.Vector3();
const SLED_SHAPE = { owner: "lastparcels:sled", halfW: 0.4, halfL: 1.1, wall: true };
/** The sled reaches further behind Joulupukki than in front of where he sits. */
const SLED_MID_M = 0.2;
const NO_SLED: readonly Stand[] = [];

export class LastParcels {
  round: Round | null = null;
  houses: HouseDoor[] = [];
  today: Happening | null = null;
  lanterns: Lanterns | null = null;
  private readonly actors = new Actors();
  private sled: Kicksled | null = null;
  private readonly solids = new SledSolids(SLED_SHAPE);
  private readonly stand: Stand = { id: 0, x: 0, y: 0, z: 0, yaw: 0, solid: false };
  private readonly stands = [this.stand];
  private parcel: THREE.Group | null = null;
  private readonly events;
  private readonly target = { x: 0, z: 0, label: "", icon: "🎁" };
  private readonly at = new THREE.Vector3();
  private housesFor = -1;
  private houseDoors: number[] = [];
  private lastMinute = -1;
  private lastShared = false;
  private waiting = false;
  private lastState: SimState | null = null;
  private hush = 0;
  private knocked = -1;
  private knockLeft = 0;

  constructor(private readonly ctx: AppContext) {
    this.events = ctx.get("events");
    ctx.npcs.extras.push(this.actors.draw as (c: Ctx) => void);
  }

  private get carrying(): boolean {
    return isUnderWay(this.round, wx.now);
  }

  private get finished(): boolean {
    return !!this.round?.paid && !!this.today && this.round.day === seedDay(this.today);
  }

  update(dt: number, s: SimState): void {
    if (s !== this.lastState) {
      this.lastState = s;
      this.lastMinute = -1;
      this.knocked = -1;
      this.round = readRound(s.lastParcels);
      if (this.parcel) this.parcel.visible = false;
    }
    const minute = Math.floor(s.time);
    const shared = !!s.clockShared;
    if (minute !== this.lastMinute || shared !== this.lastShared) {
      this.lastMinute = minute;
      this.lastShared = shared;
      this.waiting = waitsForSharedClock(this.round, shared, worldMinutes(Date.now()));
      this.today = this.events.rules.active(s.time, "lastparcels");
      this.markDone();
      this.layHouses();
      this.point(s);
    }
    this.updateLanterns(dt, s);
    this.updateJoulupukki(dt, s);
    if (this.knocked >= 0) this.waitForDoor(dt, s);
    else if (this.carrying && this.allDelivered) this.finish(s);
  }

  private get allDelivered(): boolean {
    return !!this.round && this.houses.length > 0 && deliveredCount(this.round) >= this.houses.length;
  }

  private markDone(): void {
    if (!this.today) return;
    if (this.finished) doneEncounters.add(this.today.id);
    else doneEncounters.delete(this.today.id);
  }

  private layHouses(): void {
    const day = this.carrying ? this.round!.day : this.today ? seedDay(this.today) : -1;
    if (day < 0 || this.housesFor === day) return;
    this.housesFor = day;
    const doors = this.ctx.world.doors;
    const homes = doors.filter((d) => isHome(d) && this.clear(d.x + d.nx * STEP_M * 2, d.z + d.nz * STEP_M * 2, 0.5));
    const [x, z] = this.events.places.santa;
    this.houses = pickHouses(homes, { x, z }, day);
    this.houseDoors = this.houses.map((o) => doors.findIndex((d) => d.x === o.x && d.z === o.z));
  }

  private clear(x: number, z: number, r: number): boolean {
    return !this.ctx.world.collide(_free.set(x, this.ctx.world.heightAt(x, z), z), r);
  }

  private updateLanterns(dt: number, s: SimState): void {
    const burning = season().christmasEve && eveCandles(wx.now);
    if (burning && !this.lanterns) this.buildLanterns();
    const l = this.lanterns;
    if (!l) return;
    l.group.visible = !s.interior;
    l.update(dt, wx.now, this.ctx.camera.position, burning, this.isDark);
    if (!burning && l.gone) {
      this.ctx.scene.remove(l.group);
      l.dispose();
      this.lanterns = null;
    }
  }

  private buildLanterns(): void {
    const W = this.ctx.world;
    const [sx, sz] = this.events.places.square;
    const near = (x: number, z: number) => Math.hypot(x - sx, z - sz) < LANTERN_VILLAGE_M;
    const spots = lanternSpots(W.doors, (x, z) => near(x, z) && !W.isOnRoad(x, z) && this.clear(x, z, 0.3));
    this.lanterns = new Lanterns(spots, W);
    this.ctx.scene.add(this.lanterns.group);
  }

  private readonly isDark = (door: number): boolean => {
    if (this.finished || (!this.today && !this.carrying)) return false;
    const i = this.houseDoors.indexOf(door);
    return i >= 0 && !(this.carrying && isDelivered(this.round!, i));
  };

  private updateJoulupukki(dt: number, s: SimState): void {
    const h = this.today;
    this.actors.begin();
    if (h) this.buildModels();
    const sled = this.sled;
    if (sled && !h && this.mayClear(s, sled)) {
      sled.group.visible = false;
      this.solids.update(NO_SLED, s, false);
    }
    if (h && sled && !s.interior) {
      const W = this.ctx.world;
      const [sx, sz] = this.events.places.square;
      const yaw = Math.atan2(h.x - sx, h.z - sz);
      const y = W.heightAt(h.x, h.z);
      sled.group.visible = true;
      sled.group.position.set(h.x, y, h.z);
      sled.group.rotation.y = yaw;
      const q = this.stand;
      q.x = h.x + Math.sin(yaw) * SLED_MID_M;
      q.y = y;
      q.z = h.z + Math.cos(yaw) * SLED_MID_M;
      q.yaw = yaw;
      sled.sack.visible = !this.waiting && !this.carrying && !this.finished;
      const a = this.actors.get("joulupukki", "local", "local", dressJoulupukki);
      this.actors.set(a, h.x - Math.sin(yaw) * SEAT_AHEAD_M, y + SEAT_Y, h.z - Math.cos(yaw) * SEAT_AHEAD_M, yaw, "sit");
      a.drunk = DRUNK;
      this.hush -= dt;
      if (this.hush <= 0 && !this.waiting && onFoot(s) && Math.hypot(s.player.x - h.x, s.player.z - h.z) < TALK_M) {
        this.hush = TALK_EVERY_S;
        this.say(pick(this.finished ? LINES.after : LINES.sit), h.x, h.z, "Joulupukki");
      }
    }
    if (sled?.group.visible && !s.interior) this.solids.update(this.stands, s, false);
    this.actors.end();
  }

  private mayClear(s: SimState, sled: Kicksled): boolean {
    const { x, z } = sled.group.position;
    return Math.hypot(s.player.x - x, s.player.z - z) > SLED_GONE_M || !!this.events.rules.active(s.time, "santa");
  }

  private buildModels(): void {
    if (this.sled) return;
    this.sled = kicksledWithSack();
    this.ctx.scene.add(this.sled.group);
  }

  private say(text: string, x: number, z: number, who: string): void {
    this.ctx.npcs.bubbles.say(text, this.at.set(x, this.ctx.world.heightAt(x, z) + 2, z), { who });
  }

  private point(s: SimState): void {
    const next = this.carrying ? this.nearestHouse(s, Number.POSITIVE_INFINITY) : -1;
    if (next < 0) {
      this.events.setErrand(OWNER, null);
      return;
    }
    const d = this.houses[next];
    this.target.x = d.x + d.nx * STEP_M;
    this.target.z = d.z + d.nz * STEP_M;
    this.target.label = `Parcel ${deliveredCount(this.round!) + 1} of ${this.houses.length}`;
    this.events.setErrand(OWNER, this.target);
  }

  private nearestHouse(s: SimState, withinM: number): number {
    let best = -1;
    let bestM = withinM;
    for (let i = 0; i < this.houses.length; i++) {
      if (isDelivered(this.round!, i)) continue;
      const d = this.houses[i];
      const m = Math.hypot(s.player.x - d.x - d.nx * STEP_M, s.player.z - d.z - d.nz * STEP_M);
      if (m < bestM) {
        bestM = m;
        best = i;
      }
    }
    return best;
  }

  private upToDate(s: SimState): boolean {
    return s === this.lastState && !!s.clockShared === this.lastShared;
  }

  canTake(s: SimState): boolean {
    const h = this.today;
    return (
      !!h &&
      this.upToDate(s) &&
      !this.waiting &&
      !this.carrying &&
      !this.finished &&
      this.houses.length > 0 &&
      onFoot(s) &&
      Math.hypot(s.player.x - h.x, s.player.z - h.z) < REACH_M
    );
  }

  take(s: SimState): boolean {
    if (!this.canTake(s)) return false;
    this.round = newRound(seedDay(this.today!));
    this.save(s);
    cueHand({ kind: "take", item: "gift", at: this.today, pocket: true });
    this.ctx.toast(LINES.start, "info");
    this.point(s);
    return true;
  }

  houseInReach(s: SimState): number {
    return this.upToDate(s) && this.carrying && this.knocked < 0 && onFoot(s) ? this.nearestHouse(s, STEP_REACH_M) : -1;
  }

  knock(s: SimState): boolean {
    const i = this.houseInReach(s);
    if (i < 0) return false;
    const d = this.houses[i];
    const x = d.x + d.nx * STEP_M;
    const z = d.z + d.nz * STEP_M;
    this.round!.delivered |= 1 << i;
    this.save(s);
    this.knocked = i;
    this.knockLeft = KNOCK_S;
    if (!this.parcel) {
      this.parcel = parcelMesh();
      this.ctx.scene.add(this.parcel);
    }
    this.parcel.position.set(x, this.ctx.world.heightAt(x, z), z);
    this.parcel.rotation.y = Math.atan2(d.nx, d.nz) + 0.3;
    this.parcel.visible = true;
    cueHand({ kind: "give", item: "gift", at: { x, z } });
    this.sound("woodKnock", d);
    this.point(s);
    return true;
  }

  private waitForDoor(dt: number, s: SimState): void {
    this.knockLeft -= dt;
    if (this.knockLeft > 0) return;
    const d = this.houses[this.knocked];
    this.knocked = -1;
    if (this.parcel) this.parcel.visible = false;
    const unseen = gotAway(Math.hypot(s.player.x - d.x, s.player.z - d.z));
    if (!this.round) return;
    if (unseen) this.round.unseen++;
    this.sound("door", d);
    this.say(pick(unseen ? LINES.unseen : LINES.seen), d.x, d.z, "Child");
    if (this.allDelivered) this.finish(s);
    else this.save(s);
  }

  private finish(s: SimState): void {
    const round = this.round!;
    round.paid = true;
    deed(s, "parcels");
    this.markDone();
    this.events.setErrand(OWNER, null);
    s.seasonRockets = rocketCount(s) + ROCKETS;
    const amount = pay(round.unseen);
    this.ctx.push({ type: "crime", cmd: { a: "gain", amount, text: LINES.done(amount), kind: "good" } });
    this.save(s);
  }

  private sound(name: string, d: HouseDoor): void {
    audio.play(name, this.at.set(d.x, this.ctx.world.heightAt(d.x, d.z) + 1.2, d.z));
  }

  private save(s: SimState): void {
    if (this.round) s.lastParcels = { ...this.round };
  }

  dispose(): void {
    this.events.setErrand(OWNER, null);
    this.solids.dispose();
    if (this.sled) {
      this.ctx.scene.remove(this.sled.group);
      freeKicksled(this.sled);
    }
    if (this.parcel) {
      this.ctx.scene.remove(this.parcel);
      freeMeshes(this.parcel);
    }
    if (this.lanterns) {
      this.ctx.scene.remove(this.lanterns.group);
      this.lanterns.dispose();
    }
  }
}

export default defineFeature("lastParcels", {
  after: ["events", "season"],
  mount(ctx) {
    const parcels = new LastParcels(ctx);
    ctx.onFrame("afterNpcs", (f) => {
      if (!f.paused && f.playing) parcels.update(f.dt, f.state);
    });
    ctx.onDispose(
      registerAction({
        id: "lastParcels.take",
        key: "E",
        priority: PRIORITY.event - 10,
        blocks: true,
        label: (s) => (parcels.canTake(s) ? "Take the last four parcels round" : null),
        run: (s) => parcels.take(s),
        at: () => parcels.today,
      }),
    );
    ctx.onDispose(
      registerAction({
        id: "lastParcels.knock",
        key: "E",
        priority: PRIORITY.event - 10,
        blocks: true,
        label: (s) => (parcels.houseInReach(s) >= 0 ? `Knock, then get ${HIDE_M} m away` : null),
        run: (s) => parcels.knock(s),
        at: (s) => {
          const i = parcels.houseInReach(s);
          return i < 0 ? null : parcels.houses[i];
        },
      }),
    );
    ctx.onDispose(() => parcels.dispose());
    ctx.debug("lastParcels", parcels);
    return parcels;
  },
});
