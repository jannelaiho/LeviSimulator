import { wxPanelLines } from "../weather/runtime";
import * as THREE from "three";
import type { Command, SimState } from "../sim";
import { deed } from "../sim/deeds";
import { TIME_SCALE } from "../sim/timeScale";
import type { NpcSystem } from "../npc";
import type { SkiCourse } from "../npc/skiCourse";
import type { World } from "../types";
import type { WorldInternals } from "../world";
import { audio } from "../audio";
import { notify } from "../ui/notif";
import { Beacons } from "./beacons";
import { TourBus } from "./bus";
import type { TeamWay } from "../npc/teamWay";
import { MARK, fadeBand, markerCtx, markerMode } from "../ui/markers";
import { Aurora, Storm } from "./fx";
import { ENTOURAGE, planExits } from "../../../places/levi/content/events/barWalk";
import { doneEncounters } from "./done";
import { Errands, type ErrandMark } from "./errands";
import { NewsMarks, eventMarkers } from "./markers";
import { buildPlaces, type Places } from "./places";
import { livePos, Rules, startPlace, STAR_AWAY, STAR_COMING, STAR_FAR, STAR_HERE } from "./rules";
import { auroraForecast, isDestination, karaokeField, mmToClock, REINDEER, seedT, SONGS, type Happening } from "./schedule";
import { airCourse, slalomCourse } from "./closedCourses";
import { kindDef } from "./kinds/registry";
import { KaraokeGame, karaokeStage, type KaraokeResult } from "./karaoke";
import { registerAction, PRIORITY } from "../player/actions";
import { hash01 } from "../npc/rng";
import { derbyOf } from "../bus/wire";
import { EventsUi, type ArrowTarget } from "./ui";
import { AuroraWatchers } from "./auroraWatchers";
import type { EventsNet } from "./eventsNet";
import { ContestHud } from "./contestHud";
import { ContestScenes } from "./contestScenes";
import { DerbyScene } from "./derbyScene";
import { Pings } from "./pings";
import { Scenes } from "./scenes";
import { NEAR, Stage } from "./stage";
import { StarScene } from "./starScene";
import { raceActions } from "./raceActions";
import { nightNow } from "../render/weather";
import { smooth01 } from "../math.ts";

export { eventMarkers, drawEventMarkers } from "./markers";

declare module "../sim/deeds" {
  interface Deeds {
    ping: true;
    together: true;
  }
}

export interface EventOptions {
  scene: THREE.Scene;
  world: World & Pick<WorldInternals, "placement">;
  npcs: NpcSystem;
  hudRoot: HTMLElement;
  net?: EventsNet | null;
}

/** Game minutes before the start when the gates, the kicker and the tables stand. */
const SET_UP_MIN = 60;
/** game minutes a held-back surprise must have left to be worth telling */
const LATE_ALERT_MIN = 20;
export interface LiveEncounter {
  key: string;
  title: string;
  icon: string;
  x: number;
  z: number;
  left: number;
}
const o4 = [0, 0, 0, 0];
const o2 = [0, 0, 0, 0];

interface Linger {
  h: Happening;
  t: number;
  x: number;
  z: number;
  hold: number;
  leave: number;
  gone: Set<string>;
}
const HOLD_MAX = 180;
const LEAVE_MAX = 120;
/** game minutes for Joulupukki's sleigh to fly out of sight before he sits down on the same spot with the last parcels */
const SLEIGH_AWAY_MIN = 12;
const ENGAGE = 16;
const ACTORS_ONLY = new Set(["live", "polttarit", "celeb", "karaoke"]);
const STAGE_FAR = 160;
const SCULPTURE_R = 1.6;
const BURST_UP = 70;
const BURST_R = 60;
const BURST_FAR = 2500;
const _frustum = new THREE.Frustum();
const _pv = new THREE.Matrix4();
const _sph = new THREE.Sphere();

