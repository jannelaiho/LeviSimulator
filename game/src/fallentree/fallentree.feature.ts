import { ease } from "../comfort/timing";
import { Claim, doneEncounters, noteOn, saveNote } from "../events/done";
import * as THREE from "three";
import { defineFeature } from "../features/context";
import { audio, type PlayOpts } from "../audio";
import { aimAt, PRIORITY, registerAction } from "../player/actions";
import type { SimState } from "../sim";
import { hash01 } from "../npc/rng";
import { deed } from "../sim/deeds";
import { seedDay, seedT, type Happening } from "../events/schedule";
import { Witness } from "../net/witness";
import { TreeJob } from "./job";
import { TREE_QID, validTree } from "./proto";
import { blockers, bonus, fee, REACH, trunkDistance, trunkEnds } from "./rules";
import { artMaterial } from "../art/hooks";
import { crownPieces, logGeometry, SAW_X, sawGeometry, trunkGeometry } from "./model";
import { cutAt, GRIP_UP, SAW_EMOTE, SAW_FAR_EMOTE, SAW_STAND, sawPose, sawSlide } from "./pose";
import type { Pose } from "../npc/rig";
import type { Avatar } from "../player/avatar";
import { emoteToBits, remoteEmoteFor } from "../player/emotes";
import { inFight, standFree } from "../player/workSpot";
import { worldShift } from "../net/worldClock";

declare module "../sim/deeds" {
  interface Deeds {
    tree: true;
  }
}

declare module "../features/context" {
  interface Handles {
    fallenTree: FallenTree;
  }
}

const CLAIMED_KEY = "levi.fallentree.claimed";
const MINE_KEY = "levi.fallentree.mine";
/** An online tree, and one in the offline day during a lost connection. */
const KEEP = 2;
const LEFT_M = 0.4;
const TAKEN_M = 0.9;
const SAWYER_M = 4;
const REST_S = 6;
const RETAKE_S = 2;
export const TREE_LINE = (eur: number) => `🌲 The road is open again. The drivers chip in €${eur}.`;
const THANKS = ['"Kiitos! Finally!"', '"Thank you, strong people!"', '"I almost drove around it. Through the forest."'];

interface Spot {
  id: string;
  start: number;
  x: number;
  z: number;
  tx: number;
  tz: number;
  ends: [number, number, number, number];
}

export class FallenTree {
  job: TreeJob | null = null;
  private spot: Spot | null = null;
  private readonly jobs = new Map<number, TreeJob>();
  private room = "";
  private readonly witness = new Witness();
  private readonly claimed = new Claim(CLAIMED_KEY);
  private readonly group = new THREE.Group();
  private readonly branches: THREE.Object3D[] = [];
  private readonly standing = new THREE.Group();
  private readonly logs = new THREE.Group();
  private readonly blade = new THREE.Group();
  private readonly stand = { x: 0, z: 0, far: 0, takenAt: -Infinity, pressedAt: -Infinity };
  private slide = 0;
  private shown = -1;
  private pressedAt = -1;
  private forced: Happening | null = null;
  private lastMinute = -1;
  private current: Happening | null = null;
  private readonly v = new THREE.Vector3();
  readonly dispose: () => void;

  constructor(
    private o: {
      scene: THREE.Object3D;
      height: (x: number, z: number) => number;
      tangent: (x: number, z: number) => [number, number];
      fixed: number[];
      players: ReadonlyMap<number, { cur: { x: number; z: number; mode?: string } | null }>;
      send: (op: "prog" | "done", data: number[]) => boolean;
      say: (text: string, at: THREE.Vector3) => void;
      pay: (eur: number, text: string) => void;
      move: (x: number, z: number, yaw: number) => void;
      free: (s: SimState, x: number, z: number) => boolean;
    },
  ) {
    this.group.visible = false;
    o.scene.add(this.group);
    this.build();
    const off = registerAction({
      id: "fallentree",
      priority: PRIORITY.event + 20,
      blocks: true,
      label: (s) => {
        const j = this.near(s);
        if (!j) return null;
        const pct = Math.round(j.progress * 100);
        return j.jamLeft(performance.now() / 1000) > 0 ? `The saw is stuck (${pct}%)` : `Saw the fallen tree (${pct}%): at the end of each stroke`;
      },
      pressed: () => (this.pressedAt = performance.now() / 1000),
      run: (s) => this.saw(s),
      aim: (s) => (this.spot && this.near(s) ? aimAt(s.player.x, s.player.z, s.player.yaw, this.spot.x, this.spot.z) : 0),
      at: () => (this.spot ? { x: this.spot.x, y: this.o.height(this.spot.x, this.spot.z) + 1.4, z: this.spot.z } : null),
    });
    this.dispose = () => {
      off();
      o.scene.remove(this.group);
      this.group.traverse((m) => {
        if (!(m instanceof THREE.Mesh)) return;
        m.geometry.dispose();
        (m.material as THREE.Material).dispose();
      });
    };
  }

