/**
 * (loot) Things to find around the world (sim side: src/loot/sim.ts, data: src/loot/defs.ts, spots: src/loot/spots.ts).
 *
 *  - Spots come from the world data (fires, cabins, bars, lift huts, lakes, roadsides, rental, roofs, forest);
 *    what lies where is seeded by room + world day, so everyone in a room sees the same things in the same places.
 *    Only stocked, untaken spots within VIEW_R are instantiated; a sparkle gives a find away from a few metres.
 *  - E (the context-action registry, so touch works): "Pick up a frozen pike". Weapons go in your hand as an
 *    ordinary improvised weapon (crime.weapon: swing, durability, heat, Q to put down, throw); small things go in
 *    your pockets (POCKET_MAX, shown as equipment-wheel slots); a card pack goes straight to the album; a flare
 *    pistol joins your guns with one flare.
 *  - Taking one tells the room over the quest relay (src/loot/net.ts): it vanishes for everyone until the next day.
 *  - Pocket things: food / thermos / hand warmers / the wallet's cash / the ski pass are sim commands; the
 *    headlamp (a pool of light ahead; others see it through LAMP_BIT in the state flags), binoculars (the scope zoom),
 *    firecrackers (bang: people scatter, reindeer bolt; relayed so others see / hear it and their NPCs react), the
 *    sled (a butt-slide) and handing a wallet back to its owner are handled here.
 *  - The slingshot fires pebbles (CrimeGlue.lootSwing): crime's projectile flies and hits; the throw relay ("t")
 *    shows the pebble to everyone else.
 *  - Things on the ground (a found weapon put down with Q, a pocket thing left behind when your pockets are full)
 *    are announced on the relay: others see them and can pick them up (it vanishes for the dropper too).
 *
 * main.ts: const loot = LOOT_ENABLED ? new LootGlue({...}) : null; loot.update(dt, paused) after crime.update.
 */
import * as THREE from "three";
import type { Command, SimState } from "../sim";
import { hourOfDay } from "../sim";
import type { World } from "../types";
import type { NpcSystem } from "../npc";
import type { Net } from "../net";
import type { CrimeGlue } from "../player/crime";
import type { CameraRig } from "../player/cameraRig";
import type { Avatar } from "../player/avatar";
import type { Wheels, EquipSlot } from "../player/wheels";
import type { SwingKind } from "../sim/brawl";
import { WEAPONS, isWeaponId, weaponAt, weaponIndex, type WeaponId } from "../combat/weapons";
import { weaponModel, restAt } from "../player/weaponView";
import { throwVelocity } from "../player/throwArc";
import { registerAction, PRIORITY } from "../player/actions";
import { buttSlide } from "../player/builtinActions";
import { propsRegistry } from "../world/props";
import { LAMP_BIT } from "../net/protocol";
import { audio } from "../audio";
import { POCKET, POCKET_IDS, POCKET_MAX, WALLET_OWNERS, isLootWeapon, isPocketId, lootName, type LootKind, type PocketId } from "./defs";
import { audit, lootSpots, stock, hashStr, type LootSpot, type Stocked } from "./spots";
import { glowDisc, pocketModel, sparkle } from "./models";
import { LootNet } from "./net";
import type { LootCommand, LootState } from "./sim";

export interface LootOptions {
  scene: THREE.Scene;
  world: World;
  npcs: NpcSystem;
  avatar: Avatar;
  crime: CrimeGlue;
  rig: CameraRig;
  net: Net;
  wheels: Wheels;
  commands: Command[];
  getState: () => SimState;
  toast: (text: string) => void;
  /** world day − trip day (src/net/worldClock.ts dayShift; 0 offline) */
  dayShift: () => number;
  /** a bufo card pack (src/cards Cards.give); null = cards off */
  givePack?: ((reason: string) => boolean) | null;
}

/** instantiate finds within this range (m) */
const VIEW_R = 70;
/** pick-up reach (m) */
const REACH = 1.8;
/** sparkle shows within (m) */
const SPARK_R = 9;
/** a thing left on the ground lies there for (s) */
const DROP_LIFE = 240;
/** other players' headlamps drawn (nearest first) */
const REMOTE_LAMPS = 4;
/** relay codes: a found weapon = its full weapon index; a pocket thing = POCKET_CODE + POCKET_IDS index */
const POCKET_CODE = 100;
/** gid offset for Q-dropped weapons (crime.ground ids) vs. pocket things left behind */
const GROUND_GID = 10000;
/** a firecracker: fuse (s), one per (s) */
const FUSE = 1.3;
const BANG_CD = 2;

