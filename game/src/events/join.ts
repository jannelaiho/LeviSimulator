/**
 * (join) Join the happenings instead of only watching them (small additions on top of src/events/rules.ts):
 *
 *   torch      at the top of the torchlight descent before it starts: E "Take a torch". Ski down with the line;
 *              time spent within 14 m of the line while it runs = formation score (board event.torch). A fall puts
 *              the torch out. At the bottom the existing free glögi, plus a line for torch bearers.
 *   sparkler   while fireworks are on (the evening happening or the New Year show, src/season): E "Light a
 *              sparkler" near the square / in the village; wave it about for a minute. (Rockets: src/season.)
 *   aurora     while the revontulet are out: E "Lie down in the snow and watch" anywhere outdoors on foot. Fun
 *              trickles in; a phone photo (Frostagram camera) taken while lying there is judged like the aurora
 *              tour's (src/tours/index.ts judgeShot). Any move key gets you up.
 *   storm      no joining; a line when you sit it out in a bus shelter or ride the bus through it.
 *   live       at the arena during the gig: E "Clap along": on the beat (120 bpm grid of the band's clock) builds a
 *              streak, a little fun.
 *
 * Other players see the torch / sparkler / lying pose through the (join) vcol code (src/bus/wire.ts, joinView.ts).
 * mountJoin() wires it all, plus the bus line (src/bus/line.ts), for main.ts.
 */
import * as THREE from "three";
import type { Command, SimInput, SimState } from "../sim";
import type { World } from "../types";
import type { NpcSystem } from "../npc";
import type { Net } from "../net";
import type { Pose, Look } from "../npc/rig";
import { registerAction, PRIORITY } from "../player/actions";
import { reportScore } from "../scores/report";
import { weather } from "../render/weather";
import { bandNow, gigOn } from "../interiors/band";
import { hourOfDay } from "../sim";
import { torchS, type Rules } from "./rules";
import type { Happening } from "./schedule";
import { BusLine } from "../bus/line";
import { JK } from "../bus/wire";
import { JoinView, type JoinLocal } from "./joinView";

const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const pick = <T>(a: readonly T[]): T => a[Math.floor(Math.random() * a.length)];
const o4 = [0, 0, 0, 0];

interface TorchRun {
  id: string;
  lit: boolean;
  /** seconds of the descent so far, and of those in formation */
  total: number;
  inLine: number;
  done: boolean;
}

export interface JoinOpts {
  scene: THREE.Scene;
  world: World;
  npcs: NpcSystem;
  net: Net | null;
  avatar: { emote: ((t: Pose, mode: string, time: number) => number | null) | null; root: THREE.Object3D };
  getState: () => SimState;
  toast: (text: string, kind?: "info" | "good" | "bad") => void;
  rules: Rules;
  /** the events tour bus (src/events/bus.ts) */
  tour: unknown;
  camera: THREE.Camera;
  /** the phone camera's last photo (changes when a new one is taken) */
  lastShot: () => string | null;
  /** New Year show / people's rockets in the air (src/season stats.stars) */
  seasonStars: () => number;
}

export class EventJoin {
  torch: TorchRun | null = null;
  sparkUntil = 0;
  lie: { t: number; x: number; z: number; yaw: number; fun: number; best: number; shot: string | null; said: boolean } | null = null;
  private clap = { last: -1, streak: 0, best: 0 };
  private said = new Set<string>();
  private time = 0;
  readonly stats = { torches: 0, torchOut: 0, torchScore: -1, sparklers: 0, lies: 0, photos: 0, claps: 0, onBeat: 0 };

  constructor(
    private o: JoinOpts,
    private bus: BusLine,
  ) {
    this.actions();
  }

  private torchH(s: SimState): Happening | null {
    const now = s.time;
    for (const h of this.o.rules.around(now)) if (h.kind === "torch" && now >= h.start - 40 && now < h.end) return h;
    return null;
  }

  private top(): [number, number] {
    const p = this.o.rules.P.torch.path.pts[0];
    return [p[0], p[1]];
  }

  private outdoorsOnFoot(s: SimState, ski = true): boolean {
    const p = s.player;
    return !s.interior && !s.blackout && !this.bus.ride && (p.mode === "walk" || (ski && p.mode === "ski")) && !p.bench && !(s.brawl?.downT ?? 0);
  }

