/**
 * Village NPCs shared between players. Every client runs its own crowd; the player an NPC is involved with owns it
 * and sends its pose a few times a second ("l"), and the other players draw a copy ("L"):
 *
 * - people in a fight within FIGHT_R of me (I hit them, they fight me, they flee from me, they are down), drawn on
 *   the other screens as remote players with no nameplate, so the fight moves and the fall play as a player's do;
 * - police officers on foot who are after me or holding me (my cuffed pose is already in my own state);
 * - moose within MOOSE_R. Animals have one keeper per area: the lowest player id among the sharers within CEDE_R.
 *   A player who cedes an area spawns no moose there and lets its idle ones go out of sight; a moose that is
 *   agitated, charging or kicking is always sent by the player it is busy with.
 *
 * The relay keeps no history, and a copy whose stream stops is kept until it is out of sight.
 */
import * as THREE from "three";
import type { Body } from "../npc/common";
import type { NpcSystem } from "../npc";
import { MOOSE_STATES, mooseEngaged, type Moose } from "../npc/moose";
import { CharacterBatch, type Look } from "../npc/rig";
import { unseen, type Sight } from "../npc/sight";
import type { Net } from "../net";
import { F, FX_NPCS, MODES, NPC_ENTRIES, NPC_HEAD_LEN, NPC_KIND, wireToYaw, yawToWire, type WireLook, type WireState } from "../net/protocol";
import { RemotePlayer, sampleFrom } from "../net/remotes";
import type { SimState } from "../sim";
import type { World } from "../types";
import { fightFlags, lookFromWire, lookToWire } from "./wire";

/** seconds between pose messages, and between "I share" heartbeats when there is nothing to send */
const SEND_S = 0.2;
const BEAT_S = 4;
/** a sharer not heard from for this long no longer keeps any area */
const HEARD_MS = 12_000;
/**
 * metres: fights I send, officers I send, moose I send, the area around a lower-id sharer that I cede to them.
 * CEDE_R is well inside MOOSE_R, so a moose another player gives up for me is one I send (MOOSE_R stays under the
 * room's NPC_RANGE_CM).
 */
const FIGHT_R = 30;
const POLICE_R = 60;
const MOOSE_R = 140;
const CEDE_R = 90;
/** seconds I keep sending an NPC after it stops qualifying, so the copies see it walk off instead of freezing */
const LINGER_S = 8;
/** seconds between resending a look; looks per message (an "l" must stay under MAX_MSG_BYTES) */
const LOOK_EVERY_S = 3;
const LOOKS_PER_MSG = 2;
/** seconds without a pose before an unseen copy goes, before a copy in view goes, and before an owned slot is forgotten */
const STALE_S = 1.5;
const VIEW_S = 5;
const GONE_S = 30;
/** copies of people drawn at once */
const MIRROR_CAP = 48;
/** remote-player ids of copies start here, far above any room's player ids */
const MIRROR_ID0 = 1_000_000;
const WALK = MODES.indexOf("walk");
const PLACEHOLDER: WireLook = [0x888888, 0x333333, 0x888888, 0x888888, 0x888888, 0, 0];

interface Owned {
  slot: number;
  /** seconds since the look was last sent (Infinity: never) */
  lookT: number;
  x: number;
  z: number;
  /** seconds since the last pose went out */
  t: number;
  seen: boolean;
  /** seconds since it last qualified on its own (fighting, chasing, near) */
  idle: number;
  kind: number;
  look: Look | null;
}

interface Pick {
  b: Body;
  look: Look | null;
  kind: number;
  d: number;
}

interface Copy {
  r: RemotePlayer;
  /** seconds since its last pose */
  age: number;
}

export interface ShareDeps {
  npcs: NpcSystem;
  net: Net;
  world: World;
  scene: THREE.Scene;
  camera: THREE.Camera;
  getState: () => SimState;
  send: (m: unknown[]) => boolean;
}