interface Shown {
  obj: THREE.Object3D;
  spark: THREE.Sprite;
  kind: LootKind;
  phase: number;
}
/** something lying on the ground outside the spot list: left behind by us (who = -1) or another player */
interface Drop {
  who: number;
  gid: number;
  kind: LootKind;
  /** wallet owner / weapon durability */
  extra: number;
  x: number;
  y: number;
  z: number;
  t: number;
}
type Target = { k: "spot"; sp: LootSpot; st: Stocked } | { k: "drop"; d: Drop };

const SCATTER = ["AAH!", "Mitä?!", "Gunshots?!", "Not again!", "PERKELE!", "Was that a bear?!"];
const V = new THREE.Vector3();
const dropId = (d: Drop) => `d${d.who}:${d.gid}`;

interface LampFx {
  disc: THREE.Mesh;
  dot: THREE.Sprite;
}

export class LootGlue {
  private spots: LootSpot[] | null = null;
  private group = new THREE.Group();
  private shown = new Map<string, Shown>();
  private drops: Drop[] = [];
  private dropSeq = 1;
  private scanT = 0;
  private stockKey = "";
  private stocked: (Stocked | null)[] = [];
  private room = 0;
  private day = 0;
  private relay: LootNet;
  /** [0] = ours, then other players' (nearest first) */
  private lamps: LampFx[] = [];
  private flareGlow: THREE.Mesh[] = [];
  private binoc = false;
  private slingCd = 0;
  private bangCd = 0;
  private bangs: { x: number; y: number; z: number; t: number; spark: THREE.Sprite; done: boolean; remote: boolean }[] = [];
  /** found weapons we put down (crime.ground ids) the room knows about */
  private announced = new Set<number>();
  /** per sender: last firecracker (ms), to ignore a flood */
  private bangFrom = new Map<number, number>();
  private time = 0;

  constructor(private o: LootOptions) {
    this.group.name = "loot";
    o.scene.add(this.group);
    for (let i = 0; i <= REMOTE_LAMPS; i++) {
      const disc = glowDisc("#fff4d0");
      const dot = sparkle();
      dot.scale.setScalar(0.35);
      disc.visible = dot.visible = false;
      this.group.add(disc, dot);
      this.lamps.push({ disc, dot });
    }
    this.relay = new LootNet(o.net);
    this.relay.takenNow = (day, room) => (day === this.day && room === this.room ? this.takenList(o.getState()) : []);
    this.relay.onTaken = (day, room, idx) => {
      if (day !== this.day || room !== this.room || !idx.length) return;
      this.cmd({ a: "taken", key: this.key(), idx });
    };
    this.relay.onEvent = (from, kind, d) => this.onEvent(from, kind, d);
    o.net.lampBits = () => (this.lampOn(o.getState()) ? LAMP_BIT : 0);
    o.crime.lootSwing = (kind) => this.swing(kind);
    o.wheels.equipExtras.push((s) => this.wheelSlots(s));
    this.registerActions();
  }

  private cmd(c: LootCommand): void {
    this.o.commands.push({ type: "loot", cmd: c });
  }
  private key(): string {
    return `${this.room}:${this.day}`;
  }
  private takenList(s: SimState): number[] {
    const L = s.loot;
    return L && L.key === this.key() ? L.taken : [];
  }
  private lampOn(s: SimState): boolean {
    const p = s.player;
    return !!s.loot?.lamp && !s.interior && p.mode !== "drive" && p.mode !== "inside" && p.mode !== "lift";
  }

  // ------------------------------------------------------------------ what lies where today

  private ensureSpots(): LootSpot[] | null {
    if (this.spots) return this.spots;
    if (!propsRegistry.current) return null; // the fire baskets come with the props
    this.spots = lootSpots(this.o.world);
    return this.spots;
  }

  private restock(s: SimState): void {
    const online = this.o.net.client.isOnline;
    this.room = hashStr(online ? this.o.net.client.room : "solo") & 0x7fffff;
    this.day = Math.floor(s.time / 1440) + (online ? this.o.dayShift() : 0);
    const k = this.key();
    if (s.loot?.key !== k) this.cmd({ a: "taken", key: k, idx: [] }); // a new day / room: everything is back
    if (k === this.stockKey || !this.spots) return;
    this.stockKey = k;
    this.stocked = this.spots.map((sp) => stock(sp, this.room, this.day));
    for (const [id] of this.shown) this.hide(id);
  }

