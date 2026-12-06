/**
 * (conga) Conga lines you can join and start, outdoors and indoors, alone or with other players.
 *
 *   join   walk up to the tail of a conga line (NPC or player-led), E "Join the conga": you take the last pair
 *          of shoulders and the line steers you along its path (a breadcrumb trail of the head, like the NPC lines
 *          in src/npc/pedestrians.ts). Space right on the kick = a bonus (sim/conga.ts). E / Esc / walking off
 *          (strong input sideways / back, or Shift) leaves.
 *   start  E "Start a conga" at a party spot (near a bar / club in the afternoon or at night, the village square at
 *          night, a crowd, or indoors in a bar / club / on a dance floor). You lead at conga pace; partying NPCs
 *          near the tail hop on a few at a time (pedestrians.ts updatePlayerConga outdoors, the room's people via
 *          the life.npcFight chain indoors), up to ~14, and drop out when you drag them too far from where they
 *          joined. E / Esc stops, so does standing still for a while.
 *   net    other players join yours (and you theirs) over the quest relay, qid CONGA_QID ("congaline",
 *          src/net/protocol.ts validConga): the head sends the player roster as a heartbeat; members steer along
 *          the head's path as they see it. NPC followers are cosmetic, on the head's client only.
 *   wire   CONGA_EMOTE / CONGA_HEAD_EMOTE in the emote bits (src/player/emotes.ts congaPose) so everyone sees
 *          the hands-on-shoulders step and the kicks (on the shared wall-clock beat).
 *
 * main.ts: construct after police.attach (it chains net.emoteBits / avatar.emote / net.onQuest / life hooks),
 * steer() right after controls.sample() in the fixed-step loop, onKey() early in controls.onPress, update()
 * before interiors.frame(), late() after it (speech bubbles).
 */
import * as THREE from "three";
import type { Command, SimInput, SimState } from "../sim";
import { hourOfDay, TICK } from "../sim";
import type { World } from "../types";
import type { NpcSystem } from "../npc";
import type { Body } from "../npc/common";
import { isApres, isNightlife } from "../npc/common";
import { idlePose, stridePhase, walkPose } from "../npc/anim";
import { Bubbles } from "../npc/talk";
import type { Pose } from "../npc/rig";
import type { Net } from "../net";
import type { InteriorSystem } from "../interiors";
import type { Spot } from "../interiors/layout";
import { CONGA_MAX_PLAYERS, CONGA_QID } from "../net/protocol";
import { audio } from "../audio";
import { PRIORITY, registerAction } from "./actions";
import type { Avatar } from "./avatar";
import { CONGA_BPS, CONGA_EMOTE, CONGA_HEAD_EMOTE, congaBeat, congaClock, congaPose, emoteToBits } from "./emotes";
import type { CongaLine } from "../audio/congaMusic"; // (congamusic)

/** (conga) user feedback: the E "Start a conga" prompt showed up everywhere. Starting is on the emote wheel (Y) only. */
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
  /** (conga) the emote wheel: adds "Start a conga" */
  wheels?: { emoteExtras: { slot: (s: SimState) => import("../ui/radialWheel").WheelSlot; run: () => void }[] };
  toast: (text: string, kind?: "info" | "good" | "bad") => void;
}

/** gap behind the head / between player members (a bit more than the NPCs' 0.72 m: pushPlayer radius) */
const GAP_P = 0.85;
const GAP_NPC = 0.72;
/** trail crumbs (x, y, z) every TRAIL_STEP m */
const TRAIL_N = 128;
const TRAIL_STEP = 0.3;
const JOIN_R = 4;
/** head pace (x walk speed 3.0 outdoors / 2.4 indoors) */
const LEAD_PACE = 0.55;
/** standing still this long ends your conga */
const STILL_END = 12;
/** Space within this of the kick counts (s) */
const KICK_WIN = 0.14;
/** (congamusic) Space within this of the kick = "GREAT" (bonus fun) */
const KICK_GREAT = 0.05;
const HEAD_STALE_MS = 6500;
/** how long a refused join / leave is retried: a join is given up on after 4 s anyway, a head's leave after HEAD_STALE_MS */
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
const START = ["CONGA! Who's in?", "Everybody! Conga line! Now!", "Grab my shoulders, strangers!", "Conga time. This is not a drill."];
const pick = <T>(a: readonly T[]): T => a[Math.floor(Math.random() * a.length)];

