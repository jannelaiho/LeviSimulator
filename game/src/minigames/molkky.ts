/**
 * Mölkky on a snowy pitch near the village square, against two locals who are always there.
 *
 * Real rules (simplified to one game): 12 numbered birch pins in the standard formation 3.5 m from the
 * throwing line (molkkaari). Throw the mölkky underarm: one pin down = its number, several = how many fell.
 * Fallen pins are stood up again where they lie, so the pins spread out over the game. First to EXACTLY 50
 * wins; going over drops you back to 25; three misses in a row and you're out.
 *
 * Controls while playing: mouse / A D aim, W S throw power (the dotted arc + ring show where the mölkky
 * lands, same look as the snowball arc in player/throwArc.ts), Space / click throws, Esc quits.
 * Drunk: the arc wobbles and the release gets sloppy. Stakes go through sim/minigames.ts (molkkyStake /
 * molkkyEnd); everything else (physics, turns, scores) is render-side.
 */
import * as THREE from "three";
import { audio } from "../audio";
import type { SimState } from "../sim";
import { PRIORITY, registerAction } from "../player/actions";
import { newPose, type CharacterBatch, type Look, type Pose } from "../npc/rig";
import { idlePose } from "../npc/anim";
import { makeLook } from "../npc/look";
import { Rng } from "../npc/rng";
import { clamp, gauss, mgPanel, pickR, TAU, type MgCtx, type Minigame } from "./common";
import { aimMul } from "../sim/progress";
import { addThinPole } from "../world/thinSolids";
import { pitchGround } from "./molkkyGround";
import {
  clearOfPins,
  findPitch,
  inField,
  LINE_DIST,
  type PitchGround,
  restSpot,
  settleSpot,
  signSpot,
  slideDistance,
  STICK_BOUNCE,
  STICK_SETTLE,
  STICK_STOP,
  stickStep,
} from "./molkkyPitch";
import { COURT_REACH } from "../player/reach";
import { escapeHtml } from "../ui/hud";
import { FRIEND_SEAT0, type HeardGame, type SeatScore, seatFor } from "./molkkyWire";

/** What a game tells other players; share.feature.ts sets it while the game is shared. */
export interface MolkkyShareOut {
  /** host: a game began or its seats changed */
  opened(): void;
  /** this player threw for `seat` (the host also for the locals) */
  threw(seat: number, yaw: number, power: number, from: THREE.Vector3): void;
  /** host: a throw is scored; winner -1 = play on, -2 = no player left in */
  resolved(seat: number, next: number, winner: number, pts: number): void;
  /** the host called the game off or it is over; a friend left it */
  ended(): void;
}

const ROWS = [
  [1, 2],
  [3, 10, 4],
  [5, 11, 12, 6],
  [7, 9, 8],
];
const PIN_R = 0.04;
const PIN_H = 0.2;
const PIN_GAP = 0.088;
const PIN_CLEAR_R = 0.1;
const STICK_R = 0.06;
const STICK_LOW_M = 1.6;
const STICK_BOUNCE_KEEP = 0.25;
const PIN_SPACING = PIN_R * 2 + 0.005;
const STICK_L = 0.24;
const G = 9.81;
const DRAG = 0.01;
const H = 1 / 120;
const ELEV = 0.42;
const P_MIN = 4.2,
  P_MAX = 9.5;
const AIM_MAX = 0.6;
const DOTS = 40;
/** a friend who does not throw within this on their turn has walked off: they are out */
const FRIEND_WAIT_S = 40;
/** a result that arrives while the throw still flies here is applied after this much at the latest */
const PENDING_MAX_S = 4;

/** remote: the host waits for a friend's throw; wait: a friend waits for the host's word */
type Phase = "idle" | "pick" | "aim" | "fly" | "settle" | "next" | "remote" | "wait" | "end";

interface Pin {
  n: number;
  x: number;
  z: number;
  y: number;
  up: boolean;
  fx: number;
  fz: number;
  ft: number;
  slide: number;
  rest: number;
  g: THREE.Group;
}

type Site = { x: number; z: number; y: number; dx: number; dz: number };

interface Player {
  name: string;
  score: number;
  misses: number;
  out: boolean;
  npc: Local | null;
  /** another player's id in a friend's seat, else 0 */
  friend: number;
}

interface Local {
  name: string;
  look: Look;
  x: number;
  z: number;
  yaw: number;
  skill: number;
  throwT: number;
}

const TAUNT = [
  "Mölkky is a game of patience. And of beer.",
  "Aim for the twelve. Everyone aims for the twelve.",
  "We play until fifty. Or until the beer freezes.",
];
const NPC_GOOD = ["Exactly where I wanted it.", "Hah! Birch never lies.", "That's how my grandmother did it."];
const NPC_MISS = ["The snow moved.", "Wind.", "I was being polite."];

export function molkkyScore(score: number, fallen: number[]): { score: number; pts: number; win: boolean; bust: boolean } {
  const pts = fallen.length === 1 ? fallen[0] : fallen.length;
  let s = score + pts;
  const bust = s > 50;
  if (bust) s = 25;
  return { score: s, pts, win: s === 50, bust };
}

function pinGroup(n: number): THREE.Group {
  const g = new THREE.Group();
  const body = new THREE.Mesh(PIN_GEO, PIN_MAT);
  body.position.y = PIN_H / 2;
  const cv = document.createElement("canvas");
  cv.width = cv.height = 64;
  const c = cv.getContext("2d")!;
  c.fillStyle = "#e9dcb6";
  c.fillRect(0, 0, 64, 64);
  c.fillStyle = "#3a1e10";
  c.font = "bold 40px sans-serif";
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.fillText(String(n), 32, 35);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  const top = new THREE.Mesh(new THREE.CircleGeometry(PIN_R, 16).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ map: tex }));
  top.position.y = PIN_H + 0.001;
  const side = new THREE.Mesh(new THREE.PlaneGeometry(PIN_R * 1.7, PIN_R * 1.7), new THREE.MeshLambertMaterial({ map: tex }));
  side.position.set(0, PIN_H * 0.62, PIN_R + 0.002);
  side.name = "side";
  g.add(body, top, side);
  return g;
}
const PIN_GEO = new THREE.CylinderGeometry(PIN_R, PIN_R, PIN_H, 12);
const PIN_MAT = new THREE.MeshLambertMaterial({ color: 0xe9dcb6 });
const STICK_MAT = new THREE.MeshLambertMaterial({ color: 0xd8b878 });

