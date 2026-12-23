import * as THREE from "three";
import type { SimState } from "../sim/types";
import { armBetsLeft } from "../sim/party";
import { audio } from "../audio";
import type { CameraRig } from "../player/cameraRig";
import type { Look, Pose } from "../npc/rig";
import { idlePose, stridePhase, walkPose } from "../npc/anim";
import { escapeHtml } from "../ui/hud";
import type { Prop } from "./layout";
import { h01 } from "./barmath";
import type { BarCtx, BarGame } from "./bargamesTypes";
import type { BarUi } from "./barGamesCore";
import { GAME_ARM } from "./barWire";
import type { DuelEnd } from "./armDuel";
import { ease } from "../comfort/timing";

const NAMES = ["Iso-Antti", "Raimo", "Teuvo", "Seppo", "Vesa", "Kalevi", "Jouko", "Arska"];
/** seconds between pulses */
const BEAT = 0.5;
const WIN = 0.1;
const EASY_WIN = 0.25;
/** max seconds a bout lasts (then whoever is ahead wins) */
const MAX_T = 45;

const CHALLENGE = -1;
const HONOUR = { label: "Just for honour", v: 0 };
const TABLE_REACH = 1.7;
const CAMERA = { x: 0.3, y: 1.6, z: 2.1 };
/** nobody is drawn from this far on the camera's side of the table to a body's width behind the camera */
const CLEAR = { from: 0.5, to: CAMERA.z + 0.5, half: 1.7 };
/** where the local stands as referee, from the table's middle, and how fast he gets there */
const REFEREE = { x: -0.3, z: -0.95 };
const REFEREE_V = 1.2;
const OFF_LINE = {
  nobody: "Nobody took the chair. They have seen your forearms.",
  taken: "Somebody else was at the table first.",
  gone: "The other chair is empty again. No result.",
};

type Phase = "off" | "wait" | "grip" | "pull" | "end";

export class ArmWrestle implements BarGame {
  private phase: Phase = "off";
  private table: Prop | null = null;
  private seatIdx = -1;
  private seat: { x: number; z: number; yaw: number; y: number } | null = null;
  private bet = 0;
  private npc = "";
  private size = 0.5;
  pos = 0;
  private maxPos = 0;
  private t = 0;
  private wait = 0;
  private beat0 = 0;
  private ease = 1;
  private lastPress = -9;
  private surgeT = 0;
  private surgeCd = 3;
  private flash = "";
  private flashT = 0;
  private flashGood = 0;
  private intox = 0;
  private energy = 100;
  private won = false;
  private friend = false;
  private localSeat = -1;
  private refereeAt = 0;
  private room = "";
  private tmp = new THREE.Vector3();
  private fov0 = 0;
  private restoreCam = false;
  debugPerfect = false;

  constructor(
    private ctx: BarCtx,
    private ui: BarUi,
  ) {
    ctx.life.pGame = (p, d) => this.playerPose(p, d);
    ctx.life.npcGame = (role, p, d) => {
      if (role === "arm wrestler") this.npcPose(p, d);
    };
    ctx.life.inTheWay = (x, z) => this.inTheWay(x, z);
    ctx.life.remoteGame = (id, p) => this.remotePose(id, p);
  }

  get running(): boolean {
    return this.phase !== "off";
  }

  private inTheWay(x: number, z: number): boolean {
    const t = this.table;
    if (!t || this.phase === "off" || this.phase === "wait") return false;
    return z - t.z > CLEAR.from && z - t.z < CLEAR.to && Math.abs(x - t.x) < CLEAR.half;
  }

  private find(s: SimState): boolean {
    const lay = this.ctx.layout(s);
    this.table = lay?.props.find((p) => p.t === "armTable") ?? null;
    if (!lay || !this.table) return false;
    const t = this.table;
    this.seatIdx = lay.seats.findIndex((q) => Math.abs(q.z - t.z) < 0.2 && q.x > t.x && q.x - t.x < 1.2);
    this.seat = this.seatIdx >= 0 ? lay.seats[this.seatIdx] : null;
    this.localSeat = lay.spots.find((q) => q.role === "arm wrestler")?.seat ?? -1;
    return !!this.seat && this.localSeat >= 0;
  }