/** a trail of a head (me or a remote player): crumbs newest at n, plus the head's live position */
interface Trail {
  a: Float32Array;
  n: number;
  /** crumbs written so far (caps at TRAIL_N) */
  c: number;
  hx: number;
  hy: number;
  hz: number;
  room: string;
}
const newTrail = (): Trail => ({ a: new Float32Array(TRAIL_N * 3), n: 0, c: 0, hx: 0, hy: 0, hz: 0, room: "" });

function trailReset(t: Trail, x: number, y: number, z: number, room: string): void {
  t.n = 0;
  t.c = 1;
  t.a[0] = t.hx = x;
  t.a[1] = t.hy = y;
  t.a[2] = t.hz = z;
  t.room = room;
}
function trailPush(t: Trail, x: number, y: number, z: number, room: string): void {
  if (t.c === 0 || room !== t.room || Math.abs(x - t.hx) + Math.abs(z - t.hz) > 6) return trailReset(t, x, y, z, room);
  t.hx = x;
  t.hy = y;
  t.hz = z;
  for (let guard = 0; guard < 8; guard++) {
    const i = t.n * 3;
    const lx = t.a[i],
      lz = t.a[i + 2];
    const d = Math.hypot(x - lx, z - lz);
    if (d < TRAIL_STEP) return;
    const k = TRAIL_STEP / d;
    t.n = (t.n + 1) % TRAIL_N;
    const j = t.n * 3;
    t.a[j] = lx + (x - lx) * k;
    t.a[j + 1] = t.a[i + 1] + (y - t.a[i + 1]) * k;
    t.a[j + 2] = lz + (z - lz) * k;
    if (t.c < TRAIL_N) t.c++;
  }
}
/** point `d` m back along the path from the head (out = [x, y, z, yaw]); the head itself if the trail is short */
function trailAt(t: Trail, d: number, out: number[]): void {
  let px = t.hx,
    py = t.hy,
    pz = t.hz,
    left = d;
  out[3] = NaN;
  for (let k = 0; k < t.c; k++) {
    const i = ((t.n - k + TRAIL_N) % TRAIL_N) * 3;
    const qx = t.a[i],
      qy = t.a[i + 1],
      qz = t.a[i + 2];
    const seg = Math.hypot(qx - px, qz - pz);
    if (seg > 1e-4) {
      if (seg >= left) {
        const u = left / seg;
        out[0] = px + (qx - px) * u;
        out[1] = py + (qy - py) * u;
        out[2] = pz + (qz - pz) * u;
        out[3] = Math.atan2(-(px - qx), -(pz - qz));
        return;
      }
      left -= seg;
      out[3] = Math.atan2(-(px - qx), -(pz - qz));
    }
    px = qx;
    py = qy;
    pz = qz;
  }
  out[0] = px;
  out[1] = py;
  out[2] = pz;
}

/** another player's conga line, from their roster heartbeats */
interface Head {
  run: number;
  members: number[];
  seen: number;
  trail: Trail;
}

/** an indoor NPC in our line (life.npcFight chain) */
interface InFollower {
  x: number;
  y: number;
  z: number;
  yaw: number;
  d: number;
  phase: number;
  speed: number;
  seed: number;
  /** walking back to its spot */
  back: boolean;
}

type Mode = 0 | 1 | 2 | 3; // none · leading · in an NPC line · in a player's line