export class Molkky implements Minigame {
  phase: Phase = "idle";
  private siteAt: Site | null | undefined;
  private group = new THREE.Group();
  private pins: Pin[] = [];
  private stick: THREE.Mesh;
  private sp = new THREE.Vector3();
  private sv = new THREE.Vector3();
  private spin = 0;
  private landed = false;
  private settleT = 0;
  private lastFreeX = 0;
  private lastFreeZ = 0;
  private resting = false;
  private locals: Local[] = [];
  private players: Player[] = [];
  private turn = 0;
  private bet = 0;
  private aim = 0;
  private power = 0.45;
  private keys = new Set<string>();
  private waitT = 0;
  private msg = "";
  private hitThisThrow: number[] = [];
  private yawSent = 0;
  private yawT = 0;
  private arcDots: THREE.InstancedMesh;
  private ring: THREE.Mesh;
  private ui;
  private chatT = 8;
  private throwAnim = -1;
  private pickOpts: { label: string; v: number }[] = [];
  private intox = 0;
  debugExact = false;
  private readonly live: PitchGround;
  share: MolkkyShareOut | null = null;
  /** someone else's game is on at the pitch: no game of our own until it is over */
  othersPlaying = false;
  /** playing in someone else's game, in seat mySeat */
  guest = false;
  private mySeat = 0;
  private friends: [number, number] = [0, 0];
  private remoteWait = 0;
  /** the host's result for the throw still in the air here */
  private pending: {
    pins: { n: number; across: number; along: number }[];
    seats: SeatScore[];
    seat: number;
    next: number;
    winner: number;
    pts: number;
  } | null = null;
  /** replaying someone's throw while not in the game */
  private watchFly = false;

