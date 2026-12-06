/**
 * (barfight) Bar fights in walkable interiors (bars, clubs, restaurants).
 *
 * The interior NPCs (life.ts, drawn from layout spots) get Body proxies so the outdoor brawl engine
 * (src/npc/fight.ts: momentum knockback, staggers, ragdoll falls, getting up, fighting back, friends
 * joining in) runs unchanged on them inside the room's collider. On top of that, the room reacts:
 * bystanders back off or cheer ("Tappelu!"), the bartender shouts, and after a few seconds the bouncer
 * (or the bartender where there is none) marches over, grabs you and carries you out (the sim does the
 * carrying and the throw: sim/brawl.ts eject / stepEject / throwOut). Glasses on nearby tables fly and
 * shatter when someone goes down next to them.
 *
 * Plumbing: InteriorSystem owns one BarFight (reset on every room change, update() each frame before
 * the NPCs are posed); life.ts calls npcHook / playerHook for the last word on poses; the player's
 * swings reach attack() through src/player/brawl.ts (IndoorBrawl).
 */
import * as THREE from "three";
import { Brawl, type AttackKind, type AttackResult, type PlayerHit } from "../npc/fight";
import { FallAnim, type FallInput } from "../npc/ragdoll";
import type { Body, Ctx } from "../npc/common";
import { resetPose, type Look, type Pose } from "../npc/rig";
import { crashPose, stridePhase, walkPose } from "../npc/anim";
import { angDiff } from "../npc/rng";
import { playFx } from "../npc/fightfx";
import { audio } from "../audio";
import type { AttackMod } from "../combat/weapons";
import type { Command, SimState } from "../sim/types";
import type { BrawlState } from "../sim/brawl";
import { downGetUp } from "../sim/fall";
import type { Collider, InteriorLayout, Spot } from "./layout";
import { PRIORITY, registerAction } from "../player/actions";
import { remoteFightPose } from "../combat/remotePose"; // (fight2)
import { localFightPose } from "../combat/localPose"; // (fight2)
import type { MoveId } from "../combat/moves"; // (fight2)

/** venue kinds where a fight can start (mirrors sim/brawl.ts FIGHT_KINDS) */
const FIGHT_KINDS = new Set(["bar", "club", "restaurant"]);
/** seconds from the first blow until the bouncer / bartender comes over */
const EJECT_AFTER = { bouncer: 3.5, staff: 5.5 };
const STAFF = new Set(["bartender", "bouncer", "waiter", "chef", "barista", "DJ"]);
const DRUNK: Record<string, number> = {
  regular: 0.65,
  clubber: 0.7,
  dancer: 0.55,
  skier: 0.45,
  local: 0.5,
  patron: 0.3,
  "darts local": 0.6,
  "arm wrestler": 0.6,
  VIP: 0.4,
  "toilet queue": 0.5,
  "hungry skier": 0.35,
};
const CHEER = ["Tappelu! Tappelu!", "TAPPELU!", "Ooooh!", "Get him!", "Not the jukebox!", "Kuvaa! Film it!"];
const BACK_OFF = ["Whoa whoa whoa!", "Not my beer!", "I'm out.", "Hey, careful!"];
const BARTENDER = ["Hei! Ei täällä! (Not in here!)", "OI! Take it outside!", "That's it. Security!"];
const GRAB = ["ULOS! (OUT!)", "Right. Out you go.", "Party's over, tough guy."];
/** (barfix) a first-contact shove indoors is a warning: the person stays "warned" this long (s); the next hit is real */
export const WARN_S = 25;
const WARNED = ["Hey! Watch it.", "Oi. Personal space?", "Easy, mate.", "Did you just shove me?", "Rude."];
const WARNED_STAFF = ["Hands off. That's your one warning.", "Do that again and you're out.", "Careful. I'm working here."];
const WIN: FallInput = { vx: 0, vz: 0, air: 0, lieYaw: 0, back: true, getUp: -1, roll: false, nx: 0, ny: 1, nz: 0 };

interface IBody extends Body {
  spot: Spot;
  staff: boolean;
  look: Look | null;
  /** where life.ts would draw it this frame (home) */
  hx: number;
  hz: number;
  hy: number;
  hyaw: number;
  /** walking back to the spot after a fight */
  back: boolean;
  wph: number;
  cheer: boolean;
  /** enforcer: "come" walking over, "carry" holding the player */
  job: "" | "come" | "carry";
  stuck: number;
  wasDown: boolean;
}

/** What src/player/brawl.ts needs to swing indoors. */
export interface IndoorBrawl {
  canFight(s: SimState): boolean;
  aim(s: SimState): void;
  attack(
    kind: AttackKind,
    x: number,
    z: number,
    yaw: number,
    miss: boolean,
    mod: AttackMod | null,
    opt?: { move?: MoveId; sweep?: import("../combat/hit").SweepHit | null; warn?: boolean },
  ): AttackResult & { warned?: boolean };
  /** (barfix) may the next plain punch / shove be a warning shove? (not in a fight, not hit lately, target not warned) */
  softOk?(s: SimState, remote: boolean): boolean;
  /** (fight2) the people in the room (interior-local), for the limb sweep */
  readonly targets?: readonly Body[];
  /** (fight2) the player's swing / guard for the room's fighters (src/npc/fight.ts playerSwing) */
  readonly brawlRef?: Brawl;
  /** players traded blows in here (multiplayer): the room reacts like to any other fight; (barfix) mine = false: we were only hit */
  notice(mine?: boolean): void;
}