  /** Debug / tests: today's stocked spots. */
  debug(): {
    spots: number;
    moved: number;
    dead: number;
    stocked: number;
    taken: number[];
    room: number;
    day: number;
    drops: number;
    list: { i: number; cat: string; kind: string; x: number; y: number; z: number }[];
  } {
    const s = this.o.getState();
    const list = (this.spots ?? []).flatMap((sp) => {
      const st = this.stocked[sp.i];
      return st ? [{ i: sp.i, cat: sp.cat, kind: st.kind, x: Math.round(sp.x * 10) / 10, y: Math.round(sp.y * 10) / 10, z: Math.round(sp.z * 10) / 10 }] : [];
    });
    return {
      spots: this.spots?.length ?? 0,
      moved: audit.moved,
      dead: audit.dead,
      stocked: list.length,
      taken: this.takenList(s),
      room: this.room,
      day: this.day,
      drops: this.drops.length,
      list,
    };
  }

  private makeObj(kind: LootKind, x: number, y: number, z: number, yaw: number): THREE.Object3D {
    if (kind === "flare" || isWeaponId(kind)) {
      const m = weaponModel(kind === "flare" ? "flaregun" : (kind as WeaponId));
      const o = restAt(m, this.o.world, x, z, yaw);
      o.position.y = y;
      return o;
    }
    const g = pocketModel(kind as PocketId | "cards");
    g.position.set(x, y, z);
    g.rotation.y = yaw;
    return g;
  }

  private show(id: string, kind: LootKind, x: number, y: number, z: number, yaw: number): void {
    if (this.shown.has(id)) return;
    const obj = this.makeObj(kind, x, y, z, yaw);
    const spark = sparkle();
    spark.position.set(x, y + 0.35, z);
    this.group.add(obj, spark);
    this.shown.set(id, { obj, spark, kind, phase: (hashStr(id) % 1000) / 159 });
  }
  private hide(id: string): void {
    const sh = this.shown.get(id);
    if (!sh) return;
    this.group.remove(sh.obj, sh.spark);
    sh.spark.material.dispose();
    this.shown.delete(id);
  }

  private scan(s: SimState): void {
    const p = s.player;
    const want = new Set<string>();
    if (!s.interior && this.spots) {
      const taken = new Set(this.takenList(s));
      for (const sp of this.spots) {
        const st = this.stocked[sp.i];
        if (!st || taken.has(sp.i) || Math.abs(sp.x - p.x) > VIEW_R || Math.abs(sp.z - p.z) > VIEW_R) continue;
        const id = `s${sp.i}`;
        want.add(id);
        this.show(id, st.kind, sp.x, sp.y, sp.z, sp.yaw);
      }
      for (const d of this.drops) {
        if (Math.abs(d.x - p.x) > VIEW_R || Math.abs(d.z - p.z) > VIEW_R) continue;
        const id = dropId(d);
        want.add(id);
        this.show(id, d.kind, d.x, d.y, d.z, d.gid * 0.7);
      }
    }
    for (const id of [...this.shown.keys()]) if (!want.has(id)) this.hide(id);
  }

  // ------------------------------------------------------------------ E: pick up

  private target(s: SimState): Target | null {
    const p = s.player;
    if ((p.mode !== "walk" && p.mode !== "ski") || s.interior || (s.brawl?.downT ?? 0) > 0 || !this.spots) return null;
    let best: Target | null = null,
      bd = REACH;
    const taken = this.takenList(s);
    for (const sh of this.shown.keys()) {
      if (sh[0] === "s") {
        const sp = this.spots[+sh.slice(1)];
        const st = this.stocked[sp.i];
        if (!st || taken.includes(sp.i) || Math.abs(sp.y - p.y) > 1.7) continue;
        const d = Math.hypot(sp.x - p.x, sp.z - p.z);
        if (d < bd) (bd = d), (best = { k: "spot", sp, st });
      } else {
        const dr = this.drops.find((q) => dropId(q) === sh);
        if (!dr || Math.abs(dr.y - p.y) > 1.7) continue;
        const d = Math.hypot(dr.x - p.x, dr.z - p.z);
        if (d < bd) (bd = d), (best = { k: "drop", d: dr });
      }
    }
    return best;
  }

