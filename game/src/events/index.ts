/**
 * Live events / happenings in Levi.
 *
 *   schedule.ts  deterministic day plan from (day, world): every client agrees on what is on
 *   rules.ts     sim side: announcements, rewards, E to join in, slalom timing, bets, achievements
 *   index.ts     render side (this file): crowds, props, fireworks, aurora, whiteout, beacons, HUD
 *
 * Hooks (main.ts):
 *   const events = new EventSystem({ scene, world, npcs, hudRoot: hud.root, net });
 *   events.tick(state, dt, commands)          after the sim steps (before toasts are drained)
 *   events.update(dt, state, camera, paused)  before npcs.update
 *   if (events.onKey(code, e, state, commands)) return;   old-key aliases: J panel · Shift+J target · P join · L ping
 *   E near a happening: rules.action(s) / rules.act(s, commands) (src/player/builtinActions.ts)
 *   M map side panel:   showScheduleIn(el) + onKey("KeyL" / Shift+"KeyJ") from its buttons
 *   events.prompt(state)                      HUD prompt near an event
 *   events.liftHold(state)                    true while a whiteout stops the lifts
 */
import { wxPanelLines } from "../weather/runtime"; // (wx)
import { stripEmoji } from "../ui/theme";
import * as THREE from "three";
import type { Command, SimState } from "../sim";
import type { NpcSystem } from "../npc";
import type { World } from "../types";
import { audio } from "../audio";
import { Actors, type Act } from "./actors";
import { Beacons } from "./beacons";
import { TourBus } from "./bus"; // (busfix)
import { MARK, fadeBand, markerCtx, markerMode } from "../ui/markers"; // (markers)
import { Aurora, Fireworks, Sprites, Storm } from "./fx";
import { barExit, ENTOURAGE, exitTime, planExits, STAG } from "./barWalk";
import { eventMarkers } from "./markers";
import { buildPlaces, doorFront, Path, type Places } from "./places";
import { EventProps, type InstBatch } from "./props";
import {
  AIR_TRIES,
  DERBY_CPS,
  DERBY_HEAT,
  DERBY_LANES,
  DERBY_LAPS,
  DERBY_LINEUP,
  derbyHeat,
  derbyNpcS,
  JUDGES,
  entourageAt,
  livePos,
  polttaritAt,
  RACE_BETS,
  RACE_END,
  RAMP_H,
  RAMP_L,
  Rules,
  SCULPTURES,
  STAR_AWAY,
  STAR_COMING,
  STAR_FAR,
  STAR_HERE,
  torchS,
} from "./rules";
import { auroraForecast, bigairField, celebOf, karaokeField, mmToClock, raceOrder, REINDEER, seedDay, seedT, SONGS, type Happening } from "./schedule"; // (clock) seedDay / seedT
import { KaraokeGame, karaokeStage, type KaraokeResult } from "./karaoke";
import { registerAction, PRIORITY } from "../player/actions";
import { hash01 } from "../npc/rng";
import { EventsUi, type ArrowTarget } from "./ui";
import type { Outfit } from "../npc/look";
import type { Role } from "../npc/talk";
import type { Look } from "../npc/rig";
import type { Rng } from "../npc/rng";

export { eventMarkers, drawEventMarkers } from "./markers";

/** Structural view of src/net's Net (kept loose so the two modules stay decoupled). */
export interface EventsNet {
  selfId: number;
  readonly remotes: { readonly map: Map<number, { nick: string; cur: { x: number; z: number; interior: string; mode: string } | null }> };
  readonly client: { readonly isOnline: boolean };
  readonly chat: { line(kind: "chat" | "sys" | "err", text: string, nick?: string, color?: string): void };
  sendPing?(x: number, z: number, label: string): boolean;
  onPing?: (id: number, nick: string, x: number, z: number, label: string) => void;
}

export interface EventOptions {
  scene: THREE.Scene;
  world: World;
  npcs: NpcSystem;
  hudRoot: HTMLElement;
  net?: EventsNet | null;
}

interface Ping {
  id: number;
  nick: string;
  x: number;
  z: number;
  label: string;
  until: number;
}

const NEAR = 600;
/** metres back along its road a celebrity's crowd may start walking in from (EventSystem.entrance) */
const ENTER_MAX = 40;
/** minutes of lag behind the shared clock a crowd counts as in place with */
const LAG_HERE = 0.25;
/** a crowd coming out of a bar: metres between one and the next, and minutes until the last is in its place */
const C = (h: string) => new THREE.Color(h);
const SKIN = [C("#f1c9a5"), C("#e0ac8a"), C("#c68863")];
const o4 = [0, 0, 0, 0];
const o6 = [0, 0, 0, 0, 0, 0];
const o2 = [0, 0, 0, 0];
const o2b = [0, 0, 0, 0];
/** the celebrity: gold jacket, black trousers, white hat */
const starLook = (l: Look) => {
  l.jacket = C("#d4af37");
  l.pants = C("#111111");
  l.hatType = 1;
  l.hat = C("#ffffff");
  l.scale = 1.05;
};
const yawOf = (dx: number, dz: number) => Math.atan2(-dx, -dz);
const smooth = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

/**
 * Ended happenings don't pop out of the world. Render-only (the sim never sees this):
 *   hold  - the player is right there (talking to Santa, at the stand, quest waypoint on it): the whole
 *           scene keeps going, frozen at its last moment, for up to HOLD_MAX s after they wander off;
 *   leave - its actors walk off (Actors.ghost), its props stay put and each one is dropped only once the
 *           camera can't see it (unseen()), or after LEAVE_MAX s. Santa's sleigh takes off instead.
 */
interface Linger {
  h: Happening;
  /** game time of the last live frame (the scene is redrawn frozen at this moment) */
  t: number;
  x: number;
  z: number;
  /** seconds spent in hold / leave */
  hold: number;
  leave: number;
  /** props already taken away ("batch#n") */
  gone: Set<string>;
}
const HOLD_MAX = 180;
const LEAVE_MAX = 120;
const ENGAGE = 16;
/** kinds with nothing but actors (who walk off by themselves) */
const ACTORS_ONLY = new Set(["live", "polttarit", "celeb", "karaoke"]);
const _frustum = new THREE.Frustum();
const _pv = new THREE.Matrix4();
const _sph = new THREE.Sphere();

export class EventSystem {
  readonly rules: Rules;
  readonly places: Places;
  private P: Places;
  private actors = new Actors();
  private props = new EventProps();
  private flames = new Sprites(160, true, "ev-flames");
  private puffs = new Sprites(220, false, "ev-puffs");
  private fireworks = new Fireworks();
  private aurora = new Aurora();
  private storm: Storm;
  private beacons = new Beacons();
  private ui: EventsUi;
  private camPos = new THREE.Vector3();
  private time = 0;
  private targetIdx = -1; // -1 = auto (nearest)
  private targets: ArrowTarget[] = [];
  private pings: Ping[] = [];
  private pingSentAt = -1e9;
  private lastClock = 0;
  private together = new Set<string>();
  private hooted = new Set<string>();
  private night = 1;
  private slalomLine: Path;
  private lastState: SimState | null = null;
  private at: { x: number; z: number } | null = null;
  private hidden = false;
  /** frames drawn (stamps what was drawn in the latest one) */
  private frame = 0;
  private dt = 0;
  private frustum = new THREE.Frustum();
  private pv = new THREE.Matrix4();
  private sph = new THREE.Sphere();
  /**
   * The celebrity sighting this client draws: its crowd's lag behind the shared clock (minutes: walking in from out
   * of sight, then caught up), where the celebrity is drawn and in which frame.
   */
  private star = { id: "", lag: 0, x: 0, z: 0, frame: -1, door: -1, t0: 0 };
  private entryBest = 0;
  /** Active quest waypoint (src/quests): beacon + map marker + preferred arrow target. */
  questTarget: { key: string; x: number; z: number; label: string; icon: string } | null = null;
  /** (social) "do it together" waypoint (src/social): cyan beacon + map marker + preferred arrow target; null = none. */
  socialTarget: { x: number; z: number; label: string; icon: string } | null = null;
  /** (skis) SkiBuddy meeting point when the courier can't reach you (src/player/skiHire.ts): beacon + arrow like socialTarget */
  skiTarget: { x: number; z: number; label: string; icon: string } | null = null;
  /** (tours) where a booked tour starts (src/tours/index.ts): beacon + arrow like skiTarget, only while a ticket is held */
  tourTarget: { x: number; z: number; label: string; icon: string } | null = null;
  /** (guide) "Show on map" from Visit Sirkka (src/guide): beacon + map marker + arrow like tourTarget, cleared on arrival */
  guideTarget: { x: number; z: number; label: string; icon: string } | null = null;
  /** frame cost of update() in ms (smoothed), for perf checks */
  ms = 0;
  /** the target the edge arrow follows this frame, before its distance fade (the maps point at it too) */
  tracked: ArrowTarget | null = null;
  /** karaoke night rhythm game (overlay) + where the mic is in the bar */
  readonly karaoke: KaraokeGame;
  private stage: { x: number; z: number; r: number } | null = null;
  private pendingKara: { h: Happening; res: KaraokeResult } | null = null;
  /** keys held (reindeer sled steering) */
  private held = new Set<string>();
  private airShown = "";
  /** happenings drawn this / last frame, and ended ones still winding down (see Linger) */
  private drawn = new Map<string, { h: Happening; t: number; x: number; z: number }>();
  private drawnPrev = new Map<string, { h: Happening; t: number; x: number; z: number }>();
  private linger = new Map<string, Linger>();
  private quiet = false;
  /** (busfix) the tour bus happening (src/events/bus.ts) */
  readonly tour: TourBus;

  constructor(private o: EventOptions) {
    this.P = this.places = buildPlaces(o.world);
    // the bar round is built on first use, and the ways out of its bars are slow to plan: both now, at load, not in
    // the frame where a crowd first comes out
    planExits(this.P.barWalk, ENTOURAGE);
    this.rules = new Rules(this.P);
    this.rules.starAt = (h, out) => this.starAt(h, out);
    this.storm = new Storm(o.scene);
    const g = new THREE.Group();
    g.name = "events";
    g.add(this.props.group, this.flames.points, this.puffs.points, this.fireworks.points, this.aurora.mesh, this.storm.veil, this.beacons.group);
    o.scene.add(g);
    this.actors.brawl = o.npcs.brawl;
    // (busfix) the tour bus: a solid scripted coach + passengers who walk (src/events/bus.ts)
    this.tour = new TourBus({
      world: o.world,
      npcs: o.npcs,
      P: this.P,
      actors: this.actors,
      props: this.props,
      net: o.net,
      chant: (k, l, x, y, z, e) => this.chant(k, l, x, y, z, e),
      say: (t, x, y, z) => this.say(t, x, y, z, false),
    });
    (o.npcs as unknown as { extras?: ((c: unknown) => void)[] }).extras?.push(this.actors.draw as (c: unknown) => void);
    this.ui = new EventsUi(o.hudRoot);
    // racing line through the gates (inside of the turning poles)
    const sl = this.P.slalom;
    this.slalomLine = new Path([
      sl.start,
      ...sl.gates.map((q, i) => [q.x - q.ox * (i % 2 ? 1 : -1) * 1.2, q.z - q.oz * (i % 2 ? 1 : -1) * 1.2] as [number, number]),
      sl.finish,
    ]);
    if (o.net) o.net.onPing = (id, nick, x, z, label) => this.receivePing(id, nick, x, z, label);
    this.rules.heightAt = (x, z) => o.world.heightAt(x, z);
    // karaoke night: E at the stage of the karaoke bar starts the rhythm game (beats the plain "Grab the mic")
    this.karaoke = new KaraokeGame(o.hudRoot);
    try {
      this.stage = this.P.karaoke ? karaokeStage(o.world, this.P.karaoke.venue) : null;
    } catch (e) {
      console.warn("karaoke stage", e);
    }
    registerAction({
      id: "event:karaoke",
      priority: PRIORITY.interior + 10,
      where: "indoors",
      label: (s) => {
        if (this.karaoke.visible) return ""; // the overlay owns E (closes the board)
        const h = this.karaokeAt(s);
        return h ? `🎤 Sing at karaoke night: "${this.songFor(s, h).title.split(" (")[0]}"` : null;
      },
      run: (s, c) => {
        if (this.karaoke.visible) return true;
        const h = this.karaokeAt(s);
        if (!h || !this.stage) return false;
        const song = this.songFor(s, h);
        c.push({ type: "interiorWarp", x: this.stage.x, z: this.stage.z - 0.6, yaw: Math.PI }); // on stage, facing the crowd
        this.karaoke.start(song, h.start + this.sung(s, h) * 17, (res) => (this.pendingKara = { h, res }));
        audio.play("cheer", null, { bus: "ui", gain: 0.3 });
      },
    });
    // (sweepfix) Hold E in a slalom run / reindeer heat: give up (a DNF without standing still for 12 s)
    registerAction({
      id: "event:giveup",
      priority: PRIORITY.event + 5,
      label: (s) => (this.rules.giveUpLabel(s) ? "" : null),
      run: () => false,
      holdLabel: (s) => this.rules.giveUpLabel(s),
      hold: (s) => void this.rules.giveUp(s),
    });
    addEventListener("keydown", (e) => this.held.add(e.code));
    addEventListener("keyup", (e) => this.held.delete(e.code));
    addEventListener("blur", () => this.held.clear());
  }

