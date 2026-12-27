import * as THREE from "three";
import { ease } from "../comfort/timing";
import type { Command, SimInput, SimState } from "../sim";
import type { World } from "../types";
import type { NpcSystem } from "../npc";
import type { Net } from "../net";
import type { Pose, Look } from "../npc/rig";
import { registerAction, PRIORITY } from "../player/actions";
import { reportScore } from "../scores/report";
import { nightNow, weather } from "../render/weather";
import { SPARKLER_BURN_S, type SparklerFrom, sparklerFrom, sparklerLabel, sparklerWheelSlots, takeSparkler } from "../season/sparklers";
import type { Wheels } from "../player/wheels";
import { bandNow, gigOn } from "../../../places/levi/content/interiors/band";
import { hourOfDay } from "../sim";
import { grazing, torchS, type HappState, type Rules } from "./rules";
import type { Happening } from "./schedule";
import { BusLine } from "../bus/line";
import { JK } from "../bus/wire";
import { JoinView, type JoinLocal, type JoinViewOpts } from "./joinView";
import { clamp, pick } from "../math.ts";
import { audio } from "../audio";

const o4 = [0, 0, 0, 0];
const FIZZ_GAIN = 1.4;
const OWN_FIZZ = { ref: 7, gain: FIZZ_GAIN };
const FRIEND_FIZZ = { ref: 5, gain: FIZZ_GAIN };

const SPARKLER_LINES = [
  "You write your name in the air. Badly.",
  "You are seven years old again, but with glögi.",
  "You draw a heart. It comes out as a potato.",
  "Sparks land on your mitten. The mitten has seen worse.",
];

interface TorchRun {
  id: string;
  lit: boolean;
  total: number;
  inLine: number;
  done: boolean;
}

/** share of a beat before and after it that a clap may miss */
const CLAP_WIN = 0.16;

export interface JoinOpts {
  scene: THREE.Scene;
  world: World;
  npcs: NpcSystem;
  net: Net | null;
  avatar: { emote: ((t: Pose, mode: string, time: number) => number | null) | null; root: THREE.Object3D };
  getState: () => SimState;
  toast: (text: string, kind?: "info" | "good" | "bad") => void;
  rules: Rules;
  tour: unknown;
  camera: THREE.Camera;
  lastShot: () => string | null;
  seasonStars: () => number;
  wheels: Pick<Wheels, "equipExtras">;
}

export class EventJoin {
  torch: TorchRun | null = null;
  sparkUntil = 0;
  lie: { t: number; x: number; z: number; yaw: number; fun: number; best: number; shot: string | null; said: boolean } | null = null;
  private clapPressedAt: number | null = null;
  private clap = { last: -1, streak: 0, best: 0 };
  private said = new Set<string>();
  private time = 0;
  readonly stats = { torches: 0, torchOut: 0, torchScore: -1, sparklers: 0, lies: 0, photos: 0, claps: 0, onBeat: 0 };