  private registerActions(): void {
    registerAction({
      id: "loot:pick",
      priority: PRIORITY.pickUp - 15,
      // not minor: a find (1.8 m reach) wins over scooping snow / the door it lies beside
      label: (s) => {
        const t = this.target(s);
        if (!t) return null;
        const kind = t.k === "spot" ? t.st.kind : t.d.kind;
        return `Pick up ${lootName(kind, WEAPONS).a}`;
      },
      at: (s) => {
        const t = this.target(s);
        return t ? (t.k === "spot" ? { x: t.sp.x, y: t.sp.y, z: t.sp.z } : { x: t.d.x, y: t.d.y, z: t.d.z }) : null;
      },
      run: (s) => {
        const t = this.target(s);
        return t ? this.pick(s, t) : false;
      },
    });
    // hand a found wallet back to someone who looks like its owner
    registerAction({
      id: "loot:wallet",
      priority: PRIORITY.talk + 30,
      label: (s) => {
        const r = this.walletOwner(s);
        return r ? `Return the lost wallet to the ${r.label}` : null;
      },
      run: (s) => {
        const r = this.walletOwner(s);
        if (!r) return false;
        this.cmd({ a: "return", i: r.i });
        audio.play("cash", null, { gain: 0.6 });
        const b = r.body;
        this.o.npcs.say(["My wallet!! Kiitos!", "No way. You're a legend.", "I looked EVERYWHERE!"][Math.floor(Math.random() * 3)], b.x, b.y + b.h + 0.3, b.z);
        return true;
      },
    });
  }

  private walletOwner(s: SimState): { i: number; label: string; body: { x: number; y: number; z: number; h: number } } | null {
    const L = s.loot;
    if (!L || s.interior) return null;
    const i = L.pocket.findIndex((q) => q.id === "wallet");
    if (i < 0) return null;
    const o = WALLET_OWNERS[L.pocket[i].owner ?? 0];
    const p = s.player;
    const n = this.o.npcs.nearestTalkable(p.x, p.z, p.yaw, 2.6);
    if (!n || n.role !== o.role) return null;
    return { i, label: `${o.label} (${o.name})`, body: n.body };
  }

  private pick(s: SimState, t: Target): boolean {
    const kind: LootKind = t.k === "spot" ? t.st.kind : t.d.kind;
    const owner = t.k === "spot" ? t.st.owner : t.d.extra;
    const L: LootState | undefined = s.loot;
    if (isWeaponId(kind)) {
      if (s.carry?.hand && s.carry.hand.sips > 0) {
        this.o.toast("Your hands are full of drink. Finish it (or put it down) first.");
        return true;
      }
      const def = WEAPONS[kind];
      const how = def.throwOnly
        ? "LMB: throw."
        : kind === "slingshot"
          ? `LMB: fire a pebble (${def.dur} left).`
          : def.throwable
            ? "LMB: swing · Shift+LMB: throw."
            : "LMB: swing it.";
      const text = t.k === "drop" ? `You pick up ${def.a}. ${how}` : `${FOUND[kind] ?? `You pick up ${def.a}.`} ${how} (Q puts it down.)`;
      this.o.commands.push({ type: "crime", cmd: { a: "take", w: kind, text } });
      audio.play("clack", null, { gain: 0.6, pitch: 0.9 });
    } else if (kind === "cards") {
      if (!this.o.givePack) this.o.toast("A soggy card pack. The cards are stuck together. Ew.");
      else if (!this.o.givePack("loot")) this.o.toast("A sealed bufo card pack… but your album bag is full. Open some first.");
      audio.play("jingle", null, { gain: 0.5 });
    } else if (kind === "flare") {
      this.cmd({ a: "flare" });
      audio.play("clack", null, { gain: 0.6 });
    } else if (isPocketId(kind)) {
      if ((L?.pocket.length ?? 0) >= POCKET_MAX) {
        // pockets full: the first thing comes out and stays here instead (the room sees it too)
        const out = L!.pocket[0];
        const p = s.player;
        this.leave({
          who: -1,
          gid: this.dropSeq++,
          kind: out.id,
          extra: out.owner ?? 0,
          x: p.x - Math.sin(p.yaw) * 0.7,
          y: p.y,
          z: p.z - Math.cos(p.yaw) * 0.7,
          t: this.time,
        });
        this.cmd({ a: "remove", i: 0 });
        this.o.toast(`Pockets full: you leave ${POCKET[out.id].a} here instead.`);
      }
      this.cmd({ a: "pocket", id: kind, owner });
      audio.play("click", null, { gain: 0.6 });
    }
    if (t.k === "spot") {
      this.cmd({ a: "taken", key: this.key(), idx: [t.sp.i] });
      this.relay.mark(this.day, this.room, [t.sp.i]);
      this.hide(`s${t.sp.i}`);
    } else this.gone(t.d, true);
    return true;
  }