export interface BarFightHooks {
  push(cmd: Command): void;
  say(text: string, x: number, y: number, z: number, who?: string): void;
  /** a seat has somebody on it */
  seatTaken(i: number): boolean;
  /** (throw) the room's normal E prompt (raw HTML), shown alongside "Hold E: grab the chair" outside a fight */
  basePrompt?(s: SimState): string;
}

interface Flying {
  mesh: THREE.Mesh;
  vx: number;
  vy: number;
  vz: number;
  t: number;
  shard: boolean;
}

const GLASS_GEO = new THREE.CylinderGeometry(0.04, 0.035, 0.13, 7);
const SHARD_GEO = new THREE.TetrahedronGeometry(0.025);
const GLASS_MAT = new THREE.MeshLambertMaterial({ color: "#e8b830", transparent: true, opacity: 0.85 });
const SHARD_MAT = new THREE.MeshLambertMaterial({ color: "#dfeef5", transparent: true, opacity: 0.9 });

export class BarFight implements IndoorBrawl {
  private brawl = new Brawl();
  private bodies = new Map<Spot, IBody>();
  private list: IBody[] = [];
  private lay: InteriorLayout | null = null;
  private col: Collider | null = null;
  private kind = "";
  /** seconds since the fight started (-1 = no fight) */
  private fightT = -1;
  private quietT = 0;
  private enforcer: IBody | null = null;
  /** (barfix) what the player did in this fight ("" = nothing: only on the receiving end, the staff leave them be) */
  private guilty = "";
  /** (barfix) warned with a shove: body -> room time until which the next hit on them is real */
  private warned = new Map<Body, number>();
  /** (barfix) room time the player was last hit (a hit back is never a warning) */
  private lastHurt = -99;
  /** (barfix) who aim() turned to */
  private aimed: Body | null = null;
  private time = 0;
  private dt = 0;
  private s: SimState | null = null;
  private yelled = false;
  private pFall: FallAnim | null = null;
  private pPrevDown = 0;
  private flying: Flying[] = [];
  readonly group = new THREE.Group();
  /** debug / tests (window.__levi.interiors.fight.debug()) */
  readonly stats = { hits: 0, playerHits: 0, ejects: 0, glasses: 0 };
  private world = {
    collide: (pos: { x: number; z: number }, r: number) => this.col?.collide(pos, r) ?? false,
    heightAt: (x: number, z: number) => this.col?.floorAt(x, z) ?? 0,
    normalAt: (_x: number, _z: number, out: THREE.Vector3) => out.set(0, 1, 0),
  };
  private ctx = {
    world: this.world,
    bodies: [] as Body[],
    time: 0,
    dt: 0,
    hour: 20,
    px: 0,
    py: 0,
    pz: 0,
    pyaw: 0,
    pmode: "walk",
    say: (text: string, x: number, y: number, z: number) => this.o.say(text, x, y, z),
  };

  constructor(private o: BarFightHooks) {
    this.group.name = "barfight";
    this.brawl.onPlayerHit = (h) => this.playerHit(h);
    this.brawl.onLand = (b) => {
      audio.play("tumble", { x: b.x, y: b.y, z: b.z }, { gain: 0.7 });
    };
    // mid-fight: E next to a free chair / bar stool picks it up (the "chair" weapon, src/combat/weapons.ts)
    // (throw) outside a fight too: hold E (a tap still sits down / does the room's usual thing)
    const grab = (s: SimState, c: Command[]): boolean => {
      const i = this.chairNear(s);
      if (i < 0) return false;
      const calm = !this.fighting;
      this.grabbed.add(i);
      this.onGrab?.(i);
      c.push({
        type: "crime",
        cmd: { a: "take", w: "chair", text: calm ? "You pick up a chair. The bartender stops polishing a glass." : "You grab a chair. Very wrestling." },
      });
      if (calm) {
        const bt = this.list.find((b) => b.spot.role === "bartender" || b.spot.role === "bouncer");
        if (bt) this.say(bt, pick(["Put. The chair. Down.", "Hei! That's a chair, not a weapon.", "Don't even think about it."]));
      }
      return true;
    };
    registerAction({
      id: "barfight:chair",
      priority: PRIORITY.interior + 20,
      where: "indoors",
      raw: true,
      label: (s) => (this.chairNear(s) < 0 ? null : this.fighting ? "<b>E</b>: Grab the chair" : (this.o.basePrompt?.(s) ?? "")),
      run: (s, c) => (this.fighting ? grab(s, c) : false),
      holdLabel: (s) => (!this.fighting && this.chairNear(s) >= 0 ? "Grab the chair" : null),
      hold: (s, c) => void grab(s, c),
    });
  }

  private grabbed = new Set<number>();
  /** (throw) a chair / stool was picked up (seat index): src/player/throwables.ts hides it in the room */
  onGrab: ((seat: number) => void) | null = null;
  /** A free chair / stool within reach (index into the layout's seats), else -1. ((throw) outside fights too) */
  private chairNear(s: SimState): number {
    const it = s.interior;
    if (!this.lay || !it || !this.canFight(s) || s.crime?.weapon || s.carry?.hand || (s.brawl?.downT ?? 0) > 0) return -1;
    let best = -1,
      bd = 1.3;
    this.lay.seats.forEach((st, i) => {
      if ((st.type !== "chair" && st.type !== "stool") || this.grabbed.has(i) || this.o.seatTaken(i)) return;
      const d = Math.hypot(st.x - it.x, st.z - it.z);
      if (d < bd) {
        bd = d;
        best = i;
      }
    });
    return best;
  }