  constructor(
    private o: JoinOpts,
    private bus: BusLine,
  ) {
    this.actions();
    o.wheels.equipExtras.push((s) => sparklerWheelSlots(s, this.sparklerOffer(s), () => this.lightSparkler(s)));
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
        return Math.hypot(s.player.x - x, s.player.z - z) < 30 ? "Take a torch" : null;
      },
      run: (s) => {
        const h = this.torchH(s);
        if (!h) return false;
        this.torch = { id: h.id, lit: true, total: 0, inLine: 0, done: false };
        this.stats.torches++;
        this.o.toast(
          s.player.mode === "ski"
            ? 'An instructor lights your torch. "Don\'t set anyone on fire."'
            : 'An instructor lights your torch. "Skis on, and don\'t set anyone on fire."',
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
        const from = this.sparklerOffer(s);
        return from === "pack" && s.player.mode === "walk" && this.auroraOn(s) ? null : sparklerLabel(s, from);
      },
      run: (s) => this.lightSparkler(s),
    });
    registerAction({
      id: "join:aurora-lie",
      priority: PRIORITY.event - 30,
      minor: true,
      ambient: true,
      label: (s) => {
        if (this.lie || !this.outdoorsOnFoot(s, false) || !this.auroraOn(s)) return null;
        return "Lie in the snow";
      },
      run: (s) => {
        const p = s.player;
        this.lie = { t: 0, x: p.x, z: p.z, yaw: p.yaw, fun: 0, best: 0, shot: this.o.lastShot(), said: false };
        this.stats.lies++;
        this.o.toast("The sky is doing something nobody can describe. (Phone camera: take a photo.)", "good");
      },
    });
    registerAction({
      id: "join:aurora-up",
      standing: true,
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
      label: (s) => (this.atGig(s) ? (this.clap.streak >= 4 ? `Clap along (${this.clap.streak} on the beat)` : "Clap along") : null),
      pressed: () => {
        this.clapPressedAt = bandNow().t;
      },
      run: (s) => this.doClap(s),
    });
  }

  private sparklerOffer(s: SimState): SparklerFrom | null {
    if (this.time < this.sparkUntil || this.torch?.lit || this.lie || !this.outdoorsOnFoot(s)) return null;
    const sq = this.o.rules.P.square;
    const atShow = this.fireworksOn(s) && Math.hypot(s.player.x - sq[0], s.player.z - sq[1]) < 450;
    return sparklerFrom(s, atShow, nightNow(hourOfDay(s)));
  }

  private lightSparkler(s: SimState): void {
    const from = this.sparklerOffer(s);
    if (!from) return;
    takeSparkler(s, from);
    this.sparkUntil = this.time + SPARKLER_BURN_S;
    this.stats.sparklers++;
    s.stats.fun += 3;
    this.o.toast(pick(SPARKLER_LINES), "good");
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
    const t = this.clapPressedAt ?? b.t;
    this.clapPressedAt = null;
    if (!b.playing) return;
    this.stats.claps++;
    const ph = (t % 0.5) / 0.5;
    const on = ph < CLAP_WIN * ease() || ph > 1 - CLAP_WIN * ease();
    if (on) {
      this.stats.onBeat++;
      this.clap.streak++;
      if (this.clap.streak % 4 === 0) s.stats.fun += 1;
      if (this.clap.streak === 12) this.o.toast("You are the rhythm section now.", "good");
    } else {
      if (this.clap.streak >= 6) this.o.toast("Off the beat. A man nearby calls it jazz.", "info");
      this.clap.streak = 0;
    }
    this.clap.best = Math.max(this.clap.best, this.clap.streak);
  }

  private getUp(): void {
    if (!this.lie) return;
    if (this.lie.t > 30) this.o.toast("Your back is now as cold as the snow.", "info");
    this.lie = null;
  }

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

  tick(s: SimState, dt: number): void {
    this.time += dt;
    const p = s.player;
    const T = this.torch;
    if (T && T.lit) {
      const h = this.o.rules.around(s.time).find((q) => q.id === T.id) ?? null;
      if (!h || s.time >= h.end || s.interior || s.blackout || p.mode === "inside" || p.mode === "drive") {
        if (h && !T.done && T.total > 20) this.finishTorch(s, h);
        T.lit = false;
      } else if (p.mode === "crashed") {
        T.lit = false;
        this.stats.torchOut++;
        this.o.toast("Your torch goes out. The line skis on without you.", "bad");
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
    if (this.time < this.sparkUntil && (s.interior || p.mode === "crashed" || p.mode === "drive" || this.bus.ride)) this.sparkUntil = 0;
    const L = this.lie;
    if (L) {
      const moved = Math.hypot(p.x - L.x, p.z - L.z) > 1;
      if (moved || p.mode !== "walk" || s.interior || s.blackout || this.bus.ride || (!this.auroraOn(s) && L.t > 5)) {
        if (!this.auroraOn(s) && p.mode === "walk") this.o.toast("The sky goes back to plain dark.", "info");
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
          this.o.toast("Snow is getting into places snow should not be.", "info");
        }
        this.judgePhoto(s, L);
      }
    }
    const st = this.o.rules.active(s.time, "storm");
    if (st) {
      if (p.bench?.key.startsWith("bus:") && this.once(st.id + ":shelter")) this.o.toast("A timetable flaps past at head height.", "info");
      if (this.bus.ride && this.once(st.id + ":bus")) this.o.toast("The driver steers by memory and quiet swearing.", "info");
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
        ? `Aurora photo: ${score}/100. Unbeatable.`
        : score >= 30
          ? `Aurora photo: ${score}/100. Your mum will love it.`
          : `Aurora photo: ${score}/100. Mostly your own nose. Look north.`,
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
        ? `${pct}% in formation. The instructors adopt you.`
        : pct >= 40
          ? `${pct}% in formation. A wobbly ribbon of fire, but yours.`
          : `${pct}% in formation. Less "ribbon of light" and more "loose spark".`,
      "good",
    );
    void h;
  }

  private readonly derby: JoinLocal = { kind: JK.derby, lift: 0 };
  private readonly lying: JoinLocal = { kind: JK.lie, lift: 0 };
  private readonly torchUp: JoinLocal = { kind: JK.torch, lift: 0 };
  private readonly sparkling: JoinLocal = { kind: JK.sparkler, lift: 0, left: 1 };

  local(): JoinLocal | null {
    const sled = (this.o.getState() as SimState & { happenings?: HappState }).happenings?.sled;
    if (sled) {
      this.derby.lift = grazing(sled.stop);
      return this.derby;
    }
    if (this.lie) return this.lying;
    if (this.torch?.lit) return this.torchUp;
    if (this.time >= this.sparkUntil) return null;
    this.sparkling.left = (this.sparkUntil - this.time) / SPARKLER_BURN_S;
    return this.sparkling;
  }

  debug(): unknown {
    return { torch: this.torch, sparkUntil: this.sparkUntil - this.time, lie: this.lie, clap: this.clap, stats: this.stats };
  }
}

export function mountJoin(o: JoinOpts) {
  const bus = new BusLine({ world: o.world, npcs: o.npcs, net: o.net, getState: o.getState, toast: o.toast, tour: o.tour });
  const ev = new EventJoin(o, bus);
  const view = new JoinView({
    scene: o.scene,
    avatar: o.avatar,
    net: o.net as JoinViewOpts["net"],
    local: () => bus.riding ?? ev.local(),
    pinLight: (l) => o.world.pinLight?.(l),
    fizz: (x, y, z, own) => audio.playOutdoors("fizz", x, y, z, own ? OWN_FIZZ : FRIEND_FIZZ),
  });
  return {
    bus,
    ev,
    view,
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
}
export type JoinApi = ReturnType<typeof mountJoin>;
export type { Command };