  constructor(private c: MgCtx) {
    this.group.name = "molkky";
    c.scene.add(this.group);
    this.stick = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, STICK_L, 10).rotateZ(Math.PI / 2), STICK_MAT);
    this.stick.visible = false;
    this.group.add(this.stick);
    const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.75, depthWrite: false });
    this.arcDots = new THREE.InstancedMesh(new THREE.SphereGeometry(0.04, 6, 4), mat, DOTS);
    this.arcDots.frustumCulled = false;
    this.arcDots.renderOrder = 5;
    this.ring = new THREE.Mesh(
      new THREE.RingGeometry(0.16, 0.22, 24).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.6, depthWrite: false, side: THREE.DoubleSide }),
    );
    this.ring.renderOrder = 5;
    this.arcDots.visible = this.ring.visible = false;
    this.group.add(this.arcDots, this.ring);
    this.ui = mgPanel(c.hudRoot, "Mölkky", 320, 96);
    this.live = pitchGround(c.world, true);
    this.registerActions();
  }

  get site(): Site | null {
    if (this.siteAt === undefined) {
      this.siteAt = this.findSite();
      if (this.siteAt) this.build();
    }
    return this.siteAt;
  }

  get active(): boolean {
    return this.phase !== "idle";
  }

  get spot(): { x: number; z: number } | null {
    return this.site;
  }

  private findSite(): Site | null {
    const w = this.c.world;
    const v = w.features.spawns.find((q) => q.id === "village") ?? { x: 0, z: 0 };
    const sq = w.stats?.square ?? [v.x, v.z];
    const f = findPitch(pitchGround(w, false), sq[0], sq[1]);
    if (!f) return null;
    return { x: f.x, z: f.z, y: w.heightAt(f.x, f.z), dx: f.dx, dz: f.dz };
  }

  private build(): void {
    const s = this.siteAt!;
    const w = this.c.world;
    const lineMat = new THREE.MeshLambertMaterial({ color: 0xcfc6b4 });
    const log = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.2, 8).rotateZ(Math.PI / 2), lineMat);
    log.position.set(s.x, w.heightAt(s.x, s.z) + 0.03, s.z);
    log.rotation.y = Math.atan2(-s.dx, -s.dz);
    this.group.add(log);
    this.resetPins();
    const yaw = Math.atan2(-s.dx, -s.dz);
    const rx = -s.dz,
      rz = s.dx;
    const at = { x: 0, z: 0 };
    signSpot(pitchGround(w, false), s, at);
    const bx = at.x,
      bz = at.z;
    const cv = document.createElement("canvas");
    cv.width = 256;
    cv.height = 96;
    const g = cv.getContext("2d")!;
    g.fillStyle = "#24361f";
    g.fillRect(0, 0, 256, 96);
    g.fillStyle = "#f2e6c4";
    g.font = "bold 34px sans-serif";
    g.textAlign = "center";
    g.fillText("MÖLKKY", 128, 40);
    g.font = "17px sans-serif";
    g.fillText("exactly 50 · over = 25 · E to play", 128, 74);
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 0.45), new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide }));
    const gy = w.heightAt(bx, bz);
    sign.position.set(bx, gy + 1.2, bz);
    sign.rotation.y = yaw;
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.07, 1.2, 0.07), new THREE.MeshLambertMaterial({ color: 0x4a3020 }));
    post.position.set(bx, gy + 0.6, bz);
    this.group.add(sign, post);
    addThinPole(bx, bz, 0.06, "molkkySign", true);
    this.signAt = { x: bx, z: bz };
    const lx = s.x - s.dx * 1.2 - rx * 2,
      lz = s.z - s.dz * 1.2 - rz * 2;
    const basket = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.15, 0.35, 8), new THREE.MeshLambertMaterial({ color: 0x222222 }));
    const ly = w.heightAt(lx, lz);
    basket.position.set(lx, ly + 0.55, lz);
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.4, 5), basket.material);
    leg.position.set(lx, ly + 0.2, lz);
    const flame = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.4, 7), new THREE.MeshBasicMaterial({ color: 0xffa040 }));
    flame.position.set(lx, ly + 0.9, lz);
    flame.name = "flame";
    const light = new THREE.PointLight(0xffa050, 7, 14, 1.6);
    light.position.set(lx, ly + 1.3, lz);
    this.group.add(basket, leg, flame, light);
    addThinPole(lx, lz, 0.25, undefined, true);
    for (const [i, nm] of ["Kaija", "Pentti"].entries()) {
      const side = i === 0 ? 1 : -1;
      const x = s.x - s.dx * 0.8 + rx * side * 1.5,
        z = s.z - s.dz * 0.8 + rz * side * 1.5;
      this.locals.push({
        name: nm,
        look: makeLook(new Rng(910 + i * 7), "local"),
        x,
        z,
        yaw: Math.atan2(-(s.dx + rx * -side * 0.6), -(s.dz + rz * -side * 0.6)),
        skill: i === 0 ? 0.7 : 0.45,
        throwT: -1,
      });
    }
  }

  private resetPins(): void {
    const s = this.site!;
    for (const p of this.pins) this.group.remove(p.g);
    this.pins = [];
    const rx = -s.dz,
      rz = s.dx;
    ROWS.forEach((row, ri) => {
      row.forEach((n, ci) => {
        const lat = (ci - (row.length - 1) / 2) * PIN_GAP;
        const along = LINE_DIST + ri * PIN_GAP * 0.87;
        const x = s.x + s.dx * along + rx * lat,
          z = s.z + s.dz * along + rz * lat;
        const g = pinGroup(n);
        const y = this.c.world.heightAt(x, z);
        g.position.set(x, y, z);
        g.rotation.y = Math.atan2(-s.dx, -s.dz);
        this.group.add(g);
        this.pins.push({ n, x, z, y, up: true, fx: 0, fz: 0, ft: 0, slide: 0, rest: 0, g });
      });
    });
  }

  private near(s: SimState): boolean {
    const st = this.site;
    const p = s.player;
    const sg = this.signAt;
    return !!st && !s.interior && p.mode === "walk" && (Math.hypot(st.x - p.x, st.z - p.z) < COURT_REACH || (!!sg && Math.hypot(sg.x - p.x, sg.z - p.z) < 2.2));
  }

  private signAt: { x: number; z: number } | null = null;

  private registerActions(): void {
    registerAction({
      id: "outgames:molkky",
      priority: PRIORITY.talk - 4,
      focus: "static", // walking NPCs don't steal this prompt (src/player/actions.ts)
      label: (s) => (this.active || this.othersPlaying || !this.near(s) ? null : "Play mölkky with Kaija & Pentti"),
      run: (s) => this.openPick(s),
    });
  }

  private openPick(s: SimState): void {
    const money = Math.floor(s.stats.money);
    this.pickOpts = [{ label: "Friendly game", v: 0 }];
    for (const b of [5, 10, 20]) if (money >= b) this.pickOpts.push({ label: `€${b} each, winner takes all`, v: b });
    this.phase = "pick";
    this.show();
    this.ui.extra.innerHTML = this.pickOpts.map((o, i) => `<div><b>${i + 1}</b> ${o.label}</div>`).join("");
    this.ui.msg.textContent = `Pentti: "${pickR(TAUNT)}"`;
    this.ui.help.innerHTML = `<b>1</b>–<b>${this.pickOpts.length}</b> choose · <b>Esc</b> never mind`;
    this.ui.g.clearRect(0, 0, 320, 96);
    this.ui.cv.style.display = "none";
  }

  private show(): void {
    this.ui.el.classList.add("show");
  }

  private start(bet: number): void {
    const st = this.site!;
    this.bet = bet;
    this.c.commands.push({ type: "minigame", cmd: { a: "molkkyStake", bet } });
    this.guest = false;
    this.mySeat = 0;
    this.friends = [0, 0];
    this.players = [
      { name: "You", score: 0, misses: 0, out: false, npc: null, friend: 0 },
      ...this.locals.map((l) => ({ name: l.name, score: 0, misses: 0, out: false, npc: l, friend: 0 })),
    ];
    this.turn = 0;
    this.resetPins();
    this.aim = 0;
    this.power = this.powerFor(LINE_DIST + 0.05);
    this.ui.cv.style.display = "";
    this.c.commands.push({ type: "teleport", x: st.x - st.dx * 0.35, z: st.z - st.dz * 0.35, yaw: Math.atan2(-st.dx, -st.dz) });
    this.yawSent = 0;
    this.c.rig.dist = 4.2;
    this.msg = "You throw first. Guests do.";
    this.beginTurn();
    this.share?.opened();
  }

  private beginTurn(): void {
    const pl = this.players[this.turn];
    this.stick.visible = false;
    this.hitThisThrow = [];
    if (this.guest) {
      this.phase = this.turn === this.mySeat ? "aim" : "wait";
      if (this.phase === "aim") this.stand(true);
    } else if (pl.npc) {
      this.phase = "next";
      this.waitT = 1.4;
      pl.npc.throwT = -1;
    } else if (pl.friend) {
      this.phase = "remote";
      this.remoteWait = FRIEND_WAIT_S;
    } else {
      this.phase = "aim";
    }
  }

  /** a friend's place: beside the line while waiting, at the line (a step aside from the host) on their turn */
  private stand(atLine: boolean): void {
    const st = this.site!;
    const side = this.mySeat === FRIEND_SEAT0 ? 1 : -1;
    const along = atLine ? -0.35 : -1.6,
      across = side * (atLine ? 0.6 : 0.9);
    this.c.commands.push({ type: "teleport", x: st.x + st.dx * along - st.dz * across, z: st.z + st.dz * along + st.dx * across, yaw: this.baseYaw() });
  }

  quit(): void {
    if (this.phase === "idle") return;
    const playing = this.phase !== "pick" && this.phase !== "end";
    if (playing) this.c.commands.push({ type: "minigame", cmd: { a: "molkkyEnd", won: false, bet: this.bet, pot: 0, quit: true } });
    this.close();
  }

  private close(): void {
    if (this.phase !== "pick" && this.phase !== "idle") this.share?.ended();
    this.guest = false;
    this.pending = null;
    this.phase = "idle";
    this.ui.el.classList.remove("show");
    this.stick.visible = this.arcDots.visible = this.ring.visible = false;
    this.c.rig.dist = 6;
    this.c.rig.focus = null;
    this.keys.clear();
    if (this.site) this.resetPins();
  }

  key(code: string, down: boolean): void {
    if (code === "Escape") {
      if (down) this.quit();
      return;
    }
    if (this.phase === "pick") {
      if (!down) return;
      const m = /^(?:Digit|Numpad)(\d)$/.exec(code);
      if (m && +m[1] >= 1 && +m[1] <= this.pickOpts.length) this.start(this.pickOpts[+m[1] - 1].v);
      else if (code === "KeyE") this.close();
      return;
    }
    if (down) this.keys.add(code);
    else this.keys.delete(code);
    if (down && this.phase === "aim" && (code === "Space" || code === "Mouse0" || code === "KeyF" || code === "Enter")) this.playerThrow();
  }

  mouse(button: number, down: boolean): void {
    if (button === 0) this.key("Mouse0", down);
  }

  look(dx: number): void {
    if (this.phase === "aim") this.aim = clamp(this.aim - dx * 0.0016, -AIM_MAX, AIM_MAX);
  }

  private hand(yaw: number, out: THREE.Vector3): THREE.Vector3 {
    const s = this.c.getState();
    const fx = -Math.sin(yaw),
      fz = -Math.cos(yaw);
    const x = s.player.x + fx * 0.35 + Math.cos(yaw) * 0.2,
      z = s.player.z + fz * 0.35 - Math.sin(yaw) * 0.2;
    return out.set(x, this.c.world.heightAt(x, z) + 0.55, z);
  }

  private launch(yaw: number, power: number, from: THREE.Vector3, outV: THREE.Vector3): void {
    const sp = P_MIN + (P_MAX - P_MIN) * power;
    const c = Math.cos(ELEV);
    outV.set(-Math.sin(yaw) * sp * c, Math.sin(ELEV) * sp, -Math.cos(yaw) * sp * c);
    void from;
  }

  private landing(from: THREE.Vector3, v0: THREE.Vector3, out: THREE.Vector3, dots?: (p: THREE.Vector3, i: number) => void): THREE.Vector3 {
    out.copy(from);
    const v = v0.clone();
    let t = 0,
      next = 0,
      i = 0;
    while (t < 3) {
      const sp = v.length();
      v.multiplyScalar(1 / (1 + DRAG * sp * H));
      v.y -= G * H;
      out.addScaledVector(v, H);
      t += H;
      const g = this.c.world.heightAt(out.x, out.z);
      if (out.y <= g) {
        out.y = g;
        break;
      }
      if (dots && t >= next) {
        next += 0.045;
        dots(out, i++);
      }
    }
    return out;
  }

  /** power 0..1 that lands the mölkky `dist` m (horizontally) from the hand (binary search on the flight) */
  private powerFor(dist: number): number {
    const st = this.site!;
    const yaw = this.baseYaw();
    const from = new THREE.Vector3(st.x, st.y + 0.55, st.z);
    let lo = 0,
      hi = 1;
    const v = new THREE.Vector3(),
      o = new THREE.Vector3();
    for (let k = 0; k < 16; k++) {
      const m = (lo + hi) / 2;
      this.launch(yaw, m, from, v);
      this.landing(from, v, o);
      if (Math.hypot(o.x - from.x, o.z - from.z) < dist) lo = m;
      else hi = m;
    }
    return (lo + hi) / 2;
  }

  private readonly focusV = new THREE.Vector3();
  private pinFocus(): THREE.Vector3 | null {
    const up = this.pins.filter((p) => p.up);
    const set = up.length ? up : this.pins;
    if (!set.length) return null;
    this.focusV.set(0, 0, 0);
    for (const p of set) (this.focusV.x += p.x), (this.focusV.y += p.y), (this.focusV.z += p.z);
    return this.focusV.multiplyScalar(1 / set.length);
  }

  private baseYaw(): number {
    const st = this.site!;
    return Math.atan2(-st.dx, -st.dz);
  }

  private playerThrow(): void {
    const s = this.c.getState();
    const dr = s.stats.intox / 100;
    const exact = this.debugExact;
    this.debugExact = false;
    const yaw = this.baseYaw() + this.aim + (exact ? 0 : (gauss() * (0.012 + dr * 0.05) + this.wobble() * 0.6) * aimMul(s, "molkky"));
    const pw = clamp(this.power + (exact ? 0 : gauss() * (0.015 + dr * 0.05)), 0, 1);
    const from = this.hand(this.baseYaw() + this.aim, new THREE.Vector3());
    this.throwFrom(yaw, pw, from);
    this.share?.threw(this.mySeat, yaw, pw, from);
    this.c.commands.push({ type: "teleport", x: s.player.x, z: s.player.z, yaw: this.baseYaw() + this.aim });
    this.throwAnim = 0;
  }

  private wobble(): number {
    const t = performance.now() / 1000;
    return (Math.sin(t * 1.3) * 0.6 + Math.sin(t * 3.1 + 1) * 0.4) * (this.intox / 100) * 0.12;
  }

  private throwFrom(yaw: number, power: number, from: THREE.Vector3): void {
    this.sp.copy(from);
    this.launch(yaw, power, from, this.sv);
    this.stick.position.copy(this.sp);
    this.stick.rotation.set(0, yaw + Math.PI / 2, 0);
    this.stick.visible = true;
    this.spin = 0;
    this.landed = false;
    this.settleT = 0;
    this.lastFreeX = from.x;
    this.lastFreeZ = from.z;
    this.resting = false;
    this.hitThisThrow = [];
    this.phase = "fly";
    this.arcDots.visible = this.ring.visible = false;
    audio.play("click", null, { bus: "ui", gain: 0.3, pitch: 0.6 } as never);
  }

  private npcThrow(pl: Player): void {
    const l = pl.npc!;
    const st = this.site!;
    const need = 50 - pl.score;
    const up = this.pins.filter((p) => p.up);
    let target = up.find((p) => p.n === need) ?? null;
    if (!target) {
      const ok = up.filter((p) => p.n <= need).sort((a, b) => b.n - a.n);
      target = ok[0] ?? null;
    }
    let tx: number, tz: number;
    if (target) {
      tx = target.x;
      tz = target.z;
    } else {
      tx = st.x + st.dx * (LINE_DIST + 2.2) + -st.dz * 1.2;
      tz = st.z + st.dz * (LINE_DIST + 2.2) + st.dx * 1.2;
    }
    const from = new THREE.Vector3(l.x + st.dx * 0.5, 0, l.z + st.dz * 0.5);
    from.y = this.c.world.heightAt(from.x, from.z) + 0.55;
    const dx = tx - from.x,
      dz = tz - from.z;
    const d = Math.hypot(dx, dz);
    const yaw = Math.atan2(-dx, -dz);
    const sig = 1 - l.skill;
    const pw = clamp(this.powerFor(d - 0.25) + gauss() * 0.03 * sig, 0, 1);
    const aimed = yaw + gauss() * 0.03 * sig;
    this.throwFrom(aimed, pw, from);
    this.share?.threw(this.players.indexOf(pl), aimed, pw, from);
    l.throwT = 0;
  }

  private step(dt: number): void {
    const v = this.sv,
      p = this.sp;
    const w = this.c.world;
    for (let t = 0; t < dt; t += H) {
      if (!this.landed) {
        const sp = v.length();
        v.multiplyScalar(1 / (1 + DRAG * sp * H));
        v.y -= G * H;
      }
      const nx = p.x + v.x * H,
        nz = p.z + v.z * H,
        ny = p.y + v.y * H;
      const st = this.site!;
      const what = this.resting
        ? STICK_STOP
        : stickStep(st, p.x, p.z, p.y - w.heightAt(p.x, p.z), nx, nz, ny - w.heightAt(nx, nz), this.landed, STICK_LOW_M, this.stickFree);
      if (what === STICK_SETTLE) {
        settleSpot(nx, nz, this.lastFreeX, this.lastFreeZ, this.stickFree, REST);
        p.x = REST.x;
        p.z = REST.z;
        p.y = w.heightAt(p.x, p.z);
        v.set(0, 0, 0);
        this.resting = true;
      } else if (what === STICK_BOUNCE) {
        v.x *= -STICK_BOUNCE_KEEP;
        v.z *= -STICK_BOUNCE_KEEP;
      } else if (what === STICK_STOP) {
        v.x = 0;
        v.z = 0;
      } else {
        p.x = nx;
        p.z = nz;
        if (this.stickFree(nx, nz)) {
          this.lastFreeX = nx;
          this.lastFreeZ = nz;
        }
      }
      p.y += v.y * H;
      const g = w.heightAt(p.x, p.z);
      if (p.y <= g + 0.03 || this.landed) {
        if (!this.landed) {
          this.landed = true;
          audio.play("thump", { x: p.x, y: p.y, z: p.z }, { gain: 0.3 });
          v.x *= 0.45;
          v.z *= 0.45;
        }
        p.y = g + 0.03;
        v.y = 0;
        const hs = Math.hypot(v.x, v.z);
        const ns = Math.max(0, hs - 7 * H);
        if (hs > 0) {
          v.x *= ns / hs;
          v.z *= ns / hs;
        }
      }
      for (const pin of this.pins) {
        if (!pin.up) continue;
        if (p.y - pin.y > PIN_H + 0.03) continue;
        const dx = pin.x - p.x,
          dz = pin.z - p.z;
        if (dx * dx + dz * dz > (PIN_R + STICK_L * 0.3) ** 2) continue;
        const hs = Math.hypot(v.x, v.z) || 1;
        this.knock(pin, v.x / hs + dx * 4, v.z / hs + dz * 4, 0, clamp(0.15 + hs * 0.12, 0.15, 0.9));
        v.x *= 0.55;
        v.z *= 0.55;
      }
    }
    this.spin += dt * (this.landed ? Math.hypot(v.x, v.z) * 3 : 9);
    this.stick.position.copy(p);
    this.stick.rotation.x = this.landed ? 0 : this.spin;
  }

  private readonly stickFree = (x: number, z: number): boolean => this.live.free(x, z, STICK_R);

  private readonly pinInField = (x: number, z: number): boolean => inField(this.site!, x, z);
  private readonly pinBlocked = (x: number, z: number): boolean => !this.live.free(x, z, PIN_CLEAR_R);
  private readonly pinFree = (x: number, z: number): boolean => this.pinInField(x, z) && !this.pinBlocked(x, z) && clearOfPins(x, z, this.pins, PIN_SPACING);

  private knock(pin: Pin, fx: number, fz: number, delay: number, slide: number): void {
    if (!pin.up) return;
    const l = Math.hypot(fx, fz) || 1;
    pin.up = false;
    pin.fx = fx / l;
    pin.fz = fz / l;
    pin.ft = -delay;
    pin.slide = slide;
    // the base moves half a pin along the fall plus the skid, unless something or the field's edge stops it first
    pin.rest = slideDistance(pin.x, pin.z, pin.fx, pin.fz, PIN_H * 0.6 + slide, this.pinInField, this.pinBlocked);
    this.hitThisThrow.push(pin.n);
    setTimeout(() => audio.play("knock", { x: pin.x, y: pin.y, z: pin.z }, { gain: 0.25, pitch: 1.5 } as never), delay * 1000);
    for (const o of this.pins) {
      if (!o.up) continue;
      const rx = o.x - pin.x,
        rz = o.z - pin.z;
      const along = rx * pin.fx + rz * pin.fz;
      const lat = Math.abs(rx * pin.fz - rz * pin.fx);
      if (along > 0 && along < PIN_H * 0.9 && lat < PIN_R * 2 && Math.random() < 0.5) {
        const rl = Math.hypot(rx, rz) || 1;
        this.knock(o, pin.fx * 0.6 + (rx / rl) * 0.4, pin.fz * 0.6 + (rz / rl) * 0.4, delay + 0.08 + along * 0.8, pin.slide * 0.5);
      }
    }
  }

  private resolve(): void {
    const seat = this.turn;
    const pl = this.players[seat];
    const fallen = this.hitThisThrow.slice();
    for (const p of this.pins) {
      if (p.up) continue;
      if (restSpot(p.x + p.fx * p.rest, p.z + p.fz * p.rest, this.pinFree, REST)) {
        p.x = REST.x;
        p.z = REST.z;
      }
      p.y = this.c.world.heightAt(p.x, p.z);
      p.up = true;
      p.ft = 0;
      p.g.position.set(p.x, p.y, p.z);
      p.g.quaternion.setFromAxisAngle(UP, this.baseYaw());
    }
    let pts = 0;
    if (!fallen.length) {
      pl.misses++;
      this.msg = pl.npc ? `${pl.name}: miss. "${pickR(NPC_MISS)}"` : "Miss!";
      if (pl.misses >= 3) {
        pl.out = true;
        this.msg = `${pl.name === "You" ? "Three misses: you're out!" : `${pl.name} misses three in a row and is out.`}`;
      }
    } else {
      pl.misses = 0;
      const r = molkkyScore(pl.score, fallen);
      pl.score = r.score;
      pts = r.bust ? -r.pts : r.pts;
      const what = fallen.length === 1 ? `pin ${fallen[0]}` : `${fallen.length} pins`;
      this.msg = `${pl.name === "You" ? "You" : pl.name} knock${pl.name === "You" ? "" : "s"} ${what}: +${r.pts}${r.bust ? " — OVER 50, back to 25!" : ""}`;
      if (pl.npc && !r.bust && Math.random() < 0.5) this.c.npcs.say(pickR(NPC_GOOD), pl.npc.x, this.site!.y + 1.85, pl.npc.z);
      if (r.win) return this.finish(seat, seat, pts);
    }
    this.pass(seat, pts);
  }

  /** after `seat`'s turn: the game ends when no player is left in (the locals finish alone), else the next one in throws */
  private pass(seat: number, pts: number): void {
    const alive = this.players.filter((q) => !q.out);
    if (!alive.some((q) => !q.npc)) return this.finish(-1, seat, pts);
    if (alive.length === 1) return this.finish(this.players.indexOf(alive[0]), seat, pts);
    do this.turn = (this.turn + 1) % this.players.length;
    while (this.players[this.turn].out);
    this.waitT = 1.1;
    this.phase = "settle";
    this.share?.resolved(seat, this.turn, -1, pts);
  }

  private finish(winner: number, seat: number, pts: number): void {
    this.phase = "end";
    this.waitT = 3.2;
    const won = winner === this.mySeat;
    const pot = this.bet * this.players.length;
    this.msg = won
      ? `EXACTLY 50! You win${pot ? ` the €${pot} pot` : ""}. Kaija claps with her mittens.`
      : winner >= 0
        ? `${this.players[winner].name} wins. "Good game. Same time tomorrow?"`
        : "You're out. The locals finish without you, politely.";
    this.c.commands.push({ type: "minigame", cmd: { a: "molkkyEnd", won, bet: this.bet, pot } });
    audio.play(won ? "cheer" : "groan", null, { bus: "ui", gain: 0.4 });
    if (!this.guest) this.share?.resolved(seat, this.turn, winner < 0 ? -2 : winner, pts);
  }

  update(dt: number, s: SimState, camPos: THREE.Vector3): void {
    const st = this.site;
    if (!st) return;
    const near = Math.hypot(st.x - camPos.x, st.z - camPos.z) < 200;
    this.group.visible = near || this.active;
    if (near) {
      const fl = this.group.getObjectByName("flame");
      if (fl) fl.scale.setScalar(0.85 + Math.sin(performance.now() / 90) * 0.12);
    }
    for (const p of this.pins) {
      if (p.up) continue;
      p.ft += dt;
      const k = clamp(p.ft / 0.35, 0, 1);
      const ang = k * k * (Math.PI / 2 - 0.05);
      AX.set(p.fz, 0, -p.fx);
      p.g.quaternion.setFromAxisAngle(AX, ang).multiply(Q.setFromAxisAngle(UP, this.baseYaw()));
      const sk = clamp(p.ft / 0.6, 0, 1) * (2 - clamp(p.ft / 0.6, 0, 1)) * Math.max(0, p.rest - PIN_H * 0.6);
      const gx = p.x + p.fx * sk,
        gz = p.z + p.fz * sk;
      p.g.position.set(gx, this.c.world.heightAt(gx, gz), gz);
    }
    for (const l of this.locals) if (l.throwT >= 0) l.throwT += dt;
    if (this.watchFly) this.flyWatched(dt);
    if (!this.active) {
      this.chatT -= dt;
      if (this.chatT <= 0 && near) {
        this.chatT = 18 + Math.random() * 20;
        const l = pickR(this.locals);
        if (l && Math.hypot(l.x - camPos.x, l.z - camPos.z) < 18)
          this.c.npcs.say(pickR(["Mölkky? One game. Five minutes. Maybe six hours.", "Pentti, it's your turn since 2019.", ...TAUNT]), l.x, st.y + 1.85, l.z);
      }
      return;
    }
    const p = s.player;
    if (s.blackout || p.mode !== "walk" || s.interior || p.fall) return this.quit();
    if (dt <= 0) return;
    this.intox = s.stats.intox;
    if (this.throwAnim >= 0) this.throwAnim += dt;
    switch (this.phase) {
      case "pick":
        return;
      case "aim": {
        const k = this.keys;
        if (k.has("KeyA") || k.has("ArrowLeft")) this.aim = clamp(this.aim + dt * 0.5, -AIM_MAX, AIM_MAX);
        if (k.has("KeyD") || k.has("ArrowRight")) this.aim = clamp(this.aim - dt * 0.5, -AIM_MAX, AIM_MAX);
        if (k.has("KeyW") || k.has("ArrowUp")) this.power = clamp(this.power + dt * 0.3, 0, 1);
        if (k.has("KeyS") || k.has("ArrowDown")) this.power = clamp(this.power - dt * 0.3, 0, 1);
        this.yawT -= dt;
        const yaw = this.baseYaw() + this.aim;
        if (this.yawT <= 0 && Math.abs(yaw - this.yawSent) > 0.01) {
          this.yawT = 0.08;
          this.yawSent = yaw;
          this.c.commands.push({ type: "teleport", x: p.x, z: p.z, yaw });
        }
        this.c.rig.yaw = yaw;
        this.c.rig.focus = this.pinFocus();
        this.drawArc(yaw + this.wobble());
        break;
      }
      case "fly": {
        this.step(dt);
        if (this.pending && (this.pendingT += dt) > PENDING_MAX_S) {
          this.stick.visible = false;
          this.applyResult();
          break;
        }
        const hs = Math.hypot(this.sv.x, this.sv.z);
        const off = Math.hypot(this.sp.x - st.x, this.sp.z - st.z) > 14;
        if ((this.landed && hs < 0.05) || off) {
          this.settleT += dt;
          if (this.settleT > 0.9 && this.pins.every((q) => q.up || q.ft > 0.6)) {
            if (!this.guest) this.resolve();
            else if (this.pending) this.applyResult();
            else this.phase = "wait";
          }
        }
        break;
      }
      case "remote":
        this.remoteWait -= dt;
        if (this.remoteWait <= 0) this.friendGone(this.turn);
        break;
      case "wait":
        break;
      case "settle":
        this.waitT -= dt;
        if (this.waitT <= 0) this.beginTurn();
        break;
      case "next": {
        this.waitT -= dt;
        if (this.waitT <= 0) this.npcThrow(this.players[this.turn]);
        break;
      }
      case "end":
        this.waitT -= dt;
        if (this.waitT <= 0) {
          this.close();
          return;
        }
        break;
    }
    this.draw();
  }

  private drawArc(yaw: number): void {
    const from = this.hand(yaw, TMP);
    const v = TMP2;
    this.launch(yaw, this.power, from, v);
    const m = new THREE.Matrix4();
    let n = 0;
    const land = this.landing(from, v, TMP3, (q, i) => {
      if (n >= DOTS) return;
      const sc = 1 - (i / DOTS) * 0.4;
      m.makeScale(sc, sc, sc).setPosition(q);
      this.arcDots.setMatrixAt(n++, m);
    });
    this.arcDots.count = n;
    this.arcDots.instanceMatrix.needsUpdate = true;
    this.ring.position.set(land.x, land.y + 0.04, land.z);
    this.arcDots.visible = this.ring.visible = true;
  }

  private draw(): void {
    this.show();
    const rows = this.players
      .map(
        (p, i) =>
          `<tr class="${p.out ? "out" : i === this.turn && this.phase !== "end" ? "turn" : ""}"><td>${escapeHtml(p.name)}</td><td>${p.score}</td><td>${"✕".repeat(p.misses)}</td></tr>`,
      )
      .join("");
    this.ui.extra.innerHTML = `<table><tr><td></td><td>score</td><td>misses</td></tr>${rows}</table>`;
    this.ui.msg.textContent = this.phase === "aim" && !this.msg ? "Your throw." : this.msg;
    if (this.guest && this.phase === "aim") this.ui.msg.textContent = `${this.msg ? `${this.msg} ` : ""}Your throw.`;
    this.ui.help.innerHTML = this.bet ? `Pot €${this.bet * this.players.length} · ` : "";
    this.ui.help.innerHTML += "Mouse / <b>A D</b> aim · <b>W S</b> power · <b>Space</b> / click throw · <b>Esc</b> quit";
    const g = this.ui.g;
    const W = 320,
      Hh = 96;
    g.clearRect(0, 0, W, Hh);
    const st = this.site!;
    const cx = st.x + st.dx * (LINE_DIST + 0.15),
      cz = st.z + st.dz * (LINE_DIST + 0.15);
    const rx = -st.dz,
      rz = st.dx;
    let ml = 0.3,
      ma = 0.15;
    for (const p of this.pins) {
      ml = Math.max(ml, Math.abs((p.x - cx) * rx + (p.z - cz) * rz));
      ma = Math.max(ma, Math.abs((p.x - cx) * st.dx + (p.z - cz) * st.dz));
    }
    const sc = Math.min(110, 88 / ml, 38 / ma);
    g.fillStyle = "rgba(230,240,250,0.12)";
    g.fillRect(0, 0, 200, Hh);
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.font = "bold 10px sans-serif";
    for (const p of this.pins) {
      const lx = (p.x - cx) * rx + (p.z - cz) * rz;
      const ly = (p.x - cx) * st.dx + (p.z - cz) * st.dz;
      const X = 100 + lx * sc,
        Y = Hh / 2 - ly * sc;
      if (X < 0 || X > 200 || Y < 0 || Y > Hh) continue;
      g.fillStyle = p.up ? "#e9dcb6" : "#8a7e66";
      g.beginPath();
      g.arc(X, Y, 7, 0, TAU);
      g.fill();
      g.fillStyle = "#2a1408";
      g.fillText(String(p.n), X, Y + 0.5);
    }
    g.textAlign = "left";
    g.fillStyle = "#cfe0f0";
    g.font = "11px sans-serif";
    g.fillText("POWER", 214, 12);
    g.fillStyle = "#1a2638";
    g.fillRect(214, 22, 96, 12);
    g.fillStyle = "#ffd21a";
    g.fillRect(214, 22, 96 * this.power, 12);
    const need = 50 - (this.players[this.mySeat]?.score ?? 0);
    g.fillStyle = "#cfe0f0";
    g.fillText(`You need ${need}`, 214, 52);
    if (this.intox > 30) {
      g.fillStyle = "#ffb02a";
      g.fillText("(you're wobbly)", 214, 70);
    }
  }

  pose(t: Pose, time: number): number | null {
    if (!this.active || this.phase === "pick") return null;
    idlePose(t, time, 2, 0.5);
    const a = this.throwAnim;
    if (this.phase === "aim") {
      t.shR = -0.25 + Math.sin(time * 2) * 0.05;
      t.elbowR = 0.2;
      t.torsoPitch = 0.12;
      t.kneeL = t.kneeR = 0.18;
    } else if (a >= 0 && a < 0.7) {
      const k = a / 0.7;
      t.shR = k < 0.3 ? -0.25 - k * 2.5 : -1 + (k - 0.3) * 5.5;
      t.elbowR = 0.15;
      t.torsoPitch = 0.2;
      t.kneeL = t.kneeR = 0.25;
    }
    return 14;
  }

  figures(b: CharacterBatch, time: number, camPos: THREE.Vector3): void {
    const st = this.site;
    if (!st || Math.hypot(st.x - camPos.x, st.z - camPos.z) > 180) return;
    const pose = FIG;
    for (const [i, l] of this.locals.entries()) {
      idlePose(pose, time, 2 + i, i * 1.7);
      const a = l.throwT;
      let x = l.x,
        z = l.z,
        yaw = l.yaw;
      if (a >= 0 && a < 1.6) {
        x += st.dx * 0.5;
        z += st.dz * 0.5;
        yaw = Math.atan2(-st.dx, -st.dz);
        const k = clamp(a / 0.6, 0, 1);
        pose.shR = k < 0.3 ? -0.25 - k * 2.5 : -1 + (k - 0.3) * 4.5;
        pose.elbowR = 0.15;
        pose.torsoPitch = 0.2;
      } else if (this.active) {
        pose.shL = pose.shR = 0.3;
        pose.elbowL = pose.elbowR = 1.6;
      }
      b.add(x, this.c.world.heightAt(x, z), z, yaw, pose, l.look, Math.hypot(x - camPos.x, z - camPos.z) > 60 ? 1 : 0);
    }
  }

  // ---- shared games (share.feature.ts drives these) ----

  /** the host's game as it stands, for the others */
  get hosting(): boolean {
    return this.active && !this.guest && this.phase !== "pick";
  }

  seatsNow(): { bet: number; turn: number; seats: SeatScore[]; friends: [number, number] } {
    return { bet: this.bet, turn: this.turn, seats: this.players, friends: this.friends };
  }

  /** the pins as offsets from the throwing line (where they stand after the last throw) */
  pinsNow(): { n: number; across: number; along: number }[] {
    const st = this.site!;
    return this.pins.map((p) => ({ n: p.n, across: -(p.x - st.x) * st.dz + (p.z - st.z) * st.dx, along: (p.x - st.x) * st.dx + (p.z - st.z) * st.dz }));
  }

  /** host: player `id` asks for a seat; their seat, or -1 */
  addFriend(id: number, nick: string): number {
    if (!this.hosting) return -1;
    const seat = seatFor(this.friends, id, this.phase === "end");
    if (seat < 0 || this.friends[seat - FRIEND_SEAT0] === id) return seat;
    this.friends[seat - FRIEND_SEAT0] = id;
    while (this.players.length < seat) this.players.push({ name: "", score: 0, misses: 0, out: true, npc: null, friend: 0 });
    this.players[seat] = { name: nick || "A friend", score: 0, misses: 0, out: false, npc: null, friend: id };
    this.msg = `${this.players[seat].name} joins the game.`;
    this.share?.opened();
    return seat;
  }

  /** host: a friend left, or did not throw in time */
  friendGone(seat: number, left = false): void {
    const pl = this.players[seat];
    if (!this.hosting || !pl?.friend || pl.out) return;
    pl.out = true;
    this.msg = left ? `${pl.name} leaves the game.` : `${pl.name} wandered off: out.`;
    if (this.turn === seat && (this.phase === "remote" || this.phase === "settle")) this.pass(seat, 0);
    else this.share?.opened();
  }

  /** someone's throw, heard over the network: the host plays a friend's throw for real, everyone else replays it */
  remoteThrow(seat: number, yaw: number, power: number, x: number, z: number): void {
    const st = this.site;
    if (!st || Math.hypot(x - st.x, z - st.z) > 30) return;
    // a host only plays its own friend's throw (share.feature.ts routes those); a player choosing a stake takes none
    if (this.active && !this.guest && (!this.hosting || this.phase !== "remote" || this.turn !== seat)) return;
    if (this.guest && seat === this.mySeat) return;
    if (!this.active && !this.othersPlaying) return;
    const from = new THREE.Vector3(x, this.c.world.heightAt(x, z) + 0.55, z);
    const l = this.players[seat]?.npc ?? (seat === 1 || seat === 2 ? this.locals[seat - 1] : null);
    if (l) l.throwT = 0;
    if (this.active) {
      if (this.guest) this.pending = null;
      this.throwFrom(yaw, power, from);
    } else {
      this.throwFrom(yaw, power, from);
      this.phase = "idle";
      this.watchFly = true;
      this.watchT = 0;
    }
  }

  /** the host's result of a throw: friends and onlookers set the pins (and the friends the scores) to it */
  remoteResult(r: { pins: { n: number; across: number; along: number }[]; seats: SeatScore[]; seat: number; next: number; winner: number; pts: number }): void {
    if (this.active && !this.guest) return;
    this.pending = r;
    this.pendingT = 0;
    if (this.guest ? this.phase !== "fly" : !this.watchFly) this.applyResult();
  }
  private pendingT = 0;
  private watchT = 0;

  private applyResult(): void {
    const r = this.pending;
    if (!r) return;
    this.pending = null;
    this.setPins(r.pins);
    if (!this.guest) {
      this.stick.visible = this.watchFly = false;
      return;
    }
    const pl = this.players[r.seat];
    const name = r.seat === this.mySeat ? "You" : (pl?.name ?? "");
    r.seats.forEach((q, i) => {
      const p = this.players[i];
      if (p) Object.assign(p, { score: q.score, misses: q.misses, out: q.out });
    });
    this.msg =
      r.pts > 0 ? `${name}: +${r.pts}` : r.pts < 0 ? `${name}: +${-r.pts}, OVER 50, back to 25!` : r.seats[r.seat]?.out ? `${name}: out.` : `${name}: miss.`;
    this.turn = r.next;
    if (r.winner !== -1) return this.finish(r.winner, r.seat, r.pts);
    this.waitT = 1.1;
    this.phase = "settle";
  }

  /** stand every pin up where the host's stand (offsets from the line) */
  private setPins(pins: readonly { n: number; across: number; along: number }[]): void {
    const st = this.site!;
    for (const w of pins) {
      const p = this.pins.find((q) => q.n === w.n);
      if (!p) continue;
      p.x = st.x + st.dx * w.along - st.dz * w.across;
      p.z = st.z + st.dz * w.along + st.dx * w.across;
      p.y = this.c.world.heightAt(p.x, p.z);
      p.up = true;
      p.ft = 0;
      p.g.position.set(p.x, p.y, p.z);
      p.g.quaternion.setFromAxisAngle(UP, this.baseYaw());
    }
  }

  private flyWatched(dt: number): void {
    this.step(dt);
    this.watchT += dt;
    const settled = this.landed && Math.hypot(this.sv.x, this.sv.z) < 0.05;
    if ((settled && this.pins.every((q) => q.up || q.ft > 0.6)) || (this.pending && this.watchT > PENDING_MAX_S * 2)) {
      this.watchFly = false;
      this.stick.visible = false;
      this.applyResult();
    }
  }

  /** someone else's game at the pitch: a new one stands the pins up again, the end of one too */
  othersGame(on: boolean, fresh: boolean): void {
    const was = this.othersPlaying;
    this.othersPlaying = on;
    if (this.active) return;
    if (fresh || on !== was) {
      this.watchFly = false;
      this.pending = null;
      this.stick.visible = false;
      if (this.site) this.resetPins();
    }
  }

  /** where the host's pins stand now, for a player who started watching partway through (not mid-throw) */
  remotePins(pins: readonly { n: number; across: number; along: number }[]): void {
    if (this.watchFly || this.pending || (this.active && (!this.guest || this.phase === "fly"))) return;
    this.setPins(pins);
  }

  /** take the seat the host gave us in their game; false if we cannot pay the stake */
  joinGame(g: HeardGame, seat: number, names: string[]): boolean {
    const st = this.site;
    const s = this.c.getState();
    if (!st || this.active || s.stats.money < g.bet) return false;
    this.guest = true;
    this.mySeat = seat;
    this.bet = g.bet;
    this.friends = [g.friends[0], g.friends[1]];
    this.c.commands.push({ type: "minigame", cmd: { a: "molkkyStake", bet: g.bet } });
    this.players = g.seats.map((q, i) => ({
      name: i === seat ? "You" : (this.locals[i - 1]?.name ?? names[i] ?? ""),
      score: q.score,
      misses: q.misses,
      out: q.out,
      npc: i === 1 || i === 2 ? this.locals[i - 1] : null,
      friend: i >= FRIEND_SEAT0 ? g.friends[i - FRIEND_SEAT0] : 0,
    }));
    this.turn = g.turn;
    this.aim = 0;
    this.power = this.powerFor(LINE_DIST + 0.05);
    this.ui.cv.style.display = "";
    this.c.rig.dist = 4.2;
    this.msg = `You join ${names[0] ?? ""}'s game.`;
    this.watchFly = false;
    this.stand(false);
    this.beginTurn();
    this.show();
    return true;
  }

  /** a friend hears the host's roster: names and who is out (a seat can be added after we joined) */
  guestRoster(g: HeardGame, names: string[]): void {
    if (!this.guest) return;
    this.friends = [g.friends[0], g.friends[1]];
    g.seats.forEach((q, i) => {
      const p = this.players[i];
      if (p) Object.assign(p, { out: q.out, score: q.score, misses: q.misses });
      else
        this.players[i] = {
          name: names[i] ?? "",
          score: q.score,
          misses: q.misses,
          out: q.out,
          npc: null,
          friend: i >= FRIEND_SEAT0 ? g.friends[i - FRIEND_SEAT0] : 0,
        };
    });
    if (this.phase === "wait" && g.turn !== this.turn) {
      this.turn = g.turn;
      this.beginTurn();
    }
  }

  /** the host stopped or vanished: a friend's stake comes back */
  hostGone(): void {
    if (!this.guest || this.phase === "idle") return;
    if (this.phase !== "end") this.c.commands.push({ type: "minigame", cmd: { a: "molkkyEnd", won: false, bet: this.bet, pot: 0, quit: true, refund: true } });
    const l = this.locals[0];
    if (l) this.c.npcs.say("Game's off, then. Same time tomorrow.", l.x, this.site!.y + 1.85, l.z);
    this.guest = false;
    this.close();
  }

  debugPins(): { n: number; x: number; y: number; z: number; up: boolean }[] {
    return this.pins.map((p) => ({ n: p.n, x: p.x, y: p.y, z: p.z, up: p.up }));
  }
  debugStick(): { x: number; y: number; z: number; shown: boolean; moving: boolean } {
    return { x: this.sp.x, y: this.sp.y, z: this.sp.z, shown: this.stick.visible, moving: !this.landed || Math.hypot(this.sv.x, this.sv.z) > 0.05 };
  }
  /** aim (radians off the lane, ±0.6) and power (0..1) for the next throw, without noise */
  debugAim(aim: number, power: number): void {
    this.aim = clamp(aim, -AIM_MAX, AIM_MAX);
    this.power = clamp(power, 0, 1);
    this.debugExact = true;
  }
  debugScores(...sc: number[]): void {
    sc.forEach((v, i) => this.players[i] && (this.players[i].score = v));
  }
  debugNoMisses(): void {
    for (const p of this.players) p.misses = 0;
  }
  debugAimAt(n: number): void {
    const st = this.site!;
    const pin = this.pins.find((p) => p.n === n);
    if (!pin) return;
    for (let k = 0; k < 2; k++) {
      const h = this.hand(this.baseYaw() + this.aim, new THREE.Vector3());
      const dx = pin.x - h.x,
        dz = pin.z - h.z;
      const a = Math.atan2(-dx, -dz) - this.baseYaw();
      this.aim = Math.atan2(Math.sin(a), Math.cos(a));
      this.power = this.powerFor(Math.hypot(dx, dz) - 0.25);
    }
    void st;
    this.debugExact = true;
  }
}

const FIG = newPose();
const UP = new THREE.Vector3(0, 1, 0);
const AX = new THREE.Vector3();
const Q = new THREE.Quaternion();
const TMP = new THREE.Vector3();
const TMP2 = new THREE.Vector3();
const TMP3 = new THREE.Vector3();
const REST = { x: 0, z: 0 };
