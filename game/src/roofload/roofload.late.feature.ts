import * as THREE from "three";
import { artMaterial } from "../art/hooks";
import { audio } from "../audio";
import { Repeat } from "../audio/repeat";
import { dayOf } from "../daily/clock";
import { type AppContext, defineFeature } from "../features/context";
import { JobBoards } from "../jobs/board";
import type { Body } from "../npc";
import { idlePose } from "../npc/anim";
import type { Pose } from "../npc/rig";
import { anchorFiles } from "../place/anchors";
import { emoteToBits } from "../player/emotes";
import { SHOVEL_EMOTE, shovelPose, STROKE_S } from "../player/shovelPose";
import { PRIORITY, registerAction } from "../player/actions";
import { type RoofAccess, STAIR, toWorld } from "../roofstairs/plan";
import { season } from "../season";
import type { SimState } from "../sim/types";
import { VEHICLE_SPECS } from "../sim/vehicleBase";
import { LOW_END } from "../ui/device";
import { landingY } from "../world/landing";
import { cleanRoofBook } from "./book";
import { alongOf, type Face, faceAt, faceOf, gableOf, type LoadedRoof, partAt, partMiddle, planRoof, upOf } from "./faces";
import { FallenView } from "./fallen";
import { LoadView } from "./loadMesh";
import { type Slab, Slabs, slideSeconds } from "./slabs";
import { type Cleared, isRecent, noParts, ROOF_ROOM_ID, RoofKeep, readRoster, readTold, rosterOf } from "./keep";
import { fellToday, isHeavy, isOverdue, snowAge, snowDepth } from "./snow";
import type { RoofCommand, RoofRecord } from "./simTypes";
import { isAtRoof, ROOF_QID } from "./wire";

const STROKES = 4;
const DOOR_STROKES = 3;
const SAFE_AT = 0.6;
const ASTRIDE_M = 1.3;
const LIFT = 0.5;
const MAX_LIFT_M = 0.4;
const NEAR_M = 450;
const DAY_EVERY_S = 10;
const TELL_NEAR_M = 60;
/** Time for the room to repeat what I told it, and how often I tell again. */
const ANSWER_S = 4;
const TELL_TIMES = 3;
const GOES_NEAR_M = 40;
const GOES_EVERY_S = [35, 80] as const;
const WARNING_S = 2.6;
const HIT_M = 1.1;
const CAR_HIT_M = 2;
const DOOR_REACH_M = 2.6;
const KNOCK_NEAR_M = 14;
const SNOW_COVER = 0.5;
const LAND_REF = { gain: 0.9, ref: 9, pitch: 0.7 };
const CREAK = { gain: 1, ref: 12, pitch: 0.6 };
const CRACK = { gain: 0.8, ref: 12, pitch: 0.7 };
const SCRAPE = { gain: 0.6, pitch: 1.1 };
const HIT_TEXT = ["A roof's worth of snow lands on you.", "Snow, all at once. Somebody up there has a shovel."];
const DIG = Array.from({ length: STROKES }, (_, i) => `Cut the snow loose (${i}/${STROKES})`);
const DIG_ON_IT = DIG.map((t) => `${t}. You are standing on it`);
const FREE_DOOR = Array.from({ length: DOOR_STROKES }, (_, i) => `Dig the door free (${i}/${DOOR_STROKES})`);

interface Site {
  roof: LoadedRoof;
  ages: number[];
  depths: number[];
  fell: number[];
  look: number;
  toShape: boolean;
  load: LoadView;
  fallen: FallenView;
  goes: number;
  warned: number;
  toldDoor: boolean;
  tellIn: number;
  tells: number;
}