export class CongaGlue {
  private mode: Mode = 0;
  private run = 0;
  /** leading: player members in order */
  private roster: number[] = [];
  private rosterT = 0;
  /** Debug / tests: a line led by this player does not end by itself for standing still (STILL_END). */
  holdStill = false;
  /** NPC line: its head (opaque pedestrians object) and my distance behind it */
  private npcLeader: unknown = null;
  private myD = 0;
  /** player line */
  private host = 0;
  private hostRun = 0;
  private confirmed = false;
  private pendingT = 0;
  /** a join / leave the shared quest budget refused: sent again each frame until it goes out or RESEND_MS passes */
  private resend: { op: "join" | "leave"; data: number[]; until: number } | null = null;
  private heads = new Map<number, Head>();
  /** my own path while leading (indoor followers + the tail point) */
  private mine = newTrail();
  private room = "";
  private t0 = 0;
  private maxLen = 1;
  private stillT = 0;
  private offT = 0;
  private lostT = 0;
  private tvx = 0;
  private tvz = 0;
  private lastTX = NaN;
  private lastTZ = 0;
  private tSpeed = 0;
  private dt = 0;
  // rhythm
  private combo = 0;
  private lastKickIdx = -1e9;
  private pressedIdx = -1e9;
  private drumIdx = -1e9;
  // join prompt candidate (reused)
  private cand = { kind: 0 as 0 | 2 | 3, x: 0, z: 0, d: 0, leader: null as unknown, host: 0, run: 0, n: 0 };
  // indoors
  private inF = new Map<Spot, InFollower>();
  private inCand: Spot[] = [];
  private inCandPos: number[] = [];
  private inT = 0;
  private tailX = 0;
  private tailZ = 0;
  private bubbles = new Bubbles(document.body);
  private cue: HTMLDivElement;
  private cueText = "";
  private cueOn = false;
  private cueN = -1;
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
    // (congamusic) the conga beat (poses, Space timing, the tune) runs on the server clock online, so every client's
    // line kicks and plays in the same phase; the wall clock offline / before the first server sample
    congaClock.now = () => {
      const t = o.net.remotes.serverNow();
      return o.net.client.isOnline && Math.abs(t - Date.now()) < 6 * 3600_000 ? t : Date.now();
    };

    // ---- E actions
    registerAction({
      id: "conga:leave",
      priority: PRIORITY.interior + 50, // above everything indoors and out: in a conga, E means "leave" / "stop"
      where: "both",
      label: () => (this.mode >= 2 ? "Leave the conga" : null),
      run: () => void this.leave("You let go of the shoulders in front. Freedom. Slightly sad freedom."),
    });
    // leading: doors, people, counters keep E (you can lead the line through a door: see moveRoom); E stops only when
    // nothing else is there. Q always stops (and Esc).
    registerAction({
      id: "conga:stop",
      priority: 140,
      label: () => (this.mode === 1 ? "Stop the conga" : null),
      run: () => void this.stop("stop"),
    });
    registerAction({
      id: "conga:stop:in",
      priority: PRIORITY.interior - 5,
      where: "indoors",
      label: () => (this.mode === 1 ? "Stop the conga" : null),
      run: () => void this.stop("stop"),
    });
    registerAction({
      id: "conga:stop:q",
      key: "Q",
      priority: PRIORITY.drive + 50, // above drinks / skis while you lead
      where: "both",
      label: () => (this.mode === 1 ? "Stop the conga" : null),
      run: () => void this.stop("stop"),
    });
    // (conga) the emote wheel (hold Y): start / stop, with the reason when it isn't possible here
    o.wheels?.emoteExtras.push({
      slot: (s) =>
        this.mode === 1
          ? { icon: "💃", label: "Stop the conga" }
          : this.mode >= 2
            ? { icon: "💃", label: "Leave the conga" }
            : { icon: "💃", label: "Start a conga", sub: this.whyNot(s) ?? "grab some shoulders" },
      run: () => {
        const s = o.getState();
        if (this.mode === 1) return this.stop("stop");
        if (this.mode >= 2) return void this.leave("You let go of the shoulders in front.");
        const why = this.whyNot(s);
        if (why) o.toast(`💃 No conga here: ${why}.`);
        else this.start(s);
      },
    });
    registerAction({
      id: "conga:join",
      priority: PRIORITY.quest - 10, // above chatting with NPCs (the tail is a person): you came here to conga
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
      at: (s) => (this.findJoin(s) ? { x: this.cand.x, z: this.cand.z } : null), // (prompt2) the tail you would grab
      run: (s) => (this.findJoin(s) ? void this.join(s) : false),
    });
    registerAction({
      id: "conga:start",
      priority: 140, // below doors / talking / pick-ups, above pee and snowball scooping
      label: (s) => (CONGA_E_START && this.mode === 0 && this.canStart(s) ? "Start a conga 💃" : null), // (conga) off: start from the emote wheel (Y)
      run: (s) => void this.start(s),
    });
    registerAction({
      id: "conga:start:in",
      priority: PRIORITY.interior - 5, // the room's own targets (counters, seats, people, the door) win
      where: "indoors",
      label: (s) => (CONGA_E_START && this.mode === 0 && this.canStart(s) ? "Start a conga 💃" : null), // (conga) off: start from the emote wheel (Y)
      run: (s) => void this.start(s),
    });