  private get c(): Ctx {
    return this.ctx as unknown as Ctx;
  }

  /** A new room (or none): forget everything. */
  reset(lay: InteriorLayout | null, col: Collider | null): void {
    this.lay = lay;
    this.col = col;
    this.kind = lay?.kind ?? "";
    this.bodies.clear();
    this.list.length = 0;
    this.ctx.bodies.length = 0;
    for (const b of this.brawl["list"] as Body[]) b.fight = null;
    this.brawl.update(this.c); // drops the cleared bodies
    this.fightT = -1;
    this.enforcer = null;
    this.guilty = ""; // (barfix)
    this.warned.clear(); // (barfix)
    this.lastHurt = -99;
    this.yelled = false;
    this.pFall = null;
    this.grabbed.clear();
    for (const f of this.flying) f.mesh.removeFromParent();
    this.flying.length = 0;
  }

  get fighting(): boolean {
    return this.fightT >= 0;
  }

  canFight(s: SimState): boolean {
    return !!this.lay && FIGHT_KINDS.has(this.kind) && s.player.mode === "inside" && !!s.interior && s.interior.seat < 0 && !s.brawl?.eject;
  }

  // ------------------------------------------------------------------ bodies (life.ts hooks)

  private bodyFor(spot: Spot, look: Look | null): IBody {
    let b = this.bodies.get(spot);
    if (!b) {
      const staff = STAFF.has(spot.role);
      const sc = look?.scale ?? 1;
      b = {
        spot,
        staff,
        look,
        x: spot.x,
        y: spot.y ?? 0,
        z: spot.z,
        yaw: spot.yaw,
        r: 0.3 * (look?.bulk ?? 1),
        h: 1.75 * sc,
        role: staff ? "bartender" : "partier",
        // staff never "fight back" through the brawl engine: the enforcer logic below takes over
        kind: "person",
        drunk: staff ? 0 : (DRUNK[spot.role] ?? 0.4),
        fight: null,
        friends: null,
        hx: spot.x,
        hz: spot.z,
        hy: spot.y ?? 0,
        hyaw: spot.yaw,
        back: false,
        wph: 0,
        cheer: false,
        job: "",
        stuck: 0,
        wasDown: false,
      };
      this.bodies.set(spot, b);
    }
    return b;
  }

  /** Friends: patrons sharing a table / standing together (spots within 1.7 m), staff excluded. */
  private linkFriends(): void {
    for (const b of this.list) {
      if (b.staff) continue;
      b.friends = this.list.filter((o) => o !== b && !o.staff && Math.hypot(o.spot.x - b.spot.x, o.spot.z - b.spot.z) < 1.7);
    }
  }

  /**
   * life.ts: an NPC was posed at d. While fighting / walking back / carrying the player, the body
   * decides where it is and what pose it's in; otherwise the body follows the spot.
   */
  npcHook = (spot: Spot, p: Pose, d: { x: number; y: number; z: number; yaw: number }, t: number, look: Look): void => {
    if (!this.lay) return;
    const b = this.bodyFor(spot, look);
    b.look = look;
    b.hx = d.x;
    b.hz = d.z;
    b.hy = d.y;
    b.hyaw = d.yaw;
    if (b.fight) {
      this.brawl.pose(b, p, t);
      d.x = b.x;
      d.y = b.y;
      d.z = b.z;
      d.yaw = b.yaw;
      return;
    }
    if (b.job) {
      walkPose(p, b.wph, b.job === "carry" ? 2.2 : 3.2);
      p.expr = 1;
      if (b.job === "carry") {
        // one arm round the player's legs on the shoulder, the other pointing at the door
        p.shL = 2.3;
        p.elbowL = 1.6;
        p.armOutL = 0.15;
        p.shR = 1.3;
        p.elbowR = 0.2;
        p.armOutR = 0.3;
      } else {
        p.shL = p.shR = 1.0;
        p.elbowL = p.elbowR = 1.4;
        p.torsoPitch = 0.2;
      }
      d.x = b.x;
      d.y = this.world.heightAt(b.x, b.z);
      d.z = b.z;
      d.yaw = b.yaw;
      return;
    }
    if (b.back) {
      walkPose(p, b.wph, 1.2);
      d.x = b.x;
      d.y = this.world.heightAt(b.x, b.z);
      d.z = b.z;
      d.yaw = b.yaw;
      return;
    }
    if (b.cheer) {
      // fists in the air, bouncing
      const k = Math.abs(Math.sin(t * 6 + spot.x));
      p.shL = 2.5 + k * 0.4;
      p.elbowL = 0.6;
      p.armOutL = 0.3;
      if (spot.act !== "sit") {
        p.shR = 2.3 + (1 - k) * 0.5;
        p.elbowR = 0.7;
        p.armOutR = 0.3;
      }
      p.expr = 1;
      p.headPitch = -0.15;
      if (spot.act !== "sit") d.y += k * 0.05;
    }
    b.x = d.x;
    b.z = d.z;
    b.y = d.y;
    b.yaw = d.yaw;
  };