  private build(): void {
    const wood = artMaterial("things", new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }));
    const mesh = (g: THREE.BufferGeometry) => {
      const m = new THREE.Mesh(g, wood);
      m.castShadow = true;
      return m;
    };
    this.standing.add(mesh(trunkGeometry()));
    for (const g of crownPieces()) {
      const b = mesh(g);
      this.branches.push(b);
      this.standing.add(b);
    }
    this.logs.add(mesh(logGeometry()));
    const blade = new THREE.Mesh(sawGeometry(), wood);
    blade.castShadow = true;
    this.blade.add(blade);
    this.blade.position.set(SAW_X, cutAt(0), 0);
    this.logs.visible = false;
    this.group.add(this.standing, this.logs, this.blade);
  }

  near(s: SimState): TreeJob | null {
    const j = this.job,
      sp = this.spot;
    if (!j || !sp || j.cleared || s.interior || s.player.mode !== "walk") return null;
    const [ax, az, bx, bz] = sp.ends;
    return trunkDistance(s.player.x, s.player.z, ax, az, bx, bz) <= REACH ? j : null;
  }

  private saw(s: SimState): boolean {
    const j = this.near(s);
    if (!j || !this.spot) return false;
    const now = performance.now() / 1000;
    this.stand.pressedAt = now;
    if (!this.sawing(s) && now - this.stand.takenAt > RETAKE_S && this.takeHold(s)) {
      this.stand.takenAt = now;
      this.pressedAt = -1;
      return true;
    }
    const r = j.press(this.pressedAt >= 0 ? this.pressedAt : now, ease());
    this.pressedAt = -1;
    if (r === "jam") this.sound("creak", { pitch: 1.8 });
    if (r === "hit") {
      this.sound("saw");
      saveNote(MINE_KEY, this.spot.id, `${this.spot.start}:${j.mine}`);
      this.refresh();
    }
    return true;
  }

  /** Steps the player to a free end of the saw, the nearer one first. False when neither is free. */
  private takeHold(s: SimState): boolean {
    const sp = this.spot!;
    const p = s.player;
    const near = (p.x - sp.x) * sp.tx + (p.z - sp.z) * sp.tz < 0 ? 1 : -1;
    for (const far of [near, -near]) {
      const x = sp.x - sp.tz * SAW_X - sp.tx * SAW_STAND * far;
      const z = sp.z + sp.tx * SAW_X - sp.tz * SAW_STAND * far;
      let taken = !this.o.free(s, x, z);
      for (const r of this.o.players.values()) taken ||= !!r.cur && Math.hypot(r.cur.x - x, r.cur.z - z) < TAKEN_M;
      if (taken) continue;
      this.stand.x = x;
      this.stand.z = z;
      this.stand.far = far;
      this.o.move(x, z, Math.atan2(-sp.tx * far, -sp.tz * far));
      return true;
    }
    return false;
  }

  sawing(s: SimState): boolean {
    const { stand } = this;
    if (performance.now() / 1000 - stand.pressedAt > REST_S * ease()) return false;
    return !!stand.far && !!this.near(s) && Math.hypot(s.player.x - stand.x, s.player.z - stand.z) < LEFT_M;
  }

  private othersSawing(): boolean {
    const sp = this.spot;
    if (!sp) return false;
    for (const [id, { cur }] of this.o.players) {
      if (cur?.mode !== "walk" || Math.hypot(cur.x - sp.x, cur.z - sp.z) > SAWYER_M) continue;
      if (remoteEmoteFor(id, SAW_EMOTE) >= 0 || remoteEmoteFor(id, SAW_FAR_EMOTE) >= 0) return true;
    }
    return false;
  }

  emote(s: SimState): number {
    return this.sawing(s) ? (this.stand.far > 0 ? SAW_EMOTE : SAW_FAR_EMOTE) : 0;
  }

  pose(t: Pose, s: SimState, time: number, look: Avatar["look"]): number | null {
    if (!this.sawing(s)) return null;
    const up = this.group.position.y + this.blade.position.y + GRIP_UP - s.player.y;
    return sawPose(t, time, this.slide, this.stand.far, up, look.scale, look.bulk);
  }

  private sound(name: string, opts?: PlayOpts): void {
    const sp = this.spot;
    if (sp) audio.playOutdoors(name, sp.x, this.o.height(sp.x, sp.z) + 1.2, sp.z, opts);
  }

  private recall(id: string, start: number): number {
    return Number(
      noteOn(MINE_KEY, id)
        .split(",")
        .find((e) => e.startsWith(`${start}:`))
        ?.split(":")[1] ?? 0,
    );
  }

  private jobFor(id: string, start: number, day: number): TreeJob {
    const known = this.jobs.get(start);
    if (known) return known;
    const job = new TreeJob(day);
    job.restore(this.recall(id, start));
    this.jobs.set(start, job);
    if (this.jobs.size > KEEP) this.jobs.delete(this.jobs.keys().next().value as number);
    return job;
  }

  welcome(room: string): void {
    this.witness.missedSome();
    for (const j of this.jobs.values()) j.reconnected(room === this.room);
    this.room = room;
    this.refresh();
  }

  renamed(from: string, to: string): void {
    for (const j of this.jobs.values()) j.renamed(from, to);
  }

  private animate(s: SimState): void {
    const j = this.job;
    const live = !!j && !j.cleared;
    this.blade.visible = live;
    if (!live) return;
    const t = performance.now() / 1000;
    const stuck = j.jamLeft(t) > 0;
    if (!stuck) this.slide = this.sawing(s) || this.othersSawing() ? sawSlide(t) : 0;
    this.blade.position.y = cutAt(j.progress);
    this.blade.position.z = this.slide + (stuck ? 0.012 * Math.sin(t * 40) : 0);
    this.blade.rotation.x = stuck ? 0.05 : 0;
  }

  receive(id: number, from: string, op: string, data: unknown[]): void {
    const j = this.job;
    if (!j || !validTree(op, data, Infinity) || this.witness.neverNear(id, performance.now() / 1000)) return;
    // a first word from somebody may be about sawing done long before this player joined
    const sawing = op === "prog" && j.heardFrom(from);
    if (!(op === "done" ? j.open(Number(data[0])) : j.receive(from, Number(data[0]), Number(data[1])))) return;
    if (sawing) this.sound("saw", { pitch: 0.92 });
    else this.shown = -1;
    this.refresh();
  }

  private place(h: Happening, now: number): void {
    this.witness.start(performance.now() / 1000, now - h.start < 1);
    const [tx, tz] = this.o.tangent(h.x, h.z);
    this.spot = { id: h.id, start: Math.round(seedT(h)), x: h.x, z: h.z, tx, tz, ends: trunkEnds(h.x, h.z, tx, tz) };
    this.job = this.jobFor(h.id, this.spot.start, seedDay(h));
    this.group.position.set(h.x, this.o.height(h.x, h.z), h.z);
    this.group.rotation.y = Math.atan2(-tx, -tz);
    this.shown = -1;
    this.refresh();
  }

  private drop(): void {
    this.job = null;
    this.spot = null;
    this.group.visible = false;
    this.o.fixed.length = 0;
  }

  private refresh(): void {
    const j = this.job,
      sp = this.spot;
    if (!j || !sp) return;
    const left = j.cleared ? 0 : Math.ceil((1 - j.progress) * this.branches.length);
    if (left === this.shown) return;
    if (this.shown > left) {
      this.sound("treeCrack", { gain: j.cleared ? 1 : 0.5, ref: j.cleared ? 10 : 5 });
      if (j.cleared) this.sound("crunch", { variant: 1, delay: 0.25, ref: 10 });
    }
    this.shown = left;
    this.group.visible = true;
    this.standing.visible = !j.cleared;
    this.logs.visible = j.cleared;
    this.blade.visible = !j.cleared;
    this.branches.forEach((b, i) => (b.visible = i < left));
    this.o.fixed.length = 0;
    if (!j.cleared) blockers(sp.x, sp.z, sp.tx, sp.tz, this.o.fixed);
  }

  force(x: number, z: number, now: number): Happening {
    this.forced = {
      id: `debug:tree:${Math.round(now + worldShift())}`,
      wofs: worldShift(),
      kind: "tree",
      icon: "🌲",
      title: "",
      place: "",
      blurb: "",
      x,
      z,
      start: now - 1,
      end: now + 600,
      announce: -1,
      surprise: true,
    };
    this.lastMinute = -1;
    return this.forced;
  }

  look(): void {
    if (this.spot) this.witness.watch(this.o.players, performance.now() / 1000, this.spot.x, this.spot.z);
  }

  update(dt: number, today: Happening | null, now: number, s: SimState): void {
    const h = this.forced && now < this.forced.end ? this.forced : today && now < today.end ? today : null;
    if (!h) {
      if (this.job) this.drop();
      return;
    }
    if (!this.spot || this.spot.start !== Math.round(seedT(h))) this.place(h, now);
    const j = this.job;
    if (!j) return;
    this.animate(s);
    if (j.cleared) doneEncounters.add(h.id);
    else doneEncounters.delete(h.id);
    const w = j.outgoing(dt);
    if (w >= 0 && !(this.o.send("prog", [j.day, w]) && (!j.cleared || this.o.send("done", [j.day])))) j.unsent();
    if (j.due() && !this.claimed.has(h.id)) {
      this.claimed.set(h.id);
      j.paid = true;
      const eur = fee(hash01(this.spot!.start, 41, 0x7472)) + bonus(j.mine);
      this.o.pay(eur, TREE_LINE(eur));
      const sp = this.spot!;
      this.sound("horn", { variant: 1, gain: 0.7, delay: 1.2, ref: 8 });
      this.o.say(
        THANKS[Math.floor(hash01(sp.start, 42, 0x7472) * THANKS.length)],
        this.v.set(sp.x + sp.tz * 3, this.o.height(sp.x, sp.z) + 2.2, sp.z - sp.tx * 3),
      );
    }
  }

  lookup(now: number, find: (now: number) => Happening | null): Happening | null {
    const minute = Math.floor(now);
    if (minute !== this.lastMinute) {
      this.lastMinute = minute;
      this.current = find(now);
    }
    return this.current;
  }
}

