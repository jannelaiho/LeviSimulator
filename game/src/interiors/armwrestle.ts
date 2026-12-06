/**
 * (bargames) Arm wrestling at the games-room table (layout.ts gamesRoom: prop "armTable", NPC role "arm wrestler").
 *
 * Stand next to the free chair, E: pick a bet, you sit down, hands lock. A pulse ring beats; press
 * Space / F / click ON the beat for a strong push, mashing between beats only twitches. The local pushes back
 * all the time with a strength that comes from his size (look.scale / bulk / limb) and now and then he
 * surges ("leans in"); your pushes get weaker and the beat window narrower the drunker you are.
 * The knob reaches the right end = his knuckles touch the table (win), the left end = yours (lose).
 * The result goes to the sim as one { type: "bargame", game: "arm" } command (sim/bargames.ts).
 */
import * as THREE from "three";
import type { SimState } from "../sim/types";
import { audio } from "../audio";
import type { CameraRig } from "../player/cameraRig";
import type { Look, Pose } from "../npc/rig";
import type { Prop } from "./layout";
import { h01, type BarCtx, type BarGame, type BarUi } from "./bargames";

const NAMES = ["Iso-Antti", "Raimo", "Teuvo", "Seppo", "Vesa", "Kalevi", "Jouko", "Arska"];
/** seconds between pulses */
const BEAT = 0.5;
/** max seconds a bout lasts (then whoever is ahead wins) */
const MAX_T = 45;

type Phase = "off" | "grip" | "pull" | "end";

export class ArmWrestle implements BarGame {
  private phase: Phase = "off";
  private table: Prop | null = null;
  private seatIdx = -1;
  private seat: { x: number; z: number; yaw: number; y: number } | null = null;
  private bet = 0;
  private npc = "";
  private size = 0.5;
  /** -1 (your knuckles on the table) .. +1 (his) */
  pos = 0;
  private maxPos = 0;
  private t = 0;
  private wait = 0;
  private beat0 = 0;
  private lastPress = -9;
  private surgeT = 0;
  private surgeCd = 3;
  private flash = "";
  private flashT = 0;
  private flashGood = 0;
  private intox = 0;
  private energy = 100;
  private won = false;
  private tmp = new THREE.Vector3();
  private fov0 = 0;
  private restoreCam = false;
  /** debug (tests): every press counts as perfectly on the beat */
  debugPerfect = false;

  constructor(
    private ctx: BarCtx,
    private ui: BarUi,
  ) {
    ctx.life.pGame = (p, d) => this.playerPose(p, d);
    ctx.life.npcGame = (role, p, d) => {
      if (role === "arm wrestler") this.npcPose(p, d);
    };
  }

  get running(): boolean {
    return this.phase !== "off";
  }

  private find(s: SimState): boolean {
    const lay = this.ctx.layout(s);
    this.table = lay?.props.find((p) => p.t === "armTable") ?? null;
    if (!lay || !this.table) return false;
    // the free chair: the seat on the table's east side (the local sits west)
    const t = this.table;
    this.seatIdx = lay.seats.findIndex((q) => Math.abs(q.z - t.z) < 0.2 && q.x > t.x && q.x - t.x < 1.2);
    this.seat = this.seatIdx >= 0 ? lay.seats[this.seatIdx] : null;
    return !!this.seat && !!lay.spots.find((q) => q.role === "arm wrestler");
  }

  /** Standing next to the free chair at the arm-wrestling table. */
  available(s: SimState): boolean {
    const it = s.interior;
    if (!it || it.seat >= 0 || !this.find(s)) return false;
    return Math.hypot(it.x - this.seat!.x, it.z - this.seat!.z) < 1.4;
  }

  private name(s: SimState): string {
    return NAMES[Math.floor(h01(s.interior?.id ?? "", 11) * NAMES.length)];
  }

  /** The wrestler's look (InteriorLife keeps its NPCs private; read-only peek). */
  private look(): Look | null {
    const npcs = (this.ctx.life as unknown as { npcs?: { spot: { role: string }; look: Look }[] }).npcs;
    return npcs?.find((n) => n.spot.role === "arm wrestler")?.look ?? null;
  }

  /** 0 (wiry) .. 1 (a wardrobe in a flannel shirt), from the figure's proportions. */
  private sizeOf(): number {
    const l = this.look();
    if (!l) return 0.5;
    const v = ((l.scale - 0.88) / 0.22 + (l.bulk - 0.95) / 0.25 + ((l.limb ?? 1) - 0.85) / 0.3) / 3;
    return Math.max(0, Math.min(1, v));
  }

  offer(s: SimState): string {
    const sz = this.sizeOf();
    return `${this.name(s)} (${sz > 0.66 ? "huge" : sz > 0.33 ? "big" : "wiry"})`;
  }

