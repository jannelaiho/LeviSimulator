import * as THREE from "three";
import { ease } from "../comfort/timing";
import type { Command, SimInput, SimState } from "../sim";
import { hourOfDay, TICK } from "../sim";
import { CONGA_NPC_MAX } from "../sim/conga";
import type { World } from "../types";
import type { NpcSystem } from "../npc";
import type { Body } from "../npc/common";
import { isApres, isNightlife } from "../npc/common";
import { idlePose, stridePhase, walkPose } from "../npc/anim";
import { Bubbles } from "../npc/talk";
import type { Pose } from "../npc/rig";
import type { Net } from "../net";
import { heardIn, HeardLimit, senderBeside } from "../net/heard";
import type { InteriorSystem } from "../interiors";
import { inExitZone, type Spot } from "../interiors/layout";
import { CONGA_MAX_PLAYERS, CONGA_QID } from "../net/protocol";
import { audio } from "../audio";
import { focusEId, PEOPLE, PRIORITY, registerAction } from "./actions";
import type { Avatar } from "./avatar";
import { CONGA_BPS, CONGA_EMOTE, CONGA_HEAD_EMOTE, congaBeat, congaClock, congaPose, emoteToBits } from "./emotes";
import type { CongaLine } from "../audio/congaMusic";
import { pick, angleDiff } from "../math.ts";
import { keyLayout, keyText } from "../ui/keyLayout";
import { TOUCH } from "../ui/device";
import { GAP_NPC, GAP_P, type Ground, newTrail, type Trail, trailAt, trailFollow, trailReset } from "./congaTrail";
import { congaHint } from "./lineHints";

const CONGA_E_START = false;

export interface CongaOptions {
  world: World;
  npcs: NpcSystem;
  net: Net;
  avatar: Avatar;
  interiors: InteriorSystem;
  commands: Command[];
  getState: () => SimState;
  hudRoot: HTMLElement;
  wheels?: { emoteExtras: { slot: (s: SimState) => import("./wheels").EquipSlot; run: () => void }[] };
  toast: (text: string, kind?: "info" | "good" | "bad") => void;
}

const SHUFFLE_UP = 1.2;
const FACE_OFF = 0.35;
const HELD_M = 0.4;
const HELD_V = 0.5;
const HELD_S = 0.6;
const JOIN_R = 4;
const E_ENDS = new Set(["conga:leave", "conga:stop", "conga:stop:in"]);
const LEAD_PACE = 0.55;
const STILL_END = 12;
const KICK_WIN = 0.14;
const KICK_GREAT = 0.05;
const HEAD_STALE_MS = 6500;
const RESEND_MS = 3000;
const PARTY_ACTS = new Set(["dance", "drink", "talk", "phone", "stand", "queue"]);

const JOIN_LINES = [
  "CONGA! Wait for me!",
  "Oh, we're doing this? We're doing this.",
  "Hands on shoulders, I know the rules!",
  "I'm not drunk enough for this. …Yes I am.",
  "Kippis and conga!",
  "My physio said no. My hips say yes.",
  "Left, left, right, KICK!",
  "Make room, I'm a professional!",
];
const LEAVE_FAR = [
  "This is too far from my drink.",
  "I'm out, my jacket's back there!",
  "Bye! This isn't my neighbourhood.",
  "Wait, where are we? I'm going back.",
  "My feet have left the chat.",
];
const LEAVE_STOP = [
  "Again! Again!",
  "Best two minutes of my holiday.",
  "I need a lonkero after that.",
  "That was cardio, right?",
  "Same time tomorrow!",
  "My hips will remember this.",
];
const WELCOME = ["Tervetuloa! Hands here!", "New recruit! Grab on!", "Hold on tight, we're doing a lap!", "Shoulders, not the hood!"];
const START = ["CONGA! Who's in?", "Everybody! Conga line! Now!", "Grab my shoulders, strangers!", "Conga! This is not a drill."];

interface Head {
  run: number;
  members: number[];
  seen: number;
  trail: Trail;
}

interface InFollower {
  x: number;
  y: number;
  z: number;
  yaw: number;
  d: number;
  phase: number;
  speed: number;
  seed: number;
  back: boolean;
}

type Mode = 0 | 1 | 2 | 3;

export class CongaGlue {
  private mode: Mode = 0;
  private run = 0;
  private roster: number[] = [];
  private rosterT = 0;
  holdStill = false;
  private npcLeader: unknown = null;
  private myD = 0;
  private host = 0;
  private hostRun = 0;
  private confirmed = false;
  private pendingT = 0;
  private resend: { op: "join" | "leave"; data: number[]; until: number } | null = null;
  private heads = new Map<number, Head>();
  private mine = newTrail();
  private room = "";
  private t0 = 0;
  private maxLen = 1;
  private stillT = 0;
  private offT = 0;
  private lostT = 0;
  private settled = false;
  private heldT = 0;
  private heldX = 0;
  private heldZ = 0;
  /** a follower whom a bystander keeps from their place goes past them */
  squeezing = false;
  private tvx = 0;
  private tvz = 0;
  private lastTX = NaN;
  private lastTZ = 0;
  private dt = 0;
  private combo = 0;
  private lastKickIdx = -1e9;
  private pressedIdx = -1e9;
  private drumIdx = -1e9;
  private cand = { kind: 0 as 0 | 2 | 3, x: 0, z: 0, d: 0, leader: null as unknown, host: 0, run: 0, n: 0 };
  private inF = new Map<Spot, InFollower>();
  private inCand: Spot[] = [];
  private inCandPos: number[] = [];
  private inT = 0;
  private tailX = 0;
  private tailZ = 0;
  private bubbles = new Bubbles();
  private cue: HTMLDivElement;
  private cueText = "";
  private cueOn = false;
  private cueN = -1;
  private cueE = false;
  private v = new THREE.Vector3();
  private tmp = [0, 0, 0, 0];
  private tmp2 = [0, 0, 0];
  private flashUntil = 0;