  /**
   * life.ts: the local player's pose layer. Swings, guard, knockdowns (the shared ragdoll) and being
   * carried out. Returns true when the pose should be shown as is (no smoothing).
   */
  playerHook = (p: Pose, d: { x: number; y: number; z: number; yaw: number }, t: number, look: Look): boolean => {
    const s = this.s;
    const b = s?.brawl;
    if (!s || !b || !this.lay) return false;
    if (!b.eject && b.downT <= 0 && (s.interior?.seat ?? -1) >= 0) return false;
    if (b.eject) {
      carriedPose(p, t); // (mpsync) shared with remote players being carried out
      d.x += Math.sin(d.yaw) * 0.25;
      d.z += Math.cos(d.yaw) * 0.25;
      this.pFall = null;
      return true;
    }
    if (b.downT > 0) {
      if (!this.pFall || b.downT > this.pPrevDown + 0.05) {
        if (!this.pFall) this.pFall = new FallAnim(d.yaw, Math.random(), null);
        this.pFall.kick(Math.min(4, Math.hypot(s.player.vx, s.player.vz) * 0.6 + 1));
      }
      this.pPrevDown = b.downT;
      WIN.vx = s.player.vx;
      WIN.vz = s.player.vz;
      WIN.lieYaw = d.yaw;
      WIN.back = b.downBack ?? true;
      WIN.hands = !!b.downHands;
      const up = downGetUp(b.downTotal);
      WIN.getUp = b.downT < up ? 1 - b.downT / up : -1;
      this.pFall.update(Math.min(0.1, this.dt), WIN);
      this.pFall.apply(p, d.yaw, look.scale ?? 1, t);
      return true;
    }
    this.pFall = null;
    this.pPrevDown = 0;
    if (b.swing || b.dodge || (b.guard ?? 0) > 0.05 || b.react || (b.calm < 2.5 && this.fighting)) swingPose(p, b, t); // (fight2) guard / dodge / reactions too
    return false;
  };

  /** Remote player in this room (wire flags: swing bits / knocked down / (mpsync) 32 = being carried out). */
  remoteHook(flags: number, p: Pose, t: number, id = -1): void {
    if (flags & 32) {
      carriedPose(p, t);
      return;
    }
    if (flags & 32768) {
      crashPose(p, flags & 2 ? 1 : 0, t, flags & 64 ? 0.6 : 0.2);
      return;
    }
    if (id >= 0 && remoteFightPose(id, flags, p, t, true) != null) return; // (fight2) the real move / guard
    const code = (flags & 8192 ? 1 : 0) | (flags & 16384 ? 2 : 0);
    if (code) {
      const k = Math.min(1, ((t * 4) % 1) * 2);
      p.shL = 1.1;
      p.elbowL = 2.0;
      if (code === 3) {
        p.shL = p.shR = 1.5;
        p.elbowL = p.elbowR = 0.3 + k;
        p.torsoPitch = 0.2;
      } else {
        p.shR = 1.55;
        p.elbowR = 0.15 + k * 0.6;
        p.torsoYaw = code === 2 ? -0.8 : -0.4;
      }
      p.expr = 1;
    }
  }

  // ------------------------------------------------------------------ per frame

  /** Before the NPCs are posed (InteriorSystem.frame). activeSpots = who is in the room right now. */
  update(dt: number, s: SimState, active: readonly Spot[]): void {
    this.s = s;
    this.dt = dt;
    this.time += dt;
    const it = s.interior;
    if (!this.lay || !it || !this.col) return;
    const b = s.brawl;
    // bodies of the people present (keep ones that are mid-fight even if their spot "left")
    this.list.length = 0;
    for (const sp of active) {
      const bd = this.bodies.get(sp);
      if (bd) this.list.push(bd);
    }
    if (this.list.length !== this.ctx.bodies.length) this.linkFriends();
    this.ctx.bodies.length = 0;
    for (const bd of this.list) this.ctx.bodies.push(bd);
    const c = this.ctx;
    c.time = this.time;
    c.dt = dt;
    c.px = it.x;
    c.pz = it.z;
    c.py = it.y;
    c.pyaw = it.yaw;
    this.brawl.playerDown = !b || b.downT > 0 || !!b.eject || it.seat >= 0;
    if (dt > 0) this.brawl.update(this.c);

    for (const bd of this.list) {
      const f = bd.fight;
      // glasses fly when somebody hits the floor next to a table
      const down = !!f && (f.mode === "down" || f.mode === "air");
      if (down && !bd.wasDown) this.spill(bd.x, bd.z, f!.vx, f!.vz);
      bd.wasDown = down;
      if (f && bd.staff && (f.mode === "angry" || f.mode === "flee")) bd.fight = null; // staff don't brawl: they throw you out
      if (bd.fight) {
        bd.back = true;
        continue;
      }
      if (bd.job) continue;
      if (bd.back) {
        // walk back to the spot (or the seat)
        const dx = bd.hx - bd.x,
          dz = bd.hz - bd.z;
        const dd = Math.hypot(dx, dz);
        if (dd < 0.12 || dt <= 0) {
          if (dd < 0.12) bd.back = false;
          continue;
        }
        const step = Math.min(dd, 1.3 * dt);
        bd.x += (dx / dd) * step;
        bd.z += (dz / dd) * step;
        bd.yaw += angDiff(bd.yaw, Math.atan2(-dx, -dz)) * Math.min(1, dt * 8);
        bd.wph = (bd.wph + stridePhase(step, 1.2)) % (Math.PI * 200);
        if (dd < 0.5) bd.yaw += angDiff(bd.yaw, bd.hyaw) * Math.min(1, dt * 6);
      }
    }

    // the fight as a whole: started by a blow (attack / playerHit), over once it's been quiet a while
    if (this.fightT >= 0) {
      this.fightT += dt;
      const busy = this.list.some((q) => q.fight && q.fight.mode !== "flee") || (b && (b.calm < 3 || b.downT > 0 || b.eject));
      this.quietT = busy ? 0 : this.quietT + dt;
      if (this.quietT > 6 && !this.enforcer?.job) this.calmDown();
      else this.runEnforcer(s, dt);
    }
    this.stepFlying(dt);
  }