  // ------------------------------------------------------------------ things on the ground (relayed)

  private code(kind: LootKind): number {
    return isWeaponId(kind) ? weaponIndex(kind) : isPocketId(kind) ? POCKET_CODE + POCKET_IDS.indexOf(kind) : 0;
  }
  private kindOf(code: number): LootKind | null {
    if (code >= POCKET_CODE) return POCKET_IDS[code - POCKET_CODE] ?? null;
    const w = weaponAt(code);
    return w && (isLootWeapon(w) || w === "pole" || w === "shovel") && w !== "pebble" ? w : null;
  }
  /** we leave something here: draw it, tell the room */
  private leave(d: Drop): void {
    this.drops.push(d);
    this.relay.event(2, [d.gid, this.code(d.kind), Math.round(d.x * 100), Math.round(d.y * 100), Math.round(d.z * 100), d.extra]);
  }
  /** a ground thing is gone; tell = we took it (tell its dropper and everyone) */
  private gone(d: Drop, tell: boolean): void {
    this.drops = this.drops.filter((q) => q !== d);
    this.hide(dropId(d));
    if (tell) this.relay.event(3, [d.who < 0 ? this.o.net.selfId : d.who, d.gid]);
  }

  /** found weapons put down with Q (crime.ground): announce new ones, tell when they're gone */
  private syncGround(s: SimState): void {
    const g = s.crime?.ground ?? [];
    const now = new Set<number>();
    for (const q of g) {
      if (q.interior || !isLootWeapon(q.w) || q.w === "pebble") continue;
      now.add(q.id);
      if (this.announced.has(q.id)) continue;
      this.announced.add(q.id);
      const y = q.y !== undefined ? q.y - 0.05 : this.o.world.heightAt(q.x, q.z);
      this.relay.event(2, [GROUND_GID + q.id, weaponIndex(q.w), Math.round(q.x * 100), Math.round(y * 100), Math.round(q.z * 100), q.dur]);
    }
    for (const id of this.announced) {
      if (now.has(id)) continue;
      this.announced.delete(id);
      this.relay.event(3, [this.o.net.selfId, GROUND_GID + id]);
    }
  }

  private onEvent(from: number, kind: number, d: number[]): void {
    const self = this.o.net.selfId;
    if (kind === 1 && d.length >= 3) {
      // a firecracker someone set off
      const t = performance.now();
      if (t - (this.bangFrom.get(from) ?? -1e9) < 1000) return;
      this.bangFrom.set(from, t);
      const x = d[0] / 100,
        y = d[1] / 100,
        z = d[2] / 100;
      const p = this.o.getState().player;
      if (!Number.isFinite(x + y + z) || Math.hypot(x - p.x, z - p.z) > 600) return;
      const spark = sparkle();
      spark.material.color.set("#ffb050");
      spark.position.set(x, y, z);
      this.group.add(spark);
      this.bangs.push({ x, y, z, t: FUSE, spark, done: false, remote: true });
    } else if (kind === 2 && d.length >= 6) {
      const k = this.kindOf(d[1]);
      const x = d[2] / 100,
        y = d[3] / 100,
        z = d[4] / 100;
      if (!k || !Number.isFinite(x + y + z) || this.drops.some((q) => q.who === from && q.gid === d[0])) return;
      if (this.drops.length > 40) this.drops.shift();
      this.drops.push({ who: from, gid: d[0], kind: k, extra: d[5] | 0, x, y, z, t: this.time });
    } else if (kind === 3 && d.length >= 2) {
      const [owner, gid] = d;
      if (owner === self) {
        // someone took a thing we put down
        if (gid >= GROUND_GID) {
          this.announced.delete(gid - GROUND_GID);
          this.cmd({ a: "unground", id: gid - GROUND_GID });
        } else {
          const mine = this.drops.find((q) => q.who < 0 && q.gid === gid);
          if (mine) this.gone(mine, false);
        }
        return;
      }
      const dr = this.drops.find((q) => q.who === owner && q.gid === gid);
      if (dr) this.gone(dr, false);
    }
  }

  // ------------------------------------------------------------------ equipment wheel: the pockets