export class NpcShare {
  private owned = new Map<Body, Owned>();
  private nextSlot = 0;
  private sendT = 0;
  private beatT = 0;
  private picks: Pick[] = [];
  private heard = new Map<number, number>();
  /** x, z of each lower-id sharer heard lately and outdoors, refreshed every SEND_S (ceded() runs every frame) */
  private keepers: number[] = [];
  private keepT = 0;
  private self = 0;
  private wasOn = false;
  private mooseN = 0;
  private copies = new Map<number, Copy>();
  private batch = new CharacterBatch(MIRROR_CAP, "npc-copies");
  private root = new THREE.Group();
  private sight: Sight = { cam: new THREE.Vector3(), frustum: new THREE.Frustum() };
  private pm = new THREE.Matrix4();
  private time = 0;
  /** what was sent and drawn, for tests */
  readonly stats = { sent: 0, entries: 0, heard: 0, copies: 0, moose: 0 };

  constructor(private d: ShareDeps) {
    this.root.name = "npc-copies";
    this.root.add(this.batch.group);
    d.scene.add(this.root);
    d.npcs.moose.suppress = (x, z) => this.ceded(x, z);
  }

  /** the server and this client both relay NPC poses */
  get on(): boolean {
    const n = this.d.net;
    return n.client.isOnline && !n.client.watch && (n.serverFx & FX_NPCS) !== 0;
  }

  /** a lower-id sharer is within CEDE_R of (x, z), so it keeps the animals there */
  ceded(x: number, z: number): boolean {
    const k = this.keepers;
    for (let i = 0; i < k.length; i += 2) if (Math.hypot(k[i] - x, k[i + 1] - z) < CEDE_R) return true;
    return false;
  }

  private findKeepers(): void {
    this.keepers.length = 0;
    if (!this.on) return;
    const self = this.d.net.selfId;
    const now = performance.now();
    for (const [id, t] of this.heard) {
      if (id >= self || now - t > HEARD_MS) continue;
      const s = this.d.net.remotes.map.get(id)?.cur;
      // a keeper on a lift, in a car seat or inside spawns no moose, so it keeps no area then
      if (s && !s.interior && (s.mode === "walk" || s.mode === "ski" || s.mode === "drive" || s.mode === "crashed")) this.keepers.push(s.x, s.z);
    }
  }

  /** a new connection (another room, a reconnect): what this one heard and sent means nothing there */
  private reset(): void {
    this.heard.clear();
    this.owned.clear();
    this.keepers.length = 0;
    this.clear();
  }

  /** `hidden`: I am inside, so the outdoor copies are not drawn */
  frame(dt: number, playing: boolean, hidden: boolean): void {
    this.time += dt;
    const cam = this.d.camera;
    cam.getWorldPosition(this.sight.cam);
    this.pm.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    this.sight.frustum.setFromProjectionMatrix(this.pm);
    // a new connection (another room, a reconnect) usually gets the same low id back: reset on the way down too
    if (this.self !== this.d.net.selfId || this.wasOn !== this.on) {
      this.self = this.d.net.selfId;
      this.wasOn = this.on;
      this.reset();
    }
    if (!this.on) {
      if (this.copies.size || this.mooseN) this.clear();
      this.keepers.length = 0;
      return;
    }
    this.keepT += dt;
    if (this.keepT >= SEND_S) {
      this.keepT = 0;
      this.findKeepers();
    }
    this.sendT += dt;
    this.beatT += dt;
    for (const o of this.owned.values()) {
      o.t += dt;
      o.lookT += dt;
      o.idle += dt;
    }
    if (playing && this.sendT >= SEND_S) {
      this.sendT = 0;
      this.sendOwned();
    }
    this.drawCopies(dt, hidden);
  }

  private pick(b: Body, look: Look | null, kind: number, d: number, linger = false): void {
    for (const p of this.picks) if (p.b === b) return;
    this.picks.push({ b, look, kind, d });
    const o = this.owned.get(b);
    if (o && !linger) {
      o.idle = 0;
      o.look = look;
    }
  }