  /** a player beside the table is being offered its free chair */
  invited(s: SimState): boolean {
    return !!this.ctx.duel.offer && this.available(s);
  }

  available(s: SimState): boolean {
    const it = s.interior;
    if (!it || it.seat >= 0 || !this.find(s)) return false;
    const duel = this.ctx.duel;
    if (duel.offer) return Math.hypot(it.x - this.table!.x, it.z - this.table!.z) < TABLE_REACH;
    if (!this.tableFree()) return false;
    return Math.hypot(it.x - this.seat!.x, it.z - this.seat!.z) < 1.4;
  }

  private tableFree(): boolean {
    const seats = this.ctx.life.playerSeats;
    return !this.ctx.duel.bout && this.refereeAt <= 0 && !seats.has(this.seatIdx) && !seats.has(this.localSeat);
  }

  private name(s: SimState): string {
    return NAMES[Math.floor(h01(s.interior?.id ?? "", 11) * NAMES.length)];
  }

  private look(): Look | null {
    return this.ctx.life.lookForRole("arm wrestler");
  }

  private sizeOf(): number {
    const l = this.look();
    if (!l) return 0.5;
    const v = ((l.scale - 0.88) / 0.22 + (l.bulk - 0.95) / 0.25 + ((l.limb ?? 1) - 0.85) / 0.3) / 3;
    return Math.max(0, Math.min(1, v));
  }

  offer(s: SimState): string {
    const b = this.ctx.duel.offer;
    if (b) {
      const nick = escapeHtml(this.ctx.duel.link?.nick(b.host) ?? "");
      if (s.stats.money < b.bet) return `You need €${b.bet} to arm wrestle ${nick}`;
      return `Arm wrestle ${nick}${b.bet ? ` · €${b.bet}` : ""}`;
    }
    const sz = this.sizeOf();
    return `Arm wrestle ${this.name(s)} (${sz > 0.66 ? "huge" : sz > 0.33 ? "big" : "wiry"})`;
  }

  open(s: SimState): void {
    if (!this.find(s)) return;
    if (this.ctx.duel.offer) return this.joinFriend(s);
    const nm = this.name(s);
    const sz = this.sizeOf();
    const desc = sz > 0.66 ? "a wardrobe with a moustache" : sz > 0.33 ? "big, bored and very sure of himself" : "wiry. The wiry ones are the worst";
    const intox = s.stats.intox;
    const you = intox > 60 ? " You are seeing two of him." : intox > 30 ? " You feel strong. That's the beer talking." : "";
    const bets = armBetsLeft(s) > 0;
    const opts = bets ? this.stakes(s) : [HONOUR];
    const spent = bets ? "" : " He has lost enough money to you for one day.";
    if (this.ctx.duel.link?.company()) opts.push({ label: "Challenge a player", v: CHALLENGE });
    this.ui.pick("💪 Arm wrestling", `${nm} is ${desc}.${you}${spent}<br>`, opts, (v) => {
      if (v === null || this.tableGone(s)) return;
      if (v === CHALLENGE)
        this.ui.pick("💪 Arm wrestling", `${nm} gives up his chair and will be the referee.<br>`, this.stakes(s), (bet) => {
          if (bet !== null && !this.tableGone(s)) this.challengeFriend(s, bet);
        });
      else this.start(s, v, nm, sz);
    });
  }

  /** another player's challenge can arrive, or a bout of others end, while the menu is open */
  private tableGone(s: SimState): boolean {
    if (this.find(s) && this.tableFree()) return false;
    this.ui.show("💪 Arm wrestling", OFF_LINE.taken);
    this.ui.linger(3);
    return true;
  }