  private wheelSlots(s: SimState): EquipSlot[] {
    const L = s.loot;
    const out: EquipSlot[] = [];
    const busy = s.player.mode === "crashed" || s.player.mode === "drive";
    for (let i = 0; i < POCKET_MAX; i++) {
      const it = L?.pocket[i];
      if (!it) continue;
      const def = POCKET[it.id];
      const left = def.uses > 1 ? ` · ${it.n} left` : "";
      // (wheelkeys) grouped wheel: food together, the sled with the skis, the rest falls into Pockets
      const group = it.id === "thermos" || it.id === "sausage" || it.id === "pulla" ? "food" : it.id === "sled" ? "skis" : undefined;
      if (it.id === "headlamp")
        out.push({ icon: def.icon, label: L?.lamp ? "Headlamp off" : "Headlamp on", sub: "pocket", run: () => this.cmd({ a: "lamp" }) });
      else if (it.id === "binoculars")
        out.push({
          icon: def.icon,
          label: this.binoc ? "Lower the binoculars" : "Binoculars",
          sub: "zoom · walk to stop",
          disabled: busy || !!s.interior,
          run: () => (this.binoc = !this.binoc),
        });
      else if (it.id === "firecrackers")
        out.push({
          icon: def.icon,
          label: "Light a firecracker",
          sub: `toss it ahead${left}`,
          disabled: busy || !!s.interior || this.bangCd > 0,
          run: () => this.firecracker(i),
        });
      else if (it.id === "sled")
        out.push({
          icon: def.icon,
          label: "Plastic sled",
          sub: "slide on it",
          group,
          disabled: busy || !!s.interior,
          run: () => void buttSlide(this.o.getState(), this.o.commands),
        });
      else if (it.id === "wallet")
        out.push({
          icon: def.icon,
          label: "Lost wallet: keep the cash",
          sub: `or find ${WALLET_OWNERS[it.owner ?? 0].name} the ${WALLET_OWNERS[it.owner ?? 0].label}`,
          run: () => this.cmd({ a: "use", i }),
        });
      else out.push({ icon: def.icon, label: def.name, sub: `${def.verb}${left}`, group, disabled: busy, run: () => this.cmd({ a: "use", i }) });
      // which pocket it is, for dropping it (src/drops)
      out[out.length - 1].what = `pocket:${i}`;
    }
    return out;
  }

  // ------------------------------------------------------------------ tools

  private firecracker(i: number): void {
    const s = this.o.getState();
    const p = s.player;
    if (s.interior || (p.mode !== "walk" && p.mode !== "ski") || this.bangCd > 0) return;
    this.bangCd = BANG_CD;
    this.cmd({ a: "spend", i });
    const x = p.x - Math.sin(p.yaw) * 5,
      z = p.z - Math.cos(p.yaw) * 5;
    const y = this.o.world.heightAt(x, z) + 0.2;
    const spark = sparkle();
    spark.material.color.set("#ffb050");
    spark.position.set(x, y, z);
    this.group.add(spark);
    this.bangs.push({ x, y, z, t: 0, spark, done: false, remote: false });
    audio.play("hiss", { x: p.x, y: p.y + 1, z: p.z }, { gain: 0.4, pitch: 1.6 });
    this.o.toast("You light the fuse and toss it. Fingers in ears.");
  }

  /** the bang: sound with the distance delay (like the fireworks), people scatter, reindeer bolt; heat if it was ours */
  private bang(b: { x: number; y: number; z: number; remote: boolean }): void {
    const p = this.o.getState().player;
    const dist = Math.hypot(b.x - p.x, b.y - p.y, b.z - p.z);
    const delay = dist / 343;
    const gain = Math.max(0.05, Math.min(0.8, 0.8 * (40 / Math.max(40, dist))));
    audio.play("fwBoom", b, { gain, pitch: 1.8, delay, ref: 25 });
    audio.play("fwCrackle", b, { gain, delay: delay + 0.05, ref: 25 });
    this.o.npcs.pow("BANG!", b.x, b.y + 0.8, b.z, true);
    const n = this.o.npcs.panic(b.x, b.z, 16, SCATTER);
    const deer = this.o.npcs.rideDeer;
    for (let k = 0; k < 3; k++) {
      const m = deer.mountable(b.x + (k - 1) * 6, b.z + (k - 1) * 6, 30);
      if (m && !m.spooked) deer.spook(m.ref, 5 + k);
    }
    if (b.remote) return;
    this.relay.event(1, [Math.round(b.x * 100), Math.round(b.y * 100), Math.round(b.z * 100)]);
    const sp = this.o.world.features.spawns.find((q) => q.id === "village");
    if (n > 0 || (sp && Math.hypot(b.x - sp.x, b.z - sp.z) < 700))
      this.o.commands.push({ type: "crime", cmd: { a: "heat", amount: 3, reason: "setting off firecrackers in the village" } });
  }

