import * as THREE from "three";
import { audio } from "../audio";
import { Actors } from "../events/actors";
import { doneEncounters, keepStarted, loadClaimed, saveClaimed } from "../events/done";
import { seedDay, type Happening } from "../events/schedule";
import { type AppContext, defineFeature } from "../features/context";
import { cueHand } from "../hands/cue";
import type { Ctx } from "../npc/common";
import { PRIORITY, registerAction } from "../player/actions";
import { onFoot } from "../player/onFoot";
import { season } from "../season";
import { eveCandles } from "../season/christmasEve";
import { rocketCount } from "../season/rockets";
import type { SimState } from "../sim/types";
import { wx } from "../weather/state";
import { dressJoulupukki, kicksledWithSack, parcelMesh, SEAT_Y, seatOffset } from "./joulupukki";
import { Lanterns } from "./lanterns";
import {
  deliveredCount,
  gotAway,
  HIDE_M,
  type HouseDoor,
  isDelivered,
  KNOCK_S,
  LINES,
  loadRound,
  pay,
  pickHouses,
  REACH_M,
  ROCKETS,
  type Round,
  saveRound,
  STEP_REACH_M,
} from "./rules";
import { isHome, lanternSpots } from "./spots";

declare module "../features/context" {
  interface Handles {
    lastParcels: LastParcels;
  }
}

const SAVE_KEY = "levisim.lastparcels";
const OWNER = "lastparcels";
const STEP_M = 0.9;
const TALK_M = 12;
const TALK_EVERY_S = 22;
const LANTERN_VILLAGE_M = 420;
const DRUNK = 0.7;
const _free = new THREE.Vector3();

const pickLine = (lines: readonly string[]): string => lines[Math.floor(Math.random() * lines.length)];

export class LastParcels {
  round: Round | null = loadRound(loadClaimed(SAVE_KEY));
  houses: HouseDoor[] = [];
  today: Happening | null = null;
  lanterns: Lanterns | null = null;
  private readonly actors = new Actors();
  private readonly sled = kicksledWithSack();
  private readonly parcel = parcelMesh();
  private readonly events;
  private readonly target = { x: 0, z: 0, label: "", icon: "🎁" };
  private readonly at = new THREE.Vector3();
  private housesFor = "";
  private houseDoors: number[] = [];
  private lastMinute = -1;
  private lastState: SimState | null = null;
  private hush = 0;
  private knocked = -1;
  private knockLeft = 0;

  constructor(private readonly ctx: AppContext) {
    this.events = ctx.get("events");
    ctx.scene.add(this.sled.group, this.parcel);
    ctx.npcs.extras.push(this.actors.draw as (c: Ctx) => void);
    if (this.round?.paid) doneEncounters.add(this.round.id);
  }

  private get carrying(): boolean {
    return !!this.round && !this.round.paid && this.round.id === this.today?.id;
  }

  private get finished(): boolean {
    return !!this.round?.paid && this.round.id === this.today?.id;
  }