  private fireworksOn(s: SimState): boolean {
    return !!this.o.rules.active(s.time, "fireworks") || this.o.seasonStars() > 0;
  }

  private actions(): void {
    registerAction({
      id: "join:torch",
      priority: PRIORITY.event + 5,
      focus: "static",
      label: (s) => {
        if (this.torch?.lit || !this.outdoorsOnFoot(s)) return null;
        const h = this.torchH(s);
        if (!h || torchS(this.o.rules.P, h, s.time) > 60) return null;
        const [x, z] = this.top();
        return Math.hypot(s.player.x - x, s.player.z - z) < 30 ? "Take a torch (join the descent)" : null;
      },
      run: (s) => {
        const h = this.torchH(s);
        if (!h) return false;
        this.torch = { id: h.id, lit: true, total: 0, inLine: 0, done: false };
        this.stats.torches++;
        this.o.toast(
          s.player.mode === "ski"
            ? 'An instructor lights your torch. "Stay in the line. Don\'t set anyone on fire."'
            : 'An instructor lights your torch. "Skis on, stay in the line, don\'t set anyone on fire."',
          "good",
        );
      },
      at: () => {
        const [x, z] = this.top();
        return { x, z };
      },
    });
    registerAction({
      id: "join:sparkler",
      priority: PRIORITY.event - 20,
      minor: true,
      ambient: true,
      label: (s) => {
        if (this.time < this.sparkUntil || this.torch?.lit || !this.outdoorsOnFoot(s) || !this.fireworksOn(s)) return null;
        const sq = this.o.rules.P.square;
        return Math.hypot(s.player.x - sq[0], s.player.z - sq[1]) < 450 ? "Light a sparkler" : null;
      },
      run: (s) => {
        this.sparkUntil = this.time + 60;
        this.stats.sparklers++;
        s.stats.fun += 3;
        this.o.toast(
          pick([
            "A kid hands you a sparkler from a box of fifty. You write your name in the air. Badly.",
            "Sparkler lit. You are seven years old again, but with glögi.",
          ]),
          "good",
        );
      },
    });
    registerAction({
      id: "join:aurora-lie",
      priority: PRIORITY.event - 30,
      minor: true,
      ambient: true,
      label: (s) => {
        if (this.lie || !this.outdoorsOnFoot(s, false) || !this.auroraOn(s)) return null;
        return "Lie down in the snow and watch the sky";
      },
      run: (s) => {
        const p = s.player;
        this.lie = { t: 0, x: p.x, z: p.z, yaw: p.yaw, fun: 0, best: 0, shot: this.o.lastShot(), said: false };
        this.stats.lies++;
        this.o.toast("You lie down in the snow, arms out. The sky is doing something nobody can describe. (Phone camera: take a photo. Move: get up.)", "good");
      },
    });
    registerAction({
      id: "join:aurora-up",
      priority: PRIORITY.seat,
      focus: "static",
      label: () => (this.lie ? "Get up" : null),
      run: () => {
        this.getUp();
      },
    });
    registerAction({
      id: "join:clap",
      priority: 110,
      where: "indoors",
      minor: true,
      label: (s) => (this.atGig(s) ? (this.clap.streak >= 4 ? `Clap along (${this.clap.streak} on the beat)` : "Clap along") : null),
      run: (s) => this.doClap(s),
    });
  }

  private auroraOn(s: SimState): boolean {
    return !!this.o.rules.active(s.time, "aurora") || weather.aurora > 0.3;
  }

  private atGig(s: SimState): boolean {
    const a = this.o.rules.P.arena;
    if (!a || !s.interior || s.interior.id.split(":")[0] !== a.id || !gigOn(hourOfDay(s))) return false;
    return bandNow().playing;
  }

  private doClap(s: SimState): void {
    const b = bandNow();
    if (!b.playing) return;
    this.stats.claps++;
    const ph = (b.t % 0.5) / 0.5; // 120 bpm
    const on = ph < 0.16 || ph > 0.84;
    if (on) {
      this.stats.onBeat++;
      this.clap.streak++;
      if (this.clap.streak % 4 === 0) s.stats.fun += 1;
      if (this.clap.streak === 12) this.o.toast("The drummer points his stick at you. You are the rhythm section now.", "good");
    } else {
      if (this.clap.streak >= 6) this.o.toast("You clap on the off-beat. A Finnish man nearby nods: that is jazz.", "info");
      this.clap.streak = 0;
    }
    this.clap.best = Math.max(this.clap.best, this.clap.streak);
  }