  constructor(private o: CongaOptions) {
    // HUD: one small pill while in a line (beat dot + keys); nothing otherwise
    const cue = (this.cue = document.createElement("div"));
    cue.className = "conga-cue";
    cue.style.cssText =
      "position:fixed;left:50%;bottom:21%;transform:translateX(-50%);padding:3px 10px;border-radius:12px;background:rgba(0,0,0,.38);color:#fff;font:600 12px/1.5 system-ui,sans-serif;pointer-events:none;display:none;z-index:6;white-space:nowrap;transition:background .12s";
    o.hudRoot.appendChild(cue);
    const st = document.createElement("style");
    st.textContent =
      ".conga-cue i{display:inline-block;width:8px;height:8px;border-radius:50%;background:#fff3;margin-right:6px;vertical-align:0;transition:background .08s,transform .08s}.conga-cue.kick i{background:#ffd34d;transform:scale(1.5)}.conga-cue.hit{background:rgba(40,140,60,.6)}.conga-cue.miss{background:rgba(120,40,40,.45)}";
    document.head.appendChild(st);

    const peds = o.npcs.pedestrians;
    peds.onConga = (ev, b, why) => this.npcEvent(ev, b, why);
    congaClock.now = () => {
      const t = o.net.remotes.serverNow();
      return o.net.client.isOnline && Math.abs(t - Date.now()) < 6 * 3600_000 ? t : Date.now();
    };

    registerAction({
      id: "conga:leave",
      standing: true,
      priority: PRIORITY.interior + 50,
      where: "both",
      label: () => (this.mode >= 2 ? "Leave the conga" : null),
      run: () => void this.leave("Freedom. Slightly sad freedom."),
    });
    registerAction({
      id: "conga:stop",
      standing: true,
      priority: 140,
      label: () => (this.mode === 1 ? "Stop the conga" : null),
      run: () => void this.stop("stop"),
    });
    registerAction({
      id: "conga:stop:in",
      standing: true,
      priority: PRIORITY.interior - 5,
      where: "indoors",
      label: () => (this.mode === 1 ? "Stop the conga" : null),
      run: () => void this.stop("stop"),
    });
    o.wheels?.emoteExtras.push({
      slot: (s) =>
        this.mode === 1
          ? { icon: "conga", label: "Stop the conga", held: true }
          : this.mode >= 2
            ? { icon: "conga", label: "Leave the conga", held: true }
            : { icon: "conga", label: "Start a conga", sub: this.whyNot(s) ?? "grab some shoulders" },
      run: () => {
        const s = o.getState();
        if (this.mode === 1) return this.stop("stop");
        if (this.mode >= 2) return void this.leave("Freedom. Slightly sad freedom.");
        const why = this.whyNot(s);
        if (why) o.toast(`💃 No conga here: ${why}.`);
        else this.start(s);
      },
    });
    registerAction({
      id: "conga:join",
      beats: PEOPLE,
      priority: PRIORITY.quest - 10,
      where: "both",
      focus: "mobile",
      aim: (s) => {
        const c = this.cand;
        const p = this.pos(s);
        const dx = c.x - p.x,
          dz = c.z - p.z,
          d = Math.hypot(dx, dz);
        return d < 0.5 ? 1 : Math.max(0, (-Math.sin(p.yaw) * dx - Math.cos(p.yaw) * dz) / d);
      },
      label: (s) => (this.findJoin(s) ? "Join the conga 💃" : null),
      at: (s) => (this.findJoin(s) ? { x: this.cand.x, z: this.cand.z } : null),
      run: (s) => (this.findJoin(s) ? void this.join(s) : false),
    });
    registerAction({
      id: "conga:start",
      priority: 140,
      label: (s) => (CONGA_E_START && this.mode === 0 && this.canStart(s) ? "Start a conga 💃" : null),
      run: (s) => void this.start(s),
    });
    registerAction({
      id: "conga:start:in",
      priority: PRIORITY.interior - 5,
      where: "indoors",
      label: (s) => (CONGA_E_START && this.mode === 0 && this.canStart(s) ? "Start a conga 💃" : null),
      run: (s) => void this.start(s),
    });

    const prevBits = o.net.emoteBits;
    o.net.emoteBits = () =>
      this.mode !== 0 && this.onFoot(o.getState()) ? emoteToBits(this.mode === 1 ? CONGA_HEAD_EMOTE : CONGA_EMOTE) : (prevBits?.() ?? 0);
    o.net.listenQuest(CONGA_QID, (id, nick, op, data) => this.receive(id, nick, op, data));
    const prevEm = o.avatar.emote;
    o.avatar.emote = (t, mode, time) => {
      if (this.mode !== 0 && mode === "walk") return congaPose(t, this.mode === 1);
      return prevEm?.(t, mode, time) ?? null;
    };
    const life = o.interiors.lifeView;
    const prevP = life.pFight;
    life.pFight = (p, d, t, look) => {
      const snap = prevP ? prevP(p, d, t, look) : false;
      if (!snap && this.mode !== 0 && o.getState().interior) congaPose(p, this.mode === 1);
      return snap;
    };
    const prevN = life.npcFight;
    life.npcFight = (spot, p, d, t, look) => {
      prevN?.(spot, p, d, t, look);
      if (this.inF.size || (this.mode === 1 && this.room)) this.indoorNpc(spot, p, d, t);
    };
  }