class RoofWork {
  readonly sites: Site[] = [];
  readonly slabs: Slabs;
  private readonly snowMat = new THREE.MeshLambertMaterial({ vertexColors: true });
  private readonly lumpMat = new THREE.MeshLambertMaterial({ color: "#eef3fa" });
  private readonly boards: JobBoards;
  private readonly bodies: Body[] = [];
  private readonly dayTick = new Repeat(DAY_EVERY_S);
  private readonly knocks = new Repeat(5, 9);
  private readonly settleTick = new Repeat(0.5);
  private readonly net;
  day = 0;
  dayShift = 0;
  private snowy = true;
  private seen: SimState | null = null;
  private site: Site | null = null;
  private part = -1;
  private strokes = 0;
  private swing = 0;
  private doorStrokes = 0;
  private puffs = 0;
  private told: Cleared[] = [];
  /** what the room I am in knows of the roofs */
  private room = new RoofKeep();

  constructor(private readonly ctx: AppContext) {
    const { world, scene } = ctx;
    this.net = ctx.get("net");
    this.boards = new JobBoards(scene);
    artMaterial("snowPiles", this.snowMat);
    artMaterial("snowPiles", this.lumpMat);
    this.slabs = new Slabs(
      this.lumpMat,
      LOW_END ? 2 : 4,
      LOW_END ? 4 : 6,
      LOW_END ? 3 : 4,
      (x, z, was) => landingY(world, x, z, was),
      (slab, x, y, z) => this.landed(slab, x, y, z),
      () => {},
    );
    scene.add(this.slabs.mesh);
    const access = ctx.get("roofStairs").plan.list;
    for (const [index, [key, id]] of Object.entries(anchorFiles.roofs.features ?? {}).entries()) {
      const b = world.features.buildings.find((q) => q.id === id);
      const way = access.find((a) => a.building === id);
      const roof = b && way && planRoof(key, index, b, world.roofs.get(id), world.doors);
      if (!roof) {
        console.warn(`[roofload] ${key} has no roof to clear`);
        continue;
      }
      this.addSite(roof, way);
    }
    this.readDay();
  }

  private addSite(roof: LoadedRoof, way: RoofAccess): void {
    const { world, scene } = this.ctx;
    const info = world.roofs.get(roof.building);
    const none = (): number[] => new Array<number>(roof.parts).fill(0);
    const site: Site = {
      roof,
      ages: none(),
      depths: none(),
      fell: none(),
      look: Number.NaN,
      toShape: false,
      load: new LoadView(scene, world.roofMaterial, roof, info),
      fallen: new FallenView(scene, this.snowMat, roof, world),
      goes: GOES_EVERY_S[0],
      warned: -1,
      toldDoor: false,
      tellIn: 0,
      tells: 0,
    };
    world.shapeRoof(
      roof.building,
      gableOf(roof, (x, z) => {
        const f = faceAt(roof, x, z);
        return f ? Math.min(MAX_LIFT_M, site.depths[partAt(f, alongOf(f, x, z))] * LIFT) : 0;
      }),
    );
    const [x, z] = way.kind === "ladder" ? toWorld(way, 1.5, way.off + 0.4) : toWorld(way, -1.4, way.gap + 2 * STAIR.lane + 0.4);
    this.boards.add("SNOW OFF THE ROOF", "paid when it is clear · mind who is below", x, world.heightAt(x, z), z, Math.atan2(way.nx, way.nz));
    this.sites.push(site);
  }

  private record(site: Site): RoofRecord | undefined {
    return this.ctx.state().roofload?.[site.roof.key];
  }

  private readDay(): void {
    this.day = dayOf(this.ctx.maybe("daily")?.now() ?? Date.now()) + this.dayShift;
    this.snowy = season().snowCover >= SNOW_COVER;
  }

  setDayShift(days: number): void {
    this.dayShift = days;
    this.readDay();
  }

  private cmd(cmd: RoofCommand): void {
    this.ctx.push({ type: "roofload", cmd });
  }