  update(dt: number, s: SimState): void {
    if (s !== this.lastState) {
      this.lastState = s;
      this.lastMinute = -1;
      this.knocked = -1;
      this.parcel.visible = false;
    }
    const minute = Math.floor(s.time);
    if (minute !== this.lastMinute) {
      this.lastMinute = minute;
      this.today = keepStarted(this.events.rules.active(s.time, "lastparcels"), this.today, this.carrying, s.time);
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

  private layHouses(): void {
    const h = this.today;
    if (!h || this.housesFor === h.id) return;
    this.housesFor = h.id;
    const doors = this.ctx.world.doors;
    const homes = doors.filter((d) => isHome(d) && this.clear(d.x + d.nx * STEP_M * 2, d.z + d.nz * STEP_M * 2, 0.5));
    this.houses = pickHouses(homes, h, seedDay(h));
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
    if (!this.today || this.finished) return false;
    const i = this.houseDoors.indexOf(door);
    return i >= 0 && !(this.carrying && isDelivered(this.round!, i));
  };

  private updateJoulupukki(dt: number, s: SimState): void {
    const h = this.today;
    this.actors.begin();
    this.sled.group.visible = !!h && !s.interior;
    if (h && !s.interior) {
      const W = this.ctx.world;
      const [sx, sz] = this.events.places.square;
      const yaw = Math.atan2(h.x - sx, h.z - sz);
      const y = W.heightAt(h.x, h.z);
      this.sled.group.position.set(h.x, y, h.z);
      this.sled.group.rotation.y = yaw;
      this.sled.sack.visible = !this.carrying && !this.finished;
      const a = this.actors.get("joulupukki", "local", "local", dressJoulupukki);
      const [ox, oz] = seatOffset(yaw);
      this.actors.set(a, h.x + ox, y + SEAT_Y, h.z + oz, yaw, "sit");
      a.drunk = DRUNK;
      this.hush -= dt;
      if (this.hush <= 0 && onFoot(s) && Math.hypot(s.player.x - h.x, s.player.z - h.z) < TALK_M) {
        this.hush = TALK_EVERY_S;
        this.say(pickLine(this.finished ? LINES.after : LINES.sit), h.x, h.z, "Joulupukki");
      }
    }
    this.actors.end();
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

  canTake(s: SimState): boolean {
    const h = this.today;
    return !!h && !this.carrying && !this.finished && this.houses.length > 0 && onFoot(s) && Math.hypot(s.player.x - h.x, s.player.z - h.z) < REACH_M;
  }

  take(s: SimState): boolean {
    if (!this.canTake(s)) return false;
    this.round = { id: this.today!.id, delivered: 0, unseen: 0, paid: false };
    this.save();
    cueHand({ kind: "take", item: "gift", at: this.today, pocket: true });
    this.ctx.toast(LINES.start, "info");
    this.point(s);
    return true;
  }

  houseInReach(s: SimState): number {
    return this.carrying && this.knocked < 0 && onFoot(s) ? this.nearestHouse(s, STEP_REACH_M) : -1;
  }

  knock(s: SimState): boolean {
    const i = this.houseInReach(s);
    if (i < 0) return false;
    const d = this.houses[i];
    const x = d.x + d.nx * STEP_M;
    const z = d.z + d.nz * STEP_M;
    this.round!.delivered |= 1 << i;
    this.save();
    this.knocked = i;
    this.knockLeft = KNOCK_S;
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
    this.parcel.visible = false;
    const unseen = gotAway(Math.hypot(s.player.x - d.x, s.player.z - d.z));
    if (!this.round) return;
    if (unseen) this.round.unseen++;
    this.sound("door", d);
    this.say(pickLine(unseen ? LINES.unseen : LINES.seen), d.x, d.z, "Child");
    if (this.allDelivered) this.finish(s);
    else this.save();
  }

  private finish(s: SimState): void {
    const round = this.round!;
    round.paid = true;
    doneEncounters.add(round.id);
    this.events.setErrand(OWNER, null);
    s.seasonRockets = rocketCount(s) + ROCKETS;
    const amount = pay(round.unseen);
    this.ctx.push({ type: "crime", cmd: { a: "gain", amount, text: LINES.done(amount), kind: "good" } });
    this.save();
  }

  private sound(name: string, d: HouseDoor): void {
    audio.play(name, this.at.set(d.x, this.ctx.world.heightAt(d.x, d.z) + 1.2, d.z));
  }

  private save(): void {
    if (this.round) saveClaimed(SAVE_KEY, saveRound(this.round));
  }

  dispose(): void {
    this.events.setErrand(OWNER, null);
    this.ctx.scene.remove(this.sled.group, this.parcel);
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
        label: (s) => (parcels.houseInReach(s) >= 0 ? `Leave the parcel, knock and get ${HIDE_M} m away` : null),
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