  private sendOwned(): void {
    const s = this.d.getState();
    const px = s.player.x,
      pz = s.player.z;
    this.picks.length = 0;
    if (!s.interior) {
      for (const b of this.d.npcs.collisionBodies) {
        if (!b.fight || b.react) continue;
        const look = (b as { look?: Look }).look;
        if (!look || (b.kind && b.kind !== "person" && b.kind !== "kid" && b.kind !== "bouncer" && b.kind !== "patrol")) continue;
        const d = Math.hypot(b.x - px, b.z - pz);
        if (d < FIGHT_R) this.pick(b, look, NPC_KIND.person, d);
      }
      this.d.npcs.police.pursuers((b, look) => {
        const d = Math.hypot(b.x - px, b.z - pz);
        if (d < POLICE_R) this.pick(b, look, NPC_KIND.officer, d);
      });
      for (const m of this.d.npcs.moose.list) {
        if (!m.active) continue;
        const d = Math.hypot(m.x - px, m.z - pz);
        // a moose busy with me jumps the queue; an idle one only when I keep its area
        if (d < MOOSE_R && (mooseEngaged(m) || !this.ceded(m.x, m.z))) this.pick(m, null, NPC_KIND.moose, mooseEngaged(m) ? d * 0.2 : d + 1000);
      }
      // ones that stopped qualifying a moment ago go on a while, after everything that qualifies now
      for (const [b, o] of this.owned) {
        // a pooled villager that left was handed to someone else: never send it under the old slot
        if (o.idle > LINGER_S || o.kind === NPC_KIND.moose || (b as { active?: boolean }).active === false) continue;
        // an officer back in the van rides along with it: not a walker to draw
        const mode = (b as { mode?: unknown }).mode;
        if (o.kind === NPC_KIND.officer && (mode === "ride" || mode === "board")) continue;
        const d = Math.hypot(b.x - px, b.z - pz);
        if (d < POLICE_R) this.pick(b, o.look, o.kind, d + 2000, true);
      }
      if (this.picks.length > NPC_ENTRIES) this.picks.sort((a, b) => a.d - b.d);
    }
    const n = Math.min(NPC_ENTRIES, this.picks.length);
    for (const [b, o] of this.owned) {
      o.seen = false;
      if (o.t > GONE_S) this.owned.delete(b);
    }
    const msg: unknown[] = ["l"];
    let looks = 0;
    for (let i = 0; i < n; i++) {
      const p = this.picks[i];
      let o = this.owned.get(p.b);
      if (!o) {
        o = { slot: this.freeSlot(), lookT: Infinity, x: p.b.x, z: p.b.z, t: 0, seen: false, idle: 0, kind: p.kind, look: p.look };
        this.owned.set(p.b, o);
      }
      const e = this.entry(p, o);
      if (p.look && o.lookT >= LOOK_EVERY_S && looks < LOOKS_PER_MSG) {
        lookToWire(p.look, e);
        o.lookT = 0;
        looks++;
      }
      o.x = p.b.x;
      o.z = p.b.z;
      o.t = 0;
      o.seen = true;
      msg.push(e);
    }
    // one that drops out of the message may be new to a receiver when it comes back: send its look again then
    for (const o of this.owned.values()) if (!o.seen) o.lookT = Infinity;
    if (n === 0 && this.beatT < BEAT_S) return;
    this.beatT = 0;
    if (this.d.send(msg)) {
      this.stats.sent++;
      this.stats.entries += n;
    }
  }

  private freeSlot(): number {
    for (let k = 0; k < 256; k++) {
      const s = (this.nextSlot + k) & 255;
      let used = false;
      for (const o of this.owned.values()) if (o.slot === s) used = true;
      if (!used) {
        this.nextSlot = (s + 1) & 255;
        return s;
      }
    }
    return this.nextSlot;
  }