  private sung(s: SimState, h: Happening): number {
    const k = (s as SimState & { happenings?: { kara?: { id: string; sung: number } | null } }).happenings?.kara;
    return k && k.id === h.id ? k.sung : 0;
  }
  private songFor(s: SimState, h: Happening) {
    return SONGS[(Math.floor(hash01(seedT(h), 61) * SONGS.length) + this.sung(s, h)) % SONGS.length];
  }
  /** Karaoke night is on, you're in the bar, near the mic and not singing already. */
  private karaokeAt(s: SimState): Happening | null {
    if (this.karaoke.visible || !this.stage || !s.interior || s.interior.seat >= 0) return null;
    const h = this.rules.karaokeHere(s);
    if (!h) return null;
    return Math.hypot(s.interior.x - this.stage.x, s.interior.z - this.stage.z) <= Math.max(2.6, this.stage.r + 1) ? h : null;
  }

  // ------------------------------------------------------------------ sim hooks
  /** Once per fixed sim step, right after step(): the derby sled you are driving. */
  step(s: SimState, dt: number): void {
    const k = this.held;
    this.rules.sledIn.f = (k.has("KeyW") || k.has("ArrowUp") ? 1 : 0) - (k.has("KeyS") || k.has("ArrowDown") ? 1 : 0);
    this.rules.sledIn.r = (k.has("KeyD") || k.has("ArrowRight") ? 1 : 0) - (k.has("KeyA") || k.has("ArrowLeft") ? 1 : 0);
    this.rules.stepSled(s, dt);
  }

  tick(s: SimState, dt: number, commands: Command[]): void {
    const before = s.events.length;
    this.lastState = s;
    this.rules.tick(s, dt, commands);
    if (this.pendingKara) {
      const { h, res } = this.pendingKara;
      this.pendingKara = null;
      this.rules.karaokeResult(s, h, res);
      if (!res.quit) {
        const kb = (s as SimState & { happenings?: { kara?: { best: number } | null } }).happenings?.kara?.best ?? res.score;
        const rows = [...karaokeField(h).map((f) => ({ name: f.name, score: f.score, me: false })), { name: "YOU", score: kb, me: true }].sort(
          (a, b) => b.score - a.score,
        );
        this.karaoke.showBoard(rows);
      }
    }
    // mirror announcements into the chat so everyone online sees the same "📣" lines
    const net = this.o.net;
    // (minhud) not any more: the chat is for people. The day's programme is on the map (M).
    void net;
    // clean HUD: "📣 later today" announcements stay in the chat / map schedule, not as toasts
    for (let i = s.events.length - 1; i >= before; i--) if (s.events[i].text.startsWith("📣")) s.events.splice(i, 1);
    this.togetherBonus(s);
  }

  liftHold(s: SimState): boolean {
    if (!this.rules.liftHold(s.time)) return false;
    s.events.push({ text: "Lift on hold: whiteout. The lift attendant is just a voice in the snow saying 'ei'.", kind: "bad" });
    return true;
  }

  prompt(s: SimState): string | null {
    const a = this.rules.action(s);
    return a ? `<b>P</b>: ${a.label}` : null;
  }

  onKey(code: string, e: KeyboardEvent, s: SimState, commands: Command[]): boolean {
    if (code === "KeyJ") {
      if (e.shiftKey) {
        const n = this.targets.length;
        this.targetIdx = n ? (this.targetIdx + 1 >= n ? -1 : this.targetIdx + 1) : -1;
        const t = this.targetIdx >= 0 ? this.targets[this.targetIdx] : null;
        s.events.push({ text: t ? `Arrow → ${t.label}` : "Arrow → nearest happening (auto)", kind: "info" });
      } else this.ui.toggle();
      return true;
    }
    if (code === "KeyP") return this.rules.act(s, commands);
    if (code === "KeyL") {
      this.dropPing(s);
      return true;
    }
    return false;
  }

  // ------------------------------------------------------------------ pings & hotspots
  private placeLabel(s: SimState): { x: number; z: number; label: string } {
    const w = this.o.world;
    const p = s.player;
    const vid = s.interior?.id?.split(":")[0] ?? p.venueId;
    const v = (vid && w.features.venues.find((q) => q.id === vid)) || w.venueNear(p.x, p.z, 40);
    if (v) {
      const [x, z] = doorFront(v, 3);
      return { x, z, label: v.name };
    }
    const lift = w.liftNear(p.x, p.z, 60);
    if (lift) return { x: p.x, z: p.z, label: `${lift.name} lift` };
    const pis = w.pisteAt(p.x, p.z);
    if (pis?.name) return { x: p.x, z: p.z, label: pis.name };
    return { x: p.x, z: p.z, label: "here" };
  }

  private dropPing(s: SimState): void {
    const now = performance.now();
    if (now - this.pingSentAt < 20000) {
      s.events.push({ text: `Easy — you can ping again in ${Math.ceil((20000 - (now - this.pingSentAt)) / 1000)} s.`, kind: "info" });
      return;
    }
    this.pingSentAt = now;
    const { x, z, label } = this.placeLabel(s);
    const net = this.o.net;
    if (net?.client.isOnline && net.sendPing?.(x, z, label)) {
      s.events.push({ text: `📍 Ping sent: "Meet me at ${label}!" Everyone online sees your beacon for 3 minutes.`, kind: "good" });
    } else {
      this.receivePing(net?.selfId ?? 0, "You", x, z, label);
      s.events.push({ text: `📍 Meet-up ping dropped at ${label}. (Offline: only the reindeer can see it.)`, kind: "info" });
    }
  }

  private receivePing(id: number, nick: string, x: number, z: number, label: string): void {
    this.pings = this.pings.filter((p) => p.id !== id);
    this.pings.push({ id, nick, x, z, label, until: this.time + 180 });
    if (this.o.net && nick !== "You") this.o.net.chat.line("sys", `📍 ${nick}: meet me at ${label}! (follow the cyan beacon · M → aim the arrow at it)`);
    this.targetIdx = -1;
    audio.play("jingle", null, { bus: "ui", gain: 0.5 });
  }

  private hotspots(): { x: number; z: number; n: number; names: string[] }[] {
    const net = this.o.net;
    if (!net?.client.isOnline) return [];
    const pts: { x: number; z: number; nick: string }[] = [];
    const venues = this.o.world.features.venues;
    for (const r of net.remotes.map.values()) {
      const c = r.cur;
      if (!c) continue;
      if (c.interior) {
        const v = venues.find((q) => q.id === c.interior.split(":")[0]);
        if (v) pts.push({ x: v.door[0], z: v.door[1], nick: r.nick });
      } else pts.push({ x: c.x, z: c.z, nick: r.nick });
    }
    const s = this.lastState;
    if (s) {
      const v = s.interior ? venues.find((q) => q.id === s.interior!.id.split(":")[0]) : null;
      pts.push({ x: v ? v.door[0] : s.player.x, z: v ? v.door[1] : s.player.z, nick: "you" });
    }
    const used = new Set<number>();
    const out: { x: number; z: number; n: number; names: string[] }[] = [];
    for (let i = 0; i < pts.length; i++) {
      if (used.has(i)) continue;
      const g = [i];
      for (let j = i + 1; j < pts.length; j++) if (!used.has(j) && Math.hypot(pts[j].x - pts[i].x, pts[j].z - pts[i].z) < 40) g.push(j);
      if (g.length < 2) continue;
      for (const k of g) used.add(k);
      let x = 0,
        z = 0;
      for (const k of g) {
        x += pts[k].x / g.length;
        z += pts[k].z / g.length;
      }
      out.push({ x, z, n: g.length, names: g.map((k) => pts[k].nick) });
    }
    return out;
  }

  /** Party's better together: other players near you at a live happening. */
  private togetherBonus(s: SimState): void {
    const net = this.o.net;
    if (!net?.client.isOnline || s.interior) return;
    const h = this.rules.around(s.time).find((q) => s.time >= q.start && s.time < q.end && q.kind !== "storm" && q.kind !== "bus");
    if (!h || this.together.has(h.id)) return;
    const pos = livePos(this.P, h, s.time, o4);
    if (h.kind !== "aurora" && Math.hypot(s.player.x - pos[0], s.player.z - pos[1]) > 150) return;
    const friends: string[] = [];
    for (const r of net.remotes.map.values()) if (r.cur && !r.cur.interior && Math.hypot(r.cur.x - s.player.x, r.cur.z - s.player.z) < 35) friends.push(r.nick);
    if (!friends.length) return;
    this.together.add(h.id);
    s.stats.fun += 10 + 3 * Math.min(5, friends.length);
    s.events.push({
      text: `👥 Party's better together: you and ${friends.slice(0, 3).join(", ")}${friends.length > 3 ? ` +${friends.length - 3}` : ""} at the ${h.title}. +fun`,
      kind: "good",
    });
  }