  private refresh(site: Site): void {
    const { roof } = site;
    const rec = this.record(site);
    const doorFree = rec?.door === this.day;
    let look = this.day * 4 + (this.snowy ? 2 : 0) + (doorFree ? 1 : 0);
    for (let p = 0; p < roof.parts; p++) {
      const falling = this.slabs.falling(roof, p);
      look = (Math.imul(look, 31) + (rec?.days[p] ?? 0) * 2 + (falling ? 1 : 0)) | 0;
    }
    if (look === site.look) return;
    site.look = look;
    for (let p = 0; p < roof.parts; p++) {
      const gone = this.slabs.falling(roof, p);
      const age = this.snowy && !gone ? snowAge(rec, roof.index, p, this.day) : 0;
      site.ages[p] = age;
      site.depths[p] = snowDepth(age, this.day);
      site.fell[p] = this.snowy && !gone && fellToday(rec, p, this.day) ? (rec?.fell[p] ?? 0) / 100 : 0;
    }
    site.toShape = true;
  }

  private shapeOne(): void {
    for (const site of this.sites) {
      if (!site.toShape) continue;
      site.toShape = false;
      site.load.shape(site.ages, site.depths, this.day);
      site.fallen.shape(site.fell, this.record(site)?.door === this.day);
      return;
    }
  }

  private onRoof(s: SimState): Site | null {
    const p = s.player;
    if (s.interior || p.mode !== "walk" || p.clm || !p.grounded || (s.brawl?.downT ?? 0) > 0) return null;
    for (const site of this.sites) {
      const { roof } = site;
      if (Math.hypot(p.x - roof.x, p.z - roof.z) > roof.reach + 1) continue;
      const f = faceAt(roof, p.x, p.z);
      if (f && p.y > f.eaveY - 0.8) return site;
    }
    return null;
  }

  /** The part to cut: under the feet, or on the side you face when astride the ridge. */
  private aimed(site: Site, s: SimState): number {
    const p = s.player;
    const under = faceAt(site.roof, p.x, p.z);
    if (!under) return -1;
    const [a, b] = site.roof.faces;
    const other = under === a ? b : a;
    const down = (f: Face): number => -Math.sin(p.yaw) * f.nx - Math.cos(p.yaw) * f.nz;
    const astride = under.run - upOf(under, p.x, p.z) < ASTRIDE_M;
    const first = astride && down(other) > down(under) ? other : under;
    const heavy = (f: Face): number => {
      const part = partAt(f, alongOf(f, p.x, p.z));
      return isHeavy(site.ages[part]) ? part : -1;
    };
    const part = heavy(first);
    return part >= 0 || !astride ? part : heavy(first === under ? other : under);
  }

  digLabel(s: SimState): string | null {
    const site = this.onRoof(s);
    const part = site ? this.aimed(site, s) : -1;
    if (!site || part < 0) return null;
    const n = site === this.site && part === this.part ? Math.min(this.strokes, STROKES - 1) : 0;
    return (this.rides(site.roof, part, s) ? DIG_ON_IT : DIG)[n];
  }

  dig(s: SimState): boolean {
    const site = this.onRoof(s);
    const part = site ? this.aimed(site, s) : -1;
    if (!site || part < 0) return false;
    if (this.swing > 0) return true;
    if (site !== this.site || part !== this.part) this.strokes = 0;
    this.site = site;
    this.part = part;
    this.swing = STROKE_S;
    audio.play("scrape", null, SCRAPE);
    if (++this.strokes < STROKES) return true;
    this.strokes = 0;
    this.letGo(site, part, site.depths[part], true, true);
    return true;
  }

  private rides(roof: LoadedRoof, part: number, s: SimState): boolean {
    const p = s.player;
    const f = faceOf(roof, part);
    if (faceAt(roof, p.x, p.z) !== f || partAt(f, alongOf(f, p.x, p.z)) !== part) return false;
    return p.y > f.eaveY - 0.8 && upOf(f, p.x, p.z) < f.run * SAFE_AT;
  }

