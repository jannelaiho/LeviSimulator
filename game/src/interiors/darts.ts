/**
 * (bargames) Darts at the oche: aim view at the board, a reticle that sways with your breathing and
 * (a lot) with your intoxication, three darts per turn, real board scoring (dartboard.ts).
 * Modes: practice, or 301 (straight out: hit exactly 0, below 0 = bust) against the local regular,
 * whose aim depends on how late (= how drunk) it is. The bet and the outcome go to the sim at the end.
 */
import * as THREE from "three";
import type { SimState } from "../sim/types";
import { hourOfDay } from "../sim/state";
import { audio } from "../audio";
import type { CameraRig } from "../player/cameraRig";
import type { Prop } from "./layout";
import { aimPoint, scoreAt, type Hit } from "./dartboard";
import { gauss, h01, type BarCtx, type BarGame, type BarUi } from "./bargames";
import { aimMul } from "../sim/progress"; // (profiles) Darts skill

const NAMES = ["Pekka", "Esa", "Tarja", "Jari", "Hannu", "Sirpa", "Kari", "Raili"];
const START = 301;
const FLIGHT = 0.2;
const EYE = 1.62;

interface Dart {
  g: THREE.Group;
  from: THREE.Vector3;
  to: THREE.Vector3;
  t: number;
  hit: Hit;
}

let dartGeo: { barrel: THREE.BufferGeometry; tip: THREE.BufferGeometry; shaft: THREE.BufferGeometry; flight: THREE.BufferGeometry } | null = null;
const mats = new Map<string, THREE.Material>();
function mat(c: string): THREE.Material {
  let m = mats.get(c);
  if (!m) mats.set(c, (m = new THREE.MeshLambertMaterial({ color: c, side: THREE.DoubleSide })));
  return m;
}
/** A dart with its tip at the origin and the flights along +z. */
function makeDart(color: string): THREE.Group {
  if (!dartGeo) {
    const along = (g: THREE.BufferGeometry, z: number) => g.rotateX(Math.PI / 2).translate(0, 0, z);
    dartGeo = {
      tip: along(new THREE.CylinderGeometry(0.0016, 0.0004, 0.03, 5), 0.015),
      barrel: along(new THREE.CylinderGeometry(0.0038, 0.0034, 0.045, 7), 0.052),
      shaft: along(new THREE.CylinderGeometry(0.002, 0.002, 0.035, 5), 0.092),
      flight: new THREE.PlaneGeometry(0.034, 0.03).rotateY(Math.PI / 2).translate(0, 0, 0.11),
    };
  }
  const g = new THREE.Group();
  g.add(new THREE.Mesh(dartGeo.tip, mat("#d8d8d8")), new THREE.Mesh(dartGeo.barrel, mat("#9a9aa4")), new THREE.Mesh(dartGeo.shaft, mat("#222")));
  const f1 = new THREE.Mesh(dartGeo.flight, mat(color));
  const f2 = new THREE.Mesh(dartGeo.flight, mat(color));
  f2.rotation.z = Math.PI / 2;
  g.add(f1, f2);
  return g;
}

type Phase = "off" | "aim" | "pause" | "npc" | "end";

export class DartsGame implements BarGame {
  private phase: Phase = "off";
  private board: Prop | null = null;
  private oche: Prop | null = null;
  /** board face centre, viewer right / up / normal (towards the thrower) */
  private C = new THREE.Vector3();
  private right = new THREE.Vector3();
  private n = new THREE.Vector3();
  private vyaw = 0;
  private vs = false;
  private bet = 0;
  private npc = "";
  private npcSigma = 0.02;
  private score = [START, START];
  private turnStart = START;
  private thrown = 0;
  private turnPts: string[] = [];
  private total = 0;
  private turns = 0;
  private darts: Dart[] = [];
  private au = 0;
  private av = 0;
  private sway = { u: 0, v: 0 };
  private t = 0;
  private wait = 0;
  private npcLeft = 0;
  private npcRem = START;
  private keys = new Set<string>();
  private fov0 = 0;
  private msg = "";
  private rnd = Math.random;
  private tmp = new THREE.Vector3();

  constructor(
    private ctx: BarCtx,
    private ui: BarUi,
  ) {}

  get running(): boolean {
    return this.phase !== "off";
  }