  get active(): boolean {
    return this.mode !== 0;
  }
  get info(): { mode: number; host: number; roster: number[]; npcs: number; indoor: number; d: number; combo: number; heads: number[] } {
    return {
      mode: this.mode,
      host: this.host,
      roster: this.roster.slice(),
      npcs: this.o.npcs.pedestrians.congaFollowers,
      indoor: this.inF.size,
      d: this.myD,
      combo: this.combo,
      heads: [...this.heads.keys()],
    };
  }

  onKey(code: string): boolean {
    if (this.mode === 0) return false;
    const s = this.o.getState();
    if (!this.onFoot(s)) return false;
    if (code === "Escape") {
      if (this.mode === 1) this.stop("stop");
      else this.leave("Freedom. Slightly sad freedom.");
      return true;
    }
    if (code !== "Space") return false;
    const beat = congaBeat();
    const idx = Math.round((beat - 1) / 2);
    if (idx === this.pressedIdx) return true;
    this.pressedIdx = idx;
    const err = Math.abs(beat - (idx * 2 + 1)) / CONGA_BPS;
    if (err <= KICK_WIN * ease()) {
      this.combo = idx === this.lastKickIdx + 1 ? this.combo + 1 : 1;
      this.lastKickIdx = idx;
      const great = err <= KICK_GREAT * ease();
      this.o.commands.push({ type: "conga", a: "kick", combo: this.combo, great });
      const p = this.pos(s);
      audio.play("congaHey", { x: p.x, y: p.y + 1.6, z: p.z }, { gain: 0.35 } as never);
      this.flash("hit", (great ? "GREAT! HEY!" : "Good! HEY!") + (this.combo > 1 ? ` ×${this.combo}` : ""));
    } else {
      this.combo = 0;
      this.lastKickIdx = -1e9;
      this.flash("miss", "off the beat…");
    }
    return true;
  }

  steer(s: SimState, inp: SimInput): void {
    inp.speedMul = undefined;
    if (this.mode === 0) return;
    if (!this.onFoot(s)) return;
    const p = this.pos(s);
    if (this.mode === 1) {
      inp.run = false;
      inp.jump = false;
      inp.speedMul = LEAD_PACE;
      return;
    }
    const out = this.tmp;
    if (!this.target(out)) return;
    const ex = out[0] - p.x,
      ez = out[2] - p.z;
    const dist = Math.hypot(ex, ez);
    if (!Number.isNaN(this.lastTX)) {
      const k = 1 - Math.exp(-4 * TICK);
      this.tvx += ((out[0] - this.lastTX) / TICK - this.tvx) * k;
      this.tvz += ((out[2] - this.lastTZ) / TICK - this.tvz) * k;
    }
    this.lastTX = out[0];
    this.lastTZ = out[2];
    const len = Math.hypot(inp.forward, inp.right);
    if (len > 0.5) {
      const cy = inp.camYaw;
      const f = inp.forward / len,
        r = inp.right / len;
      const dx = -Math.sin(cy) * f + Math.cos(cy) * r,
        dz = -Math.cos(cy) * f - Math.sin(cy) * r;
      const fy = Number.isNaN(out[3]) ? p.yaw : out[3];
      const along = dx * -Math.sin(fy) + dz * -Math.cos(fy);
      if (inp.run || along < 0.25) this.offT += TICK;
      else this.offT = Math.max(0, this.offT - TICK);
    } else this.offT = Math.max(0, this.offT - TICK);
    if (this.offT > 0.35) {
      this.leave("You break away from the conga line. Bold. A bit lonely.");
      return;
    }
    this.lostT = dist > 8 ? this.lostT + TICK : 0;
    if (this.lostT > 2.5) {
      this.leave("You lost the conga line.");
      return;
    }
    this.squeeze(p, dist);
    const tv = Math.hypot(this.tvx, this.tvz);
    const base = s.interior ? 2.4 : 3.0;
    this.settled = tv < 0.1 && dist < (this.settled ? 0.15 : 0.06);
    const want = this.settled || dist <= 0.06 ? 0 : Math.min(3.3, tv + dist * 2.6);
    inp.run = false;
    inp.jump = false;
    if (want < 0.05) {
      if (!Number.isNaN(out[3]) && Math.abs(angleDiff(p.yaw, out[3])) > FACE_OFF) {
        inp.forward = 1;
        inp.right = 0;
        inp.camYaw = out[3];
        inp.speedMul = 0.05;
        return;
      }
      inp.forward = 0;
      inp.right = 0;
      inp.speedMul = 0;
      return;
    }
    inp.forward = 1;
    inp.right = 0;
    inp.camYaw = Math.atan2(-ex, -ez);
    inp.speedMul = Math.min(1.2, want / base);
  }