  open(s: SimState): void {
    if (!this.find(s)) return;
    const nm = this.name(s);
    const sz = this.sizeOf();
    const desc = sz > 0.66 ? "a wardrobe with a moustache" : sz > 0.33 ? "big, bored and very sure of himself" : "wiry. The wiry ones are the worst";
    const intox = s.stats.intox;
    const you = intox > 60 ? " You are seeing two of him." : intox > 30 ? " You feel strong. That's the beer talking." : "";
    const money = Math.floor(s.stats.money);
    const opts = [{ label: "Just for honour", v: 0 }];
    for (const b of [5, 10, 20]) if (money >= b) opts.push({ label: `€${b} on the table`, v: b });
    this.ui.pick("💪 Arm wrestling", `${nm} is ${desc}.${you}<br>`, opts, (v) => {
      if (v === null) return;
      this.start(s, v, nm, sz);
    });
  }

  private start(s: SimState, bet: number, nm: string, size: number): void {
    if (!this.find(s)) return;
    this.ctx.push({ type: "sit", seat: this.seatIdx });
    this.bet = bet;
    this.npc = nm;
    this.size = size;
    this.pos = this.maxPos = 0;
    this.t = 0;
    this.wait = 1.6;
    this.surgeT = 0;
    this.surgeCd = 2 + Math.random() * 2;
    this.lastPress = -9;
    this.flash = `${nm}: "Elbows on the pads. Ready… VALMIIT… NYT!"`;
    this.flashT = 1.6;
    this.phase = "grip";
    audio.play("click", null, { bus: "ui", gain: 0.4 });
  }

  // ------------------------------------------------------------------ input
  key(code: string): void {
    if (code === "Escape") return this.quit(null);
    if (code === "Space" || code === "KeyF" || code === "Enter" || code === "KeyW") this.press();
  }
  click(): void {
    this.press();
  }
  mouse(): void {}

  /** seconds to the nearest beat */
  private beatErr(now: number): number {
    const ph = (((now - this.beat0) % BEAT) + BEAT) % BEAT;
    return Math.min(ph, BEAT - ph);
  }

  private press(): void {
    if (this.phase !== "pull") return;
    const now = performance.now() / 1000;
    const drunk = this.intox / 100;
    const win = 0.1 * (1 - drunk * 0.55);
    const err = this.debugPerfect ? 0 : this.beatErr(now);
    // drunk: stronger feeling, weaker arm. Tired: weaker still.
    const str = (1 - drunk * 0.45) * (this.energy < 20 ? 0.8 : 1);
    let push: number;
    if (err < win * 0.5) {
      push = 0.13;
      this.flashGood = 2;
    } else if (err < win) {
      push = 0.085;
      this.flashGood = 1;
    } else {
      push = 0.025;
      this.flashGood = -1;
    }
    if (now - this.lastPress < BEAT * 0.45) push *= 0.1; // mashing between beats barely counts
    this.lastPress = now;
    this.pos = Math.min(1, this.pos + push * str);
    this.maxPos = Math.max(this.maxPos, this.pos);
    if (this.pos >= 1) this.finish(true); // pinned him (checked here: his push would pull it back below 1 before the frame)
    audio.play("knock", null, { bus: "ui", gain: 0.12, pitch: this.flashGood > 0 ? 0.8 : 1.4 } as never);
  }

  quit(s: SimState | null): void {
    if (this.phase === "off") return;
    if (this.phase === "pull") this.ctx.push({ type: "bargame", game: "arm", outcome: "quit", bet: this.bet, n: this.t, vs: this.npc });
    void s;
    this.close();
    this.ui.hide();
  }

  private close(): void {
    this.phase = "off";
    this.ctx.push({ type: "sit", seat: -1 });
    this.restoreCam = true;
  }

  private finish(win: boolean): void {
    this.phase = "end";
    this.won = win;
    this.wait = 2.2;
    const badly = !win && this.maxPos < 0.15;
    this.ctx.push({ type: "bargame", game: "arm", outcome: win ? "win" : "lose", bet: this.bet, n: this.t, badly, vs: this.npc });
    audio.play(win ? "cheer" : "thump", null, { bus: "ui", gain: 0.45 });
  }