  private getUp(): void {
    if (!this.lie) return;
    if (this.lie.t > 30) this.o.toast("You get up. Your back is now exactly the temperature of Lapland.", "info");
    this.lie = null;
  }

  /** Before step(): lying in the snow, any move gets you up; otherwise no walking off. */
  steer(input: SimInput): void {
    if (!this.lie) return;
    if (Math.abs(input.forward) > 0.3 || Math.abs(input.right) > 0.3 || input.jump) {
      this.getUp();
      input.jump = false;
      return;
    }
    input.forward = input.right = 0;
    input.run = false;
  }

  /** After step(), once per sim tick. */
  tick(s: SimState, dt: number): void {
    this.time += dt;
    const p = s.player;
    // ---- torch
    const T = this.torch;
    if (T && T.lit) {
      const h = this.o.rules.around(s.time).find((q) => q.id === T.id) ?? null;
      if (!h || s.time >= h.end || s.interior || s.blackout || p.mode === "inside" || p.mode === "drive") {
        if (h && !T.done && T.total > 20) this.finishTorch(s, h);
        T.lit = false;
      } else if (p.mode === "crashed") {
        T.lit = false;
        this.stats.torchOut++;
        this.o.toast("Your torch hits the snow with a hiss and goes out. The line skis on without you.", "bad");
      } else if (s.time >= h.start) {
        const P = this.o.rules.P.torch;
        const lead = torchS(this.o.rules.P, h, s.time);
        if (lead > 0 && lead < P.path.total - 1) {
          T.total += dt;
          let bd = Infinity;
          for (let q = Math.max(0, lead - 130); q <= Math.min(P.path.total, lead + 15); q += 3) {
            P.path.at(q, o4);
            bd = Math.min(bd, Math.hypot(p.x - o4[0], p.z - o4[1]));
          }
          if (bd < 14) T.inLine += dt;
        }
        if (!T.done && lead >= P.path.total - 1 && Math.hypot(p.x - P.base[0], p.z - P.base[1]) < 60) this.finishTorch(s, h);
      }
    }
    // ---- sparkler
    if (this.time < this.sparkUntil && (s.interior || p.mode === "crashed" || p.mode === "drive" || this.bus.ride)) this.sparkUntil = 0;
    // ---- lying in the snow
    const L = this.lie;
    if (L) {
      if (p.mode !== "walk" || s.interior || s.blackout || this.bus.ride || (!this.auroraOn(s) && L.t > 5)) {
        if (!this.auroraOn(s) && p.mode === "walk") this.o.toast("The sky goes back to plain dark. You get up, slowly, like a pensioner.", "info");
        this.lie = null;
      } else {
        L.t += dt;
        p.x = L.x;
        p.z = L.z;
        p.yaw = L.yaw;
        p.vx = p.vz = 0;
        p.speed = 0;
        if (L.fun < 12 && Math.floor(L.t / 8) > Math.floor((L.t - dt) / 8)) {
          s.stats.fun += 1;
          L.fun++;
        }
        if (L.t > 40 && !L.said) {
          L.said = true;
          this.o.toast("Snow is getting into places snow should not be. Worth it.", "info");
        }
        this.judgePhoto(s, L);
      }
    }
    // ---- storm: sitting it out at the bus stop / on the bus
    const st = this.o.rules.active(s.time, "storm");
    if (st) {
      if (p.bench?.key.startsWith("bus:") && this.once(st.id + ":shelter"))
        this.o.toast("You sit out the whiteout in the bus shelter. The glass hums. A timetable flaps past at head height.", "info");
      if (this.bus.ride && this.once(st.id + ":bus"))
        this.o.toast("The ski bus crawls through the whiteout. The driver steers by memory and quiet swearing. It's warm in here, at least.", "info");
    }
  }

  private once(k: string): boolean {
    if (this.said.has(k)) return false;
    this.said.add(k);
    if (this.said.size > 40) this.said.delete(this.said.values().next().value as string);
    return true;
  }