export class EventSystem {
  readonly rules: Rules;
  readonly places: Places;
  private P: Places;
  private readonly stage: Stage;
  private readonly scenes: Scenes;
  private readonly star: StarScene;
  private readonly contests: ContestScenes;
  private readonly derby: DerbyScene;
  private readonly auroraWatchers: AuroraWatchers;
  private readonly hud: ContestHud;
  private readonly pings: Pings;
  /** the village fireworks go up from the slope */
  private showAt: [number, number] | null = null;
  /** Each adds what traffic has to wait for this frame. */
  readonly holdsTraffic: ((traffic: { herd: number[]; gates: number[]; readonly team: TeamWay }) => void)[] = [];
  private aurora = new Aurora();
  private storm: Storm;
  private beacons = new Beacons();
  private ui: EventsUi;
  private targetIdx = -1;
  private targets: ArrowTarget[] = [];
  private fxOn = { aurora: 0, storm: 0 };
  private lastClock = 0;
  private together = new Set<string>();
  private alerted = new Set<string>();
  private night = 1;
  private readonly courses: Record<"slalom" | "bigair", SkiCourse>;
  private lastState: SimState | null = null;
  private at: { x: number; z: number } | null = null;
  private hidden = false;
  questTarget: { key: string; x: number; z: number; label: string; icon: string } | null = null;
  socialTarget: { x: number; z: number; label: string; icon: string } | null = null;
  skiTarget: { x: number; z: number; label: string; icon: string } | null = null;
  tourTarget: { x: number; z: number; label: string; icon: string } | null = null;
  guideTarget: { x: number; z: number; label: string; icon: string } | null = null;
  jobTarget: { x: number; z: number; label: string; icon: string } | null = null;
  carTarget: { x: number; z: number; label: string; icon: string } | null = null;
  private readonly errands = new Errands();
  private readonly news = new NewsMarks();
  /** `uninvited`: the player has not taken part, so the mark waits while surprises are held. */
  setErrand(owner: string, target: ErrandMark | null, uninvited = false): void {
    this.errands.set(owner, target, uninvited);
  }
  pikeTarget: { x: number; z: number; label: string; icon: string } | null = null;
  readonly encounters: LiveEncounter[] = [];
  encounterN = 0;
  raceTarget: { x: number; z: number; label: string; icon: string; text: string } | null = null;
  ms = 0;
  tracked: ArrowTarget | null = null;
  readonly karaoke: KaraokeGame;
  private karaokeSpot: { x: number; z: number; r: number } | null = null;
  private pendingKara: { h: Happening; res: KaraokeResult } | null = null;
  private held = new Set<string>();
  private drawn = new Map<string, { h: Happening; t: number; x: number; z: number }>();
  private drawnPrev = new Map<string, { h: Happening; t: number; x: number; z: number }>();
  private linger = new Map<string, Linger>();
  /** no surprises are marked while this is true (a new player's arrival steps) */
  holdSurprises: () => boolean = () => false;
  readonly tour: TourBus;