  /** CrimeGlue.lootSwing: the slingshot fires a pebble (the throw relay shows it to everyone else). */
  private swing(kind: SwingKind): boolean {
    const s = this.o.getState();
    const wp = s.crime?.weapon;
    if (!wp || wp.id !== "slingshot" || kind === "shove") return false;
    const p = s.player;
    if (p.mode !== "walk" && p.mode !== "ski") return false;
    if (this.slingCd > 0) return true;
    this.slingCd = 0.6; // over the throw relay's 250 ms per player (protocol.ts THROWN_MIN_MS)
    const yaw = this.o.crime.attackYaw();
    const from = this.o.crime.view.handPos(new THREE.Vector3(), yaw);
    from.y = Math.max(from.y, p.y + 1.45);
    // aim: the person nearest the line of sight within ~12°, out to 35 m (else straight ahead)
    const fx = -Math.sin(yaw),
      fz = -Math.cos(yaw);
    let best: THREE.Vector3 | null = null,
      bs = 0.2;
    for (const b of this.o.npcs.bodies) {
      if (!b.role || b.role === "driver") continue;
      const dx = b.x - p.x,
        dz = b.z - p.z,
        d = Math.hypot(dx, dz);
      if (d < 1.5 || d > 35) continue;
      const off = 1 - (dx * fx + dz * fz) / d;
      if (off < 0.022 && off < bs) (bs = off), (best = V.set(b.x, b.y + b.h * 0.72, b.z).clone());
    }
    this.o.crime.view.throwFrom("pebble", from, yaw, best);
    const v = throwVelocity("pebble", from, yaw, best, new THREE.Vector3());
    this.o.net.sendThrow(weaponIndex("pebble"), from.x, from.y, from.z, v.x, v.y, v.z);
    this.cmd({ a: "pebble" });
    audio.play("whoosh", null, { gain: 0.45, pitch: 2.2 });
    return true;
  }

  // ------------------------------------------------------------------ per frame

  private placeLamp(fx: LampFx, x: number, z: number, yaw: number, head: THREE.Vector3, night: number): void {
    const f = -Math.sin(yaw),
      g = -Math.cos(yaw);
    const lx = x + f * 4.2,
      lz = z + g * 4.2;
    fx.disc.visible = fx.dot.visible = true;
    fx.disc.position.set(lx, this.o.world.heightAt(lx, lz) + (this.o.world.snowBankAt?.(lx, lz) ?? 0) + 0.06, lz);
    fx.disc.scale.setScalar(3.4);
    (fx.disc.material as THREE.MeshBasicMaterial).opacity = 0.12 + 0.5 * night;
    fx.dot.position.set(head.x + f * 0.18, head.y, head.z + g * 0.18);
    fx.dot.material.opacity = 0.5 + 0.5 * night;
  }