  private squeeze(p: { x: number; z: number }, dist: number): void {
    const v = Math.hypot(p.x - this.heldX, p.z - this.heldZ) / TICK;
    this.heldX = p.x;
    this.heldZ = p.z;
    this.heldT = dist > HELD_M && v < HELD_V ? this.heldT + TICK : 0;
    if (this.heldT > HELD_S) this.squeezing = true;
    else if (dist < HELD_M / 2) this.squeezing = false;
  }

  // call before interiors.frame()
  update(dt: number, s: SimState): void {
    this.dt = dt;
    const now = performance.now();
    if (!s.interior && this.inF.size) this.inF.clear();
    const net = this.o.net;
    for (const [id, h] of this.heads) {
      const r = net.remotes.map.get(id);
      if (!r || now - h.seen > HEAD_STALE_MS) {
        this.heads.delete(id);
        continue;
      }
      if (r.cur) this.follow(h.trail, r.cur, r.cur.interior);
    }
    this.tuneLines(s);
    const rs = this.resend;
    if (rs && (now > rs.until || net.sendQuest(rs.op, CONGA_QID, rs.data))) this.resend = null;
    if (this.mode === 0) {
      this.showCue(false);
      return;
    }
    const room = s.interior?.id ?? "";
    if (this.mode === 1 && room !== this.room && this.onFoot(s) && !s.blackout) {
      this.moveRoom(s, room);
      if ((this.mode as Mode) === 0) return this.showCue(false);
    }
    if (!this.onFoot(s) || room !== this.room || s.blackout) {
      if (this.mode === 1) this.stop(s.blackout ? "stop" : "door");
      else this.leave(room !== this.room ? "The conga line stays behind." : "You drop out of the conga line.");
      this.showCue(false);
      return;
    }
    const p = this.pos(s);
    if (this.mode === 1) {
      this.follow(this.mine, p, room);
      const sp = Math.hypot(s.player.vx, s.player.vz);
      this.stillT = sp < 0.25 ? this.stillT + dt : 0;
      if (this.stillT > STILL_END && !this.holdStill) {
        this.stop("still");
        return;
      }
      for (let i = this.roster.length - 1; i >= 0; i--) {
        const r = net.remotes.map.get(this.roster[i]);
        if (!r || !heardIn(r, room)) this.roster.splice(i, 1), (this.rosterT = 0);
      }
      this.rosterT -= dt;
      if (this.rosterT <= 0 && net.selfId) {
        this.rosterT = 2;
        if (!net.sendQuest("roster", CONGA_QID, [net.selfId, this.run, ...this.roster])) this.rosterT = 0.25;
      }
      const off = this.roster.length * GAP_P;
      const peds = this.o.npcs.pedestrians;
      peds.pcOffset = off;
      const nIn = this.countIn();
      if (room) {
        this.shuffleUp(dt, off);
        const roomLeft = trailAt(this.mine, off + GAP_P + nIn * GAP_NPC, this.tmp);
        this.tailX = this.tmp[0];
        this.tailZ = this.tmp[2];
        if (roomLeft) this.recruitIndoors(s, dt, nIn);
      } else peds.pcMood = this.outdoorMood(s);
      this.maxLen = Math.max(this.maxLen, 1 + this.roster.length + (room ? nIn : peds.congaFollowers));
    } else if (this.mode === 2) {
      if (!this.o.npcs.pedestrians.congaTrailAt(this.npcLeader, this.myD, this.tmp2)) this.leave("The conga line dissolves into the night.");
    } else if (this.mode === 3) {
      const h = this.heads.get(this.host);
      if (!h) this.leave("The conga line you were in is gone.");
      else if (!this.confirmed && now > this.pendingT) this.leave("The conga leader didn't let you in. Rude.");
      else if (h.trail.room !== room) this.leave("The conga leader went somewhere else.");
      else this.maxLen = Math.max(this.maxLen, 1 + h.members.length);
    }
    if ((this.mode as Mode) === 0) {
      this.showCue(false);
      return;
    }
    const beat = congaBeat();
    const k = Math.floor((beat - 1) / 2);
    if (k !== this.drumIdx) {
      const tune = audio.congaAudible;
      if (this.drumIdx > -1e8 && !tune) audio.play("congaDrum", { x: p.x, y: p.y + 1, z: p.z }, { gain: 0.22 } as never);
      this.drumIdx = k;
      if (!tune && this.mode === 1 && k % 8 === 0 && this.o.npcs.pedestrians.congaFollowers + this.inF.size >= 3)
        audio.play("congaHey", { x: p.x, y: p.y + 1.6, z: p.z }, { gain: 0.18, pitch: 0.95 } as never);
    }
    const kick = Math.abs(Math.sin(beat * Math.PI * 0.5)) > 0.92;
    this.cue.classList.toggle("kick", kick);
    const n = this.mode === 1 ? 1 + this.roster.length + this.o.npcs.pedestrians.congaFollowers + this.countIn() : 0;
    const eEnds = E_ENDS.has(focusEId() ?? "");
    if (now >= this.flashUntil && (n !== this.cueN || eEnds !== this.cueE || this.cueText === "")) {
      this.cueN = n;
      this.cueE = eEnds;
      this.setCue(congaHint(n, eEnds, TOUCH));
    }
    this.showCue(true);
  }