  private entry(p: Pick, o: Owned): number[] {
    const b = p.b;
    const yaw = yawToWire(b.yaw);
    if (p.kind === NPC_KIND.moose) {
      const m = b as Moose;
      const code = Math.max(0, MOOSE_STATES.indexOf(m.state));
      const flags = code | (m.calf ? 16 : 0) | ((m.antlers & 3) << 5) | (Math.round(Math.max(0.5, Math.min(1.5, m.scale)) * 100) << 8);
      return [o.slot, p.kind, cm(b.x), cm(b.y), cm(b.z), yaw, cm(Math.max(0, m.v)), flags];
    }
    const sp = o.t > 0 && o.t < 1 ? Math.hypot(b.x - o.x, b.z - o.z) / o.t : 0;
    return [o.slot, p.kind, cm(b.x), cm(b.y), cm(b.z), yaw, Math.min(3000, cm(sp)), fightFlags(b.fight) | F.grounded];
  }

  /** an "L" message: ["L", ownerId, serverMs, entry, …] */
  onWire(m: unknown[]): void {
    if (!this.on) return;
    const id = m[1],
      ms = m[2];
    if (typeof id !== "number" || typeof ms !== "number" || id === this.d.net.selfId) return;
    this.heard.set(id, performance.now());
    this.stats.heard++;
    for (let i = 3; i < m.length; i++) {
      const e = m[i];
      if (!Array.isArray(e) || e.length < NPC_HEAD_LEN || !e.every((v) => typeof v === "number" && Number.isFinite(v))) continue;
      const key = id * 256 + (e[0] & 255);
      if (e[1] === NPC_KIND.moose) {
        const f = e[7];
        this.d.npcs.moose.mirror(
          key,
          e[2] / 100,
          e[3] / 100,
          e[4] / 100,
          wireToYaw(e[5]),
          e[6] / 100,
          f & 15,
          ((f >> 8) & 255) / 100,
          (f & 16) !== 0,
          (f >> 5) & 3,
        );
        continue;
      }
      let c = this.copies.get(key);
      const look = lookFromWire(e, NPC_HEAD_LEN);
      if (!c) {
        if (!look || this.copies.size >= MIRROR_CAP) continue;
        const r = new RemotePlayer(MIRROR_ID0 + key, "", PLACEHOLDER);
        r.noTag = true;
        this.root.add(r.group);
        c = { r, age: 0 };
        this.copies.set(key, c);
      }
      if (look) c.r.look = look;
      c.age = 0;
      const ws: WireState = [e[2], e[3], e[4], e[5], WALK, e[6], 0, e[7], 0, 0, 0, ""];
      c.r.push(sampleFrom(ms, ws), this.d.net.remotes.serverNow());
    }
  }

  private drawCopies(dt: number, hidden: boolean): void {
    const now = this.d.net.remotes.serverNow();
    this.batch.begin();
    for (const [key, c] of this.copies) {
      c.age += dt;
      const s = c.r.cur;
      if (c.age > VIEW_S || (c.age > STALE_S && (!s || unseen(this.sight, s.x, s.y, s.z)))) {
        c.r.dispose();
        this.copies.delete(key);
        continue;
      }
      c.r.update(c.r.renderTime(now, dt), dt, this.time, this.d.world, this.sight.cam, this.batch, hidden);
    }
    this.batch.end();
    this.mooseN = 0;
    this.d.npcs.moose.eachMirror(this.ageMoose);
    this.stats.copies = this.copies.size;
    this.stats.moose = this.mooseN;
  }

  private readonly ageMoose = (key: number, m: Moose, age: number): void => {
    if (age > VIEW_S || (age > STALE_S && unseen(this.sight, m.x, m.y, m.z))) this.d.npcs.moose.unmirror(key);
    else this.mooseN++;
  };

  private clear(): void {
    for (const c of this.copies.values()) c.r.dispose();
    this.copies.clear();
    const keys: number[] = [];
    this.d.npcs.moose.eachMirror((key) => keys.push(key));
    for (const k of keys) this.d.npcs.moose.unmirror(k);
    this.mooseN = this.stats.moose = this.stats.copies = 0;
  }
}

const cm = (m: number): number => Math.round(m * 100);