  constructor(private o: EventOptions) {
    this.P = this.places = buildPlaces(o.world);
    this.stage = new Stage(o.world, o.npcs, this.P);
    planExits(this.P.barWalk, ENTOURAGE);
    this.rules = new Rules(this.P);
    this.scenes = new Scenes(this.stage);
    this.star = new StarScene(this.stage);
    this.contests = new ContestScenes(this.stage, this.rules);
    this.derby = new DerbyScene(this.stage, this.rules, o.net);
    this.auroraWatchers = new AuroraWatchers(this.stage);
    this.pings = new Pings(this.stage, o.net, () => (this.targetIdx = -1));
    const slope = this.P.torch.path.at(this.P.torch.path.total / 2);
    this.showAt = [slope[0], slope[1]];
    this.rules.starAt = (h, out) => this.star.whereabouts(h, this.lastState?.time ?? h.start, out);
    const net = o.net;
    if (net) this.rules.clock = () => (net.client.isOnline && net.remotes.clockKnown() ? net.remotes.serverNow() : Date.now()) / 1000;
    if (net) this.rules.startSlot = (places, placeOf) => this.startSlot(net, places, placeOf);
    this.storm = new Storm(o.scene);
    const g = new THREE.Group();
    g.name = "events";
    g.add(this.stage.props.group, this.stage.flames.points, this.stage.puffs.points, this.aurora.mesh, this.storm.veil, this.beacons.group);
    o.scene.add(g);
    this.stage.actors.brawl = o.npcs.brawl;
    this.tour = new TourBus({
      world: o.world,
      npcs: o.npcs,
      P: this.P,
      actors: this.stage.actors,
      props: this.stage.props,
      net: o.net,
      chant: (k, l, x, y, z, e) => this.stage.chant(k, l, x, y, z, e),
      say: (t, x, y, z) => this.stage.say(t, x, y, z, false),
    });
    (o.npcs as { extras?: ((c: unknown) => void)[] }).extras?.push(this.stage.actors.draw as (c: unknown) => void);
    this.ui = new EventsUi(o.hudRoot);
    this.courses = { slalom: slalomCourse(this.P.slalom), bigair: airCourse(this.P.kicker) };
    o.npcs.pisteSkiers.addCourse(this.courses.slalom);
    o.npcs.pisteSkiers.addCourse(this.courses.bigair);
    if (o.net) o.net.onPing = (id, nick, x, z, label) => this.pings.receive(id, nick, x, z, label);
    this.rules.heightAt = (x, z) => o.world.heightAt(x, z);
    this.karaoke = new KaraokeGame(o.hudRoot);
    try {
      this.karaokeSpot = this.P.karaoke ? karaokeStage(o.world, this.P.karaoke.venue) : null;
    } catch (e) {
      console.warn("karaoke stage", e);
    }
    this.hud = new ContestHud(o.hudRoot, this.stage, this.rules, this.karaoke, this.karaokeSpot, this.beacons, this.targets);
    registerAction({
      id: "event:karaoke",
      priority: PRIORITY.interior + 10,
      where: "indoors",
      label: (s) => {
        if (this.karaoke.visible) return "";
        const h = this.karaokeAt(s);
        return h ? `🎤 Sing at karaoke night: "${this.songFor(s, h).title.split(" (")[0]}"` : null;
      },
      run: (s, c) => {
        if (this.karaoke.visible) return true;
        const h = this.karaokeAt(s);
        if (!h || !this.karaokeSpot) return false;
        const song = this.songFor(s, h);
        c.push({ type: "interiorWarp", x: this.karaokeSpot.x, z: this.karaokeSpot.z - 0.6, yaw: Math.PI });
        this.karaoke.start(song, h.start + this.sung(s, h) * 17, (res) => (this.pendingKara = { h, res }));
        audio.play("cheer", null, { bus: "ui", gain: 0.3 });
      },
    });
    for (const a of raceActions(this.rules)) registerAction(a);
    addEventListener("keydown", (e) => !e.metaKey && this.held.add(e.code));
    addEventListener("keyup", (e) => this.held.delete(e.code));
    addEventListener("blur", () => this.held.clear());
  }

  private startSlot(net: EventsNet, places: readonly (readonly number[])[], placeOf?: (sleigh: { x: number; z: number }) => number): number {
    const me = this.lastState?.player;
    if (!me || !net.client.isOnline) return 0;
    const outside: { id: number; x: number; z: number; ready: boolean }[] = [];
    for (const [id, { cur }] of net.remotes.map) {
      if (!cur || cur.interior) continue;
      const ready = !placeOf || derbyOf(cur) >= 0;
      const [x, z] = (placeOf && ready && places[placeOf(cur)]) || [cur.x, cur.z];
      outside.push({ id, x, z, ready });
    }
    return startPlace(places, { id: net.selfId, x: me.x, z: me.z }, outside);
  }

  private sung(s: SimState, h: Happening): number {
    const k = (s as SimState & { happenings?: { kara?: { id: string; sung: number } | null } }).happenings?.kara;
    return k && k.id === h.id ? k.sung : 0;
  }
  private songFor(s: SimState, h: Happening) {
    return SONGS[(Math.floor(hash01(seedT(h), 61) * SONGS.length) + this.sung(s, h)) % SONGS.length];
  }
  private karaokeAt(s: SimState): Happening | null {
    if (this.karaoke.visible || !this.karaokeSpot || !s.interior || s.interior.seat >= 0) return null;
    const h = this.rules.karaokeHere(s);
    if (!h) return null;
    return Math.hypot(s.interior.x - this.karaokeSpot.x, s.interior.z - this.karaokeSpot.z) <= Math.max(2.6, this.karaokeSpot.r + 1) ? h : null;
  }