    // ---- wire: the pose for everyone else (chain the emote bits: wheels / pee / police)
    const prevBits = o.net.emoteBits;
    o.net.emoteBits = () =>
      this.mode !== 0 && this.onFoot(o.getState()) ? emoteToBits(this.mode === 1 ? CONGA_HEAD_EMOTE : CONGA_EMOTE) : (prevBits?.() ?? 0);
    // ---- quest relay
    const prevQ = o.net.onQuest;
    o.net.onQuest = (id, nick, op, qid, data) => {
      if (qid === CONGA_QID) this.receive(id, nick, op, data);
      else prevQ?.(id, nick, op, qid, data);
    };
    // ---- local figure: outdoors the avatar emote chain, indoors the room's player hook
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

  // ------------------------------------------------------------------ public

  /** true while in a conga line (leading or following) */
  get active(): boolean {
    return this.mode !== 0;
  }
  /** debug / tests */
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

  /** Space = kick on the beat, Esc = leave / stop. True when the key was used. */
  onKey(code: string): boolean {
    if (this.mode === 0) return false;
    const s = this.o.getState();
    if (!this.onFoot(s)) return false;
    if (code === "Escape") {
      if (this.mode === 1) this.stop("stop");
      else this.leave("You let go of the shoulders in front.");
      return true;
    }
    if (code !== "Space") return false;
    const beat = congaBeat();
    const idx = Math.round((beat - 1) / 2);
    if (idx === this.pressedIdx) return true; // one press per kick
    this.pressedIdx = idx;
    const err = Math.abs(beat - (idx * 2 + 1)) / CONGA_BPS;
    if (err <= KICK_WIN) {
      this.combo = idx === this.lastKickIdx + 1 ? this.combo + 1 : 1;
      this.lastKickIdx = idx;
      const great = err <= KICK_GREAT; // (congamusic) right on the snare: great, else good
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

  /** Fixed-step: steer the player along the line (members) / set the conga pace (head). Call after controls.sample(). */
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
    // target speed estimate (the line ahead moving)
    if (!Number.isNaN(this.lastTX)) {
      const k = 1 - Math.exp(-4 * TICK);
      this.tvx += ((out[0] - this.lastTX) / TICK - this.tvx) * k;
      this.tvz += ((out[2] - this.lastTZ) / TICK - this.tvz) * k;
    }
    this.lastTX = out[0];
    this.lastTZ = out[2];
    // walking off: strong input sideways / backwards (or Shift) for a moment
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
      this.leave("You break away from the conga line. Bold. Independent. A bit lonely.");
      return;
    }
    this.lostT = dist > 8 ? this.lostT + TICK : 0;
    if (this.lostT > 2.5) {
      this.leave("You lost the conga line. It goes on without you.");
      return;
    }
    const tv = Math.hypot(this.tvx, this.tvz);
    this.tSpeed = tv;
    const base = s.interior ? 2.4 : 3.0;
    const want = Math.min(3.3, dist > 0.06 ? tv + dist * 2.6 : 0);
    inp.run = false;
    inp.jump = false;
    if (want < 0.05) {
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

  /** Per frame (render): trails, recruiting, net, cue. Call before interiors.frame(). */
  update(dt: number, s: SimState): void {
    this.dt = dt;
    const now = performance.now();
    if (!s.interior && this.inF.size) this.inF.clear(); // indoor followers only live in their room
    const net = this.o.net;
    // remote heads: record their path (so joining picks up the path they already walked), forget stale ones
    for (const [id, h] of this.heads) {
      const r = net.remotes.map.get(id);
      if (!r || now - h.seen > HEAD_STALE_MS) {
        this.heads.delete(id);
        continue;
      }
      if (r.cur) trailPush(h.trail, r.cur.x, r.cur.y, r.cur.z, r.cur.interior);
    }
    this.tuneLines(s); // (congamusic) every line around gets its tune (audio/congaMusic.ts)
    const rs = this.resend;
    if (rs && (now > rs.until || net.sendQuest(rs.op, CONGA_QID, rs.data))) this.resend = null;
    if (this.mode === 0) {
      this.showCue(false);
      return;
    }
    const room = s.interior?.id ?? "";
    if (this.mode === 1 && room !== this.room && this.onFoot(s) && !s.blackout) {
      this.moveRoom(s, room); // (conga) led through a door: carry on in there if it's a party place, else end
      if ((this.mode as Mode) === 0) return this.showCue(false);
    }
    if (!this.onFoot(s) || room !== this.room || s.blackout) {
      if (this.mode === 1) this.stop(s.blackout ? "stop" : "door");
      else this.leave(room !== this.room ? "The conga line stays behind as you go through the door." : "You drop out of the conga line.");
      this.showCue(false);
      return;
    }
    const p = this.pos(s);
    if (this.mode === 1) {
      trailPush(this.mine, p.x, p.y, p.z, room);
      const sp = Math.hypot(s.player.vx, s.player.vz);
      this.stillT = sp < 0.25 ? this.stillT + dt : 0;
      if (this.stillT > STILL_END && !this.holdStill) {
        this.stop("still");
        return;
      }
      // roster: drop players who left the room / the game; heartbeat
      for (let i = this.roster.length - 1; i >= 0; i--) {
        const r = net.remotes.map.get(this.roster[i]);
        if (!r || !r.cur || r.cur.interior !== room) this.roster.splice(i, 1), (this.rosterT = 0);
      }
      this.rosterT -= dt;
      if (this.rosterT <= 0 && net.selfId) {
        this.rosterT = 2;
        // The roster is also the line's heartbeat (followers drop a head unseen for HEAD_STALE_MS): when the shared
        // quest budget says no, try again in a moment instead of in 2 s.
        if (!net.sendQuest("roster", CONGA_QID, [net.selfId, this.run, ...this.roster])) this.rosterT = 0.25;
      }
      const off = this.roster.length * GAP_P;
      const peds = this.o.npcs.pedestrians;
      peds.pcOffset = off;
      // indoors: the room's people; the tail point for candidates
      const nIn = this.countIn();
      if (room) {
        trailAt(this.mine, off + GAP_P + nIn * GAP_NPC, this.tmp);
        this.tailX = this.tmp[0];
        this.tailZ = this.tmp[2];
        this.recruitIndoors(s, dt, nIn);
      } else peds.pcMood = this.outdoorMood(s);
      this.maxLen = Math.max(this.maxLen, 1 + this.roster.length + (room ? nIn : peds.congaFollowers));
    } else if (this.mode === 2) {
      if (!this.o.npcs.pedestrians.congaTrailAt(this.npcLeader, this.myD, this.tmp2)) this.leave("The conga line dissolves into the night.");
    } else if (this.mode === 3) {
      const h = this.heads.get(this.host);
      if (!h) this.leave("The conga line you were in is gone.");
      else if (!this.confirmed && now > this.pendingT) this.leave("The head of the line didn't let you in. Rude.");
      else if (h.trail.room !== room) this.leave("The conga leader went somewhere else.");
      else this.maxLen = Math.max(this.maxLen, 1 + h.members.length);
    }
    if ((this.mode as Mode) === 0) {
      this.showCue(false);
      return;
    }
    // beat: a soft drum on each kick, the cue dot lights up
    const beat = congaBeat();
    const k = Math.floor((beat - 1) / 2);
    if (k !== this.drumIdx) {
      const tune = audio.congaAudible; // (congamusic) the tune has the beat (and the line's "hei!"): no extra drum / shouts
      if (this.drumIdx > -1e8 && !tune) audio.play("congaDrum", { x: p.x, y: p.y + 1, z: p.z }, { gain: 0.22 } as never);
      this.drumIdx = k;
      // the line shouts along now and then
      if (!tune && this.mode === 1 && k % 8 === 0 && this.o.npcs.pedestrians.congaFollowers + this.inF.size >= 3)
        audio.play("congaHey", { x: p.x, y: p.y + 1.6, z: p.z }, { gain: 0.18, pitch: 0.95 } as never);
    }
    const kick = Math.abs(Math.sin(beat * Math.PI * 0.5)) > 0.92;
    this.cue.classList.toggle("kick", kick);
    const n = this.mode === 1 ? 1 + this.roster.length + this.o.npcs.pedestrians.congaFollowers + this.countIn() : 0;
    if (now >= this.flashUntil && (n !== this.cueN || this.cueText === "")) {
      this.cueN = n;
      this.setCue(
        this.mode === 1
          ? `<i></i>Leading a conga (${n}) · <b>Space</b> on the kick · <b>Q</b> stop`
          : `<i></i>Conga! · <b>Space</b> on the kick · <b>E</b> leave`,
      );
    }
    this.showCue(true);
  }

  // (congamusic) the lines for the tune: yours, other players' (roster heartbeats) and the NPC lines in the street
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

  /** speech bubbles (after the camera / interiors frame) */
  late(dt: number, camera: THREE.Camera): void {
    this.bubbles.update(dt, camera, innerWidth, innerHeight);
  }

  // ------------------------------------------------------------------ start / join / leave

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
    // the square at night / any crowd in the evening
    if (hh >= 18 || hh < 4) {
      let n = 0;
      for (const b of this.o.npcs.bodies) if (b.kind === "person" && Math.abs(b.x - p.x) < 12 && Math.abs(b.z - p.z) < 12 && ++n >= 5) return true;
    }
    return false;
  }

  /** (conga) short reason you can't start a conga here (null = you can) */
  private whyNot(s: SimState): string | null {
    if (this.mode !== 0) return "you're already in one";
    if (!this.onFoot(s)) return s.interior ? "stand up first" : "on your own two feet, please";
    if (this.canStart(s)) return null;
    if (s.interior) return "not much of a party in here";
    const hh = ((hourOfDay(s) % 24) + 24) % 24;
    return hh >= 4 && hh < 14 ? "too early, find a bar this afternoon" : "go to a bar, a club or a crowd";
  }

  /** (conga) the head went through a door: the line continues in the new place if it's a party place, else it ends */
  private moveRoom(s: SimState, room: string): void {
    const p = this.pos(s);
    const net = this.o.net;
    // NPCs stay where they belong (outside: they wave you off; inside: they walk back to their spots)
    this.o.npcs.pedestrians.leadConga(false);
    for (const f of this.inF.values()) f.back = true;
    if (this.roster.length && net.selfId) {
      // players can't follow through the door automatically: they get a toast and can join again inside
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
    trailReset(this.mine, p.x, p.y, p.z, room);
    this.stillT = 0;
    if (!room) {
      const peds = this.o.npcs.pedestrians;
      peds.pcOffset = 0;
      peds.pcMood = this.outdoorMood(s);
      peds.leadConga(true);
    }
    this.inT = 1;
    this.o.toast(
      room
        ? "💃 You conga through the door. The line outside waves goodbye; the dance floor looks at you hopefully."
        : "💃 Out into the snow, still conga-ing. New recruits wanted.",
      "good",
    );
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
    trailReset(this.mine, p.x, p.y, p.z, this.room);
    if (!this.room) {
      const peds = this.o.npcs.pedestrians;
      peds.pcOffset = 0;
      peds.pcMood = this.outdoorMood(s);
      peds.leadConga(true);
    }
    this.inT = 1.2;
    this.say(pick(START), p.x, p.y + 2.1, p.z, "You");
  }

  private begin(): void {
    this.t0 = performance.now();
    this.maxLen = 1;
    this.stillT = this.offT = this.lostT = 0;
    this.tvx = this.tvz = 0;
    this.lastTX = NaN;
    this.combo = 0;
    this.drumIdx = -1e9;
  }

  /** The best line to join from where you stand (fills this.cand). */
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
      this.o.toast(`💃 You join ${nick}'s conga line. Hands on shoulders. Space on the kick.`);
    }
  }