  private stakes(s: SimState): { label: string; v: number }[] {
    const opts = [HONOUR];
    for (const b of [5, 10, 20]) if (s.stats.money >= b) opts.push({ label: `€${b} on the table`, v: b });
    return opts;
  }

  private challengeFriend(s: SimState, bet: number): void {
    if (!this.find(s) || !this.ctx.duel.challenge(bet, performance.now() / 1000)) return;
    this.sitWithFriend(this.seatIdx, bet, "");
  }

  private joinFriend(s: SimState): void {
    const duel = this.ctx.duel;
    const b = duel.offer;
    if (!b || s.stats.money < b.bet || !duel.join(performance.now() / 1000)) return;
    this.sitWithFriend(this.localSeat, b.bet, duel.link?.nick(b.host) ?? "");
  }

  private sitWithFriend(seat: number, bet: number, nick: string): void {
    this.ctx.push({ type: "sit", seat });
    this.friend = true;
    this.bet = bet;
    this.npc = nick;
    this.pos = this.maxPos = 0;
    this.flashT = 0;
    this.lastPress = -9;
    this.phase = "wait";
    this.waitHud();
    audio.play("click", null, { bus: "ui", gain: 0.4 });
  }

  private start(s: SimState, bet: number, nm: string, size: number): void {
    if (!this.find(s)) return;
    this.ctx.push({ type: "sit", seat: this.seatIdx });
    this.friend = false;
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

  key(code: string): void {
    if (code === "Escape") return this.quit(null);
    if (code === "Space" || code === "KeyF" || code === "Enter" || code === "KeyW") this.press();
  }
  click(): void {
    this.press();
  }
  mouse(): void {}

  private get beat(): number {
    return BEAT * this.ease;
  }

  /** seconds to the nearest beat */
  private beatErr(now: number): number {
    const ph = (((now - this.beat0) % this.beat) + this.beat) % this.beat;
    return Math.min(ph, this.beat - ph);
  }

  private press(): void {
    if (this.phase !== "pull") return;
    const now = performance.now() / 1000;
    const drunk = this.intox / 100;
    const win = (this.ease > 1 ? EASY_WIN : WIN) * (1 - drunk * 0.55);
    const err = this.debugPerfect ? 0 : this.beatErr(now);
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
    if (now - this.lastPress < this.beat * 0.45) push *= 0.1;
    push *= this.ease;
    this.lastPress = now;
    if (this.friend) this.ctx.duel.push(push * str, now);
    else {
      this.pos = Math.min(1, this.pos + push * str);
      this.maxPos = Math.max(this.maxPos, this.pos);
      if (this.pos >= 1) this.finish(true);
    }
    audio.play("knock", null, { bus: "ui", gain: 0.12, pitch: this.flashGood > 0 ? 0.8 : 1.4 } as never);
  }

  quit(s: SimState | null): void {
    if (this.phase === "off") return;
    if (this.friend) {
      const duel = this.ctx.duel;
      duel.giveUp(performance.now() / 1000);
      const end = duel.takeEnd();
      if (end) this.payFriend(end);
      // the challenger's game still has to say how a bout that was given up ended
      else if (!s && duel.playing && duel.yielded) return;
    } else if (this.phase === "pull") this.ctx.push({ type: "bargame", game: "arm", outcome: "quit", bet: this.bet, n: this.t, vs: this.npc });
    this.close();
    this.ui.hide();
  }

  private close(): void {
    this.phase = "off";
    this.ctx.push({ type: "sit", seat: -1 });
    this.restoreCam = true;
  }

  private payFriend(end: DuelEnd): void {
    if (end.kind === "off") return;
    const outcome = end.kind === "won" ? "win" : end.kind === "lost" ? "lose" : "quit";
    this.ctx.push({ type: "bargame", game: "arm", outcome, bet: this.bet, n: end.secs, vs: this.npc, friend: true });
  }

  private friendFrame(dt: number, now: number): void {
    const duel = this.ctx.duel;
    const end = duel.takeEnd();
    if (end) {
      this.payFriend(end);
      if (end.kind === "off" || end.kind === "gaveUp") {
        this.close();
        this.ui.hide();
        if (end.kind === "off") {
          this.ui.show("💪 Arm wrestling", OFF_LINE[end.why]);
          this.ui.linger(3);
        }
        return;
      }
      this.phase = "end";
      this.won = end.kind === "won";
      this.wait = 2.2;
      audio.play(this.won ? "cheer" : "thump", null, { bus: "ui", gain: 0.45 });
    }
    if (this.phase === "end") {
      this.pos += ((this.won ? 1 : -1) - this.pos) * (1 - Math.exp(-8 * dt));
      return;
    }
    const stage = duel.stage(now);
    this.pos = duel.myLead;
    if (this.phase === "wait" && duel.playing && stage === "grip") {
      const b = duel.bout!;
      this.npc = duel.link?.nick(b.self === b.host ? b.guest : b.host) ?? this.npc;
      this.phase = "grip";
      this.flash = 'The referee: "Elbows on the pads. Ready… VALMIIT… NYT!"';
      this.flashT = 2;
    } else if (this.phase === "grip" && stage === "pull") this.go(now);
  }

  private go(now: number): void {
    this.phase = "pull";
    this.beat0 = now;
    this.ease = ease();
    this.flash = "GO!";
    this.flashT = 0.8;
  }

  private finish(win: boolean): void {
    this.phase = "end";
    this.won = win;
    this.wait = 2.2;
    const badly = !win && this.maxPos < 0.15;
    this.ctx.push({ type: "bargame", game: "arm", outcome: win ? "win" : "lose", bet: this.bet, n: this.t, badly, vs: this.npc });
    this.ctx.share?.()?.result(GAME_ARM, win ? 1 : 0, Math.round(this.t));
    audio.play(win ? "cheer" : "thump", null, { bus: "ui", gain: 0.45 });
  }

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
    this.refereeFrame(dt, s);
    if (this.phase === "off") return;
    if (!s.interior || !this.table) return this.quit(s);
    this.intox = s.stats.intox;
    this.energy = s.stats.energy;
    this.flashT -= dt;
    if (this.friend) {
      this.friendFrame(dt, performance.now() / 1000);
      if (!this.running) return;
      if (this.phase === "wait") return;
    }
    if (this.phase === "grip" && !this.friend) {
      this.wait -= dt;
      if (this.wait <= 0) this.go(performance.now() / 1000);
    } else if (this.phase === "pull" && !this.friend) {
      this.t += dt;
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
    const tb = this.table;
    if (!this.fov0) this.fov0 = camera.fov;
    camera.fov = 50;
    camera.updateProjectionMatrix();
    camera.position.set(tb.x + CAMERA.x, CAMERA.y, tb.z + CAMERA.z);
    camera.lookAt(this.tmp.set(tb.x, 0.95, tb.z));
    this.hud();
  }

  private waitHud(): void {
    const stake = this.bet ? ` · €${this.bet}` : "";
    const joining = this.ctx.duel.joining;
    this.ui.show(`💪 Arm wrestling${stake}`, joining ? "Elbows on the pads…" : "The other chair is free. Waiting for someone brave.", "<b>Esc</b> get up");
  }

  private hud(): void {
    const ui = this.ui;
    ui.meter.classList.add("show");
    const k = (this.pos + 1) / 2;
    ui.knob.style.left = `${k * 100}%`;
    ui.labs.children[0].textContent = "your knuckles";
    ui.labs.children[1].textContent = this.friend ? "their knuckles" : "his knuckles";
    const now = performance.now() / 1000;
    const ph = ((((now - this.beat0) % this.beat) + this.beat) % this.beat) / this.beat;
    const live = this.phase === "pull";
    const sc = live ? 0.35 + 0.65 * (1 - ph) : 0.6;
    ui.pulse.style.transform = `scale(${sc.toFixed(3)})`;
    const recent = now - this.lastPress < 0.18;
    ui.pulse.style.background = recent ? (this.flashGood === 2 ? "var(--good)" : this.flashGood === 1 ? "var(--sign)" : "var(--bad)") : "transparent";
    const dr = this.intox / 100;
    ui.pulse.style.marginLeft = dr > 0.2 ? `calc(50% - 28px + ${(Math.sin(now * 3.1) * dr * 18).toFixed(1)}px)` : "";
    const who = this.friend ? escapeHtml(this.npc) : this.npc;
    const title = `💪 vs ${who}${this.bet ? ` · €${this.bet}` : ""}`;
    let msg: string;
    if (this.phase === "end") msg = this.won ? `${who}'s knuckles hit the wood. You win!` : `Your knuckles kiss the table. ${who} wins.`;
    else if (this.friend && this.ctx.duel.yielded) msg = "You let go.";
    else if (this.flashT > 0) msg = this.flash;
    else
      msg =
        this.pos > 0.5 ? `${this.friend ? "They're" : "He's"} going down… keep the rhythm!` : this.pos < -0.5 ? "Hold on! On the beat!" : "Push on the beat.";
    ui.show(title, msg, this.phase === "end" ? "" : "<b>Space</b> / <b>F</b> / <b>Click</b> on the pulse · mashing barely helps · <b>Esc</b> give up");
  }

  private playerPose(p: Pose, d: { x: number; y: number; z: number; yaw: number }): void {
    if (this.phase === "off" || !this.seat) return;
    if (this.friend) {
      if (this.phase !== "wait") armPose(p, this.pos, performance.now() / 1000);
      return;
    }
    d.yaw = this.seat.yaw;
    armPose(p, this.pos, performance.now() / 1000);
  }

  private remotePose(id: number, p: Pose): void {
    const b = this.ctx.duel.bout;
    if (b?.guest && (id === b.host || id === b.guest)) armPose(p, this.ctx.duel.leadOf(id), performance.now() / 1000 + id);
  }

  private refereeFrame(dt: number, s: SimState): void {
    const room = s.interior?.id ?? "";
    if (room !== this.room) {
      this.room = room;
      this.refereeAt = 0;
      if (!room || !this.find(s)) this.table = null;
    }
    if (!this.table) return;
    const up = this.ctx.duel.bout || this.ctx.life.playerSeats.has(this.localSeat);
    const len = Math.hypot(0.755 + REFEREE.x, REFEREE.z);
    this.refereeAt = Math.max(0, Math.min(1, this.refereeAt + ((up ? 1 : -1) * dt * REFEREE_V) / len));
  }

  private refereePose(p: Pose, d: { x: number; y: number; z: number; yaw: number }): void {
    const now = performance.now() / 1000;
    const tb = this.table!;
    const k = this.refereeAt;
    const x = tb.x + REFEREE.x,
      z = tb.z + REFEREE.z;
    const up = !!this.ctx.duel.bout;
    if (k < 1) {
      const dx = (x - d.x) * (up ? 1 : -1),
        dz = (z - d.z) * (up ? 1 : -1);
      walkPose(p, stridePhase(k * Math.hypot(dx, dz), REFEREE_V), REFEREE_V);
      d.yaw = Math.atan2(-dx, -dz);
    } else {
      idlePose(p, now, 2, 1.3);
      d.yaw = Math.PI;
      if (this.ctx.duel.stage(now) === "grip") {
        p.shR = 1.25;
        p.elbowR = 0.35;
        p.armOutR = 0;
        p.torsoPitch = 0.3;
      }
    }
    d.x += (x - d.x) * k;
    d.z += (z - d.z) * k;
  }

  private npcPose(p: Pose, d: { x: number; y: number; z: number; yaw: number }): void {
    if (this.table && this.refereeAt > 0 && (this.friend || this.phase === "off")) return this.refereePose(p, d);
    if (this.phase === "off" || this.friend) return;
    armPose(p, -this.pos, performance.now() / 1000 + 1.3);
  }

  debugPos(v: number): void {
    this.pos = v;
  }
}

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