  /** The first blow of a fight: the room reacts. */
  private kickoff(): void {
    if (this.fightT >= 0) {
      this.quietT = 0;
      return;
    }
    this.fightT = 0;
    this.quietT = 0;
    this.guilty = ""; // (barfix) set by the caller when it was the player's doing
    this.yelled = false;
    const it = this.s?.interior;
    if (!it) return;
    let cheerer: IBody | null = null;
    for (const b of this.list) {
      if (b.fight || b.staff) continue;
      const d = Math.hypot(b.x - it.x, b.z - it.z);
      if (d > 9) continue;
      // close ones standing around back off, the rest watch and cheer
      if (d < 3 && b.spot.act !== "sit" && Math.random() < 0.5) {
        this.brawl.scare(b, 2 + Math.random() * 2);
        b.back = true;
        if (Math.random() < 0.3) this.say(b, pick(BACK_OFF));
      } else {
        b.cheer = true;
        if (!cheerer || Math.random() < 0.3) cheerer = b;
      }
    }
    if (cheerer) this.say(cheerer, pick(CHEER));
    audio.play("cheer", null, { gain: 0.5, delay: 0.3 });
    // who throws you out: the bouncer if there is one, else the bartender, else any staff
    const rank = (b: IBody) => (({ bouncer: 0, bartender: 1, waiter: 2, barista: 2, chef: 3 }) as Record<string, number>)[b.spot.role] ?? 9;
    this.enforcer = this.list.filter((b) => b.staff).sort((a, b) => rank(a) - rank(b))[0] ?? null;
    const bt = this.list.find((b) => b.spot.role === "bartender");
    if (bt) window.setTimeout(() => this.fightT >= 0 && this.say(bt, pick(BARTENDER)), 700);
  }

  private calmDown(): void {
    this.fightT = -1;
    for (const b of this.list) b.cheer = false;
    if (this.enforcer && !this.enforcer.job) this.enforcer.back = true;
    this.enforcer = null;
  }

  private runEnforcer(s: SimState, dt: number): void {
    const e = this.enforcer;
    const it = s.interior;
    const b = s.brawl;
    if (!e || !it || !b || dt <= 0) return;
    if (e.fight) return; // (punched the bouncer: he shakes it off first)
    const wait = e.spot.role === "bouncer" ? EJECT_AFTER.bouncer : EJECT_AFTER.staff;
    if (!e.job) {
      if (this.fightT < wait || !this.guilty) return; // (barfix) only for what the player did, never for being hit
      e.job = "come";
      e.stuck = 0;
      e.back = false;
      this.say(e, e.spot.role === "bouncer" ? "Right. You." : pick(BARTENDER));
    }
    if (e.job === "come") {
      if (b.eject) {
        e.job = "carry";
        return;
      }
      const dx = it.x - e.x,
        dz = it.z - e.z;
      const d = Math.hypot(dx, dz);
      e.yaw += angDiff(e.yaw, Math.atan2(-dx, -dz)) * Math.min(1, dt * 10);
      if (d < 0.85) {
        this.o.push({ type: "brawl", cmd: { a: "eject", why: this.guilty } }); // (barfix) the toast says why
        this.say(e, pick(GRAB));
        playFx("big", 0.5);
        this.stats.ejects++;
        e.job = "carry";
        return;
      }
      const step = Math.min(d - 0.6, (3.6 + Math.min(2.4, (this.fightT - wait) * 0.4)) * dt); // speeds up if you run
      const tx = e.x + (dx / d) * step,
        tz = e.z + (dz / d) * step;
      if (e.stuck < 0.4) {
        // around the furniture when possible; vaults the bar / shoulders through when stuck
        const pos = { x: tx, z: tz };
        this.col!.collide(pos, 0.28);
        const moved = Math.hypot(pos.x - e.x, pos.z - e.z);
        e.stuck = moved < step * 0.35 ? e.stuck + dt : Math.max(0, e.stuck - dt * 0.5);
        e.x = pos.x;
        e.z = pos.z;
      } else {
        e.x = tx;
        e.z = tz;
      }
      e.wph = (e.wph + stridePhase(step, 3.4)) % (Math.PI * 200);
      return;
    }
    // carry: walk with the player on the shoulder (the sim moves the player)
    if (!b.eject) {
      e.job = "";
      e.back = true;
      return;
    }
    const ox = e.x,
      oz = e.z;
    e.x = it.x;
    e.z = it.z;
    e.yaw = it.yaw + Math.PI;
    e.wph = (e.wph + stridePhase(Math.hypot(e.x - ox, e.z - oz), 2.4)) % (Math.PI * 200);
  }