  private letGo(site: Site, part: number, depth: number, mine: boolean, tell: boolean): void {
    this.readDay();
    const { roof } = site;
    const { world } = this.ctx;
    const s = this.ctx.state();
    const f = faceOf(roof, part);
    const mid = partMiddle(f, part);
    const x = f.x + f.sx * mid,
      z = f.z + f.sz * mid;
    const cm = Math.max(1, Math.round(depth * 100));
    if (this.rides(roof, part, s) && !s.interior) {
      const u = upOf(f, s.player.x, s.player.z);
      this.cmd({ a: "swept", x: s.player.x + f.nx * u, y: f.eaveY, z: s.player.z + f.nz * u, nx: f.nx, nz: f.nz, seconds: slideSeconds(u, f.slope) });
    }
    this.slabs.release(roof, world.roofs.get(roof.building), f, part, depth, mine);
    this.cmd({ a: "clear", roof: roof.key, part, day: this.day, cm, paid: mine });
    audio.playOutdoors("treeCrack", x, f.eaveY, z, CRACK);
    audio.playOutdoors("whoosh", x, f.eaveY, z, CRACK);
    if (!tell) return;
    this.net.sendQuest("mark", ROOF_QID, [roof.index, part, cm, Math.round(x * 100), Math.round(z * 100)]);
    this.awaitAnswer(site);
  }

  /** kept until the game runs: the room sends it while the player is still joining */
  hearRoom(op: string, data: readonly unknown[]): void {
    const roster = op === "roster" ? readRoster(data) : null;
    if (roster) this.told.push(roster);
  }

  /** The room tells all it knows after every welcome, and may have missed what I told before it. */
  joined(): void {
    this.room = new RoofKeep();
    this.told.length = 0;
    for (const site of this.sites) site.tells = 0;
  }

  private awaitAnswer(site: Site): void {
    site.tellIn = ANSWER_S;
    site.tells = 0;
  }

  private takeTold(): void {
    this.readDay();
    for (const c of this.told) if (c.day <= this.day + 1 && isRecent(c.day, this.day)) this.room.put(c);
    this.told.length = 0;
    this.catchUp();
  }

  /** A day from a clock that ran ahead counts for nothing. */
  private pastDay(day = 0): number {
    return day > this.day + 1 ? 0 : day;
  }

  /** My roofs get what was cleared in this room later than I know. */
  private catchUp(): void {
    for (const site of this.sites) {
      const kept = this.room.known(site.roof.index);
      if (!kept) continue;
      const { key, parts } = site.roof;
      const rec = this.record(site);
      for (let part = 0; part < parts; part++) {
        const day = kept.days[part];
        if (day > this.pastDay(rec?.days[part])) this.cmd({ a: "clear", roof: key, part, day, cm: kept.fell[part], paid: false });
      }
      if (kept.door > this.pastDay(rec?.door)) this.cmd({ a: "door", roof: key, day: kept.door });
    }
  }

  /** Tells the room, a day at a time, what I cleared on this roof in another room or alone. */
  private tellRoom(site: Site): void {
    const { roof } = site;
    const rec = this.record(site);
    if (!rec || site.tells >= TELL_TIMES || !this.net.client.isOnline) return;
    const kept = this.room.known(roof.index);
    const isNews = (day: number, known = 0): boolean => day > known && day <= this.day && isRecent(day, this.day);
    let day = isNews(rec.door, kept?.door) ? rec.door : 0;
    for (let p = 0; p < roof.parts; p++) if (isNews(rec.days[p], kept?.days[p]) && (!day || rec.days[p] < day)) day = rec.days[p];
    if (!day) return;
    const fell = noParts();
    for (let p = 0; p < roof.parts; p++) if (rec.days[p] === day) fell[p] = Math.max(1, rec.fell[p] ?? 0);
    const c = { roof: roof.index, day, door: rec.door === day, fell };
    if (!this.net.sendCatchUp("prog", ROOF_QID, [...rosterOf(c), Math.round(roof.x * 100), Math.round(roof.z * 100)])) return;
    site.tellIn = ANSWER_S;
    site.tells++;
  }