  private find(s: SimState): boolean {
    const lay = this.ctx.layout(s);
    this.board = lay?.props.find((p) => p.t === "dartboard") ?? null;
    this.oche = lay?.props.find((p) => p.t === "oche") ?? null;
    return !!(this.board && this.oche);
  }

  /** At the oche, standing. */
  available(s: SimState): boolean {
    const it = s.interior;
    if (!it || it.seat >= 0 || !this.find(s)) return false;
    return Math.hypot(it.x - this.oche!.x, it.z - this.oche!.z) < 1.3;
  }

  private name(s: SimState): string {
    return NAMES[Math.floor(h01(s.interior?.id ?? "", 7) * NAMES.length)];
  }

  offer(s: SimState): string {
    return `301 vs ${this.name(s)} or practice`;
  }

  /** How shaky the local's hand is: later = drunker. */
  private npcDrunk(s: SimState): number {
    const h = hourOfDay(s);
    const base = h >= 22 || h < 4 ? 0.75 : h >= 19 ? 0.5 : h >= 15 ? 0.35 : h >= 11 ? 0.15 : 0.6;
    return Math.min(1, base + (h01(s.interior?.id ?? "", 3) - 0.5) * 0.3);
  }

  open(s: SimState): void {
    const nm = this.name(s);
    const d = this.npcDrunk(s);
    const state = d < 0.3 ? "sharp-eyed and sober" : d < 0.6 ? "a couple of beers in" : "squinting at two boards";
    const money = Math.floor(s.stats.money);
    const opts = [{ label: "Practice (free)", v: 0 }];
    for (const b of [5, 10, 20]) if (money >= b) opts.push({ label: `301 vs ${nm} for €${b}`, v: b });
    if (money < 5) opts.push({ label: `301 vs ${nm}, just for honour`, v: -1 });
    this.ui.pick("🎯 Darts", `${nm} is ${state}.<br>`, opts, (v) => {
      if (v === null) return;
      this.start(s, v !== 0, Math.max(0, v), nm, d);
    });
  }

  private start(s: SimState, vs: boolean, bet: number, nm: string, drunk: number): void {
    if (!this.find(s)) return;
    const b = this.board!,
      o = this.oche!;
    const yaw = b.yaw ?? Math.PI;
    this.vyaw = Math.atan2(Math.sin(yaw - Math.PI), Math.cos(yaw - Math.PI));
    this.right.set(Math.cos(this.vyaw), 0, -Math.sin(this.vyaw));
    this.n.set(Math.sin(this.vyaw), 0, Math.cos(this.vyaw));
    // board face (build.ts dartboard: plane 0.072 m off the wall)
    this.C.set(b.x, b.y ?? 1.73, b.z).addScaledVector(this.n, 0.072);
    this.ctx.push({ type: "interiorWarp", x: o.x + this.n.x * 0.12, z: o.z + this.n.z * 0.12, yaw: this.vyaw });
    this.vs = vs;
    this.bet = bet;
    this.npc = nm;
    this.npcSigma = 0.009 + 0.032 * drunk;
    this.score = [START, START];
    this.turnStart = START;
    this.thrown = this.total = this.turns = 0;
    this.turnPts = [];
    this.au = this.av = 0;
    this.t = 0;
    this.msg = vs ? `${nm}: "You throw first. Guests do."` : "Practice: three darts a turn, as long as you like.";
    this.phase = "aim";
    this.keys.clear();
    this.ctx.life.playerBatch.group.visible = false;
    audio.play("click", null, { bus: "ui", gain: 0.4 });
  }

  // ------------------------------------------------------------------ input
  key(code: string): void {
    if (code === "Escape") return this.quit(null);
    if (this.phase === "end") return;
    if (code === "Space" || code === "KeyF" || code === "Enter") return this.throwDart();
    this.keys.add(code);
    setTimeout(() => this.keys.delete(code), 120); // nudges: keyup is swallowed upstream anyway
  }
  click(): void {
    this.throwDart();
  }
  mouse(dx: number, dy: number): void {
    if (this.phase !== "aim") return;
    this.au = clampAim(this.au + dx * 0.00025);
    this.av = clampAim(this.av - dy * 0.00025);
  }

  quit(s: SimState | null): void {
    if (this.phase === "off") return;
    const played = this.vs ? this.turns > 0 || this.thrown > 0 : this.total > 0 || this.turns > 0;
    if (this.phase !== "end" && played) {
      if (this.vs) this.ctx.push({ type: "bargame", game: "darts", outcome: "quit", bet: this.bet, vs: this.npc });
      else this.ctx.push({ type: "bargame", game: "darts", outcome: "practice", bet: 0, n: this.total, vs: this.npc });
    }
    void s;
    this.close();
    this.ui.hide();
  }