  private judgePhoto(s: SimState, L: NonNullable<EventJoin["lie"]>): void {
    const shot = this.o.lastShot();
    if (shot === L.shot) return;
    L.shot = shot;
    if (!shot) return;
    this.stats.photos++;
    const V = new THREE.Vector3();
    this.o.camera.getWorldDirection(V);
    const north = clamp(-V.z / Math.max(0.2, Math.hypot(V.x, V.z)), 0, 1);
    const up = clamp((V.y + 0.1) / 0.45, 0, 1);
    const score = Math.round(100 * Math.pow(clamp(weather.aurora * 1.25, 0, 1), 0.7) * (0.3 + 0.7 * north * (0.45 + 0.55 * up)));
    if (score > L.best) {
      if (L.best === 0) s.stats.fun += 6;
      L.best = score;
    }
    this.o.toast(
      score >= 70
        ? `Aurora photo: ${score}/100. Lying-down angle. Unbeatable.`
        : score >= 30
          ? `Aurora photo: ${score}/100. Green-ish. Your mum will love it.`
          : `Aurora photo: ${score}/100. Mostly your own nose. North is that way.`,
      score >= 30 ? "good" : "info",
    );
  }

  private finishTorch(s: SimState, h: Happening): void {
    const T = this.torch!;
    T.done = true;
    const pct = T.total > 0 ? Math.round((100 * T.inLine) / T.total) : 0;
    this.stats.torchScore = pct;
    if (T.total > 20 && pct >= 1) reportScore("event.torch", pct, `${Math.round(T.total)} s on the slope`);
    s.stats.fun += Math.round(pct / 10);
    this.o.toast(
      pct >= 80
        ? `Torch in hand, ${pct} % in formation. The instructors adopt you. A hot glögi warms your mittens.`
        : pct >= 40
          ? `${pct} % in formation. A wobbly ribbon of fire, but yours. Hot glögi at the bottom.`
          : `${pct} % in formation. You were less "ribbon of light" and more "loose spark". Have a glögi anyway.`,
      "good",
    );
    void h;
  }

  /** the wire / pose kind right now */
  local(): JoinLocal | null {
    if (this.lie) return { kind: JK.lie, lift: 0 };
    if (this.torch?.lit) return { kind: JK.torch, lift: 0 };
    if (this.time < this.sparkUntil) return { kind: JK.sparkler, lift: 0 };
    return null;
  }

  debug(): unknown {
    return { torch: this.torch, sparkUntil: this.sparkUntil - this.time, lie: this.lie, clap: this.clap, stats: this.stats };
  }
}

/** Everything (join) for main.ts. */
export function mountJoin(o: JoinOpts) {
  const bus = new BusLine({ world: o.world, npcs: o.npcs, net: o.net, getState: o.getState, toast: o.toast, tour: o.tour });
  const ev = new EventJoin(o, bus);
  const view = new JoinView({
    scene: o.scene,
    avatar: o.avatar,
    net: o.net as unknown as { joinBits?: () => number } | null,
    local: () => bus.riding ?? ev.local(),
  });
  const api = {
    bus,
    ev,
    view,
    /** true while the player is pinned (bus seat, lying in the snow): no NPC push-out, no walking */
    get busy(): boolean {
      return !!bus.ride || !!ev.lie;
    },
    steer(input: SimInput): void {
      bus.steer(input);
      ev.steer(input);
    },
    tick(s: SimState, dt: number): void {
      bus.tick(s);
      ev.tick(s, dt);
    },
    /** camera target lift (m): above the coach roof while riding */
    camLift(): number {
      return bus.ride ? 2.2 : 0;
    },
    update(dt: number, s: SimState): void {
      bus.update(dt, s);
    },
    frame(dt: number, pos: THREE.Vector3, yaw: number, avatar: unknown): void {
      const a = avatar as { pose?: Pose; look?: Look };
      view.frame(dt, { x: pos.x, y: pos.y, z: pos.z, yaw, pose: a.pose ?? null, look: a.look ?? null });
    },
  };
  (globalThis as { __join?: unknown }).__join = api;
  return api;
}
export type JoinApi = ReturnType<typeof mountJoin>;
export type { Command };