  /** The room repeats my own message to me, so what I hear back it has kept. */
  hear(op: string, data: readonly unknown[], mine = false): void {
    const site = this.sites.find((q) => q.roof.index === data[0]);
    if (!site) return;
    const { roof } = site;
    const [x, z] = data.slice(-2) as number[];
    if (!isAtRoof(roof.index, x, z)) return;
    this.readDay();
    if (mine) site.tells = 0;
    if (op === "prog") {
      const c = readTold(data);
      if (c) this.told.push(c);
      return;
    }
    if (op === "done") {
      this.room.put({ roof: roof.index, day: this.day, door: true, fell: [] });
      return this.cmd({ a: "door", roof: roof.key, day: this.day });
    }
    const part = data[1] as number,
      cm = data[2] as number;
    if (op !== "mark" || !(part >= 0 && part < roof.parts) || !(cm > 0)) return;
    this.room.clear(roof.index, part, this.day, cm);
    if (mine || this.record(site)?.days[part] === this.day) return;
    this.letGo(site, part, cm / 100, false, false);
  }

  private landed(slab: Slab, x: number, y: number, z: number): void {
    const { ctx } = this;
    if (this.puffs++ % (LOW_END ? 3 : 2) === 0) ctx.npcs.snowPuff(x, z, 1.6, slab.face?.nx, slab.face?.nz);
    if (slab.left % 6 === 0) audio.playOutdoors("land", x, y, z, LAND_REF);
    this.hitPlayer(slab, x, y, z);
    if (!slab.mine || !slab.roof) return;
    this.hitPerson(slab, slab.roof, x, y, z);
    this.hitCar(slab, slab.roof, x, z);
  }

  private hitPlayer(slab: Slab, x: number, y: number, z: number): void {
    const s = this.ctx.state();
    const p = s.player;
    const f = slab.face;
    if (slab.hitPlayer || !f || s.interior || p.clm || (p.mode !== "walk" && p.mode !== "ski")) return;
    if (Math.hypot(p.x - x, p.z - z) > HIT_M || Math.abs(p.y - y) > 1.5) return;
    slab.hitPlayer = true;
    this.ctx.push({ type: "brawl", cmd: { a: "getHit", strength: 3, dx: f.nx, dz: f.nz, by: "roof", text: HIT_TEXT[slab.mine ? 0 : 1] } });
  }

  private hitPerson(slab: Slab, roof: LoadedRoof, x: number, y: number, z: number): void {
    const { npcs } = this.ctx;
    for (const b of npcs.hittables(this.bodies)) {
      if (Math.abs(b.x - x) > HIT_M || Math.abs(b.z - z) > HIT_M || Math.abs(b.y - y) > 1.5 || slab.hit.includes(b)) continue;
      slab.hit.push(b);
      if (npcs.launch(b, (slab.face?.nx ?? 0) * 1.6, 0.4, (slab.face?.nz ?? 0) * 1.6, 5) && b.role && b.kind !== "deer")
        this.cmd({ a: "harm", roof: roof.key, what: "person" });
    }
  }

  private hitCar(slab: Slab, roof: LoadedRoof, x: number, z: number): void {
    for (const v of this.ctx.state().drive?.vehicles ?? []) {
      if (Math.abs(v.x - x) > CAR_HIT_M || Math.abs(v.z - z) > CAR_HIT_M || !VEHICLE_SPECS[v.kind].enclosed || slab.hit.includes(v.id)) continue;
      slab.hit.push(v.id);
      audio.playOutdoors("clunk", x, this.ctx.world.heightAt(x, z), z, LAND_REF);
      this.cmd({ a: "harm", roof: roof.key, what: "car", car: v.id });
    }
  }