  private close(): void {
    this.phase = "off";
    for (const d of this.darts) d.g.removeFromParent();
    this.darts = [];
    this.ctx.life.playerBatch.group.visible = true;
    this.restoreFov = true;
  }
  private restoreFov = false;

  // ------------------------------------------------------------------ throwing
  private boardPoint(u: number, v: number, out: THREE.Vector3): THREE.Vector3 {
    return out
      .copy(this.C)
      .addScaledVector(this.right, u)
      .add(this.tmp.set(0, v, 0));
  }

  private addDart(u: number, v: number, color: string, from: THREE.Vector3): Hit {
    const hit = scoreAt(u, v);
    const g = makeDart(color);
    const to = this.boardPoint(u, v, new THREE.Vector3());
    if (hit.mul === 0 && Math.hypot(u, v) > 0.225) to.addScaledVector(this.n, -0.02); // in the cabinet / wall
    g.rotation.set(0, 0, 0);
    g.rotation.order = "YXZ";
    g.rotation.y = this.vyaw;
    g.rotation.x = -0.18 - this.rnd() * 0.12;
    g.rotation.z = this.rnd() * 6.28;
    g.position.copy(from);
    this.ctx.scene.add(g);
    this.darts.push({ g, from: from.clone(), to, t: 0, hit });
    return hit;
  }

  private throwDart(): void {
    if (this.phase !== "aim" || this.thrown >= 3 || this.darts.some((d) => d.t < FLIGHT)) return;
    const s = this.lastS;
    const intox = s ? s.stats.intox : 0;
    const tired = s && s.stats.energy < 20 ? 0.004 : 0;
    const sig = (0.0045 + intox * 0.00014 + tired) * aimMul(s, "darts"); // (profiles) steadier with skill
    const u = this.au + this.sway.u + gauss(this.rnd) * sig;
    const v = this.av + this.sway.v + gauss(this.rnd) * sig - 0.002;
    const from = this.eye(new THREE.Vector3())
      .addScaledVector(this.right, 0.16)
      .add(this.tmp.set(0, -0.12, 0));
    const hit = this.addDart(u, v, "#e8412c", from);
    this.thrown++;
    audio.play("click", null, { bus: "ui", gain: 0.25, pitch: 0.7 });
    window.setTimeout(() => audio.play("knock", null, { bus: "ui", gain: 0.35, pitch: 1.8 }), FLIGHT * 1000);
    this.turnPts.push(hit.label === "miss" ? "miss" : hit.label);
    if (!this.vs) {
      this.total += hit.pts;
      if (this.thrown >= 3) this.endTurn();
      return;
    }
    const rem = this.score[0] - hit.pts;
    if (rem === 0) {
      this.score[0] = 0;
      this.finish(true);
      return;
    }
    if (rem < 0) {
      this.score[0] = this.turnStart;
      this.msg = `BUST! Back to ${this.turnStart}.`;
      this.thrown = 3;
      this.endTurn(true);
      return;
    }
    this.score[0] = rem;
    if (this.thrown >= 3) this.endTurn();
  }

  private endTurn(bust = false): void {
    this.turns++;
    const sum = this.turnPts.reduce((a, l) => a + (l === "miss" ? 0 : ptsOf(l)), 0);
    if (!bust) this.msg = `${this.turnPts.join(" · ")} = ${sum}`;
    this.phase = "pause";
    this.wait = 1.3;
  }

  private finish(win: boolean): void {
    this.phase = "end";
    this.wait = 2.2;
    this.msg = win ? `GAME SHOT! You check out ${this.turnPts.join(" · ")}.` : `${this.npc} checks out. Game ${this.npc}.`;
    this.ctx.push({ type: "bargame", game: "darts", outcome: win ? "win" : "lose", bet: this.bet, n: this.turns, vs: this.npc });
    audio.play(win ? "cheer" : "knock", null, { bus: "ui", gain: 0.4 });
  }