  private lines: CongaLine[] = [];
  private npcHeads: { ped: unknown; x: number; y: number; z: number; seed: number }[] = [];
  private tuneLines(s: SimState): void {
    const net = this.o.net;
    const out = this.lines;
    let n = 0;
    const add = (id: string, x: number, y: number, z: number, room: string, mine: boolean, cnt: number) => {
      const l = out[n] ?? (out[n] = { id: "", x: 0, y: 0, z: 0, room: "", mine: false, n: 0 });
      l.id = id;
      l.x = x;
      l.y = y;
      l.z = z;
      l.room = room;
      l.mine = mine;
      l.n = cnt;
      n++;
    };
    const p = this.pos(s);
    if (this.mode === 1)
      add(`p:${net.selfId}:${this.run}`, p.x, p.y, p.z, this.room, true, 1 + this.roster.length + this.o.npcs.pedestrians.congaFollowers + this.countIn());
    for (const [id, h] of this.heads) {
      const r = net.remotes.map.get(id)?.cur;
      if (r) add(`p:${id}:${h.run}`, r.x, r.y, r.z, r.interior, this.mode === 3 && this.host === id, 1 + h.members.length);
    }
    if (!s.interior) {
      const k = this.o.npcs.pedestrians.congaHeads(p.x, p.z, 90, this.npcHeads);
      for (let i = 0; i < k; i++) {
        const h = this.npcHeads[i];
        add(`n:${h.seed}`, h.x, h.y, h.z, "", this.mode === 2 && h.ped === this.npcLeader, 10);
      }
    }
    out.length = n;
    audio.congaLines(out, s.interior?.id ?? "");
  }

  late(dt: number, camera: THREE.Camera): void {
    this.bubbles.update(dt, camera, innerWidth, innerHeight);
  }

  private onFoot(s: SimState): boolean {
    const p = s.player;
    if (s.interior) return p.mode === "inside" && (s.interior.seat ?? -1) < 0;
    return p.mode === "walk" && !p.pee;
  }
  private pos(s: SimState): { x: number; y: number; z: number; yaw: number } {
    return s.interior ?? s.player;
  }

  private canStart(s: SimState): boolean {
    if (!this.onFoot(s)) return false;
    const h = hourOfDay(s);
    const hh = ((h % 24) + 24) % 24;
    if (s.interior) {
      const lay = this.o.interiors.layout(s.interior.id);
      if (!lay) return false;
      if (lay.kind === "bar" || lay.kind === "club" || lay.kind === "cabin") return true;
      for (const sp of lay.spots) if (sp.act === "dance" && Math.hypot(sp.x - s.interior.x, sp.z - s.interior.z) < 6) return true;
      return false;
    }
    const p = s.player;
    const partyHour = hh >= 14 || hh < 4;
    if (partyHour) {
      for (const v of this.o.world.features.venues) {
        if (v.kind !== "bar" && v.kind !== "club") continue;
        if (Math.abs(v.door[0] - p.x) < 30 && Math.abs(v.door[1] - p.z) < 30 && Math.hypot(v.door[0] - p.x, v.door[1] - p.z) < 30) return true;
      }
    }
    if (hh >= 18 || hh < 4) {
      let n = 0;
      for (const b of this.o.npcs.bodies) if (b.kind === "person" && Math.abs(b.x - p.x) < 12 && Math.abs(b.z - p.z) < 12 && ++n >= 5) return true;
    }
    return false;
  }

  private whyNot(s: SimState): string | null {
    if (this.mode !== 0) return "you're already in one";
    if (!this.onFoot(s)) return s.interior ? "stand up first" : "on your own two feet";
    if (this.canStart(s)) return null;
    if (s.interior) return "not much of a party in here";
    const hh = ((hourOfDay(s) % 24) + 24) % 24;
    return hh >= 4 && hh < 14 ? "too early, try this afternoon" : "go to a bar, a club or a crowd";
  }

  private moveRoom(s: SimState, room: string): void {
    const p = this.pos(s);
    const net = this.o.net;
    this.o.npcs.pedestrians.leadConga(null);
    for (const f of this.inF.values()) f.back = true;
    if (this.roster.length && net.selfId) {
      this.sendLine("leave", [net.selfId, this.run]);
      this.run = (Math.random() * 1e6) | 0;
    }
    this.roster.length = 0;
    this.rosterT = 0;
    if (!this.canStart(s)) {
      this.stop("door");
      return;
    }
    this.room = room;
    this.lay(this.mine, p, room);
    this.stillT = 0;
    if (!room) {
      const peds = this.o.npcs.pedestrians;
      peds.pcOffset = 0;
      peds.pcMood = this.outdoorMood(s);
      peds.leadConga(this.myLine);
    }
    this.inT = 1;
    this.o.toast(room ? "💃 The dance floor looks at you hopefully." : "💃 New recruits wanted.", "good");
  }