  step(s: SimState, dt: number): void {
    const k = this.held;
    this.rules.sledIn.f = (k.has("KeyW") || k.has("ArrowUp") ? 1 : 0) - (k.has("KeyS") || k.has("ArrowDown") ? 1 : 0);
    this.rules.sledIn.r = (k.has("KeyD") || k.has("ArrowRight") ? 1 : 0) - (k.has("KeyA") || k.has("ArrowLeft") ? 1 : 0);
    if (this.rules.state(s).sled) this.derby.meetFriends();
    this.rules.stepSled(s, dt);
    this.rules.shareRace(s);
    this.rules.friends?.tick(dt);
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
    for (let i = s.events.length - 1; i >= before; i--) if (s.events[i].announce) s.events.splice(i, 1);
    this.togetherBonus(s);
  }

  dropPing(s: SimState): void {
    this.pings.drop(s);
  }

  liftHold(s: SimState): boolean {
    if (!this.rules.liftHold(s.time)) return false;
    s.events.push({ text: "Lift on hold: whiteout. A voice in the snow says 'ei'.", kind: "bad" });
    return true;
  }

  prompt(s: SimState): string | null {
    const a = this.rules.action(s);
    return a ? `<b>E</b>: ${a.label}` : null;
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
    return false;
  }

  private addEncounter(key: string, title: string, icon: string, x: number, z: number, left: number): void {
    const a = this.encounters;
    const e = a[this.encounterN] ?? (a[this.encounterN] = { key, title, icon, x, z, left });
    e.key = key;
    e.title = title;
    e.icon = icon;
    e.x = x;
    e.z = z;
    e.left = left;
    this.encounterN++;
  }

  private togetherBonus(s: SimState): void {
    const net = this.o.net;
    if (!net?.client.isOnline || s.interior) return;
    const h = this.rules.around(s.time).find((q) => s.time >= q.start && s.time < q.end && (isDestination(q.kind) || q.kind === "aurora") && q.kind !== "bus");
    if (!h || this.together.has(h.id)) return;
    const pos = livePos(this.P, h, s.time, o4);
    if (h.kind !== "aurora" && Math.hypot(s.player.x - pos[0], s.player.z - pos[1]) > 150) return;
    const friends: string[] = [];
    for (const r of net.remotes.map.values()) if (r.cur && !r.cur.interior && Math.hypot(r.cur.x - s.player.x, r.cur.z - s.player.z) < 35) friends.push(r.nick);
    if (!friends.length) return;
    this.together.add(h.id);
    deed(s, "together");
    s.stats.fun += 10 + 3 * Math.min(5, friends.length);
    s.events.push({
      text: `👥 Party's better together. ${h.title}, with ${friends.slice(0, 3).join(", ")}${friends.length > 3 ? ` +${friends.length - 3}` : ""}. +fun`,
      kind: "good",
    });
  }

  update(dt: number, s: SimState, camera: THREE.Camera, paused: boolean, at?: { x: number; z: number }): void {
    const t0 = performance.now();
    this.lastState = s;
    this.at = at ?? null;
    const now = s.time;
    this.stage.begin(dt, camera, paused);
    const cam = this.stage.camPos;
    const hod = (((now % 1440) + 1440) % 1440) / 60;
    this.night = nightNow(hod);
    const vh = innerHeight * Math.min(devicePixelRatio, 1.5);
    const indoors = !!s.interior;
    if (paused !== this.hidden) {
      this.hidden = paused;
      this.ui.setVisible(!paused);
    }

    this.beacons.begin(dt);
    eventMarkers.length = 0;
    this.targets.length = 0;
    this.encounterN = 0;
    this.o.npcs.traffic.herd.length = 0;
    this.o.npcs.traffic.gates.length = 0;
    for (const add of this.holdsTraffic) add(this.o.npcs.traffic);

    const race = this.rules.slalomStatus(s);
    this.hud.slalom(race);
    if (!race) this.hud.contest(s, cam);
    this.karaoke.frame();
    if (this.karaoke.active && !(s.interior && this.P.karaoke && s.interior.id.split(":")[0] === this.P.karaoke.id)) this.karaoke.hide();
    this.hud.markGate(race, cam);
    if (this.questTarget) this.pinTarget(this.questTarget, this.questTarget.key, "quest", false);
    const list = this.rules.around(now);
    this.closeCourses(list, now);
    this.scanHappenings(list, s, camera, now, indoors);
    if (!indoors) this.derby.showFriends(dt);
    this.windDown(s, now, camera, dt);
    this.tour.update(dt, now, s, camera, list);
    this.markPersonalTargets(cam);
    this.finishFrame(dt, s, camera, paused, vh, indoors, now);
    const ms = performance.now() - t0;
    this.ms += (ms - this.ms) * 0.05;
  }