  // ------------------------------------------------------------------ render
  /** at = where the player is drawn this frame (between two sim steps); the derby sled is drawn under it */
  update(dt: number, s: SimState, camera: THREE.Camera, paused: boolean, at?: { x: number; z: number }): void {
    const t0 = performance.now();
    this.lastState = s;
    this.at = at ?? null;
    if (!paused) this.time += dt;
    const now = s.time;
    const w = this.o.world;
    camera.getWorldPosition(this.camPos);
    const cam = this.camPos;
    this.frame++;
    this.dt = paused ? 0 : Math.min(dt, 0.1);
    camera.updateMatrixWorld();
    this.frustum.setFromProjectionMatrix(this.pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const hod = (((now % 1440) + 1440) % 1440) / 60;
    this.night = 1 - smooth(1 - (Math.abs(hod - 12) - 1.8) / 2.6);
    const vh = innerHeight * Math.min(devicePixelRatio, 1.5);
    const indoors = !!s.interior;
    if (paused !== this.hidden) {
      this.hidden = paused;
      this.ui.setVisible(!paused);
    }

    this.actors.begin();
    this.props.begin();
    this.flames.begin();
    this.puffs.begin();
    this.beacons.begin(dt);
    eventMarkers.length = 0;
    this.targets.length = 0;

    // slalom run: pillar on the next gate (or the finish) + HUD race panel; the arrow points there
    const race = this.rules.slalomStatus(s);
    this.raceHud(race);
    if (!race) this.contestHud(s, cam);
    this.karaoke.frame();
    // only when you leave the bar: a song still running when karaoke night ends gets finished
    if (this.karaoke.active && !(s.interior && this.P.karaoke && s.interior.id.split(":")[0] === this.P.karaoke.id)) this.karaoke.hide();
    if (race) {
      const sl = this.P.slalom;
      const g = race.next < sl.gates.length ? sl.gates[race.next] : null;
      const side = race.next % 2 ? 1 : -1;
      // middle of the gate (between the turning pole and the outer pole)
      const tx = g ? g.x + g.ox * side * 0.5 : sl.finish[0];
      const tz = g ? g.z + g.oz * side * 0.5 : sl.finish[1];
      const gy = w.heightAt(tx, tz);
      this.beacons.add(tx, gy, tz, g ? "🚩" : "🏁", "quest", cam, true);
      this.targets.push({ key: "race", x: tx, y: gy, z: tz, label: g ? `🚩 Gate ${race.next + 1}/${race.total}` : "🏁 FINISH", kind: "quest" });
    }

    const qt = this.questTarget;
    if (qt) {
      const gy = w.heightAt(qt.x, qt.z);
      eventMarkers.push({ x: qt.x, z: qt.z, icon: qt.icon, label: qt.label, active: true, kind: "quest" });
      this.beacons.add(qt.x, gy, qt.z, qt.icon, "quest", cam, true);
      this.targets.push({ key: qt.key, x: qt.x, y: gy, z: qt.z, label: `${qt.icon} ${qt.label}`, kind: "quest" });
    }
    let fireworksOn = false,
      auroraOn = 0,
      stormOn = 0;
    const list = this.rules.around(now);
    const p = s.player;
    for (const h of list) {
      const live = now >= h.start && now < h.end;
      const soon = !live && now < h.start && now >= h.start - 60 && !h.surprise;
      const pos = livePos(this.P, h, now, o4);
      // a celebrity's marker, beacon and arrow go where this client draws it (none over an empty bar)
      const star = h.kind === "celeb" && live ? this.starAt(h, o2) : STAR_FAR;
      const drawnStar = star === STAR_COMING || star === STAR_HERE;
      const px = drawnStar ? o2[0] : pos[0],
        pz = drawnStar ? o2[1] : pos[1];
      // markers + beacons + arrow targets
      if ((live || soon) && h.kind !== "storm" && h.kind !== "aurora" && star !== STAR_AWAY) {
        eventMarkers.push({ x: px, z: pz, icon: h.icon, label: `${live ? "" : mmToClock(h.start) + " "}${h.title}`, active: live, kind: "event" });
        const gy = w.heightAt(px, pz);
        this.beacons.add(px, gy, pz, h.icon, "event", cam, live);
        this.targets.push({ key: h.id, x: px, y: gy, z: pz, label: `${h.icon} ${h.title}${live ? "" : " " + mmToClock(h.start)}`, kind: "event" });
      }
      if (h.kind === "sculpture" && now >= h.start && now < h.start + 14 * 60 && this.sculptures(h, now, cam))
        this.drawn.set(h.id, { h, t: now, x: px, z: pz });
      if (
        !live &&
        !(h.kind === "live" && soon) &&
        !(h.kind === "reindeer" && soon) &&
        !(h.kind === "slalom" && soon) &&
        !(h.kind === "bigair" && soon) &&
        !(h.kind === "derby" && soon)
      )
        continue;
      const d = Math.hypot(px - cam.x, pz - cam.z);
      switch (h.kind) {
        case "fireworks":
          fireworksOn = true;
          if (d < NEAR) this.spectators(h.id, 16, this.P.square[0], this.P.square[1], 9, 20, now - h.start, "point", null);
          break;
        case "aurora":
          auroraOn = smooth((now - h.start) / 6) * smooth((h.end - now) / 6);
          if (!indoors) this.auroraWatchers(h, p.x, p.z, camera); // (popin) camera: watchers only appear out of sight
          break;
        case "storm":
          stormOn = smooth((now - h.start) / 8) * smooth((h.end - now) / 8);
          break;
        case "torch":
          this.torch(h, now, cam);
          break;
        case "bus":
          break; // (busfix) src/events/bus.ts: this.tour.update below (it also runs after the happening's end)
        case "sculpture":
          break; // drawn above
        default:
          if (this.scene(h, now, live, pos, d, indoors)) this.drawn.set(h.id, { h, t: now, x: px, z: pz });
      }
    }
    this.tour.update(dt, now, s, camera, list); // (busfix) the tour bus and its passengers
    this.windDown(s, now, camera, dt);
    // pings + hotspots
    this.pings = this.pings.filter((q) => q.until > this.time);
    for (const q of this.pings) {
      const gy = w.heightAt(q.x, q.z);
      eventMarkers.push({ x: q.x, z: q.z, icon: "📍", label: `${q.nick}: ${q.label}`, active: true, kind: "ping" });
      this.beacons.add(q.x, gy, q.z, "📍", "ping", cam, true);
      this.targets.unshift({ key: `ping:${q.id}`, x: q.x, y: gy, z: q.z, label: `📍 ${q.nick} @ ${q.label}`, kind: "ping" });
    }
    const so = this.socialTarget; // (social)
    if (so) {
      const gy = w.heightAt(so.x, so.z);
      eventMarkers.push({ x: so.x, z: so.z, icon: so.icon, label: so.label, active: true, kind: "ping" });
      this.beacons.add(so.x, gy, so.z, so.icon, "ping", cam, true);
      this.targets.unshift({ key: "social", x: so.x, y: gy, z: so.z, label: `${so.icon} ${so.label}`, kind: "ping" });
    }
    const sk = this.skiTarget; // (skis)
    if (sk) {
      const gy = w.heightAt(sk.x, sk.z);
      eventMarkers.push({ x: sk.x, z: sk.z, icon: sk.icon, label: sk.label, active: true, kind: "ping" });
      this.beacons.add(sk.x, gy, sk.z, sk.icon, "ping", cam, true);
      this.targets.unshift({ key: "skis", x: sk.x, y: gy, z: sk.z, label: `${sk.icon} ${sk.label}`, kind: "ping" });
    }
    const tt = this.tourTarget; // (tours)
    if (tt) {
      const gy = w.heightAt(tt.x, tt.z);
      eventMarkers.push({ x: tt.x, z: tt.z, icon: tt.icon, label: tt.label, active: true, kind: "ping" });
      this.beacons.add(tt.x, gy, tt.z, tt.icon, "ping", cam, true);
      this.targets.unshift({ key: "tour", x: tt.x, y: gy, z: tt.z, label: `${tt.icon} ${tt.label}`, kind: "ping" });
    }
    const gt = this.guideTarget; // (guide)
    if (gt) {
      const gy = w.heightAt(gt.x, gt.z);
      eventMarkers.push({ x: gt.x, z: gt.z, icon: gt.icon, label: gt.label, active: true, kind: "ping" });
      this.beacons.add(gt.x, gy, gt.z, gt.icon, "ping", cam, true);
      this.targets.unshift({ key: "guide", x: gt.x, y: gy, z: gt.z, label: `${gt.icon} ${gt.label}`, kind: "ping" });
    }
    for (const hs of this.hotspots()) {
      if (hs.names.includes("you")) continue;
      const gy = w.heightAt(hs.x, hs.z);
      eventMarkers.push({ x: hs.x, z: hs.z, icon: "👥", label: `👥 ${hs.n} players`, active: true, kind: "hotspot" });
      this.beacons.add(hs.x, gy, hs.z, "👥", "hotspot", cam, false);
      this.targets.push({ key: `hot:${Math.round(hs.x)}:${Math.round(hs.z)}`, x: hs.x, y: gy, z: hs.z, label: `👥 ${hs.n} players here`, kind: "hotspot" });
    }

    this.fireworks.update(paused ? 0 : dt, fireworksOn, this.P.square[0], w.heightAt(this.P.square[0], this.P.square[1]), this.P.square[1], cam, vh);
    this.aurora.update(dt, indoors ? 0 : auroraOn * (0.4 + 0.6 * this.night), cam);
    this.storm.update(dt, indoors ? 0 : stormOn, cam, this.night);

    this.actors.end();
    this.props.end();
    this.flames.end(vh);
    this.puffs.end(vh);
    // HUD: arrow + panel
    const pick = this.pickTarget(p.x, p.z);
    this.tracked = pick;
    this.beacons.end(indoors || paused ? null : pick); // (markers) relevance filter needs the tracked target
    // (markers) edge arrow: only the tracked target, fading out by ~800 m (race pillars always); none in menus / games
    let arrowT = indoors || paused || markerCtx.hide ? null : pick;
    let arrowA = 1;
    const mk = markerMode();
    if (arrowT && mk !== "all" && arrowT.key !== "race" && arrowT.key !== "tour" && arrowT.key !== "guide") {
      // (guide) a picked activity is led to from anywhere too (tours) a booked tour is led to from anywhere (the base is 1 km out of the village)
      arrowA = mk === "off" ? 0 : fadeBand(Math.hypot(arrowT.x - p.x, arrowT.z - p.z), MARK.trackNear, MARK.trackFar);
      if (arrowA <= 0.01) arrowT = null;
    }
    this.ui.updateArrow(arrowT, camera, p.x, p.z, arrowA);
    this.lastClock += dt;
    if (this.lastClock > 0.5) {
      this.lastClock = 0;
      const day = Math.floor(now / 1440) + 1;
      const plan = this.rules.plan(day);
      const extra: string[] = [];
      const bet = (s as SimState & { happenings?: { bet?: { deer: number; amount: number } | null } }).happenings?.bet;
      if (bet) extra.push(`Your bet: €${bet.amount} on ${REINDEER[bet.deer]}`);
      if (this.rules.liftHold(now)) extra.push("⚠️ Lifts on hold (whiteout)");
      extra.push(...wxPanelLines()); // (wx) (season) today / tomorrow's weather, lift closures, the season
      this.ui.renderPanel(day, now, plan, auroraForecast(plan), extra, pick?.key ?? null, day + this.rules.shift); // (clock) weekday of the shared world day
    }
    const ms = performance.now() - t0;
    this.ms += (ms - this.ms) * 0.05;
  }

  /** Mirror the "Today in Levi" schedule into another element (the trail map's side panel); null to stop. */
  showScheduleIn(el: HTMLElement | null): void {
    this.ui.mirror = el;
    this.lastClock = 1; // re-render on the next update (also runs while paused)
  }

  /** HUD visibility (hide during title / overlays). */
  setHudVisible(on: boolean): void {
    this.ui.setVisible(on);
  }

  private raceEl: HTMLDivElement | null = null;
  /** The centred race / contest panel under the clock (null hides it). */
  private hudPanel(html: string | null): void {
    if (html === null || this.karaoke.visible) {
      if (this.raceEl) this.raceEl.style.display = "none";
      return;
    }
    if (!this.raceEl) {
      const e = (this.raceEl = document.createElement("div"));
      e.className = "panel ev-race";
      e.style.cssText =
        "position:absolute;top:64px;left:50%;transform:translateX(-50%);padding:10px 18px;text-align:center;font-size:14px;pointer-events:none;min-width:320px;max-width:560px";
      this.o.hudRoot.append(e);
    }
    this.raceEl.style.display = "";
    if ((this.raceEl as HTMLDivElement & { _h?: string })._h !== html) {
      this.raceEl.innerHTML = stripEmoji(html);
      (this.raceEl as HTMLDivElement & { _h?: string })._h = html;
    }
  }

  private raceHud(r: { next: number; total: number; t: number; missed: number; started: boolean } | null): void {
    if (!r) return this.hudPanel(null);
    const gate = r.next < r.total ? `Gate <b>${r.next + 1}</b> / ${r.total}` : "<b>FINISH!</b> Go go go!";
    const html = r.started
      ? `<div style="font-size:20px;font-weight:700">⛷️ ${r.t.toFixed(1)} s${r.missed ? ` <span style="color:#ff7a6a">+${r.missed * 2} s</span>` : ""}</div><div>${gate} · follow the green pillar</div>`
      : `<div style="font-size:18px;font-weight:700">⛷️ SLALOM: get ready!</div><div>Face downhill and push off (W). Ski through each gate at the <b>green pillar</b>.<br>Missed gate = +2 s · finish under the banner at the bottom.</div>`;
    this.hudPanel(html);
  }

  /** Big air / reindeer derby / karaoke: HUD panel, green beacon + arrow on the next thing to do. */
  private contestHud(s: SimState, cam: THREE.Vector3): void {
    const w = this.o.world;
    const T = (h: string) => `<div style="font-size:18px;font-weight:700">${h}</div>`;
    const a = this.rules.airStatus(s);
    if (a) {
      const K = this.P.kicker;
      const h = this.rules.active(s.time, "bigair");
      let html: string;
      if (a.phase === "ready") {
        const gy = w.heightAt(K.lip[0], K.lip[1]);
        this.beacons.add(K.lip[0], gy + RAMP_H, K.lip[1], "🎿", "quest", cam, true);
        this.targets.push({ key: "race", x: K.lip[0], y: gy, z: K.lip[1], label: "🎿 Kicker", kind: "quest" });
        const kmh = Math.round(Math.hypot(s.player.vx, s.player.vz) * 3.6);
        html = `${T(`🎿 BIG AIR · jump ${a.tries + 1}/${AIR_TRIES} · ${kmh} km/h`)}<div>Push off (<b>W</b>) and ride straight over the kicker at the <b>green pillar</b>.<br>In the air: let go of W, then hold <b>S</b> backflip · <b>W</b> frontflip · <b>A</b>/<b>D</b> spin. Land upright!</div>`;
      } else if (a.phase === "air") {
        const t = s.player.trick;
        const deg = (v: number) => Math.round((Math.abs(v) * 180) / Math.PI);
        html = `<div style="font-size:24px;font-weight:800;color:#7dff9a">AIR ${a.airT.toFixed(1)} s</div><div>flip ${deg(t?.flip ?? a.flip)}° · spin ${deg(t?.spin ?? a.spin)}°</div>`;
      } else {
        const L = a.last;
        html = L
          ? `${T(`${L.landed ? "🎿" : "💥"} ${L.name} · ${L.air.toFixed(1)} s air`)}<div>${JUDGES.map((j, i) => `${j} <b>${L.judges[i].toFixed(1)}</b>`).join(" · ")}<br>= <b style="font-size:18px">${L.total.toFixed(1)}</b> / 30</div>`
          : T("🎿 BIG AIR");
        if (h) {
          const rows = [...bigairField(h).map((f) => ({ n: f.name, v: f.score, me: false })), ...(a.best > 0 ? [{ n: "YOU", v: a.best, me: true }] : [])]
            .sort((x, y) => y.v - x.v)
            .slice(0, 5);
          html += `<div style="margin-top:4px;font-size:13px">${rows.map((r, i) => `<span style="${r.me ? "color:#7dff9a;font-weight:700" : ""}">${i + 1}. ${r.n} ${r.v.toFixed(1)}</span>`).join(" · ")}</div>`;
        }
        if (a.tries < AIR_TRIES) {
          html += `<div style="margin-top:4px"><b>E</b> at the landing or the judges' table: snowmobile tow back up (${AIR_TRIES - a.tries} jump${AIR_TRIES - a.tries > 1 ? "s" : ""} left)</div>`;
          const near = Math.hypot(s.player.x - K.land[0], s.player.z - K.land[1]) < 250 || Math.hypot(s.player.x - K.table[0], s.player.z - K.table[1]) < 30;
          if (!near) {
            const gy = w.heightAt(K.table[0], K.table[1]);
            this.beacons.add(K.table[0], gy, K.table[1], "🎿", "quest", cam, true);
            this.targets.push({ key: "race", x: K.table[0], y: gy, z: K.table[1], label: "🎿 Judges' table", kind: "quest" });
          }
        } else if (h) html += `<div style="margin-top:4px">No jumps left · final results at ${mmToClock(h.end)}</div>`;
      }
      return this.hudPanel(html);
    }
    const r = this.rules.sledStatus(s);
    if (r) {
      let html: string;
      if (r.done) {
        html = `${T(`🏁 ${r.t.toFixed(2)} s · place ${r.place}/4`)}<div>${r.place === 1 ? "Heat winner! Your reindeer demands lichen." : "Your reindeer is proud of you anyway. Probably."}</div>`;
      } else if (r.wait > 0) {
        html = `${T(`🛷 REINDEER DERBY · heat starts in ${Math.ceil(r.wait)} s`)}<div><b>W</b> = "Hyvä poro!" (faster, tires it) · <b>S</b> = brake · <b>A</b>/<b>D</b> = steer<br>${r.laps} laps through the <b>green pillars</b>. It's ice: the sled slides, steer early!</div>`;
      } else {
        const c = this.rules.derbyCp(r.next);
        const gy = w.heightAt(c[0], c[1]);
        const last = r.next === r.laps * r.cps - 1;
        this.beacons.add(c[0], gy, c[1], last ? "🏁" : "🚩", "quest", cam, true);
        this.targets.push({ key: "race", x: c[0], y: gy, z: c[1], label: last ? "🏁 FINISH" : `🚩 Marker ${(r.next % r.cps) + 1}/${r.cps}`, kind: "quest" });
        const lap = this.P.derby.loop.total;
        const me = (r.next / r.cps) * lap;
        const pos = 1 + derbyHeat(r.heat, lap).filter((n) => derbyNpcS(n, r.t, lap * DERBY_LAPS) > me + 2).length;
        const sp = Math.round(Math.hypot(r.vx, r.vz) * 3.6);
        const bar = `<span style="display:inline-block;width:120px;height:8px;border-radius:4px;background:#333;vertical-align:middle"><span style="display:block;height:8px;border-radius:4px;width:${Math.round(r.stam * 1.2)}px;background:${r.stam > 30 ? "#7dff6a" : "#ff6a4a"}"></span></span>`;
        html = `<div style="font-size:20px;font-weight:700">🛷 ${r.t.toFixed(1)} s · P${pos}/4${r.missed ? ` <span style="color:#ff7a6a">+${r.missed * 3} s</span>` : ""}</div><div>Lap <b>${r.lap}</b>/${r.laps} · marker ${(r.next % r.cps) + 1}/${r.cps} · ${sp} km/h</div><div>Reindeer stamina ${bar}${r.stop > 0 ? ' <b style="color:#ff7a6a">eating lichen…</b>' : ""}</div>`;
      }
      return this.hudPanel(html);
    }
    const kh = this.rules.karaokeHere(s);
    if (kh && this.P.karaoke) {
      const hs = (s as SimState & { happenings?: { kara?: { id: string; best: number } | null } }).happenings?.kara;
      const best = hs && hs.id === kh.id && hs.best > 0 ? hs.best : 0;
      const rows = [...karaokeField(kh).map((f) => ({ n: f.name, v: f.score, me: false })), ...(best ? [{ n: "YOU", v: best, me: true }] : [])]
        .sort((x, y) => y.v - x.v)
        .slice(0, 4);
      return this.hudPanel(
        `${T(`🎤 KARAOKE NIGHT at ${this.P.karaoke.name}`)}<div>Walk up to the pink <b>KARAOKE</b> sign on the stage and press <b>E</b> to sing.<br>Hit <b>← ↓ ↑ →</b> on the beat; the crowd is the jury.</div><div style="margin-top:4px;font-size:13px">${rows.map((r, i) => `<span style="${r.me ? "color:#7dff9a;font-weight:700" : ""}">${i + 1}. ${r.n} ${r.v}</span>`).join(" · ")}</div>`,
      );
    }
    this.hudPanel(null);
  }

  private pickTarget(px: number, pz: number): ArrowTarget | null {
    if (!this.targets.length) return null;
    const race = this.targets.find((t) => t.key === "race");
    if (race) return race;
    const soc = this.targets.find((t) => t.key === "social"); // (social) the player just accepted it
    if (soc && this.targetIdx < 0) return Math.hypot(soc.x - px, soc.z - pz) < 8 ? null : soc;
    const ski = this.targets.find((t) => t.key === "skis"); // (skis) SkiBuddy meeting point
    if (ski && this.targetIdx < 0) return Math.hypot(ski.x - px, ski.z - pz) < 6 ? null : ski;
    const tour = this.targets.find((t) => t.key === "tour"); // (tours) the start of the tour you booked
    if (tour && this.targetIdx < 0) return Math.hypot(tour.x - px, tour.z - pz) < 6 ? null : tour;
    const gd = this.targets.find((t) => t.key === "guide"); // (guide) the activity picked in Visit Sirkka
    if (gd && this.targetIdx < 0) return Math.hypot(gd.x - px, gd.z - pz) < 6 ? null : gd;
    if (this.targetIdx >= 0 && this.targetIdx < this.targets.length) return this.targets[this.targetIdx];
    // auto: the active quest's waypoint, else newest ping, else nearest live event, else nearest upcoming
    const quest = this.targets.find((t) => t.kind === "quest");
    if (quest) return Math.hypot(quest.x - px, quest.z - pz) < 6 ? null : quest;
    const ping = this.targets.find((t) => t.kind === "ping");
    if (ping) return ping;
    // (minhud) no automatic arrow to happenings: you pick one on the map (M) if you want to be led there
    return null;
  }

  /** The happenings that set up a scene in the world (props / crowds); false = not drawn (too far). */
  private scene(h: Happening, now: number, live: boolean, pos: number[], d: number, indoors: boolean): boolean {
    const px = pos[0],
      pz = pos[1];
    switch (h.kind) {
      case "reindeer":
        if (d < NEAR) return (this.race(h, now), true);
        break;
      case "slalom":
        if (d < NEAR + 300) return (this.slalom(h, now, live), true);
        break;
      case "foam":
        if (d < NEAR) return (this.foam(h, now), true);
        break;
      case "live":
        if (d < NEAR && now >= h.start - 40 && now < h.start + 90) return (this.queue(h, px, pz), true);
        break;
      case "sauna":
        if (d < NEAR) return (this.sauna(h, px, pz, now), true);
        break;
      case "polttarit":
        if (d < NEAR) return (this.polttarit(h, now, pos), true);
        break;
      case "celeb":
        if (d < NEAR) return (this.celeb(h, now), true);
        break;
      case "santa":
        if (d < NEAR) return (this.santa(h, px, pz, now), true);
        break;
      case "bigair":
        if (d < NEAR + 200) return (this.bigair(h, now, live), true);
        break;
      case "derby":
        if (d < NEAR + 200) return (this.derby(h, now, live), true);
        break;
      case "karaoke":
        if (d < NEAR && !indoors) return (this.karaokeDoor(h, px, pz, now), true);
        break;
      case "sculpture":
        return this.sculptures(h, now, this.camPos); // (only reached from windDown)
    }
    return false;
  }

  /** Ended happenings: hold the scene while the player is in it, then pack it away out of sight (see Linger). */
  private windDown(s: SimState, now: number, camera: THREE.Camera, dt: number): void {
    const cam = this.camPos;
    // what was on screen last frame and has just ended starts winding down
    for (const [id, r] of this.drawnPrev) {
      if (this.drawn.has(id) || this.linger.has(id) || now < r.h.end || now - r.t > 5) continue; // (big time skips: sleep / blackout just end it)
      this.linger.set(id, { h: r.h, t: r.t, x: r.x, z: r.z, hold: 0, leave: 0, gone: new Set() });
    }
    [this.drawn, this.drawnPrev] = [this.drawnPrev, this.drawn];
    this.drawn.clear();
    if (!this.linger.size) return;
    camera.updateMatrixWorld();
    _frustum.setFromProjectionMatrix(_pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const seen = (x: number, y: number, z: number, r: number) => {
      if ((x - cam.x) ** 2 + (y - cam.y) ** 2 + (z - cam.z) ** 2 > 380 * 380) return false;
      _sph.center.set(x, y + 1, z);
      _sph.radius = r;
      return _frustum.intersectsSphere(_sph);
    };
    const p = s.player;
    const qt = this.questTarget;
    for (const [id, L] of this.linger) {
      if (this.drawnPrev.has(id) || now < L.t - 1) {
        this.linger.delete(id); // live again (clock wound back)
        continue;
      }
      const pd = s.interior ? Infinity : Math.hypot(p.x - L.x, p.z - L.z);
      const engaged = pd < ENGAGE || (!!qt && Math.hypot(qt.x - L.x, qt.z - L.z) < 40 && pd < 80);
      const pos = [L.x, L.z, 0, 0];
      if (L.leave === 0 && engaged && L.hold < HOLD_MAX) {
        // the player is in the middle of it: keep everything (and everyone) exactly as it was
        L.hold += dt;
        this.scene(L.h, L.t, L.t < L.h.end, pos, 0, false);
        continue;
      }
      L.leave += dt;
      if (ACTORS_ONLY.has(L.h.kind) || L.leave > LEAVE_MAX) {
        this.linger.delete(id); // actors walk off by themselves (Actors.end); anything left goes now
        continue;
      }
      // pack away: actors leave, every prop stays until the camera can't see it (then it's gone for good)
      let kept = 0;
      const seq = new Map<InstBatch, number>();
      this.props.setGate((b, x, y, z) => {
        const n = seq.get(b) ?? 0;
        seq.set(b, n + 1);
        const k = b.mesh.name + "#" + n;
        if (L.gone.has(k)) return false;
        if (!seen(x, y, z, 5)) {
          L.gone.add(k);
          return false;
        }
        kept++;
        return true;
      });
      this.actors.ghost = this.quiet = true;
      try {
        if (L.h.kind === "santa") this.santaLeave(L);
        else this.scene(L.h, L.t, L.t < L.h.end, pos, 0, false);
      } finally {
        this.actors.ghost = this.quiet = false;
        this.props.setGate(null);
      }
      if (!kept) this.linger.delete(id);
    }
  }

  /** Santa's goodbye: wave, then the reindeer pull the sleigh off and up into the sky (the kids walk off). */
  private santaLeave(L: Linger): void {
    const sq = this.P.square;
    const x0 = L.x,
      z0 = L.z;
    const yaw = yawOf(sq[0] - x0, sq[1] - z0) + Math.PI / 2;
    const fx = -Math.sin(yaw),
      fz = -Math.cos(yaw);
    const k = L.leave;
    const go = k < 1.5 ? 0 : (k - 1.5) * (k - 1.5) * 3;
    const x = x0 + fx * go,
      z = z0 + fz * go;
    const lift = Math.max(0, go - 10) * 0.35;
    const y = this.y(x, z) + lift;
    this.props.sleighs.add(x, y, z, yaw, 1.3, 1.3, 1.3, -Math.min(0.35, lift * 0.02));
    if (!this.props.sleighs.ok) return; // out of sight: gone (Santa with it)
    for (const lat of [-0.7, 0.7])
      this.props.reindeer(x + fx * 4 + Math.cos(yaw) * lat, y + lift * 0.15, z + fz * 4 - Math.sin(yaw) * lat, yaw, this.time * 10, go > 0 ? 1 : 0);
    this.actors.ghost = false;
    const s = this.actors.get(`${L.h.id}:santa`, "local", "local");
    this.actors.set(s, x - fx * 0.3, y + 0.55, z - fz * 0.3, yaw, k < 1.5 ? "wave" : "sit");
    this.actors.ghost = true;
    this.quiet = false;
    if (k < 6) this.chant(`${L.h.id}:bye`, ["HO HO HOO! Hyvää joulua!", "Be nice, everyone!", "See you next year!"], x, y + 2.6, z, 3);
    this.quiet = true;
  }

  // ------------------------------------------------------------------ helpers
  private y(x: number, z: number): number {
    return this.o.world.heightAt(x, z);
  }

  private say(text: string, x: number, y: number, z: number, small = true): void {
    if (this.quiet) return; // a wind-down (Linger) says nothing
    if (Math.hypot(x - this.camPos.x, z - this.camPos.z) > 60) return;
    this.o.npcs.bubbles.say(text, new THREE.Vector3(x, y, z), { small, seconds: 2.6 });
  }

  /** Chants every few seconds from a random actor of a group. */
  private chant(key: string, lines: readonly string[], x: number, y: number, z: number, every = 4): void {
    const k = Math.floor(this.time / every);
    const tag = `${key}:${k}`;
    if (this.hooted.has(tag)) return;
    this.hooted.add(tag);
    if (this.hooted.size > 300) this.hooted.clear();
    let h = 0;
    for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) | 0;
    this.say(lines[Math.abs(h + k) % lines.length], x, y, z);
  }

  /**
   * Gathering crowd: n actors walk in from an outer ring during the first minutes and stand in a
   * loose ring facing the centre (or `face`).
   */
  private spectators(
    key: string,
    n: number,
    cx: number,
    cz: number,
    rIn: number,
    rOut: number,
    age: number,
    act: Act,
    face: [number, number] | null,
    outfit: Outfit = "street",
    role: Role = "tourist",
    tweak?: (l: Look, r: Rng) => void,
  ): void {
    const w = this.o.world;
    const k = Math.round(n * (0.6 + 0.4 * Math.min(1, (this.o.npcs as unknown as { stats(): { budget: number } }).stats?.().budget ?? 1)));
    for (let i = 0; i < k; i++) {
      const a = this.actors.get(`${key}:c${i}`, i % 5 === 4 ? "ski" : outfit, role, tweak);
      const ang = (i / k) * Math.PI * 2 + a.seed;
      const ri = rIn + ((a.seed * 7.3) % 1) * (rIn * 0.5);
      const tx = cx + Math.cos(ang) * ri,
        tz = cz + Math.sin(ang) * ri;
      const sx = cx + Math.cos(ang + 0.3) * rOut,
        sz = cz + Math.sin(ang + 0.3) * rOut;
      const arrive = 2 + (i % 7) * 0.8; // game minutes
      const f = smooth(age / arrive);
      const x = sx + (tx - sx) * f,
        z = sz + (tz - sz) * f;
      const fx = face ? face[0] : cx,
        fz = face ? face[1] : cz;
      if (f < 1) this.actors.set(a, x, w.heightAt(x, z), z, yawOf(tx - sx, tz - sz), "walk", 1.4);
      else this.actors.set(a, x, w.heightAt(x, z), z, yawOf(fx - x, fz - z), i % 3 === 0 ? "cheer" : act);
    }
  }

  // ------------------------------------------------------------------ happenings
  private torch(h: Happening, now: number, cam: THREE.Vector3): void {
    const P = this.P.torch;
    const lead = torchS(this.P, h, now);
    const N = 12;
    const flick = this.time * 13;
    const done = lead >= P.path.total - 0.5;
    for (let i = 0; i < N; i++) {
      let s = lead - i * 9;
      if (s < 0) continue;
      let x: number, z: number, yaw: number;
      if (done) {
        // gathered at the bottom in a half circle, torches up
        const [bx, bz] = P.base;
        P.path.at(P.path.total - 20, o4);
        const a = Math.atan2(o4[3], o4[2]) + Math.PI * 0.5 + (i / (N - 1) - 0.5) * 2.4;
        x = bx + Math.cos(a) * 10;
        z = bz + Math.sin(a) * 10;
        yaw = yawOf(bx - x, bz - z) + Math.PI;
        s = P.path.total;
      } else {
        P.path.at(s, o4);
        const lat = Math.sin(s / 22 + 0.5) * 7;
        x = o4[0] - o4[3] * lat;
        z = o4[1] + o4[2] * lat;
        const dl = Math.cos(s / 22 + 0.5) * (7 / 22);
        yaw = yawOf(o4[2] - o4[3] * dl, o4[3] + o4[2] * dl);
      }
      const y = this.y(x, z);
      const d = Math.hypot(x - cam.x, z - cam.z);
      if (d < NEAR) {
        const a = this.actors.get(`${h.id}:i${i}`, "ski", "instructor", (l) => {
          l.jacket = C("#d01818");
          l.pants = C("#1a1a1a");
          l.hatType = 0;
          l.hat = C("#d01818");
        });
        // in the line and in the half circle at the bottom, where torch bearers arrive at speed: never a body
        a.soft = true;
        this.actors.set(a, x, y, z, yaw, done ? "wave" : "torch", 7);
      }
      // flame: above the raised right hand
      const rx = Math.cos(yaw),
        rz = -Math.sin(yaw);
      const fy = y + 2.35 + Math.sin(flick + i) * 0.05;
      const fl = 0.8 + 0.2 * Math.sin(flick * 1.3 + i * 2.1);
      this.flames.add(x + rx * 0.3, fy, z + rz * 0.3, (d < 300 ? 1.1 : 2.2) * fl, 1, 0.55, 0.15, 1);
      this.flames.add(x + rx * 0.3, fy + 0.25, z + rz * 0.3, 0.5 * fl, 1, 0.9, 0.5, 1);
      if (d < 400) this.flames.add(x, y + 0.6, z, 9, 1, 0.45, 0.1, 0.18 * fl); // warm glow on the snow
    }
    // glögi stall + crowd at the bottom
    const [bx, bz] = P.base;
    if (Math.hypot(bx - cam.x, bz - cam.z) < NEAR) {
      P.path.at(P.path.total - 1, o4);
      const sx = bx + o4[2] * 14 + o4[3] * 6,
        sz = bz + o4[3] * 14 - o4[2] * 6;
      this.props.stalls.add(sx, this.y(sx, sz), sz, yawOf(bx - sx, bz - sz));
      for (let k = 0; k < 3; k++)
        this.puffs.add(
          sx + k * 0.4 - 0.4,
          this.y(sx, sz) + 1.4 + ((this.time * 0.6 + k * 0.33) % 1) * 1.5,
          sz,
          0.8,
          0.9,
          0.9,
          0.95,
          0.35 * (1 - ((this.time * 0.6 + k * 0.33) % 1)),
        );
      this.spectators(`${h.id}:fans`, 14, bx + o4[2] * 4, bz + o4[3] * 4, 11, 30, now - h.start, "point", [bx - o4[2] * 200, bz - o4[3] * 200], "ski", "skier");
      if (!done) this.chant(`${h.id}:fans`, ["Look, torches!", "Ooooh…", "Is that safe?", "Glögi is free?!", "Hyvää joulua!"], bx, this.y(bx, bz) + 2.4, bz, 5);
    }
  }

  private race(h: Happening, now: number): void {
    const { a, b, stand } = this.P.field;
    const dx = b[0] - a[0],
      dz = b[1] - a[1],
      L = Math.hypot(dx, dz);
    const ux = dx / L,
      uz = dz / L,
      lx = -uz,
      lz = ux;
    const yaw = yawOf(ux, uz);
    const t = now - h.start;
    const order = raceOrder(h);
    const rank = new Array(REINDEER.length);
    order.forEach((d, i) => (rank[d] = i));
    for (let i = 0; i < REINDEER.length; i++) {
      const lane = (i - 2.5) * 3.4;
      let s = 0;
      let run = 0;
      if (t >= RACE_BETS) {
        const T = 10 + rank[i] * 1.4 + (i % 2) * 0.3; // game minutes to the line
        const k = (t - RACE_BETS) / T;
        s = Math.min(1, k * k * (1.6 - 0.6 * k) + Math.sin(k * 9 + i) * 0.015 * (1 - k)) * (L - 8);
        run = k < 1 ? 1 : 0;
        if (t >= RACE_END) s = L - 8;
      }
      s = Math.max(0, s);
      const x = a[0] + ux * s + lx * lane,
        z = a[1] + uz * s + lz * lane;
      const y = this.y(x, z);
      this.props.reindeer(x + ux * 2.2, y, z + uz * 2.2, yaw, this.time * 9 + i, run);
      this.props.sleighs.add(x - ux * 0.8, y, z - uz * 0.8, yaw);
      const drv = this.actors.get(`${h.id}:d${i}`, "local", "local", (l) => (l.hat = C(["#e0302a", "#2a62e0", "#ffd21a", "#29a84a", "#9a3ae0", "#ff8a1a"][i])));
      this.actors.set(drv, x - ux * 0.6, y + 0.45, z - uz * 0.6, yaw, "sit");
    }
    // start / finish banners, bookie stand
    this.props.banners.add(a[0], this.y(a[0], a[1]), a[1], yaw + Math.PI / 2);
    this.props.banners.add(b[0], this.y(b[0], b[1]), b[1], yaw + Math.PI / 2);
    this.props.stalls.add(stand[0], this.y(stand[0], stand[1]), stand[1], yawOf(a[0] - stand[0], a[1] - stand[1]));
    const bk = this.actors.get(`${h.id}:bookie`, "local", "local", (l) => {
      l.hatType = 2;
      l.jacket = C("#1f3f9f");
    });
    const bx = stand[0] + (a[0] - stand[0]) * 0.08,
      bz = stand[1] + (a[1] - stand[1]) * 0.08;
    this.actors.set(bk, bx, this.y(bx, bz), bz, yawOf(a[0] - bx, a[1] - bz), t < RACE_BETS ? "wave" : "cheer");
    if (t < RACE_BETS)
      this.chant(
        `${h.id}:bk`,
        ["Bets! Place your bets! (E)", "Pertti is a sure thing. Trust me.", "Salama never loses. Except Tuesdays."],
        bx,
        this.y(bx, bz) + 2.2,
        bz,
        5,
      );
    // spectators along the track
    const mid: [number, number] = [a[0] + ux * L * 0.55 + lx * 16, a[1] + uz * L * 0.55 + lz * 16];
    const n = 18;
    for (let i = 0; i < n; i++) {
      const side = i % 2 ? 1 : -1;
      const f = 0.15 + (i / n) * 0.8;
      const x = a[0] + ux * L * f + lx * side * (13 + (i % 3)),
        z = a[1] + uz * L * f + lz * side * (13 + (i % 3));
      const act: Act = t >= RACE_BETS && t < RACE_END + 4 ? "cheer" : "idle";
      const sp = this.actors.get(`${h.id}:s${i}`, i % 4 ? "street" : "kid", i % 4 ? "tourist" : "kid");
      this.actors.set(sp, x, this.y(x, z), z, yawOf(-lx * side, -lz * side), act);
    }
    if (t >= RACE_BETS && t < RACE_END) {
      this.chant(
        `${h.id}:crowd`,
        ["GO GO GO!", "Come on Pertti!!", "That one's going the wrong way!", "PORO! PORO!", "Rudolfin Serkku is eating snow!"],
        mid[0],
        this.y(mid[0], mid[1]) + 2.4,
        mid[1],
        3,
      );
      if (Math.floor(this.time * 0.5) !== Math.floor((this.time - 0.016) * 0.5))
        audio.play("cheer", { x: mid[0], y: this.y(mid[0], mid[1]) + 1.5, z: mid[1] }, { gain: 0.6, ref: 15 });
    }
  }

  private slalom(h: Happening, now: number, live: boolean): void {
    const sl = this.P.slalom;
    sl.gates.forEach((g, i) => {
      const side = i % 2 ? 1 : -1;
      const y1 = this.y(g.x, g.z);
      const ox = g.x + g.ox * side * 1.0,
        oz = g.z + g.oz * side * 1.0;
      this.props.poles.add(g.x, y1, g.z);
      this.props.poles.add(ox, this.y(ox, oz), oz);
      this.props.flags.add((g.x + ox) / 2, y1, (g.z + oz) / 2, Math.atan2(g.ox, g.oz) + Math.PI / 2, 1, 1, 1);
      this.props.tint(this.props.flags, g.red ? C("#e01e1e") : C("#1e5fe0"));
    });
    const [sx, sz] = sl.start,
      [fx, fz] = sl.finish;
    const sp = sl.path.at(1);
    this.props.huts.add(sx - sp[3] * 6, this.y(sx - sp[3] * 6, sz + sp[2] * 6), sz + sp[2] * 6, yawOf(sp[2], sp[3]));
    this.props.huts.add(sl.office[0], this.y(sl.office[0], sl.office[1]), sl.office[1], yawOf(fx - sl.office[0], fz - sl.office[1]));
    const fp = sl.path.at(sl.path.total - 2);
    this.props.banners.add(fx, this.y(fx, fz), fz, yawOf(fp[2], fp[3]) + Math.PI / 2);
    if (!live) return;
    // NPC racer doing runs through the gates every ~50 game minutes... (50 s)
    // NPC racers: run the gates, brake past the finish into a "finish pen" slot, hang around for one
    // more run, then walk off to the race office (so nobody pops in or out at the bottom)
    const L = this.slalomLine;
    const n = Math.floor((now - h.start) / 50);
    const cyc = (now - h.start) % 50;
    L.at(L.total, o4);
    const ex = o4[2],
      ez = o4[3]; // finish direction
    const [ofx, ofz] = sl.finish;
    const slot = (k: number): [number, number] => {
      const j = ((k % 3) + 3) % 3;
      const fwd = 9 + j * 1.2,
        lat = (j - 1) * 2.4;
      return [ofx + ex * fwd - ez * lat, ofz + ez * fwd + ex * lat];
    };
    const racer = (k: number) => this.actors.get(`${h.id}:racer${((k % 6) + 6) % 6}`, "ski", "skier", (l) => (l.hatType = 1));
    const runT = L.total / 11;
    if (cyc < runT) {
      L.at(cyc * 11, o4);
      this.actors.set(racer(n), o4[0], this.y(o4[0], o4[1]), o4[1], yawOf(o4[2], o4[3]), "ski", 11);
    } else {
      // brake from 11 m/s into the pen slot
      const [px, pz] = slot(n);
      const k = Math.min(1, (cyc - runT) / 2.4);
      const e = 1 - (1 - k) * (1 - k);
      const x = ofx + (px - ofx) * e,
        z = ofz + (pz - ofz) * e;
      this.actors.set(racer(n), x, this.y(x, z), z, yawOf(ex, ez), k < 1 ? "ski" : "cheer", k < 1 ? 11 * (1 - k) : 0);
    }
    if (n >= 1) {
      const [px, pz] = slot(n - 1);
      this.actors.set(racer(n - 1), px, this.y(px, pz), pz, yawOf(-ex, -ez) + 0.6, cyc < 8 ? "cheer" : "idle");
    }
    if (n >= 2 && cyc < 30) {
      const [px, pz] = slot(n - 2);
      const [qx, qz] = sl.office;
      const k = cyc / 30;
      const x = px + (qx - px) * k,
        z = pz + (qz - pz) * k;
      this.actors.set(racer(n - 2), x, this.y(x, z), z, yawOf(qx - px, qz - pz), "walk", 1.3);
    }
    this.spectators(`${h.id}:fans`, 12, fx, fz, 12, 30, now - h.start, "cheer", null, "ski", "skier");
    this.chant(`${h.id}:fans`, ["Hop hop hop!", "Kovaa! Kovaa!", "Gate! GATE!", "Faster than my ex!"], fx, this.y(fx, fz) + 2.4, fz, 4);
  }

  /** (solid2) how far out from the foam venue's door its banner stands (off any road) */
  private foamBanner: number | undefined;
  private foam(h: Happening, now: number): void {
    const v = this.P.foam!;
    const [cx, cz] = doorFront(v, 6);
    const y0 = this.y(cx, cz);
    const grow = smooth((now - h.start) / 10) * smooth((h.end - now) / 6);
    const n = Math.round(110 * grow);
    for (let i = 0; i < n; i++) {
      const a = i * 2.399,
        r = Math.sqrt(i / 110) * 7;
      const x = cx + Math.cos(a) * r,
        z = cz + Math.sin(a) * r;
      const s = (0.9 + ((i * 0.37) % 0.6)) * (1.2 - r / 10) * grow;
      this.props.foam.add(x, y0 + s * 0.3 + Math.sin(this.time * 2 + i) * 0.06, z, i, s, s * 0.7, s);
    }
    for (let i = 0; i < 30 * grow; i++) {
      const k = (this.time * 0.35 + i * 0.137) % 1;
      const a = i * 1.7;
      this.puffs.add(cx + Math.cos(a) * 4 * k, y0 + 1 + k * 6, cz + Math.sin(a) * 4 * k, 0.35, 1, 1, 1, 0.8 * (1 - k));
    }
    // (solid2) the banner's poles are solid and NPC traffic does not dodge: nearer the door when a pole would stand on a road
    const by = yawOf(v.door[0] - v.x, v.door[1] - v.z) + Math.PI / 2;
    const bd = (this.foamBanner ??= (() => {
      for (const d of [6, 5, 4, 3, 2.2]) {
        const [x, z] = doorFront(v, d);
        if (![-3, 3].some((o) => this.o.world.isOnRoad(x + Math.cos(by) * o, z - Math.sin(by) * o))) return d;
      }
      return -1; // no room off the road: no banner
    })());
    if (bd > 0) {
      const [bx, bz] = doorFront(v, bd);
      this.props.banners.add(bx, this.y(bx, bz), bz, by);
    }
    for (let i = 0; i < 16; i++) {
      const a = this.actors.get(`${h.id}:d${i}`, i % 2 ? "ski" : "street", "partier");
      a.drunk = (i % 3) * 0.3;
      const ang = i * 2.1,
        r = 1.5 + (i % 4) * 1.3;
      const x = cx + Math.cos(ang) * r,
        z = cz + Math.sin(ang) * r;
      this.actors.set(a, x, this.y(x, z) - 0.35 * grow, z, ang + this.time * 0.2, "dance");
    }
    this.chant(`${h.id}:d`, ["VAAHTOA!", "I lost a boot!", "Best. Day. Ever.", "It's in my ears!", "Ski boots are dance shoes now"], cx, y0 + 2.4, cz, 3.5);
  }

  private queue(h: Happening, x: number, z: number): void {
    const v = this.P.arena!;
    const ox = v.door[0] - v.x,
      oz = v.door[1] - v.z,
      l = Math.hypot(ox, oz) || 1;
    const tx = -oz / l,
      tz = ox / l;
    for (let i = 0; i < 16; i++) {
      const a = this.actors.get(`${h.id}:q${i}`, "street", i % 3 ? "partier" : "drunk");
      a.drunk = i % 3 ? 0.1 : 0.6;
      const qx = x + tx * (2 + i * 0.8),
        qz = z + tz * (2 + i * 0.8);
      this.actors.set(a, qx + (i % 2) * 0.4, this.y(qx, qz), qz, yawOf(-tx, -tz) + Math.sin(i) * 0.4, i % 4 === 0 ? "phone" : "idle");
    }
    this.chant(
      `${h.id}:q`,
      ["Who's playing tonight?", "I heard they cover Lordi… no, not THAT Lordi.", "Is this the queue for the queue?", "My toes are a rumour"],
      x + tx * 6,
      this.y(x, z) + 2.3,
      z + tz * 6,
      6,
    );
  }

  private sauna(h: Happening, x: number, z: number, now: number): void {
    const v = this.P.sauna!;
    const y0 = this.y(x, z);
    for (let i = 0; i < 20; i++) {
      const k = (this.time * 0.25 + i * 0.05) % 1;
      const a = i * 2.3;
      this.puffs.add(
        v.door[0] + Math.cos(a) * k * 2,
        this.y(v.door[0], v.door[1]) + 2 + k * 7,
        v.door[1] + Math.sin(a) * k * 2,
        1.4 + k * 3,
        0.85,
        0.88,
        0.95,
        0.35 * (1 - k),
      );
    }
    this.props.stoves.add(x + 3, y0, z + 2);
    this.spectators(h.id, 12, x, z, 4, 20, now - h.start, "cheer", [v.door[0], v.door[1]], "street", "local", (l, r) => {
      l.jacket = SKIN[r.int(3)];
      l.pants = C("#f4f4f4");
      l.hatType = 0;
      l.hat = C("#e8e2d0");
      l.bulk = 0.85;
      l.feat = (l.feat ?? 0) & ~(1 << 13);
    });
    this.chant(h.id, ["Lisää löylyä!", "105 degrees is for beginners", "Veikko hasn't blinked in 20 minutes", "AVANTOON!"], x, y0 + 2.3, z, 5);
  }

  private polttarit(h: Happening, now: number, pos: number[]): void {
    const [x, z] = pos;
    for (let i = 0; i < STAG.n; i++) {
      const groom = i === 0;
      const a = this.actors.get(`${h.id}:p${i}`, "street", groom ? "drunk" : "partier", (l, r) => {
        if (groom) {
          l.jacket = C("#ffe11a"); // the banana suit
          l.pants = C("#ffe11a");
          l.hat = C("#ffe11a");
          l.hatType = 0;
        } else {
          l.jacket = C(r.chance(0.5) ? "#ff5ad8" : "#1fd1c1");
          l.hat = C("#ffffff");
          l.hatType = 0;
        }
      });
      a.drunk = groom ? 0.8 : 0.35;
      // each member walks the round along the roads in its own place in the file (src/events/barWalk.ts)
      const m = polttaritAt(this.P, h, now, i, o6);
      const px = m[0],
        pz = m[1];
      if (m[2] !== 0 || m[3] !== 0) this.actors.set(a, px, this.y(px, pz), pz, yawOf(m[2], m[3]), "walk", 1.3);
      else this.actors.set(a, px, this.y(px, pz), pz, groom ? this.time * 0.5 : yawOf(m[4] - px, m[5] - pz), groom ? "dance" : i % 2 ? "cheer" : "dance");
    }
    this.chant(
      h.id,
      ["POLTTARIT! POLTTARIT!", "Hey you! Dare? (E)", "He's getting married on Saturday!", "One more bar!", "The banana must dance!"],
      x,
      this.y(x, z) + 2.4,
      z,
      4,
    );
  }

  /** Rules.starAt: whether and where this client draws sighting h's celebrity (STAR_*, position in out). */
  private starAt(h: Happening, out: number[]): number {
    const S = this.star;
    // drawn in the latest frame (the markers ask before this frame's crowd is placed)
    if (S.id === h.id && S.frame >= this.frame - 1) {
      out[0] = S.x;
      out[1] = S.z;
      return S.door >= 0 || S.lag > LAG_HERE ? STAR_COMING : STAR_HERE;
    }
    livePos(this.P, h, this.lastState?.time ?? h.start, o2b);
    return Math.hypot(o2b[0] - this.camPos.x, o2b[1] - this.camPos.z) < NEAR ? STAR_AWAY : STAR_FAR;
  }

  /** Out of view: beyond drawing range, or outside the camera's frustum. */
  private unseen(x: number, z: number): boolean {
    const y = this.y(x, z);
    const c = this.camPos;
    if ((x - c.x) ** 2 + (y - c.y) ** 2 + (z - c.z) ** 2 > 380 * 380) return true;
    this.sph.center.set(x, y + 1, z);
    this.sph.radius = 1.5;
    return !this.frustum.intersectsSphere(this.sph);
  }

  /**
   * A crowd turning up for this client (the sighting starts near it, or it comes near one): how far behind the shared
   * clock to start it so that every member starts out of view, on the road the group comes in by, and walks in. The
   * shortest such lag, up to ENTER_MAX metres back; if every one is in view (the road in is in view all the way), the
   * lag whose nearest member is farthest from the camera.
   */
  private entrance(h: Happening, now: number): number {
    let best = 0,
      bestD = -1;
    for (let m = 0; m <= ENTER_MAX; m += 5) {
      const lag = m / ENTOURAGE.pace;
      let all = true,
        nearest = Infinity;
      for (let i = 0; i < ENTOURAGE.n; i++) {
        entourageAt(this.P, h, now, i, o6, lag);
        if (!this.unseen(o6[0], o6[1])) all = false;
        nearest = Math.min(nearest, Math.hypot(o6[0] - this.camPos.x, o6[1] - this.camPos.z));
      }
      if (all) return lag;
      if (nearest > bestD) {
        bestD = nearest;
        best = lag;
      }
    }
    this.entryBest = best;
    return -1;
  }

  /**
   * The stop whose bar the crowd can come out of instead (-1 = none): the group stands there now and still will once
   * the last of them is out, and the bar's door has a clear way to the stop.
   */
  private exitStop(h: Happening, now: number): number {
    const B = this.P.barWalk;
    let k = -1;
    let T = 0;
    for (let w = 0; w < 2; w++) {
      const t = now + T;
      entourageAt(this.P, h, t, 0, o6);
      if (o6[2] !== 0 || o6[3] !== 0) return -1;
      entourageAt(this.P, h, t, ENTOURAGE.n - 1, o6);
      if (o6[2] !== 0 || o6[3] !== 0) return -1;
      let at = -1;
      for (let j = 0; j < B.stops.length; j++) if (B.stops[j][0] === o6[4] && B.stops[j][1] === o6[5]) at = j;
      if (at < 0 || (k >= 0 && at !== k)) return -1;
      k = at;
      T = exitTime(B, ENTOURAGE, k);
      if (T < 0) return -1;
    }
    return k;
  }

  private celeb(h: Happening, now: number): void {
    const S = this.star;
    // a crowd this client did not draw in the latest frame turns up out of sight and walks in, or else comes out of
    // the bar's door; only if neither can be, it starts as far from the camera as it can
    if (S.id !== h.id || S.frame < this.frame - 1 || !this.actors.placed(`${h.id}:star`)) {
      S.id = h.id;
      S.door = -1;
      S.lag = this.entrance(h, now);
      if (S.lag < 0) {
        S.door = this.exitStop(h, now);
        S.t0 = now;
        S.lag = S.door >= 0 ? 0 : this.entryBest;
      }
    } else if (S.lag > 0) {
      // catch up with the shared clock: quickly while everyone stands (it does not show), a brisk 25 % while walking
      entourageAt(this.P, h, now, 0, o6, S.lag);
      let still = o6[2] === 0 && o6[3] === 0;
      entourageAt(this.P, h, now, ENTOURAGE.n - 1, o6, S.lag);
      still &&= o6[2] === 0 && o6[3] === 0;
      S.lag = Math.max(0, S.lag - this.dt * (still ? 3 : 0.25));
    }
    let coming = false;
    // the celebrity leads, the fans crowd round at a bar and follow in pairs along the road (src/events/barWalk.ts)
    for (let i = 0; i < ENTOURAGE.n; i++) {
      const star = i === 0;
      const k = i - 1;
      let m = o6;
      if (S.door >= 0) {
        // out of the door one after another, each on its own way round the others to its place in the ring
        const r = barExit(this.P.barWalk, ENTOURAGE, S.door, i, now - S.t0, o6);
        if (r === 0) {
          coming = true;
          continue; // still inside
        }
        if (r === 1) coming = true;
        else entourageAt(this.P, h, now, i, o6);
      } else m = entourageAt(this.P, h, now, i, o6, S.lag);
      const a = star
        ? this.actors.get(`${h.id}:star`, "ski", "skier", starLook)
        : this.actors.get(`${h.id}:f${k}`, k % 3 ? "street" : "kid", k % 3 ? "tourist" : "kid");
      const px = m[0],
        pz = m[1];
      if (star) {
        S.x = px;
        S.z = pz;
        S.frame = this.frame;
      }
      if (m[2] !== 0 || m[3] !== 0) this.actors.set(a, px, this.y(px, pz), pz, yawOf(m[2], m[3]), "walk", 1.2);
      else if (star) this.actors.set(a, px, this.y(px, pz), pz, this.time * 0.3, "wave", 1.2);
      else {
        this.actors.set(a, px, this.y(px, pz), pz, yawOf(m[4] - px, m[5] - pz), "phone", 1.2);
        // camera flashes
        if (Math.sin(this.time * 3.1 + k * 2.7) > 0.97) this.flames.add(px, this.y(px, pz) + 1.9, pz, 1.6, 1, 1, 1, 1);
      }
    }
    if (S.door >= 0 && !coming) S.door = -1; // all out and in their places: on the shared clock from here
    const x = S.x,
      z = S.z;
    const ce = celebOf(seedDay(h)); // (clock)
    this.chant(
      h.id,
      [`It's ${ce.name.split(" ")[0]}!!`, "Can I get a selfie?!", "Sign my helmet!", "I'm your biggest fan (since today)", "Ho-hoo, autograph!"],
      x,
      this.y(x, z) + 2.5,
      z,
      3.5,
    );
  }

  private santa(h: Happening, x0: number, z0: number, now: number): void {
    const sq = this.P.square;
    const yaw = yawOf(sq[0] - x0, sq[1] - z0) + Math.PI / 2;
    const fx = -Math.sin(yaw),
      fz = -Math.cos(yaw);
    // (when the visit is over the sleigh leaves in santaLeave())
    void now;
    const x = x0,
      z = z0;
    const y = this.y(x, z);
    this.props.sleighs.add(x, y, z, yaw, 1.3);
    for (const lat of [-0.7, 0.7]) {
      const rx = Math.cos(yaw) * lat,
        rz = -Math.sin(yaw) * lat;
      this.props.reindeer(x + fx * 4 + rx, y, z + fz * 4 + rz, yaw, this.time, 0);
    }
    const s = this.actors.get(`${h.id}:santa`, "local", "local", (l) => {
      l.jacket = C("#c8141c");
      l.pants = C("#c8141c");
      l.hat = C("#c8141c");
      l.hatType = 0;
      l.hair = C("#f4f4f4");
      l.feat = ((l.feat ?? 0) | (1 << 1) | (1 << 2) | (1 << 12) | (1 << 5)) & ~(1 << 13);
      l.bulk = 1.35;
      l.scale = 1.08;
    });
    this.actors.set(s, x - fx * 0.3, y + 0.55, z - fz * 0.3, yaw + Math.PI / 2, "sit");
    // kids' queue towards the square
    const qx = Math.cos(yaw + Math.PI / 2),
      qz = -Math.sin(yaw + Math.PI / 2);
    for (let i = 0; i < 9; i++) {
      const kid = i % 3 !== 2;
      const a = this.actors.get(`${h.id}:k${i}`, kid ? "kid" : "street", kid ? "kid" : "tourist");
      const px = x + qx * (2.5 + i * 0.9) + (i % 2) * 0.3,
        pz = z + qz * (2.5 + i * 0.9);
      this.actors.set(a, px, this.y(px, pz), pz, yawOf(x - px, z - pz), i === 0 ? "wave" : "idle");
    }
    this.chant(h.id, ["HO HO HOO!", "Have you been nice this year?", "Joulupukki has seen your bar tab", "Next! No pushing, Elias."], x, y + 2.6, z, 5);
  }

  private sculptures(h: Happening, now: number, cam: THREE.Vector3): boolean {
    const S = this.P.sculptures;
    if (!S.length || Math.hypot(S[0][0] - cam.x, S[0][1] - cam.z) > NEAR) return false;
    const build = Math.min(1, Math.max(0.12, (now - h.start) / (6 * 60)));
    const live = now < h.end;
    S.forEach(([x, z], i) => {
      const k = i % this.props.sculpt.length;
      const y = this.y(x, z);
      const yaw = yawOf(this.P.square[0] - x, this.P.square[1] - z);
      this.props.sculpt[k].add(x, y, z, yaw, 1, build * (1 + 0.05 * Math.sin(i)), 1);
      if (build < 1) {
        this.props.blocks.add(x + 2.4, y, z + 1.2, i, 1.4, 1.2 * (1 - build) + 0.2, 1.2);
        for (let w = 0; w < 2; w++) {
          const a = this.actors.get(`${h.id}:w${i}:${w}`, "local", "local");
          const ang = i + w * 3.1;
          const ax = x + Math.cos(ang) * 2.4,
            az = z + Math.sin(ang) * 2.4;
          this.actors.set(a, ax, this.y(ax, az), az, yawOf(x - ax, z - az), "shovel");
        }
      } else if (live && now >= h.end - 60) {
        for (let v = 0; v < 3; v++) {
          const a = this.actors.get(`${h.id}:v${i}:${v}`, "street", "tourist");
          const ang = i * 1.3 + v * 0.9;
          const ax = x + Math.cos(ang) * 4.2,
            az = z + Math.sin(ang) * 4.2;
          this.actors.set(a, ax, this.y(ax, az), az, yawOf(x - ax, z - az), v ? "point" : "phone");
        }
      }
      if (live && Math.hypot(x - cam.x, z - cam.z) < 25)
        this.chant(`${h.id}:${i}`, [`"${SCULPTURES[k]}"`, "Is that… a reindeer?", "Needs more nose", "Vote for this one! (E)"], x, y + 4.5 * build + 0.8, z, 7);
    });
    return true;
  }

  // ------------------------------------------------------------------ big air
  private bigair(h: Happening, now: number, live: boolean): void {
    const K = this.P.kicker;
    const [lx, lz] = K.lip;
    const [dx, dz] = K.dir;
    const yaw = yawOf(dx, dz);
    const ly = this.y(lx, lz);
    const back = this.y(lx - dx * RAMP_L, lz - dz * RAMP_L);
    this.props.kickers.add(lx, ly, lz, yaw, 1, 1, 1, -Math.atan2(back - ly, RAMP_L));
    // start hut at the top of the in-run, judges' table + banner at the landing
    const [sx, sz] = K.start;
    this.props.huts.add(sx - dz * 6, this.y(sx - dz * 6, sz + dx * 6), sz + dx * 6, yaw);
    const [tx, tz] = K.table,
      [ax, az] = K.land;
    this.props.stalls.add(tx, this.y(tx, tz), tz, yawOf(ax - tx, az - tz) + Math.PI);
    this.props.banners.add(ax + dx * 18, this.y(ax + dx * 18, az + dz * 18), az + dz * 18, yaw + Math.PI / 2);
    // three judges behind the table, holding up cards after each jump
    const fx = (ax - tx) / 16,
      fz = (az - tz) / 16;
    const rs = this.rules.airStatus(this.lastState!);
    const shown = rs?.last ? `${rs.id}:${rs.tries}` : "";
    const fresh = shown && shown !== this.airShown;
    JUDGES.forEach((name, i) => {
      const lat = (i - 1) * 1.1;
      const jx = tx - fx * 0.9 - fz * lat,
        jz = tz - fz * 0.9 + fx * lat;
      const a = this.actors.get(`${h.id}:j${i}`, "local", "local", (l) => {
        l.jacket = C(["#1f3f9f", "#c8141c", "#ffd21a"][i]);
        l.hatType = 2;
      });
      const card = !!rs?.last && this.time - this.airCardT < 6;
      this.actors.set(a, jx, this.y(jx, jz), jz, yawOf(fx, fz), card ? "cheer" : i === 1 ? "phone" : "idle");
      if (fresh && rs?.last) this.say(`${name.split(" ")[0]}: ${rs.last.judges[i].toFixed(1)}`, jx, this.y(jx, jz) + 2.3, jz, false);
    });
    if (fresh) {
      this.airShown = shown;
      this.airCardT = this.time;
      audio.play(rs!.last!.landed ? "cheer" : "groan", { x: ax, y: this.y(ax, az) + 1.5, z: az }, { gain: 0.8, ref: 20 });
    }
    this.spectators(`${h.id}:fans`, 14, ax - dz * 13, az + dx * 13, 6, 25, now - h.start, "cheer", [ax, az], "ski", "skier");
    if (!live) return;
    // NPC demo jumpers: one every 40 s, straight down the in-run, launch, spin, land, ride out
    const field = bigairField(h);
    const cyc = 40;
    const n = Math.floor((now - h.start) / cyc);
    const t = (now - h.start) % cyc;
    const rider = field[((n % field.length) + field.length) % field.length];
    const a = this.actors.get(`${h.id}:rider${n % 5}`, "ski", "skier", (l) => (l.hatType = 1));
    const v = 14,
      acc = (v * v) / (2 * 50),
      tIn = v / acc;
    const P = K.path;
    if (t < tIn) {
      const sIn = 0.5 * acc * t * t;
      o4[0] = K.start[0] + dx * sIn;
      o4[1] = K.start[1] + dz * sIn;
      o4[2] = dx;
      o4[3] = dz;
      let y = this.y(o4[0], o4[1]);
      const d = (o4[0] - lx) * dx + (o4[1] - lz) * dz;
      if (d > -RAMP_L && d < 0) y += RAMP_H * Math.pow((d + RAMP_L) / RAMP_L, 1.6);
      this.actors.set(a, o4[0], y, o4[1], yawOf(o4[2], o4[3]), "ski", v);
    } else {
      // ballistic flight from the lip, then down the landing
      const vy = Math.min(13, 2.8 + 0.62 * v);
      const y0 = ly + RAMP_H;
      let tl = 0.2;
      while (tl < 5 && y0 + vy * tl - 4.9 * tl * tl > this.y(lx + dx * v * tl, lz + dz * v * tl)) tl += 0.05;
      const ta = t - tIn;
      if (ta < tl) {
        const x = lx + dx * v * ta,
          z = lz + dz * v * ta;
        const spin = rider.spin * Math.PI * Math.min(1, ta / (tl * 0.85));
        this.actors.set(a, x, y0 + vy * ta - 4.9 * ta * ta, z, yaw + spin, "ski", v);
      } else {
        const ro = ta - tl;
        const sOut = K.s + v * tl + Math.min(v * ro - 1.2 * ro * ro, (v * v) / 2.4);
        P.at(Math.min(P.total - 1, sOut), o4);
        const stopped = ro > v / 1.2;
        this.actors.set(
          a,
          o4[0],
          this.y(o4[0], o4[1]),
          o4[1],
          yawOf(o4[2], o4[3]) + (rider.spin % 2 ? Math.PI : 0),
          stopped ? "cheer" : "ski",
          stopped ? 0 : v - 1.2 * ro,
        );
        if (ro < 0.1) {
          this.say(`${rider.name.split(" ")[0]}: ${rider.trick}!`, o4[0], this.y(o4[0], o4[1]) + 2.4, o4[1], false);
          audio.play("cheer", { x: ax, y: this.y(ax, az) + 1.5, z: az }, { gain: 0.6, ref: 15 });
        }
        if (ro > 1 && ro < 1.2)
          JUDGES.forEach((_, i) => {
            const lat = (i - 1) * 1.1;
            const jx = tx - fx * 0.9 - fz * lat,
              jz = tz - fz * 0.9 + fx * lat;
            this.say((Math.round((rider.score / 3 + (hash01(n, i) - 0.5) * 1.5) * 2) / 2).toFixed(1), jx, this.y(jx, jz) + 2.3, jz);
          });
      }
    }
    this.chant(
      `${h.id}:fans`,
      ["SEND IT!", "Hyvä!", "Was that a 720 or a fall?", "Do a backflip! (S)", "Land it, land it!"],
      ax - dz * 13,
      this.y(ax - dz * 13, az + dx * 13) + 2.4,
      az + dx * 13,
      5,
    );
  }
  private airCardT = -99;

  // ------------------------------------------------------------------ reindeer derby
  private derby(h: Happening, now: number, live: boolean): void {
    const D = this.P.derby;
    const L = D.loop;
    const lap = L.total;
    // course: a pole + flag pair at every marker, start/finish banner, herders' tent
    for (let k = 0; k < DERBY_CPS; k++) {
      const c = this.rules.derbyCp(k, o4);
      const nx = -c[3],
        nz = c[2];
      for (const side of [-1, 1]) {
        const px = c[0] + nx * side * 7,
          pz = c[1] + nz * side * 7;
        this.props.poles.add(px, this.y(px, pz), pz);
      }
      this.props.flags.add(c[0] + nx * 7.4, this.y(c[0], c[1]), c[1] + nz * 7.4, Math.atan2(nx, nz) + Math.PI / 2, 1, 1, 1);
      this.props.tint(this.props.flags, k === DERBY_CPS - 1 ? C("#ffd21a") : k % 2 ? C("#e01e1e") : C("#1e5fe0"));
    }
    const [sx, sz] = D.start,
      [dx, dz] = D.dir;
    this.props.banners.add(sx, this.y(sx, sz), sz, yawOf(dx, dz) + Math.PI / 2);
    const [tx, tz] = D.tent;
    this.props.stalls.add(tx, this.y(tx, tz), tz, yawOf(sx - tx, sz - tz));
    const herder = this.actors.get(`${h.id}:herder`, "local", "local", (l) => {
      l.jacket = C("#1f3f9f");
      l.hat = C("#c8141c");
      l.hatType = 2;
    });
    const hx = tx + (sx - tx) * 0.25,
      hz = tz + (sz - tz) * 0.25;
    this.actors.set(herder, hx, this.y(hx, hz), hz, yawOf(sx - hx, sz - hz), "wave");
    this.props.reindeer(hx + 2.2, this.y(hx + 2.2, hz), hz, yawOf(sx - hx, sz - hz) + 0.8, this.time, 0);
    this.chant(
      `${h.id}:herder`,
      ["Sign up here! (E)", "Pertti bites. Only a little.", "Hold the reins, not the antlers!", "Next heat soon!"],
      hx,
      this.y(hx, hz) + 2.2,
      hz,
      5,
    );
    const ox = (tx - sx) / 9,
      oz = (tz - sz) / 9; // away from the track
    this.spectators(`${h.id}:fans`, 12, tx + ox * 7 + oz * 6, tz + oz * 7 - ox * 6, 4, 22, now - h.start, "cheer", [sx, sz], "street", "tourist");
    if (!live) return;
    // NPC sleds of the current heat (wall clock: the same heat for everyone online)
    const clock = this.rules.clock();
    const heat = Math.floor(clock / DERBY_HEAT);
    const t = clock - heat * DERBY_HEAT - DERBY_LINEUP;
    const total = lap * DERBY_LAPS;
    derbyHeat(heat, lap).forEach((nn, i) => {
      const lane = DERBY_LANES[i + 1];
      let x: number,
        z: number,
        yaw: number,
        run = 0;
      if (t <= 0) {
        x = sx - dx * 4 - dz * lane;
        z = sz - dz * 4 + dx * lane;
        yaw = yawOf(dx, dz);
      } else {
        const sd = derbyNpcS(nn, t, total);
        const fin = sd >= total - 0.01;
        const ss = fin ? Math.min(lap, (sd % lap) + 6 + i * 3) : sd % lap;
        L.at(ss, o4);
        const ll = lane * (sd < 25 ? 1 - sd / 50 : 0.5);
        x = o4[0] - o4[3] * ll;
        z = o4[1] + o4[2] * ll;
        yaw = yawOf(o4[2], o4[3]);
        run = fin ? 0 : nn.stopAt > 0 && t > nn.stopAt * nn.T && t < nn.stopAt * nn.T + 3 ? 0 : 1;
        if (!fin && run === 0) this.chant(`${h.id}:lichen${i}`, ["…munch…", "LICHEN!", "Not now!!"], x, this.y(x, z) + 2.3, z, 2);
      }
      this.sled(`${h.id}:npc${i}`, x, z, yaw, run, i);
    });
    // the player's own sled + reindeer
    const r = this.rules.sledStatus(this.lastState!);
    if (r) {
      const sp = Math.hypot(r.vx, r.vz);
      const fx = -Math.sin(r.yaw),
        fz = -Math.cos(r.yaw);
      // under the drawn player (pinned to the sled every step): the sled's own position only moves once a step
      const x = this.at ? this.at.x : r.x,
        z = this.at ? this.at.z : r.z;
      const y = this.y(x, z);
      this.props.sleighs.add(x + fx * 0.2, y, z + fz * 0.2, r.yaw);
      this.props.reindeer(x + fx * 3.0, y, z + fz * 3.0, r.yaw, this.time * (4 + sp * 1.1), sp > 0.5 && r.stop <= 0 ? Math.min(1, sp / 4) : 0);
    }
    if (t > 0 && t < 70)
      this.chant(`${h.id}:fans`, ["PORO! PORO!", "Go left! LEFT!", "Hyvä poro!", "That one's eating the course!"], tx, this.y(tx, tz) + 2.4, tz, 3.5);
  }

  /** NPC sled: reindeer in front, sleigh, driver sitting in it. */
  private sled(key: string, x: number, z: number, yaw: number, run: number, i: number): void {
    const y = this.y(x, z);
    const fx = -Math.sin(yaw),
      fz = -Math.cos(yaw);
    this.props.sleighs.add(x, y, z, yaw);
    this.props.reindeer(x + fx * 3.0, y, z + fz * 3.0, yaw, this.time * 11 + i, run);
    const drv = this.actors.get(key, "local", "local", (l) => (l.hat = C(["#e0302a", "#2a62e0", "#29a84a"][i % 3])));
    this.actors.set(drv, x - fx * 0.3, y + 0.45, z - fz * 0.3, yaw, "sit");
  }

  // ------------------------------------------------------------------ karaoke (outside the bar)
  private karaokeDoor(h: Happening, x: number, z: number, now: number): void {
    for (let i = 0; i < 5; i++) {
      const a = this.actors.get(`${h.id}:smk${i}`, "street", "partier");
      a.drunk = 0.3 + (i % 2) * 0.3;
      const ang = i * 1.3,
        r = 1.8 + (i % 2);
      const px = x + Math.cos(ang) * r,
        pz = z + Math.sin(ang) * r;
      this.actors.set(a, px, this.y(px, pz), pz, yawOf(x - px, z - pz), i % 2 ? "dance" : "phone");
    }
    this.chant(
      `${h.id}:door`,
      ["Who's singing?!", "Somebody is murdering a tango in there", "I'm doing 'Kossu ja kyyneleet' next", "Sign up on stage! (E)"],
      x,
      this.y(x, z) + 2.4,
      z,
      5,
    );
    void now;
  }

  // (popin) Aurora watchers used to be re-placed 10-30 m around the player every time you crossed a 60 m cell: in a
  // car that was a fresh group popping up in plain view every few seconds. Now each 60 m cell has its own fixed
  // spots (on roads, seeded by the cell); the cells around you are lit up only while their spots are out of sight
  // (or beyond draw distance), and are let go with hysteresis (their watchers walk off and vanish unseen: Actors).
  private auroraCells = new Map<string, number[]>();
  private auroraLive = new Set<string>();
  private popFr = new THREE.Frustum();
  private popM = new THREE.Matrix4();
  private popS = new THREE.Sphere();
  private auroraWatchers(h: Happening, px: number, pz: number, camera: THREE.Camera): void {
    const w = this.o.world,
      C = 60;
    camera.updateMatrixWorld();
    this.popM.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.popFr.setFromProjectionMatrix(this.popM);
    const cp = this.camPos;
    const hidden = (x: number, z: number): boolean => {
      if (Math.hypot(x - cp.x, z - cp.z) > 390) return true;
      this.popS.center.set(x, w.heightAt(x, z) + 1, z);
      this.popS.radius = 4;
      return !this.popFr.intersectsSphere(this.popS);
    };
    const spotsOf = (ci: number, cj: number): number[] => {
      const key = `${ci}:${cj}`;
      let sp = this.auroraCells.get(key);
      if (!sp) {
        if (this.auroraCells.size > 400) this.auroraCells.clear();
        sp = [];
        const cx = ci * C,
          cz = cj * C,
          a0 = hash01(ci, cj, 17) * 6.28;
        for (let k = 0; k < 30 && sp.length < 8; k++) {
          const a = a0 + k * 2.4,
            r = 4 + (k % 6) * 4.5;
          const x = cx + Math.cos(a) * r,
            z = cz + Math.sin(a) * r;
          if (w.isOnRoad(x, z)) sp.push(x, z);
        }
        this.auroraCells.set(key, sp);
      }
      return sp;
    };
    const ci0 = Math.round(px / C),
      cj0 = Math.round(pz / C);
    for (const key of this.auroraLive) {
      const [ci, cj] = key.split(":").map(Number);
      if (Math.hypot(ci * C - px, cj * C - pz) > 170) this.auroraLive.delete(key);
    }
    let chantAt: number[] | null = null,
      chantD = Infinity,
      chantKey = "";
    for (let di = -1; di <= 1; di++)
      for (let dj = -1; dj <= 1; dj++) {
        const ci = ci0 + di,
          cj = cj0 + dj,
          key = `${ci}:${cj}`;
        const d = Math.hypot(ci * C - px, cj * C - pz);
        const sp = spotsOf(ci, cj);
        if (!sp.length) continue;
        if (!this.auroraLive.has(key)) {
          if (d > 110) continue;
          let ok = true;
          for (let i = 0; i < sp.length && ok; i += 2) ok = hidden(sp[i], sp[i + 1]);
          if (!ok) continue;
          this.auroraLive.add(key);
        }
        if (d < chantD) (chantD = d), (chantAt = sp), (chantKey = key);
      }
    for (const key of this.auroraLive) {
      const [ci, cj] = key.split(":").map(Number);
      const sp = spotsOf(ci, cj);
      for (let i = 0; i < sp.length; i += 2) {
        const x = sp[i],
          z = sp[i + 1];
        const a = this.actors.get(`${h.id}:w${key}:${i}`, i % 6 ? "street" : "local", "tourist");
        this.actors.set(a, x, w.heightAt(x, z), z, 0 + Math.sin(a.seed) * 0.5, i % 4 ? "point" : "phone");
      }
    }
    if (chantAt)
      this.chant(
        `${h.id}:${chantKey}`,
        ["Revontulet!!", "Look, it's dancing!", "My phone can't see it", "Don't whistle at them, they'll take you!", "Wow…"],
        chantAt[0],
        w.heightAt(chantAt[0], chantAt[1]) + 2.2,
        chantAt[1],
        6,
      );
  }
}