  private start(s: SimState): void {
    if (!this.canStart(s)) return;
    const p = this.pos(s);
    this.mode = 1;
    this.run = (Math.random() * 1e6) | 0;
    this.roster.length = 0;
    this.rosterT = 0;
    this.room = s.interior?.id ?? "";
    this.begin();
    this.lay(this.mine, p, this.room);
    if (!this.room) {
      const peds = this.o.npcs.pedestrians;
      peds.pcOffset = 0;
      peds.pcMood = this.outdoorMood(s);
      peds.leadConga(this.myLine);
    }
    this.inT = 1.2;
    this.say(pick(START), p.x, p.y + 2.1, p.z, "You");
  }

  private begin(): void {
    this.t0 = performance.now();
    this.maxLen = 1;
    this.stillT = this.offT = this.lostT = 0;
    this.tvx = this.tvz = 0;
    this.settled = this.squeezing = false;
    this.heldT = 0;
    this.lastTX = NaN;
    this.combo = 0;
    this.drumIdx = -1e9;
  }

  private findJoin(s: SimState): boolean {
    if (this.mode !== 0 || !this.onFoot(s)) return false;
    const p = this.pos(s);
    const c = this.cand;
    c.kind = 0;
    let bd = JOIN_R;
    const room = s.interior?.id ?? "";
    if (!room) {
      const t = this.o.npcs.pedestrians.congaTail(p.x, p.z, JOIN_R);
      if (t) {
        bd = Math.hypot(t.x - p.x, t.z - p.z);
        c.kind = 2;
        c.x = t.x;
        c.z = t.z;
        c.d = t.d + GAP_P;
        c.leader = t.leader;
      }
    }
    const net = this.o.net;
    for (const [id, h] of this.heads) {
      if (h.members.length >= CONGA_MAX_PLAYERS || h.members.includes(net.selfId)) continue;
      const tailId = h.members.length ? h.members[h.members.length - 1] : id;
      const r = net.remotes.map.get(tailId)?.cur;
      if (!r || r.interior !== room) continue;
      const d = Math.hypot(r.x - p.x, r.z - p.z);
      if (d < bd) {
        bd = d;
        c.kind = 3;
        c.x = r.x;
        c.z = r.z;
        c.host = id;
        c.run = h.run;
        c.n = h.members.length;
      }
    }
    return c.kind !== 0;
  }

  private join(s: SimState): void {
    const c = this.cand;
    const p = this.pos(s);
    this.room = s.interior?.id ?? "";
    this.begin();
    if (c.kind === 2) {
      this.mode = 2;
      this.npcLeader = c.leader;
      this.myD = c.d;
      this.say(pick(WELCOME), c.x, p.y + 2.05, c.z);
    } else if (c.kind === 3) {
      this.mode = 3;
      this.host = c.host;
      this.hostRun = c.run;
      this.myD = (c.n + 1) * GAP_P;
      this.confirmed = false;
      this.pendingT = performance.now() + 4000;
      this.sendLine("join", [c.host, c.run]);
      const nick = this.o.net.remotes.map.get(c.host)?.nick ?? "them";
      this.o.toast(`💃 You join ${nick}'s conga line.`);
    }
  }

  private sendLine(op: "join" | "leave", data: number[]): void {
    this.resend = this.o.net.sendQuest(op, CONGA_QID, data) ? null : { op, data, until: performance.now() + RESEND_MS };
  }

  private leave(msg: string): void {
    if (this.mode < 2) return;
    if (this.mode === 3 && this.o.net.selfId) this.sendLine("leave", [this.host, this.hostRun]);
    this.o.commands.push({ type: "conga", a: "end", led: false, len: this.maxLen, secs: (performance.now() - this.t0) / 1000 });
    this.mode = 0;
    this.npcLeader = null;
    this.host = 0;
    this.confirmed = false;
    this.o.toast(msg);
  }

  private stop(why: "stop" | "still" | "door"): void {
    if (this.mode !== 1) return;
    this.mode = 0;
    const net = this.o.net;
    if (net.selfId) this.sendLine("leave", [net.selfId, this.run]);
    this.roster.length = 0;
    this.o.npcs.pedestrians.leadConga(null);
    let said = 0;
    for (const [spot, f] of this.inF) {
      f.back = true;
      if (said < 2 && Math.random() < 0.5) {
        said++;
        this.say(pick(LEAVE_STOP), f.x, f.y + 2.05, f.z);
      }
      void spot;
    }
    this.o.commands.push({ type: "conga", a: "end", led: true, len: this.maxLen, secs: (performance.now() - this.t0) / 1000 });
    if (why === "still") this.o.toast("💃 The conga line fizzles out.");
    else if (why === "door") this.o.toast("💃 You go through the door. The conga line does not.");
  }