  /** The local's target for the remaining score (straight out). */
  private npcTarget(rem: number): { n: number; mul: number } {
    if (rem > 60) return { n: 20, mul: 3 };
    if (rem === 50) return { n: 0, mul: 2 };
    if (rem <= 20) return { n: rem, mul: 1 };
    if (rem <= 40 && rem % 2 === 0) return { n: rem / 2, mul: 2 };
    if (rem % 3 === 0 && rem / 3 <= 20) return { n: rem / 3, mul: 3 };
    return { n: Math.min(20, rem - 20), mul: 1 };
  }

  private npcThrow(): void {
    const tg = this.npcTarget(this.npcRem);
    const a = aimPoint(tg.n, tg.mul);
    const sig = this.npcSigma * (tg.mul === 1 ? 0.8 : 1);
    const from = this.eye(new THREE.Vector3())
      .addScaledVector(this.right, -0.5)
      .add(this.tmp.set(0, -0.6, 0));
    const hit = this.addDart(a.u + gauss(this.rnd) * sig, a.v + gauss(this.rnd) * sig, "#2a6fdb", from);
    window.setTimeout(() => audio.play("knock", null, { bus: "ui", gain: 0.3, pitch: 1.7 }), FLIGHT * 1000);
    this.turnPts.push(hit.label);
    const rem = this.npcRem - hit.pts;
    this.npcLeft--;
    if (rem === 0) {
      this.score[1] = 0;
      this.npcLeft = 0;
      this.wait = 0.9;
      this.phase = "npc";
      this.npcWon = true;
      return;
    }
    if (rem < 0) {
      this.npcRem = this.score[1];
      this.npcLeft = 0;
      this.msg = `${this.npc}: BUST. "The board moved."`;
      this.wait = 1.3;
      this.npcBust = true;
      return;
    }
    this.npcRem = rem;
    this.wait = this.npcLeft > 0 ? 0.75 : 1.4;
    if (this.npcLeft === 0) {
      this.score[1] = rem;
      const sum = this.turnPts.reduce((x, l) => x + ptsOf(l), 0);
      this.msg = `${this.npc}: ${this.turnPts.join(" · ")} = ${sum}`;
    }
  }
  private npcWon = false;
  private npcBust = false;

  private clearBoard(): void {
    for (const d of this.darts) d.g.removeFromParent();
    this.darts = [];
  }

  // ------------------------------------------------------------------ per frame
  private lastS: SimState | null = null;

  private eye(out: THREE.Vector3): THREE.Vector3 {
    const o = this.oche!;
    return out.set(o.x, EYE, o.z).addScaledVector(this.n, 0.12).addScaledVector(this.right, 0.05);
  }