  private pinTarget(
    t: { x: number; z: number; icon: string; label: string; end?: number },
    key: string,
    kind: "quest" | "ping",
    front: boolean,
    label: string = `${t.icon} ${t.label}`,
    news = false,
  ): void {
    const gy = this.o.world.heightAt(t.x, t.z);
    eventMarkers.push(
      news ? this.news.at(t.label, kind, t.icon, t.label, t.x, t.z, t.end) : { x: t.x, z: t.z, icon: t.icon, label: t.label, active: true, kind },
    );
    this.beacons.add(t.x, gy, t.z, t.icon, kind, this.stage.camPos, true);
    const arrow: ArrowTarget = { key, x: t.x, y: gy, z: t.z, label, kind };
    if (front) this.targets.unshift(arrow);
    else this.targets.push(arrow);
  }

  private closeCourses(list: readonly Happening[], now: number): void {
    const { slalom, bigair } = this.courses;
    slalom.closed = bigair.closed = false;
    for (const h of list) if ((h.kind === "slalom" || h.kind === "bigair") && now >= h.start - SET_UP_MIN && now < h.end) this.courses[h.kind].closed = true;
  }

  private scanHappenings(list: readonly Happening[], s: SimState, camera: THREE.Camera, now: number, indoors: boolean): void {
    const cam = this.stage.camPos;
    const w = this.o.world;
    const p = s.player;
    const hold = this.holdSurprises();
    let auroraOn = 0,
      stormOn = 0;
    for (const h of list) {
      const live = now >= h.start && (now < h.end || this.rules.inHeat(s, h));
      // only within the first game minutes of it, so a reload or a clock jump into the middle of one stays quiet
      const alert = kindDef(h.kind)?.alert;
      const alertOn = !!alert && (alert.only?.(s) ?? true);
      if (live && now - h.start < 5 && alertOn && !this.alerted.has(h.id)) {
        this.alerted.add(h.id);
        notify({
          app: "maps",
          key: `pop.${h.kind}`,
          text: alert.text,
          alert: {
            title: alert.title,
            own: alert.own,
            still: () => {
              const t = this.lastState?.time ?? h.end;
              return t >= h.start && t < h.end - LATE_ALERT_MIN && !doneEncounters.has(h.id);
            },
            over: () => {
              const t = this.lastState?.time ?? h.end;
              return t < h.start || t >= h.end || doneEncounters.has(h.id);
            },
            ...(alert.at ? { x: h.x, z: h.z } : {}),
          },
        });
      }
      const pos = livePos(this.P, h, now, o4);
      const held = hold && !!alert && !alert.own;
      const news = live && alertOn && !held && !doneEncounters.has(h.id);
      if (news) this.addEncounter(h.id, alert.title, h.icon, alert.at ? pos[0] : NaN, alert.at ? pos[1] : h.z, h.end - now);
      const soon = !live && now < h.start && now >= h.start - SET_UP_MIN && !h.surprise;
      if (news && alert.at && !isDestination(h.kind)) eventMarkers.push(this.news.at(h.id, "event", h.icon, alert.title, pos[0], pos[1], h.end));
      const star = h.kind === "celeb" && live ? this.star.whereabouts(h, now, o2) : STAR_FAR;
      const drawnStar = star === STAR_COMING || star === STAR_HERE;
      const px = drawnStar ? o2[0] : pos[0],
        pz = drawnStar ? o2[1] : pos[1];
      if ((live || soon) && !held && isDestination(h.kind) && star !== STAR_AWAY && !(kindDef(h.kind)?.hideBeaconWhenDone && doneEncounters.has(h.id))) {
        if (news) eventMarkers.push(this.news.at(h.id, "event", h.icon, alert.title, px, pz, h.end));
        else eventMarkers.push({ x: px, z: pz, icon: h.icon, label: `${live ? "" : mmToClock(h.start) + " "}${h.title}`, active: live, kind: "event" });
        const gy = w.heightAt(px, pz);
        this.beacons.add(px, gy, pz, h.icon, "event", cam, live);
        this.targets.push({ key: h.id, x: px, y: gy, z: pz, label: `${h.icon} ${h.title}${live ? "" : " " + mmToClock(h.start)}`, kind: "event" });
      }
      if (h.kind === "sculpture" && now >= h.start && now < h.start + 14 * 60 && this.scenes.sculptures(h, now, cam))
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
          if (d < NEAR) this.stage.spectators(h.id, 16, this.P.square[0], this.P.square[1], 9, 20, now - h.start, "point", this.showAt);
          break;
        case "aurora":
          auroraOn = smooth01((now - h.start) / 6) * smooth01((h.end - now) / 6);
          if (!indoors) this.auroraWatchers.show(h, p.x, p.z, camera);
          break;
        case "storm":
          stormOn = smooth01((now - h.start) / 8) * smooth01((h.end - now) / 8);
          break;
        case "torch":
          this.scenes.torch(h, now, cam);
          break;
        case "bus":
          break;
        case "sculpture":
          break;
        default:
          if (this.scene(h, now, live, pos, d, indoors)) this.drawn.set(h.id, { h, t: now, x: px, z: pz });
      }
    }
    this.fxOn.aurora = auroraOn;
    this.fxOn.storm = stormOn;
  }

  private markPersonalTargets(cam: THREE.Vector3): void {
    const w = this.o.world;
    for (const q of this.pings.live()) {
      const gy = w.heightAt(q.x, q.z);
      eventMarkers.push({ x: q.x, z: q.z, icon: "📍", label: `${q.nick}: ${q.label}`, active: true, kind: "ping" });
      this.beacons.add(q.x, gy, q.z, "📍", "ping", cam, true);
      this.targets.unshift({ key: `ping:${q.id}`, x: q.x, y: gy, z: q.z, label: `📍 ${q.nick} @ ${q.label}`, kind: "ping" });
    }
    if (this.socialTarget) this.pinTarget(this.socialTarget, "social", "ping", true);
    if (this.skiTarget) this.pinTarget(this.skiTarget, "skis", "ping", true);
    if (this.tourTarget) this.pinTarget(this.tourTarget, "tour", "ping", true);
    if (this.guideTarget) this.pinTarget(this.guideTarget, "guide", "ping", true);
    if (this.jobTarget) this.pinTarget(this.jobTarget, "job", "quest", true);
    const hold = this.holdSurprises();
    const ct = this.carTarget;
    if (ct && !hold) {
      this.pinTarget(ct, "frozencar", "ping", true, undefined, true);
      this.addEncounter("frozencar", ct.label, ct.icon, ct.x, ct.z, NaN);
    }
    for (const et of this.errands.shown(hold)) this.pinTarget(et, "errand", "ping", true, undefined, true);
    const pt = this.pikeTarget;
    if (pt && !hold) {
      this.pinTarget(pt, "pikefrenzy", "ping", true, undefined, true);
      this.addEncounter("pikefrenzy", pt.label, pt.icon, pt.x, pt.z, NaN);
    }
    const rt = this.raceTarget;
    if (rt) this.pinTarget(rt, "race", "quest", true, rt.text);
    for (const hs of this.pings.hotspots(this.lastState)) {
      if (hs.names.includes("you")) continue;
      const gy = w.heightAt(hs.x, hs.z);
      eventMarkers.push({ x: hs.x, z: hs.z, icon: "👥", label: `👥 ${hs.n} players`, active: true, kind: "hotspot" });
      this.beacons.add(hs.x, gy, hs.z, "👥", "hotspot", cam, false);
      this.targets.push({ key: `hot:${Math.round(hs.x)}:${Math.round(hs.z)}`, x: hs.x, y: gy, z: hs.z, label: `👥 ${hs.n} players here`, kind: "hotspot" });
    }
  }

  private finishFrame(dt: number, s: SimState, camera: THREE.Camera, paused: boolean, vh: number, indoors: boolean, now: number): void {
    const cam = this.stage.camPos;
    const p = s.player;
    const { aurora: auroraOn, storm: stormOn } = this.fxOn;
    this.aurora.update(dt, indoors ? 0 : auroraOn * this.night, cam);
    this.storm.update(dt, indoors ? 0 : stormOn, cam, this.night);

    this.stage.end(vh);
    const pick = this.pickTarget(p.x, p.z);
    this.tracked = pick;
    this.beacons.end(indoors || paused ? null : pick);
    let arrowT = indoors || paused || markerCtx.hide ? null : pick;
    let arrowA = 1;
    const mk = markerMode();
    if (arrowT && mk !== "all" && arrowT.key !== "race" && arrowT.key !== "tour" && arrowT.key !== "guide" && arrowT.key !== "job") {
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
      extra.push(...wxPanelLines());
      this.ui.renderPanel(day, now, plan, auroraForecast(plan), extra, pick?.key ?? null, day + this.rules.shift);
    }
  }

  showScheduleIn(el: HTMLElement | null): void {
    this.ui.mirror = el;
    this.lastClock = 1;
  }

  closeToday(): boolean {
    return this.ui.close();
  }

  private pickTarget(px: number, pz: number): ArrowTarget | null {
    if (!this.targets.length) return null;
    const race = this.targets.find((t) => t.key === "race");
    if (race) return race;
    const soc = this.targets.find((t) => t.key === "social");
    if (soc && this.targetIdx < 0) return Math.hypot(soc.x - px, soc.z - pz) < 8 ? null : soc;
    const ski = this.targets.find((t) => t.key === "skis");
    if (ski && this.targetIdx < 0) return Math.hypot(ski.x - px, ski.z - pz) < 6 ? null : ski;
    const tour = this.targets.find((t) => t.key === "tour");
    if (tour && this.targetIdx < 0) return Math.hypot(tour.x - px, tour.z - pz) < 6 ? null : tour;
    const job = this.targets.find((t) => t.key === "job");
    if (job && this.targetIdx < 0) return Math.hypot(job.x - px, job.z - pz) < 6 ? null : job;
    const gd = this.targets.find((t) => t.key === "guide");
    if (gd && this.targetIdx < 0) return Math.hypot(gd.x - px, gd.z - pz) < 6 ? null : gd;
    if (this.targetIdx >= 0 && this.targetIdx < this.targets.length) return this.targets[this.targetIdx];
    const quest = this.targets.find((t) => t.kind === "quest");
    if (quest) return Math.hypot(quest.x - px, quest.z - pz) < 6 ? null : quest;
    const ping = this.targets.find((t) => t.kind === "ping");
    if (ping) return ping;
    return null;
  }

  private scene(h: Happening, now: number, live: boolean, pos: number[], d: number, indoors: boolean): boolean {
    const px = pos[0],
      pz = pos[1];
    switch (h.kind) {
      case "reindeer":
        if (d < NEAR) return (this.contests.race(h, now), true);
        break;
      case "slalom":
        if (d < NEAR + 300) return (this.contests.slalom(h, now, live), true);
        break;
      case "foam":
        if (d < NEAR) return (this.scenes.foam(h, now), true);
        break;
      case "live":
        if (d < NEAR && now >= h.start - 40 && now < h.start + 90) return (this.scenes.queue(h, px, pz), true);
        break;
      case "sauna":
        if (d < NEAR) return (this.scenes.sauna(h, px, pz, now), true);
        break;
      case "polttarit":
        if (d < NEAR) return (this.scenes.polttarit(h, now, pos), true);
        break;
      case "herd":
        if (d < NEAR) return (this.scenes.herd(h, now), true);
        break;
      case "celeb":
        if (d < NEAR) return (this.star.show(h, now), true);
        break;
      case "santa":
        if (d < NEAR) return (this.scenes.santa(h, px, pz), true);
        break;
      case "bigair":
        if (d < NEAR + 200) return (this.contests.bigair(h, now, live, this.lastState!), true);
        break;
      case "derby":
        if (d < NEAR + 200) return (this.derby.show(h, now, live, this.lastState!, this.at), true);
        break;
      case "karaoke":
        if (d < NEAR && !indoors) return (this.scenes.karaokeDoor(h), true);
        break;
      case "sculpture":
        return this.scenes.sculptures(h, now, this.stage.camPos);
    }
    return false;
  }

  /** Tells `see` of everything that shows a happening is on now, with the middle of it, its half height and how far away it is seen: its people, the sculptures, the bursts. */
  eachOnStage(now: number, see: (h: Happening, x: number, y: number, z: number, r: number, far: number) => void): void {
    const { world } = this.o;
    const on = [...this.drawnPrev.values()].map((d) => d.h);
    const torch = this.rules.active(now, "torch");
    if (torch) on.push(torch);
    this.stage.actors.each((key, a) => {
      const h = on.find((o) => key.startsWith(`${o.id}:`));
      if (h) see(h, a.x, a.y + a.h / 2, a.z, a.h / 2, STAGE_FAR);
    });
    const contest = on.find((h) => h.kind === "sculpture");
    if (contest) for (const [x, z] of this.P.sculptures) see(contest, x, world.heightAt(x, z) + SCULPTURE_R, z, SCULPTURE_R, STAGE_FAR);
    const show = this.rules.active(now, "fireworks");
    if (show && this.showAt) see(show, this.showAt[0], world.heightAt(...this.showAt) + BURST_UP, this.showAt[1], BURST_R, BURST_FAR);
  }

  private windDown(s: SimState, now: number, camera: THREE.Camera, dt: number): void {
    const cam = this.stage.camPos;
    for (const [id, r] of this.drawnPrev) {
      if (this.drawn.has(id) || this.linger.has(id) || now < r.h.end || now - r.t > 5) continue;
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
        this.linger.delete(id);
        continue;
      }
      const pd = s.interior ? Infinity : Math.hypot(p.x - L.x, p.z - L.z);
      const engaged = pd < ENGAGE || (!!qt && Math.hypot(qt.x - L.x, qt.z - L.z) < 40 && pd < 80);
      const pos = [L.x, L.z, 0, 0];
      const herd = L.h.kind === "herd";
      if (herd) L.t += this.stage.dt * TIME_SCALE;
      if (!herd && L.leave === 0 && engaged && L.hold < HOLD_MAX && !this.sackIsDue(L, now)) {
        L.hold += dt;
        this.scene(L.h, L.t, L.t < L.h.end, pos, 0, false);
        continue;
      }
      L.leave += dt;
      if (ACTORS_ONLY.has(L.h.kind) || L.leave > LEAVE_MAX) {
        this.linger.delete(id);
        continue;
      }
      let kept = 0;
      const seq = new Map<object, number>();
      this.stage.props.setGate((b, x, y, z) => {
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
      this.stage.actors.ghost = this.stage.quiet = true;
      try {
        if (L.h.kind === "santa") this.scenes.santaLeave(L.h, L.x, L.z, L.leave);
        else this.scene(L.h, L.t, L.t < L.h.end, pos, 0, false);
      } finally {
        this.stage.actors.ghost = this.stage.quiet = false;
        this.stage.props.setGate(null);
      }
      if (!kept) this.linger.delete(id);
    }
  }

  private sackIsDue(L: Linger, now: number): boolean {
    if (L.h.kind !== "santa") return false;
    for (const h of this.rules.around(now)) if (h.kind === "lastparcels" && now >= h.start - SLEIGH_AWAY_MIN && now < h.end) return true;
    return false;
  }
}