  private buried(site: Site): boolean {
    const { door } = site.roof;
    return !!door && site.fell[door.part] > 0 && this.record(site)?.door !== this.day;
  }

  doorAt(s: SimState): Site | null {
    if (s.interior || s.player.mode !== "walk") return null;
    for (const site of this.sites) {
      const { door } = site.roof;
      if (door && Math.hypot(door.x - s.player.x, door.z - s.player.z) < DOOR_REACH_M && s.player.y < site.roof.faces[0].eaveY - 1.5 && this.buried(site))
        return site;
    }
    return null;
  }

  doorLabel(s: SimState): string | null {
    return this.doorAt(s) ? FREE_DOOR[this.doorStrokes] : null;
  }

  digDoor(s: SimState): boolean {
    const site = this.doorAt(s);
    const door = site?.roof.door;
    if (!site || !door) return false;
    if (this.swing > 0) return true;
    this.swing = STROKE_S;
    audio.play("scrape", null, SCRAPE);
    this.ctx.npcs.snowPuff(door.x, door.z, 0.8);
    if (++this.doorStrokes < DOOR_STROKES) return true;
    this.doorStrokes = 0;
    this.readDay();
    this.cmd({ a: "door", roof: site.roof.key, day: this.day });
    this.net.sendQuest("done", ROOF_QID, [site.roof.index, Math.round(door.x * 100), Math.round(door.z * 100)]);
    this.awaitAnswer(site);
    audio.playOutdoors("door", door.x, s.player.y + 1, door.z);
    this.ctx.npcs.say('"Kiitos."', door.x, s.player.y + 2.1, door.z);
    return true;
  }

  private goByItself(site: Site, dt: number, s: SimState): void {
    const { roof } = site;
    site.goes -= dt;
    if (site.goes > 0) return;
    if (site.warned >= 0) {
      const part = site.warned;
      site.warned = -1;
      site.goes = GOES_EVERY_S[0] + Math.random() * (GOES_EVERY_S[1] - GOES_EVERY_S[0]);
      if (isOverdue(site.ages[part])) this.letGo(site, part, site.depths[part], false, true);
      return;
    }
    let part = -1,
      best = Infinity;
    for (let p = 0; p < roof.parts; p++) {
      if (!isOverdue(site.ages[p])) continue;
      const f = faceOf(roof, p),
        mid = partMiddle(f, p);
      const d = Math.hypot(f.x + f.sx * mid + f.nx * 1.5 - s.player.x, f.z + f.sz * mid + f.nz * 1.5 - s.player.z) + Math.random() * 14;
      if (d < best) {
        best = d;
        part = p;
      }
    }
    site.goes = part < 0 ? GOES_EVERY_S[0] : WARNING_S;
    site.warned = part;
    if (part < 0) return;
    const f = faceOf(roof, part),
      mid = partMiddle(f, part);
    const x = f.x + f.sx * mid,
      z = f.z + f.sz * mid;
    audio.playOutdoors("creak", x, f.eaveY, z, CREAK);
    this.ctx.npcs.snowPuff(x + f.nx * 0.5, z + f.nz * 0.5, 0.5);
  }

  private settle(site: Site): void {
    const rec = this.record(site);
    if (!rec || rec.owed <= 0 || this.slabs.falling(site.roof)) return;
    for (const age of site.ages) if (isHeavy(age)) return;
    if (this.buried(site)) {
      if (!site.toldDoor) this.ctx.toast("The snow lies against the door. Somebody inside is knocking.", "info");
      site.toldDoor = true;
      return;
    }
    site.toldDoor = false;
    this.cmd({ a: "settle", roof: site.roof.key });
    audio.play("cash", null, { gain: 0.6 });
  }