  private target(out: number[]): boolean {
    if (this.mode === 2) {
      const q = this.tmp2;
      if (!this.o.npcs.pedestrians.congaTrailAt(this.npcLeader, this.myD, q)) return false;
      out[0] = q[0];
      out[1] = 0;
      out[2] = q[1];
      out[3] = q[2];
      return true;
    }
    if (this.mode === 3) {
      const h = this.heads.get(this.host);
      if (!h || h.trail.c === 0) return false;
      trailAt(h.trail, this.myD, out);
      return true;
    }
    return false;
  }

  private readonly joinToasts = new HeardLimit(2, 60);

  private receive(id: number, nick: string, op: string, data: unknown[]): void {
    const net = this.o.net;
    if (id === net.selfId) return;
    const host = data[0],
      run = data[1];
    if (typeof host !== "number" || typeof run !== "number") return;
    if (op === "roster" && host === id) {
      let h = this.heads.get(id);
      if (!h || h.run !== run) {
        const r = net.remotes.map.get(id)?.cur;
        if (!h) this.heads.set(id, (h = { run, members: [], seen: 0, trail: newTrail() }));
        h.run = run;
        h.trail.c = 0;
        if (r) this.lay(h.trail, r, r.interior);
      }
      h.seen = performance.now();
      h.members.length = 0;
      for (let i = 2; i < data.length; i++) if (typeof data[i] === "number") h.members.push(data[i] as number);
      if (this.mode === 3 && this.host === id) {
        const i = h.members.indexOf(net.selfId);
        if (i >= 0) {
          this.confirmed = true;
          this.myD = (i + 1) * GAP_P;
        } else if (this.confirmed) this.leave("You got squeezed out of the conga line.");
      }
      return;
    }
    if (op === "join" && this.mode === 1 && host === net.selfId && run === this.run) {
      if (this.roster.includes(id) || this.roster.length >= CONGA_MAX_PLAYERS) return;
      // must actually be at the tail
      const s = this.o.getState();
      const { map } = net.remotes;
      const last = map.get(this.roster.at(-1) ?? 0);
      const p = this.pos(s);
      const interior = s.interior?.id;
      const beside = (at: { x: number; z: number }): boolean => senderBeside(map, id, { x: at.x, z: at.z, interior }, JOIN_R + 3);
      if (![p, last?.cur, last?.samples?.at(-1)].some((at) => at && beside(at))) return;
      this.roster.push(id);
      this.rosterT = 0;
      if (this.joinToasts.ok(id)) this.o.toast(`💃 ${nick} joins your conga line!`, "good");
      return;
    }
    if (op === "leave") {
      if (host === id) {
        this.heads.delete(id);
        if (this.mode === 3 && this.host === id) this.leave("The conga leader called it, or went through a door: follow and join again.");
      } else if (this.mode === 1 && host === net.selfId && run === this.run) {
        const i = this.roster.indexOf(id);
        if (i >= 0) {
          this.roster.splice(i, 1);
          this.rosterT = 0;
        }
      }
    }
  }

  private outdoorMood(s: SimState): number {
    const h = hourOfDay(s);
    return isNightlife(h) ? 0.6 : isApres(h) ? 0.5 : h >= 18 ? 0.35 : h >= 12 ? 0.18 : 0.08;
  }

  private npcEvent(ev: "join" | "leave", b: Body, why: "joined" | "far" | "stop"): void {
    if (ev === "join") {
      if (Math.random() < 0.6) this.say(pick(JOIN_LINES), b.x, b.y + b.h + 0.3, b.z);
    } else if (Math.random() < (why === "far" ? 0.8 : 0.35)) this.say(pick(why === "far" ? LEAVE_FAR : LEAVE_STOP), b.x, b.y + b.h + 0.3, b.z);
  }

  ground(room: string): Ground | null {
    if (!room) return this.outdoors;
    const col = this.o.interiors.collider(room);
    return col && { collide: (pos, r) => inExitZone(col, pos.x, pos.z) || col.collide(pos, r), heightAt: (x, z) => col.floorAt(x, z) };
  }
  private readonly myLine = (d: number, out: number[]): boolean => trailAt(this.mine, d, out);
  private readonly outdoors: Ground = {
    collide: (pos, r) => this.o.world.collide(this.v.set(pos.x, pos.y, pos.z), r),
    heightAt: (x, z) => this.o.world.heightAt(x, z),
  };
  private lay(t: Trail, p: { x: number; y: number; z: number; yaw: number }, room: string): void {
    trailReset(t, p.x, p.y, p.z, room, p.yaw, this.ground(room));
  }
  private follow(t: Trail, p: { x: number; y: number; z: number; yaw: number }, room: string): void {
    trailFollow(t, p.x, p.y, p.z, room, p.yaw, this);
  }

  private shuffleUp(dt: number, off: number): void {
    let want = off + GAP_P;
    for (const f of this.inF.values()) {
      if (f.back) continue;
      f.d += Math.max(-SHUFFLE_UP * dt, Math.min(SHUFFLE_UP * dt, want - f.d));
      want += GAP_NPC;
    }
  }

  private countIn(): number {
    let n = 0;
    for (const f of this.inF.values()) if (!f.back) n++;
    return n;
  }