  // ------------------------------------------------------------------ blows

  aim(s: SimState): void {
    const it = s.interior;
    if (!it) return;
    const fx = -Math.sin(it.yaw),
      fz = -Math.cos(it.yaw);
    let best: { x: number; z: number } | null = null,
      bd = 2.4;
    this.aimed = null; // (barfix)
    for (const b of this.list) {
      if (b.fight && (b.fight.mode === "down" || b.fight.mode === "air")) continue;
      const dx = b.x - it.x,
        dz = b.z - it.z,
        d = Math.hypot(dx, dz);
      if (d < 0.3 || d >= bd || (dx * fx + dz * fz) / d < -0.17) continue;
      bd = d;
      best = { x: b.x, z: b.z };
      this.aimed = b; // (barfix)
    }
    if (best) it.yaw = Math.atan2(-(best.x - it.x), -(best.z - it.z));
  }

  softOk(s: SimState, remote: boolean): boolean {
    // (barfix) first contact only: no fight on, not hit in the last 5 s, and not someone already warned
    if (this.fighting || this.time - this.lastHurt < 5 || !s.interior) return false;
    if (remote) return true;
    const a = this.aimed;
    return !a || (this.warned.get(a) ?? -1) <= this.time;
  }

  attack(
    kind: AttackKind,
    x: number,
    z: number,
    yaw: number,
    miss: boolean,
    mod: AttackMod | null,
    opt?: { move?: MoveId; sweep?: import("../combat/hit").SweepHit | null; warn?: boolean },
  ): AttackResult & { warned?: boolean } {
    const was = opt?.warn ? new Set(this.list.filter((q) => q.fight)) : null; // (barfix) who was already in it
    const r = this.brawl.attack(this.c, kind, x, z, yaw, miss, mod, opt); // (fight2) opt: the move + its limb sweep
    const v = r.victim as IBody | null;
    if (r.hit && was && v && (this.warned.get(v) ?? -1) <= this.time) {
      // (barfix) a warning shove: they stagger and grumble; no fight, no friends piling in, no staff, no ban
      for (const q of this.list) if (q !== v && q.fight && !was.has(q)) q.fight = null;
      if (v.fight) v.fight.after = null;
      this.warned.set(v, this.time + WARN_S);
      this.say(v, pick(v.staff ? WARNED_STAFF : WARNED));
      playFx("hit", 0.4);
      return { ...r, warned: true };
    }
    if (r.hit) {
      this.stats.hits++;
      playFx(kind === "haymaker" || r.knockedDown ? "big" : "hit", 0.6);
      this.kickoff();
      this.guilty ||=
        r.victim && (r.victim as Partial<IBody>).staff ? "for hitting the staff" : kind === "shove" ? "for shoving people" : "for throwing punches"; // (barfix)
    } else playFx("whoosh", 0.35);
    return r;
  }

  notice(mine = true): void {
    if (!this.lay || !FIGHT_KINDS.has(this.kind)) return;
    if (!mine) this.lastHurt = this.time; // (barfix)
    this.kickoff();
    if (mine) this.guilty ||= "for brawling"; // (barfix) only our own blows count against us
  }

  /** (fight2) the room's people for the limb sweep (src/player/brawl.ts) */
  get targets(): readonly Body[] {
    return this.list;
  }
  get brawlRef(): Brawl {
    return this.brawl;
  }

  /** An NPC's blow reached the player (src/npc/fight.ts "angry"). */
  private playerHit(h: PlayerHit): void {
    this.stats.playerHits++;
    this.lastHurt = this.time; // (barfix)
    playFx(h.strength > 1 ? "big" : "hit", 0.55);
    const text =
      h.strength > 1
        ? pick(["A regular lays you out on the sticky floor.", "Somebody's uncle sends you across the room.", "You meet the floor. It's been mopped. Once."])
        : "";
    this.o.push({ type: "brawl", cmd: { a: "getHit", strength: h.strength, dx: h.dx, dz: h.dz, by: "person", text } });
    this.kickoff();
    const it = this.s?.interior;
    if (it && h.strength > 1) window.setTimeout(() => this.s?.interior && this.spill(this.s.interior.x, this.s.interior.z, h.dx * 2, h.dz * 2), 250);
  }

  private say(b: Body, text: string): void {
    this.o.say(text, b.x, b.y + b.h + 0.35, b.z, speaker((b as Partial<IBody>).spot?.role ?? b.role)); // (subtitles) who
  }

  // ------------------------------------------------------------------ glasses