  update(dt: number, paused: boolean): void {
    const s = this.o.getState();
    const step = paused ? 0 : dt;
    this.time += step;
    this.slingCd -= step;
    this.bangCd -= step;
    if (!this.ensureSpots()) return;
    this.restock(s);
    this.syncGround(s);
    this.relay.flush(this.day, this.room);
    if (this.drops.length && this.drops.some((d) => this.time - d.t > DROP_LIFE)) this.drops = this.drops.filter((d) => this.time - d.t <= DROP_LIFE);
    this.scanT -= dt;
    if (this.scanT <= 0) {
      this.scanT = 0.5;
      this.scan(s);
    }
    const p = s.player;
    // sparkles: a twinkle within a few metres
    const t = performance.now() / 1000;
    for (const sh of this.shown.values()) {
      const d = Math.hypot(sh.spark.position.x - p.x, sh.spark.position.z - p.z);
      const k = Math.max(0, Math.min(1, (SPARK_R - d) / 3));
      const tw = 0.5 + 0.5 * Math.sin(t * 3.1 + sh.phase * 6) * Math.sin(t * 1.7 + sh.phase);
      sh.spark.material.opacity = k * (0.35 + 0.55 * tw);
      sh.spark.scale.setScalar(0.25 + 0.2 * tw);
      sh.spark.visible = k > 0;
    }
    // firecrackers (ours burn their fuse; others' arrive at the bang)
    for (const b of this.bangs) {
      b.t += step;
      b.spark.material.opacity = b.done ? Math.max(0, 1 - (b.t - FUSE) * 3) : 0.6 + 0.4 * Math.random();
      b.spark.scale.setScalar(b.done ? 3.5 : 0.4);
      if (!b.done && b.t >= FUSE) {
        b.done = true;
        this.bang(b);
      }
    }
    for (let i = this.bangs.length - 1; i >= 0; i--) {
      const b = this.bangs[i];
      if (b.t > FUSE + 0.5) {
        this.group.remove(b.spark);
        b.spark.material.dispose();
        this.bangs.splice(i, 1);
      }
    }
    // the night factor (December: a short blue noon around 12:00)
    const h = hourOfDay(s);
    const night = Math.max(0, Math.min(1, (Math.abs(h - 12) - 1.5) / 1.5));
    // headlamps: ours, then the nearest few other players' (LAMP_BIT): a pool of light ahead + a dot on the forehead
    for (const l of this.lamps) l.disc.visible = l.dot.visible = false;
    if (this.lampOn(s) && this.o.avatar.root.visible) {
      const r = this.o.avatar.root.position;
      this.placeLamp(this.lamps[0], p.x, p.z, p.yaw, V.set(r.x, r.y + 1.72, r.z), night);
    }
    if (!s.interior) {
      const lit: { r: { cur: { x: number; z: number; yaw: number } | null; head: THREE.Vector3 }; d: number }[] = [];
      for (const r of this.o.net.remotes.map.values()) {
        const c = r.cur;
        if (!r.visible || !c || c.interior || !(c.flags & LAMP_BIT)) continue;
        lit.push({ r, d: Math.hypot(c.x - p.x, c.z - p.z) });
      }
      lit.sort((a, b) => a.d - b.d);
      for (let i = 0; i < Math.min(REMOTE_LAMPS, lit.length); i++) {
        const c = lit[i].r.cur!;
        this.placeLamp(this.lamps[1 + i], c.x, c.z, c.yaw, V.copy(lit[i].r.head).setY(lit[i].r.head.y + 0.1), night);
      }
    }
    // flares light the snow under them
    const fl = this.o.crime.guns.flarePoints();
    while (this.flareGlow.length < fl.length) {
      const g = glowDisc("#ff6a3a");
      this.group.add(g);
      this.flareGlow.push(g);
    }
    this.flareGlow.forEach((g, i) => {
      const q = fl[i];
      g.visible = !!q;
      if (!q) return;
      const gy = this.o.world.heightAt(q.x, q.z);
      const above = Math.max(0, q.y - gy);
      g.position.set(q.x, gy + 0.08, q.z);
      g.scale.setScalar(Math.min(30, 9 + above * 0.4));
      (g.material as THREE.MeshBasicMaterial).opacity = (0.25 + 0.55 * night) * (0.85 + Math.random() * 0.3) * Math.max(0.2, 1 - above / 120);
    });
    // binoculars: the rifle scope's zoom from the eye; walking off / a gun / a mode change puts them away
    const gun = !!this.o.crime.guns.drawn();
    const hasBinoc = !!s.loot?.pocket.some((q) => q.id === "binoculars");
    if (this.binoc && (!hasBinoc || gun || s.interior || p.mode !== "walk" || p.speed > 1.2 || (s.brawl?.downT ?? 0) > 0)) this.binoc = false;
    if (this.binoc) {
      const rig = this.o.rig;
      rig.aim = 1;
      rig.scope = 1;
      rig.scopeMag = 5;
      rig.aimFov = 1;
      if (!paused) p.yaw += Math.atan2(Math.sin(rig.yaw - p.yaw), Math.cos(rig.yaw - p.yaw)) * (1 - Math.exp(-dt / 0.15));
    }
  }
}

/** pick-up lines for weapons */
const FOUND: Partial<Record<WeaponId, string>> = {
  hockey: "A hockey stick, left by the boards. Finland's second language.",
  pan: "A cast-iron frying pan from the cabin porch. Heavy, honest, unbreakable.",
  pike: "A frozen pike from the fisherman's bucket. It is rigid. It is furious. It is yours.",
  log: "A birch log off the woodpile. Burns well, hits better.",
  cone: "A traffic cone. It was guarding nothing in particular.",
  auger: "An ice auger. Slow, heavy and absolutely not a weapon. (It is a weapon.)",
  mug: "A dented tin mug. Coffee-stained, aerodynamic.",
  ice: "A chunk of lake ice, sharp-edged and cold enough to hurt twice.",
  slingshot: "A slingshot and a pocketful of pebbles. Every kid's dream, every window's nightmare.",
  pole: "A lone ski pole stuck in the snow. Now it's your ski pole.",
  shovel: "A snow shovel left by the road. Driveways around the village pay for shovelling.",
};