  frame(dt: number, s: SimState, camera: THREE.PerspectiveCamera, rig: CameraRig): void {
    if (this.restoreFov) {
      this.restoreFov = false;
      if (this.fov0) {
        camera.fov = this.fov0;
        camera.updateProjectionMatrix();
        this.fov0 = 0;
      }
      rig.yaw = s.interior?.yaw ?? rig.yaw;
      rig.pitch = 0.22;
    }
    if (this.phase === "off") return;
    if (!s.interior || !this.board) return this.quit(s);
    this.lastS = s;
    this.t += dt;
    const t = this.t;
    // sway: breathing (slow, mostly vertical) + drunk wander + tired tremble
    const intox = s.stats.intox / 100;
    const br = 0.0045;
    const dr = 0.003 + intox * intox * 0.07 + intox * 0.012;
    const tr = s.stats.energy < 25 ? 0.002 : 0;
    this.sway.u = Math.sin(t * 0.9 + 1) * dr * 0.6 + Math.sin(t * 2.3) * dr * 0.4 + Math.sin(t * 17) * tr + Math.sin(t * 1.4) * br * 0.3;
    this.sway.v = Math.sin((t * Math.PI * 2) / 3.6) * br + Math.sin(t * 0.7 + 2) * dr * 0.5 + Math.cos(t * 1.9) * dr * 0.35 + Math.cos(t * 19) * tr;
    // keyboard nudges (WASD / arrows)
    const k = this.keys;
    const sp = 0.06 * dt * 8;
    if (k.has("KeyA") || k.has("ArrowLeft")) this.au = clampAim(this.au - sp);
    if (k.has("KeyD") || k.has("ArrowRight")) this.au = clampAim(this.au + sp);
    if (k.has("KeyW") || k.has("ArrowUp")) this.av = clampAim(this.av + sp);
    if (k.has("KeyS") || k.has("ArrowDown")) this.av = clampAim(this.av - sp);

    // darts in flight
    for (const d of this.darts) {
      if (d.t >= FLIGHT) continue;
      d.t = Math.min(FLIGHT, d.t + dt);
      const u = d.t / FLIGHT;
      d.g.position.lerpVectors(d.from, d.to, u);
      d.g.position.y += Math.sin(u * Math.PI) * 0.06;
    }

    // turn flow
    if (this.phase === "pause" || this.phase === "npc" || this.phase === "end") {
      this.wait -= dt;
      if (this.wait <= 0) {
        if (this.phase === "end") {
          this.close();
          this.ui.linger(2.5);
          this.ui.ret.style.display = "none";
          return;
        }
        if (this.phase === "pause") {
          this.clearBoard();
          this.turnPts = [];
          if (this.vs) {
            this.phase = "npc";
            this.npcLeft = 3;
            this.npcRem = this.score[1];
            this.npcWon = this.npcBust = false;
            this.wait = 0.6;
          } else {
            this.phase = "aim";
            this.thrown = 0;
          }
        } else if (this.npcWon) {
          this.finish(false);
        } else if (this.npcBust || this.npcLeft === 0) {
          if (!this.npcBust) this.score[1] = this.npcRem;
          this.clearBoard();
          this.turnPts = [];
          this.thrown = 0;
          this.turnStart = this.score[0];
          this.phase = "aim";
        } else this.npcThrow();
      }
    }

    // camera: at the oche, looking at the board
    if (!this.fov0) this.fov0 = camera.fov;
    camera.fov = 24;
    camera.updateProjectionMatrix();
    this.eye(camera.position);
    const look = this.boardPoint(0, -0.03, this.tmp2);
    camera.lookAt(look);
    camera.updateMatrixWorld(); // (dartsaim) project() below needs this frame's view matrix, not the last render's
    // reticle
    const ret = this.ui.ret;
    if (this.phase === "aim" && this.thrown < 3) {
      const p = this.boardPoint(this.au + this.sway.u, this.av + this.sway.v, this.tmp2).project(camera);
      ret.style.display = "block";
      ret.style.left = `${((p.x + 1) / 2) * innerWidth}px`;
      ret.style.top = `${((1 - p.y) / 2) * innerHeight}px`;
    } else ret.style.display = "none";
    this.hud();
  }
  private tmp2 = new THREE.Vector3();

  private hud(): void {
    const dots = "●".repeat(Math.max(0, 3 - this.thrown)) + "○".repeat(Math.min(3, this.thrown));
    const last = this.turnPts.length ? ` · ${this.turnPts.join(" · ")}` : "";
    let title: string, line: string;
    if (this.vs) {
      title = `🎯 301 vs ${this.npc}${this.bet ? ` · €${this.bet}` : ""}`;
      line = `You <b>${this.score[0]}</b> · ${this.npc} <b>${this.phase === "npc" ? this.npcRem : this.score[1]}</b>`;
      line += this.phase === "aim" ? ` · darts ${dots}${last}` : this.phase === "npc" ? ` · ${this.npc} throws${last}` : "";
    } else {
      title = "🎯 Darts practice";
      line = `Total <b>${this.total}</b> · turn ${this.turns + 1} · darts ${dots}${last}`;
    }
    this.ui.show(
      title,
      `${line}<br><span style="color:#ffe9a8">${this.msg}</span>`,
      "Mouse / WASD aim · <b>Click</b> / <b>F</b> / <b>Space</b> throw · <b>Esc</b> quit",
    );
  }

  // ------------------------------------------------------------------ debug (tests)
  /** Set the remaining scores (e.g. to finish a leg quickly in a test). */
  debugScores(me: number, them: number): void {
    this.score = [me, them];
    this.turnStart = me;
  }
  /** Aim at a bed exactly (no sway, for tests): n 0 = bull. */
  debugAim(n: number, mul: number): void {
    const a = aimPoint(n, mul);
    this.au = a.u - this.sway.u;
    this.av = a.v - this.sway.v;
  }
}

function clampAim(x: number): number {
  return Math.max(-0.32, Math.min(0.32, x));
}
function ptsOf(label: string): number {
  if (label === "BULL") return 50;
  if (label === "miss") return 0;
  const m = /^([TD]?)(\d+)$/.exec(label);
  if (!m) return 0;
  return +m[2] * (m[1] === "T" ? 3 : m[1] === "D" ? 2 : 1);
}