  /** Somebody went down at (x, z) moving (vx, vz): a table / the counter within reach loses a glass or two. */
  private spill(x: number, z: number, vx: number, vz: number): void {
    const lay = this.lay;
    if (!lay) return;
    let top: { x: number; z: number; y: number } | null = null,
      bd = 1.3;
    for (const p of lay.props) {
      let d: number;
      if (p.t === "table" || p.t === "roundTable") d = Math.hypot(p.x - x, p.z - z);
      else if (p.t === "counter") {
        // distance to the counter box (rotated by yaw)
        const c = Math.cos(-(p.yaw ?? 0)),
          sn = Math.sin(-(p.yaw ?? 0));
        const lx = (x - p.x) * c - (z - p.z) * sn,
          lz = (x - p.x) * sn + (z - p.z) * c;
        d = Math.hypot(Math.max(0, Math.abs(lx) - (p.w ?? 1) / 2), Math.max(0, Math.abs(lz) - (p.d ?? 0.7) / 2));
        if (d < bd) {
          // the nearest point on the counter
          const qx = Math.max(-(p.w ?? 1) / 2, Math.min((p.w ?? 1) / 2, lx)),
            qz = Math.max(-(p.d ?? 0.7) / 2, Math.min((p.d ?? 0.7) / 2, lz));
          const cc = Math.cos(p.yaw ?? 0),
            ss = Math.sin(p.yaw ?? 0);
          bd = d;
          top = { x: p.x + qx * cc - qz * ss, z: p.z + qx * ss + qz * cc, y: p.h ?? 1.1 };
        }
        continue;
      } else continue;
      if (d < bd) {
        bd = d;
        top = { x: p.x, z: p.z, y: 0.76 };
      }
    }
    if (!top) return;
    const n = 1 + (Math.random() < 0.5 ? 1 : 0);
    for (let i = 0; i < n; i++) {
      const m = new THREE.Mesh(GLASS_GEO, GLASS_MAT);
      m.position.set(top.x + (Math.random() - 0.5) * 0.3, this.world.heightAt(top.x, top.z) + top.y + 0.07, top.z + (Math.random() - 0.5) * 0.3);
      this.group.add(m);
      const k = Number.isFinite(vx + vz) ? 0.5 : 0;
      this.flying.push({
        mesh: m,
        vx: vx * k + (Math.random() - 0.5) * 1.5,
        vy: 1.2 + Math.random() * 1.2,
        vz: vz * k + (Math.random() - 0.5) * 1.5,
        t: 0,
        shard: false,
      });
    }
    audio.play("clatter", { x: top.x, y: top.y, z: top.z }, { gain: 0.5, pitch: 1.4 });
  }

  private stepFlying(dt: number): void {
    if (!this.flying.length || dt <= 0) return;
    for (let i = this.flying.length - 1; i >= 0; i--) {
      const f = this.flying[i];
      f.t += dt;
      f.vy -= 9.81 * dt;
      const m = f.mesh;
      m.position.x += f.vx * dt;
      m.position.y += f.vy * dt;
      m.position.z += f.vz * dt;
      m.rotation.x += dt * 9;
      m.rotation.z += dt * 6;
      const floor = this.world.heightAt(m.position.x, m.position.z);
      if (m.position.y <= floor + 0.02) {
        if (!f.shard) {
          // smash: the glass becomes shards
          this.stats.glasses++;
          audio.play("glass", { x: m.position.x, y: m.position.y, z: m.position.z }, { gain: 0.8 });
          for (let k = 0; k < 6; k++) {
            const sm = new THREE.Mesh(SHARD_GEO, SHARD_MAT);
            sm.position.copy(m.position).setY(floor + 0.03);
            this.group.add(sm);
            const a = Math.random() * Math.PI * 2,
              v = 0.6 + Math.random() * 1.4;
            this.flying.push({ mesh: sm, vx: Math.cos(a) * v + f.vx * 0.3, vy: 0.8 + Math.random(), vz: Math.sin(a) * v + f.vz * 0.3, t: 0, shard: true });
          }
          m.removeFromParent();
          this.flying.splice(i, 1);
          continue;
        }
        m.position.y = floor + 0.01;
        f.vx *= 0.5;
        f.vz *= 0.5;
        f.vy = Math.abs(f.vy) * 0.2;
      }
      if (f.shard && f.t > 6) {
        m.removeFromParent();
        this.flying.splice(i, 1);
      }
    }
  }

  // ------------------------------------------------------------------ (throw) things thrown across the room

  /** (throw) the people in the room right now (aim assist for throws) */
  get people(): readonly Body[] {
    return this.list;
  }

  /**
   * (throw) A thrown thing at (x, y, z) moving along (fx, fz): the first person it touches takes the hit
   * (src/npc/fight.ts hitBody: stagger or knockdown) and the room reacts like to any other blow. `skip` = already hit.
   */
  throwHit(x: number, y: number, z: number, fx: number, fz: number, mod: AttackMod, rad: number, skip: ReadonlySet<Body>): AttackResult | null {
    for (const b of this.list) {
      if (skip.has(b) || (b.fight && (b.fight.mode === "down" || b.fight.mode === "air"))) continue;
      if (Math.hypot(b.x - x, b.z - z) > b.r + rad || y < b.y - 0.1 || y > b.y + b.h + 0.2) continue;
      const r = this.brawl.hitBody(this.c, b, fx, fz, mod);
      if (!r.hit) return null;
      this.stats.hits++;
      playFx(r.knockedDown ? "big" : "hit", 0.6);
      this.kickoff();
      this.guilty ||= "for throwing things at people"; // (barfix)
      return r;
    }
    return null;
  }

  /** (throw) something heavy / glass was thrown in here: a fight starts (the bouncer comes for you). */
  thrownIn(): void {
    if (!this.lay || !FIGHT_KINDS.has(this.kind)) return;
    this.kickoff();
    this.guilty ||= "for throwing things"; // (barfix)
  }