  update(dt: number, s: SimState): void {
    if (s !== this.seen) {
      cleanRoofBook(s);
      this.seen = s;
      this.catchUp();
    }
    if (this.dayTick.tick(dt)) this.readDay();
    if (this.told.length) this.takeTold();
    this.swing = Math.max(0, this.swing - dt);
    this.slabs.update(dt);
    const settle = this.settleTick.tick(dt),
      knock = this.knocks.tick(dt);
    const { x, z } = s.player;
    for (let i = 0; i < this.sites.length; i++) {
      const site = this.sites[i];
      const { roof } = site;
      const away = Math.hypot(roof.x - x, roof.z - z);
      site.load.cull(x, z);
      site.fallen.cull(x, z);
      this.boards.signs[i].visible = this.snowy && away < NEAR_M;
      if (s.interior || away > NEAR_M) continue;
      this.refresh(site);
      if (away < GOES_NEAR_M) this.goByItself(site, dt, s);
      if (settle) this.settle(site);
      site.tellIn -= dt;
      if (settle && site.tellIn <= 0 && away < TELL_NEAR_M) this.tellRoom(site);
      if (knock && roof.door && Math.hypot(roof.door.x - x, roof.door.z - z) < KNOCK_NEAR_M && this.buried(site))
        this.ctx.npcs.say("*knock knock*", roof.door.x, this.ctx.world.heightAt(roof.door.x, roof.door.z) + 1.8, roof.door.z);
    }
    this.shapeOne();
  }

  get shovelling(): boolean {
    return this.swing > 0;
  }

  pose(t: Pose, time: number, look: { scale: number; bulk: number }): number {
    if (this.swing <= 0) return 0;
    idlePose(t, time, 0, 0);
    return shovelPose(t, 1 - this.swing / STROKE_S, look.scale, look.bulk);
  }

  dispose(): void {
    for (const site of this.sites) {
      site.load.dispose();
      site.fallen.dispose();
    }
    this.slabs.dispose();
    this.boards.dispose();
    this.snowMat.dispose();
    this.lumpMat.dispose();
  }
}

export default defineFeature("roofload", {
  after: ["roofStairs", "net", "wheels"],
  mount(ctx) {
    const work = new RoofWork(ctx);
    const { avatar } = ctx;
    ctx.onDispose(
      registerAction({
        id: "roofload:dig",
        priority: PRIORITY.event,
        focus: "static",
        label: (s) => work.digLabel(s),
        run: (s) => work.dig(s),
      }),
    );
    ctx.onDispose(
      registerAction({
        id: "roofload:door",
        priority: PRIORITY.event,
        focus: "static",
        label: (s) => work.doorLabel(s),
        at: (s) => work.doorAt(s)?.roof.door ?? null,
        run: (s) => work.digDoor(s),
      }),
    );
    const net = ctx.get("net");
    ctx.onDispose(
      net.listenQuest(ROOF_QID, (id, _nick, op, data) => {
        if (id === ROOF_ROOM_ID) work.hearRoom(op, data);
        else work.hear(op, data, id === net.selfId);
      }),
    );
    const prevWelcome = net.onWelcome;
    net.onWelcome = (room, resumed) => {
      prevWelcome?.(room, resumed);
      work.joined();
    };
    ctx.onDispose(() => {
      net.onWelcome = prevWelcome;
    });
    const prev = avatar.emote;
    avatar.emote = (t, mode, time) => (mode === "walk" && work.pose(t, time, avatar.look)) || (prev ? prev(t, mode, time) : null);
    const prevBits = net.emoteBits;
    net.emoteBits = () => (work.shovelling && ctx.state().player.mode === "walk" ? emoteToBits(SHOVEL_EMOTE) : (prevBits?.() ?? 0));
    ctx.onFrame("afterVehicles", (f) => {
      if (f.playing && !f.paused) work.update(f.dt, f.state);
    });
    ctx.debug("roofload", work);
    ctx.onDispose(() => work.dispose());
  },
});