  // ------------------------------------------------------------------ per frame
  frame(dt: number, s: SimState, camera: THREE.PerspectiveCamera, rig: CameraRig): void {
    if (this.restoreCam) {
      this.restoreCam = false;
      if (this.fov0) {
        camera.fov = this.fov0;
        camera.updateProjectionMatrix();
        this.fov0 = 0;
      }
      rig.yaw = s.interior?.yaw ?? rig.yaw;
    }
    if (this.phase === "off") return;
    if (!s.interior || !this.table) return this.quit(s);
    this.intox = s.stats.intox;
    this.energy = s.stats.energy;
    this.flashT -= dt;
    if (this.phase === "grip") {
      this.wait -= dt;
      if (this.wait <= 0) {
        this.phase = "pull";
        this.beat0 = performance.now() / 1000;
        this.flash = "GO!";
        this.flashT = 0.8;
      }
    } else if (this.phase === "pull") {
      this.t += dt;
      // his push: size sets the base, he surges now and then, tires a little after 15 s
      this.surgeCd -= dt;
      if (this.surgeCd <= 0 && this.surgeT <= 0) {
        this.surgeT = 0.6 + Math.random() * 0.5;
        this.surgeCd = 2.2 + Math.random() * 2.5;
        this.flash = `${this.npc} leans in!`;
        this.flashT = 0.8;
      }
      const surge = this.surgeT > 0 ? 0.15 + this.size * 0.1 : 0;
      this.surgeT -= dt;
      const tire = this.t > 15 ? Math.max(0.6, 1 - (this.t - 15) * 0.015) : 1;
      this.pos -= ((0.05 + this.size * 0.08) * tire + surge) * dt;
      if (this.pos >= 1) this.finish(true);
      else if (this.pos <= -1) this.finish(false);
      else if (this.t >= MAX_T) this.finish(this.pos > 0);
    } else if (this.phase === "end") {
      this.wait -= dt;
      if (this.wait <= 0) {
        this.close();
        this.ui.linger(2.5);
        this.ui.meter.classList.remove("show");
        return;
      }
    }
    // camera: side-on at table height
    const tb = this.table;
    if (!this.fov0) this.fov0 = camera.fov;
    camera.fov = 50;
    camera.updateProjectionMatrix();
    camera.position.set(tb.x + 0.3, 1.6, tb.z + 2.1);
    camera.lookAt(this.tmp.set(tb.x, 0.95, tb.z));
    this.hud();
  }

  private hud(): void {
    const ui = this.ui;
    ui.meter.classList.add("show");
    const k = (this.pos + 1) / 2;
    ui.knob.style.left = `${k * 100}%`;
    ui.labs.children[0].textContent = "your knuckles";
    ui.labs.children[1].textContent = "his knuckles";
    // pulse ring: shrinks to a dot on each beat; flashes on a good press
    const now = performance.now() / 1000;
    const ph = ((((now - this.beat0) % BEAT) + BEAT) % BEAT) / BEAT;
    const live = this.phase === "pull";
    const sc = live ? 0.35 + 0.65 * (1 - ph) : 0.6;
    ui.pulse.style.transform = `scale(${sc.toFixed(3)})`;
    const recent = now - this.lastPress < 0.18;
    ui.pulse.style.background = recent ? (this.flashGood === 2 ? "var(--good)" : this.flashGood === 1 ? "var(--sign)" : "var(--bad)") : "transparent";
    // drunk: the ring wobbles
    const dr = this.intox / 100;
    ui.pulse.style.marginLeft = dr > 0.2 ? `calc(50% - 28px + ${(Math.sin(now * 3.1) * dr * 18).toFixed(1)}px)` : "";
    const title = `💪 vs ${this.npc}${this.bet ? ` · €${this.bet}` : ""}`;
    let msg: string;
    if (this.phase === "end") msg = this.won ? `${this.npc}'s knuckles hit the wood. You win!` : `Your knuckles kiss the table. ${this.npc} wins.`;
    else if (this.flashT > 0) msg = this.flash;
    else msg = this.pos > 0.5 ? "He's going down… keep the rhythm!" : this.pos < -0.5 ? "Hold on! On the beat!" : "Push on the beat.";
    ui.show(title, msg, "<b>Space</b> / <b>F</b> / <b>Click</b> on the pulse · mashing barely helps · <b>Esc</b> give up");
  }

  // ------------------------------------------------------------------ poses
  /** forearms up, hands locked over the table, tilted by the bout */
  private playerPose(p: Pose, d: { x: number; y: number; z: number; yaw: number }): void {
    if (this.phase === "off" || !this.seat) return;
    d.yaw = this.seat.yaw;
    armPose(p, this.pos, performance.now() / 1000);
  }

  private npcPose(p: Pose, _d: { x: number; y: number; z: number; yaw: number }): void {
    if (this.phase === "off") return;
    armPose(p, -this.pos, performance.now() / 1000 + 1.3);
  }

  // ------------------------------------------------------------------ debug (tests)
  debugPos(v: number): void {
    this.pos = v;
  }
}

/** Seated, right elbow on the pad, forearm up; `lead` +1 = winning (arm pushes over), -1 = being bent back. */
function armPose(p: Pose, lead: number, t: number): void {
  const strain = Math.sin(t * 23) * 0.02;
  p.torsoPitch = 0.55 + lead * 0.08;
  p.torsoRoll = -lead * 0.12;
  p.shR = 1.2 + lead * 0.2 + strain;
  p.elbowR = 0.95 - lead * 0.3;
  p.armOutR = 0.15 + lead * 0.15;
  p.shL = 0.5;
  p.elbowL = 1.2;
  p.armOutL = 0.35;
  p.headPitch = 0.15;
  p.headYaw = 0;
  p.cup = false;
  p.expr = 1;
}