  private recruitIndoors(s: SimState, dt: number, n: number): void {
    this.inT -= dt;
    const cands = this.inCand.length;
    if (this.inT > 0 || dt <= 0) return;
    this.inT = 0.8 + Math.random() * 1.1;
    if (!cands || n >= CONGA_NPC_MAX) {
      this.inCand.length = this.inCandPos.length = 0;
      return;
    }
    const lay = this.o.interiors.layout(s.interior!.id);
    const h = hourOfDay(s);
    const mood = (lay?.kind === "club" || lay?.kind === "bar" || lay?.kind === "cabin" ? 0.75 : 0.35) * (isNightlife(h) || isApres(h) ? 1 : 0.6);
    const k = Math.floor(Math.random() * cands);
    const spot = this.inCand[k];
    const bonus = spot.act === "dance" ? 1.4 : 1;
    if (Math.random() < mood * bonus && !this.inF.has(spot)) {
      const x = this.inCandPos[k * 4],
        y = this.inCandPos[k * 4 + 1],
        z = this.inCandPos[k * 4 + 2];
      this.inF.set(spot, {
        x,
        y,
        z,
        yaw: this.inCandPos[k * 4 + 3],
        d: this.roster.length * GAP_P + GAP_P + n * GAP_NPC,
        phase: 0,
        speed: 0,
        seed: Math.random() * 10,
        back: false,
      });
      if (Math.random() < 0.6) this.say(pick(JOIN_LINES), x, y + 2.05, z);
    }
    this.inCand.length = this.inCandPos.length = 0;
  }

  private indoorNpc(spot: Spot, p: Pose, d: { x: number; y: number; z: number; yaw: number }, t: number): void {
    const s = this.o.getState();
    if (!s.interior) {
      this.inF.clear();
      return;
    }
    const f = this.inF.get(spot);
    if (!f) {
      if (this.mode !== 1 || !PARTY_ACTS.has(spot.act) || this.inCand.length >= 8) return;
      const dist = Math.hypot(d.x - this.tailX, d.z - this.tailZ);
      if (dist > 5.5 || Math.abs(d.y - s.interior.y) > 0.6) return;
      this.inCand.push(spot);
      this.inCandPos.push(d.x, d.y, d.z, d.yaw);
      return;
    }
    const dt = Math.min(0.1, this.dt);
    let tx: number,
      ty: number,
      tz: number,
      ty2 = f.yaw;
    if (f.back || this.mode !== 1) {
      f.back = true;
      tx = spot.x;
      tz = spot.z;
      ty = spot.y ?? 0;
    } else {
      trailAt(this.mine, f.d, this.tmp);
      tx = this.tmp[0];
      ty = this.tmp[1];
      tz = this.tmp[2];
      if (!Number.isNaN(this.tmp[3])) ty2 = this.tmp[3];
    }
    const dx = tx - f.x,
      dz = tz - f.z;
    const dist = Math.hypot(dx, dz);
    const cap = (f.back ? 1.3 : 2.8) * dt;
    const k = f.back ? 1 : 1 - Math.exp(-8 * dt);
    let mx = dx * k,
      mz = dz * k;
    const m = Math.hypot(mx, mz);
    if (m > cap) (mx *= cap / m), (mz *= cap / m);
    f.x += mx;
    f.z += mz;
    f.y += (ty - f.y) * Math.min(1, dt * 8);
    const sp = dt > 0 ? Math.hypot(mx, mz) / dt : 0;
    f.speed += (sp - f.speed) * Math.min(1, dt * 6);
    if (m > 0.004) f.yaw += angleDiff(f.yaw, Math.atan2(-mx, -mz)) * Math.min(1, dt * 8);
    else if (!f.back) f.yaw += angleDiff(f.yaw, ty2) * Math.min(1, dt * 4);
    if (f.back && dist < 0.08) {
      this.inF.delete(spot);
      return;
    }
    if (f.speed > 0.2) {
      f.phase = (f.phase + stridePhase(f.speed * dt, f.speed)) % (Math.PI * 200);
      walkPose(p, f.phase, f.speed);
    } else idlePose(p, t, 5, f.seed);
    if (!f.back) congaPose(p, false);
    p.cup = false;
    d.x = f.x;
    d.y = f.y;
    d.z = f.z;
    d.yaw = f.yaw;
  }

  private say(text: string, x: number, y: number, z: number, who?: string): void {
    this.bubbles.say(text, this.v.set(x, y, z), { small: true, seconds: 2.6, who });
  }

  private cueKeys = "";
  private setCue(raw: string): void {
    if (raw === this.cueText && keyLayout() === this.cueKeys) return;
    this.cueText = raw;
    this.cueKeys = keyLayout();
    this.cue.innerHTML = keyText(raw);
  }
  private showCue(on: boolean): void {
    if (on === this.cueOn) return;
    this.cueOn = on;
    this.cue.style.display = on ? "block" : "none";
    if (!on) this.cueText = "";
  }
  private flashT = 0;
  private flash(cls: "hit" | "miss", text: string): void {
    const el = this.cue;
    el.classList.remove("hit", "miss");
    el.classList.add(cls);
    el.dataset.f = text;
    this.setCue(`<i></i><b>${text}</b>`);
    this.flashUntil = performance.now() + 450;
    window.clearTimeout(this.flashT);
    this.flashT = window.setTimeout(() => {
      el.classList.remove(cls);
      this.cueText = "";
    }, 450);
  }
}