  /** A join or leave that must not get lost: when the shared quest budget says no, update() sends it again. A newer one
   * replaces an older one still waiting (a leave after a join that never went out). */
  private sendLine(op: "join" | "leave", data: number[]): void {
    this.resend = this.o.net.sendQuest(op, CONGA_QID, data) ? null : { op, data, until: performance.now() + RESEND_MS };
  }

  /** member: leave the line */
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

  /** head: end the line */
  private stop(why: "stop" | "still" | "door"): void {
    if (this.mode !== 1) return;
    this.mode = 0;
    const net = this.o.net;
    if (net.selfId) this.sendLine("leave", [net.selfId, this.run]);
    this.roster.length = 0;
    this.o.npcs.pedestrians.leadConga(false);
    // indoor followers walk back to their spots, a few say something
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
    if (why === "still") this.o.toast("💃 The conga line fizzles out. Everybody stands around awkwardly, then goes back to their drinks.");
    else if (why === "door") this.o.toast("💃 You go through the door. The conga line does not. It's over.");
  }

  // ------------------------------------------------------------------ following

  /** where I should be right now (out = [x, y, z, yaw]); false = nowhere (leading / not in a line) */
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

  // ------------------------------------------------------------------ net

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
        if (r) trailReset(h.trail, r.x, r.y, r.z, r.interior);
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
      // must actually be at the tail (as we see them)
      const s = this.o.getState();
      const r = net.remotes.map.get(id)?.cur;
      if (!r || r.interior !== (s.interior?.id ?? "")) return;
      const tail = this.roster.length ? (net.remotes.map.get(this.roster[this.roster.length - 1])?.cur ?? null) : null;
      const p = this.pos(s);
      const tx = tail ? tail.x : p.x,
        tz = tail ? tail.z : p.z;
      if (Math.hypot(r.x - tx, r.z - tz) > JOIN_R + 3 && Math.hypot(r.x - p.x, r.z - p.z) > JOIN_R + 3) return;
      this.roster.push(id);
      this.rosterT = 0;
      this.o.toast(`💃 ${nick} joins your conga line!`, "good");
      return;
    }
    if (op === "leave") {
      if (host === id) {
        // the head ended it
        this.heads.delete(id);
        if (this.mode === 3 && this.host === id)
          this.leave("The conga leader called it (or went through a door: follow and join again). High-fives all round.");
      } else if (this.mode === 1 && host === net.selfId && run === this.run) {
        const i = this.roster.indexOf(id);
        if (i >= 0) {
          this.roster.splice(i, 1);
          this.rosterT = 0;
        }
      }
    }
  }

  // ------------------------------------------------------------------ NPCs

  private outdoorMood(s: SimState): number {
    const h = hourOfDay(s);
    return isNightlife(h) ? 0.6 : isApres(h) ? 0.5 : h >= 18 ? 0.35 : h >= 12 ? 0.18 : 0.08;
  }

  private npcEvent(ev: "join" | "leave", b: Body, why: "joined" | "far" | "stop"): void {
    if (ev === "join") {
      if (Math.random() < 0.6) this.say(pick(JOIN_LINES), b.x, b.y + b.h + 0.3, b.z);
    } else if (Math.random() < (why === "far" ? 0.8 : 0.35)) this.say(pick(why === "far" ? LEAVE_FAR : LEAVE_STOP), b.x, b.y + b.h + 0.3, b.z);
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
    if (!cands || n >= 14) {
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

  /** life.npcFight chain: our indoor followers' pose + position (last word), candidates near the tail */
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
      // slots after the head and the players; ease toward it if somebody ahead dropped out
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
    if (m > 0.004) f.yaw += angDiff(f.yaw, Math.atan2(-mx, -mz)) * Math.min(1, dt * 8);
    else if (!f.back) f.yaw += angDiff(f.yaw, ty2) * Math.min(1, dt * 4);
    if (f.back && dist < 0.08) {
      this.inF.delete(spot);
      return; // home: the room's own pose takes over next frame
    }
    if (f.speed > 0.2) {
      f.phase = (f.phase + stridePhase(f.speed * dt, f.speed)) % (Math.PI * 200);
      walkPose(p, f.phase, f.speed);
    } else idlePose(p, t, 0, f.seed);
    if (!f.back) congaPose(p, false);
    p.cup = false;
    d.x = f.x;
    d.y = f.y;
    d.z = f.z;
    d.yaw = f.yaw;
  }

  // ------------------------------------------------------------------ bits

  private say(text: string, x: number, y: number, z: number, who?: string): void {
    this.bubbles.say(text, this.v.set(x, y, z), { small: true, seconds: 2.6, who });
  }

  private setCue(html: string): void {
    if (html === this.cueText) return;
    this.cueText = html;
    this.cue.innerHTML = html;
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

const angDiff = (a: number, b: number): number => {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
};