  /** (throw) something landed hard on / next to a table at (x, z): glasses fly. */
  spillAt(x: number, z: number, vx: number, vz: number): void {
    this.spill(x, z, vx, vz);
  }

  /** Debug / tests. */
  debug(): {
    fightT: number;
    enforcer: string | null;
    job: string;
    guilty: string;
    bodies: { role: string; mode: string | null; x: number; z: number }[];
    stats: BarFight["stats"];
  } {
    return {
      fightT: Math.round(this.fightT * 10) / 10,
      enforcer: this.enforcer?.spot.role ?? null,
      job: this.enforcer?.job ?? "",
      guilty: this.guilty, // (barfix)
      bodies: this.list.map((b) => ({
        role: b.spot.role,
        mode: b.fight?.mode ?? (b.job || (b.back ? "back" : b.cheer ? "cheer" : null)),
        x: Math.round(b.x * 10) / 10,
        z: Math.round(b.z * 10) / 10,
      })),
      stats: this.stats,
    };
  }

  /** Debug / tests: the nearest body to (x, z). */
  nearestBody(x: number, z: number): Body | null {
    let best: Body | null = null,
      bd = Infinity;
    for (const b of this.list) {
      const d = Math.hypot(b.x - x, b.z - z);
      if (d < bd) {
        bd = d;
        best = b;
      }
    }
    return best;
  }
}

function pick<T>(a: readonly T[]): T {
  return a[Math.floor(Math.random() * a.length) % a.length];
}

/** Punch / haymaker / shove / guard overlay (mirrors the outdoor avatar's fightPose, src/player/avatar.ts). */
function swingPose(t: Pose, b: BrawlState, time: number): void {
  if (localFightPose(t, b, time) != null) return; // (fight2) moves, guard, dodge, hit reactions (src/combat/localPose.ts)
  const sw = b.swing;
  if (!sw) {
    t.shL = 1.15;
    t.elbowL = 2.1;
    t.armOutL = 0.25;
    t.shR = 0.95;
    t.elbowR = 2.2;
    t.armOutR = 0.25;
    t.crouch = Math.max(t.crouch, 0.1 + 0.05 * Math.sin(time * 9));
    t.torsoPitch += 0.1;
    return;
  }
  t.expr = 1;
  const u = sw.t / sw.hitAt;
  const after = Math.min(1, (sw.t - sw.hitAt) / Math.max(0.05, sw.dur - sw.hitAt));
  t.shL = 1.1;
  t.elbowL = 2.0;
  t.armOutL = 0.2;
  if (sw.kind === "punch") {
    if (u < 1) {
      t.shR = 0.6;
      t.elbowR = 2.3;
      t.armOutR = 0.3;
      t.torsoYaw = 0.3;
    } else {
      const r = 1 - after * 0.7;
      t.shR = 1.55 * r + 0.6 * (1 - r);
      t.elbowR = 0.1 + 2 * (1 - r);
      t.armOutR = 0.05;
      t.torsoYaw = -0.45 * r;
      t.torsoPitch += 0.15 * r;
    }
    return;
  }
  if (sw.kind === "haymaker") {
    if (u < 1) {
      t.shR = -0.4 - 0.4 * u;
      t.elbowR = 1.2;
      t.armOutR = 1.3;
      t.torsoYaw = 0.8 * u;
      t.torsoPitch -= 0.15 * u;
      t.kneeL += 0.25;
      t.kneeR += 0.25;
    } else {
      const r = 1 - after;
      t.shR = 1.45;
      t.elbowR = 0.25;
      t.armOutR = 0.7 * r + 0.2;
      t.torsoYaw = -0.95 * (0.3 + 0.7 * r);
      t.torsoPitch += 0.35 * r;
      if (sw.miss) t.rootRoll += 0.35 * Math.sin(after * Math.PI);
    }
    return;
  }
  if (u < 1) {
    t.shL = t.shR = 1.0;
    t.elbowL = t.elbowR = 1.9;
    t.armOutL = t.armOutR = 0.25;
    t.torsoPitch -= 0.05;
  } else {
    const r = 1 - after * 0.6;
    t.shL = t.shR = 1.5;
    t.elbowL = t.elbowR = 0.2 + (1 - r) * 1.5;
    t.armOutL = t.armOutR = 0.12;
    t.torsoPitch += 0.3 * r;
    t.hipL += 0.4 * r;
    t.kneeL += 0.3 * r;
  }
}

/** (barfight, mpsync) over the bouncer's shoulder, face down, legs kicking (local player and remote players). */
export function carriedPose(p: Pose, t: number): void {
  resetPose(p);
  p.rootPitch = -Math.PI / 2;
  p.rootY = 1.32;
  p.kneeL = 0.6 + Math.sin(t * 9) * 0.5;
  p.kneeR = 0.6 - Math.sin(t * 9) * 0.5;
  p.shL = p.shR = 2.9 + Math.sin(t * 7) * 0.3;
  p.armOutL = p.armOutR = 0.3;
  p.elbowL = p.elbowR = 0.4;
  p.expr = 1;
}

/** (subtitles) "bouncer" -> "Bouncer" for the subtitle name. */
function speaker(role: string | null | undefined): string | undefined {
  return role ? role.charAt(0).toUpperCase() + role.slice(1) : undefined;
}