export default defineFeature("fallenTree", {
  after: ["events", "net", "quests", "wheels"],
  mount(ctx) {
    const events = ctx.get("events");
    const net = ctx.get("net");
    const path = events.places.bus.path;
    const out = [0, 0, 0, 0];
    const tree = new FallenTree({
      scene: ctx.scene,
      height: (x, z) => ctx.world.heightAt(x, z),
      tangent: (x, z) => {
        const stop = events.places.bus.stop;
        let bestS = stop,
          bestD = 1e9;
        for (let s = stop - 80; s <= stop + 80; s += 1) {
          path.at(s, out);
          const d = Math.hypot(out[0] - x, out[1] - z);
          if (d < bestD) {
            bestD = d;
            bestS = s;
          }
        }
        path.at(bestS, out);
        return [out[2], out[3]];
      },
      fixed: ctx.npcs.traffic.fixed,
      players: net.remotes.map,
      send: (op, data) => net.sendQuest(op, TREE_QID, data),
      say: (text, at) => ctx.npcs.bubbles.say(text, at, { who: "Driver" }),
      pay: (eur, text) => {
        deed(ctx.state(), "tree");
        ctx.push({ type: "crime", cmd: { a: "gain", amount: eur, text, kind: "good" } });
      },
      move: (x, z, yaw) => ctx.push({ type: "teleport", x, z, yaw }),
      free: (s, x, z) => standFree((at, r) => ctx.world.collide(at, r), s, x, ctx.world.heightAt(x, z), z),
    });
    const { avatar } = ctx;
    const prevEmote = avatar.emote;
    avatar.emote = (t, mode, time) => prevEmote?.(t, mode, time) ?? (inFight(avatar) ? null : tree.pose(t, ctx.state(), time, avatar.look));
    const prevBits = net.emoteBits;
    net.emoteBits = () => {
      const other = prevBits?.() ?? 0;
      const id = other || inFight(avatar) ? 0 : tree.emote(ctx.state());
      return id ? emoteToBits(id) : other;
    };
    const findTree = (now: number): Happening | null => events.rules.active(now, "tree");
    const stopListening = net.listenQuest(TREE_QID, (id, nick, op, data) => {
      if (id !== net.selfId) tree.receive(id, nick, op, data);
    });
    const prevW = net.onWelcome;
    net.onWelcome = (room, resumed) => {
      prevW?.(room, resumed);
      tree.welcome(room);
    };
    const prevR = net.onRename;
    net.onRename = (from, to) => {
      prevR?.(from, to);
      tree.renamed(from, to);
    };
    ctx.onFrame("afterNpcs", (f) => {
      tree.look();
      if (f.paused || !f.playing) return;
      const now = f.state.time;
      tree.update(f.dt, tree.lookup(now, findTree), now, f.state);
    });
    ctx.debug("fallentree", {
      get job() {
        return tree.job;
      },
      force: (x: number, z: number) => tree.force(x, z, ctx.state().time),
    });
    ctx.onDispose(() => {
      stopListening();
      net.onWelcome = prevW;
      net.onRename = prevR;
      tree.dispose();
      ctx.npcs.traffic.fixed.length = 0;
    });
    return tree;
  },
});
