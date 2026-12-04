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
import * as THREE from "three";
import type { Command, SimState } from "../sim";
import type { NpcSystem } from "../npc";
import type { World } from "../types";
import { audio } from "../audio";
import { Actors, type Act } from "./actors";
import { Beacons } from "./beacons";
import { Aurora, Fireworks, Sprites, Storm } from "./fx";
import { eventMarkers, type EvMarker } from "./markers";
import { buildPlaces, doorFront, Path, type Places } from "./places";
import { EventProps } from "./props";
import { livePos, RACE_BETS, RACE_END, routePos, Rules, SCULPTURES, torchS } from "./rules";
import { auroraForecast, celebOf, mmToClock, raceOrder, REINDEER, type Happening } from "./schedule";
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
const C = (h: string) => new THREE.Color(h);
const SKIN = [C("#f1c9a5"), C("#e0ac8a"), C("#c68863")];
const o4 = [0, 0, 0, 0];
const yawOf = (dx: number, dz: number) => Math.atan2(-dx, -dz);
const smooth = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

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
  private sayT = 0;
  private targetIdx = -1; // -1 = auto (nearest)
  private targets: ArrowTarget[] = [];
  private pings: Ping[] = [];
  private pingSentAt = -1e9;
  private lastClock = 0;
  private together = new Set<string>();
  private hooted = new Set<string>();
  private night = 1;
  private slalomLine: Path;
  private auroraSpots: number[] = [];
  private auroraCell = "";
  private lastState: SimState | null = null;
  private hidden = false;
  /** Active quest waypoint (src/quests): beacon + map marker + preferred arrow target. */
  questTarget: { key: string; x: number; z: number; label: string; icon: string } | null = null;
  /** frame cost of update() in ms (smoothed), for perf checks */
  ms = 0;

  constructor(private o: EventOptions) {
    this.P = this.places = buildPlaces(o.world);
    this.rules = new Rules(this.P);
    this.storm = new Storm(o.scene);
    const g = new THREE.Group();
    g.name = "events";
    g.add(this.props.group, this.flames.points, this.puffs.points, this.fireworks.points, this.aurora.mesh, this.storm.veil, this.beacons.group);
    o.scene.add(g);
    this.actors.brawl = o.npcs.brawl;
    (o.npcs as unknown as { extras?: ((c: unknown) => void)[] }).extras?.push(this.actors.draw as (c: unknown) => void);
    this.ui = new EventsUi(o.hudRoot);
    // racing line through the gates (inside of the turning poles)
    const sl = this.P.slalom;
    this.slalomLine = new Path([sl.start, ...sl.gates.map((q, i) => [q.x - q.ox * (i % 2 ? 1 : -1) * 1.2, q.z - q.oz * (i % 2 ? 1 : -1) * 1.2] as [number, number]), sl.finish]);
    if (o.net) o.net.onPing = (id, nick, x, z, label) => this.receivePing(id, nick, x, z, label);
  }

  // ------------------------------------------------------------------ sim hooks
  tick(s: SimState, dt: number, commands: Command[]): void {
    const before = s.events.length;
    this.lastState = s;
    this.rules.tick(s, dt, commands);
    // mirror announcements into the chat so everyone online sees the same "📣" lines
    const net = this.o.net;
    if (net?.client.isOnline) for (let i = before; i < s.events.length; i++) if (s.events[i].text.startsWith("📣")) net.chat.line("sys", s.events[i].text);
    for (let i = before; i < s.events.length; i++) {
      const e = s.events[i];
      if (e.text.startsWith("📣") || e.text.includes("Happening now")) e.text += e.text.startsWith("📣") ? "" : " Follow the beacon!";
    }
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
      let x = 0, z = 0;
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
    s.events.push({ text: `👥 Party's better together: you and ${friends.slice(0, 3).join(", ")}${friends.length > 3 ? ` +${friends.length - 3}` : ""} at the ${h.title}. +fun`, kind: "good" });
  }

  // ------------------------------------------------------------------ render
  update(dt: number, s: SimState, camera: THREE.Camera, paused: boolean): void {
    const t0 = performance.now();
    this.lastState = s;
    if (!paused) this.time += dt;
    const now = s.time;
    const w = this.o.world;
    camera.getWorldPosition(this.camPos);
    const cam = this.camPos;
    const hod = ((now % 1440) + 1440) % 1440 / 60;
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
    let fireworksOn = false, auroraOn = 0, stormOn = 0;
    const list = this.rules.around(now);
    const p = s.player;
    for (const h of list) {
      const live = now >= h.start && now < h.end;
      const soon = !live && now < h.start && now >= h.start - 60 && !h.surprise;
      const pos = livePos(this.P, h, now, o4);
      const px = pos[0], pz = pos[1];
      // markers + beacons + arrow targets
      if ((live || soon) && h.kind !== "storm" && h.kind !== "aurora") {
        eventMarkers.push({ x: px, z: pz, icon: h.icon, label: `${live ? "" : mmToClock(h.start) + " "}${h.title}`, active: live, kind: "event" });
        const gy = w.heightAt(px, pz);
        this.beacons.add(px, gy, pz, h.icon, "event", cam, live);
        this.targets.push({ key: h.id, x: px, y: gy, z: pz, label: `${h.icon} ${h.title}${live ? "" : " " + mmToClock(h.start)}`, kind: "event" });
      }
      if (h.kind === "sculpture" && now >= h.start && now < h.start + 14 * 60) this.sculptures(h, now, cam);
      if (!live && !(h.kind === "live" && soon) && !(h.kind === "reindeer" && soon) && !(h.kind === "slalom" && soon)) continue;
      const d = Math.hypot(px - cam.x, pz - cam.z);
      switch (h.kind) {
        case "fireworks":
          fireworksOn = true;
          if (d < NEAR) this.spectators(h.id, 16, this.P.square[0], this.P.square[1], 9, 20, now - h.start, "point", null);
          break;
        case "aurora":
          auroraOn = smooth((now - h.start) / 6) * smooth((h.end - now) / 6);
          if (!indoors) this.auroraWatchers(h, p.x, p.z);
          break;
        case "storm":
          stormOn = smooth((now - h.start) / 8) * smooth((h.end - now) / 8);
          break;
        case "torch":
          this.torch(h, now, cam);
          break;
        case "reindeer":
          if (d < NEAR) this.race(h, now);
          break;
        case "slalom":
          if (d < NEAR + 300) this.slalom(h, now, live);
          break;
        case "foam":
          if (d < NEAR) this.foam(h, now);
          break;
        case "live":
          if (d < NEAR && now >= h.start - 40 && now < h.start + 90) this.queue(h, px, pz);
          break;
        case "sauna":
          if (d < NEAR) this.sauna(h, px, pz, now);
          break;
        case "bus":
          if (d < NEAR + 200) this.bus(h, now, cam);
          break;
        case "polttarit":
          if (d < NEAR) this.polttarit(h, now, pos);
          break;
        case "celeb":
          if (d < NEAR) this.celeb(h, now, pos);
          break;
        case "santa":
          if (d < NEAR) this.santa(h, px, pz);
          break;
      }
    }
    // pings + hotspots
    this.pings = this.pings.filter((q) => q.until > this.time);
    for (const q of this.pings) {
      const gy = w.heightAt(q.x, q.z);
      eventMarkers.push({ x: q.x, z: q.z, icon: "📍", label: `${q.nick}: ${q.label}`, active: true, kind: "ping" });
      this.beacons.add(q.x, gy, q.z, "📍", "ping", cam, true);
      this.targets.unshift({ key: `ping:${q.id}`, x: q.x, y: gy, z: q.z, label: `📍 ${q.nick} @ ${q.label}`, kind: "ping" });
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
    this.beacons.end();

    // HUD: arrow + panel
    const pick = this.pickTarget(p.x, p.z);
    this.ui.updateArrow(indoors || paused ? null : pick, camera, p.x, p.z);
    this.lastClock += dt;
    if (this.lastClock > 0.5) {
      this.lastClock = 0;
      const day = Math.floor(now / 1440) + 1;
      const plan = this.rules.plan(day);
      const extra: string[] = [];
      const bet = (s as SimState & { happenings?: { bet?: { deer: number; amount: number } | null } }).happenings?.bet;
      if (bet) extra.push(`Your bet: €${bet.amount} on ${REINDEER[bet.deer]}`);
      if (this.rules.liftHold(now)) extra.push("⚠️ Lifts on hold (whiteout)");
      this.ui.renderPanel(day, now, plan, auroraForecast(plan), extra, pick?.key ?? null);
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
  private raceHud(r: { next: number; total: number; t: number; missed: number; started: boolean } | null): void {
    if (!r) {
      if (this.raceEl) this.raceEl.style.display = "none";
      return;
    }
    if (!this.raceEl) {
      const e = (this.raceEl = document.createElement("div"));
      e.className = "panel";
      e.style.cssText = "position:absolute;top:64px;left:50%;transform:translateX(-50%);padding:10px 18px;text-align:center;font-size:15px;pointer-events:none;min-width:320px";
      this.o.hudRoot.append(e);
    }
    this.raceEl.style.display = "";
    const gate = r.next < r.total ? `Gate <b>${r.next + 1}</b> / ${r.total}` : "<b>FINISH!</b> Go go go!";
    const html = r.started
      ? `<div style="font-size:20px;font-weight:700">⛷️ ${r.t.toFixed(1)} s${r.missed ? ` <span style="color:#ff7a6a">+${r.missed * 2} s</span>` : ""}</div><div>${gate} · follow the green pillar</div>`
      : `<div style="font-size:18px;font-weight:700">⛷️ SLALOM: get ready!</div><div>Face downhill and push off (W). Ski through each gate at the <b>green pillar</b>.<br>Missed gate = +2 s · finish under the banner at the bottom.</div>`;
    if ((this.raceEl as HTMLDivElement & { _h?: string })._h !== html) {
      this.raceEl.innerHTML = html;
      (this.raceEl as HTMLDivElement & { _h?: string })._h = html;
    }
  }

  private pickTarget(px: number, pz: number): ArrowTarget | null {
    if (!this.targets.length) return null;
    const race = this.targets.find((t) => t.key === "race");
    if (race) return race;
    if (this.targetIdx >= 0 && this.targetIdx < this.targets.length) return this.targets[this.targetIdx];
    // auto: the active quest's waypoint, else newest ping, else nearest live event, else nearest upcoming
    const quest = this.targets.find((t) => t.kind === "quest");
    if (quest) return Math.hypot(quest.x - px, quest.z - pz) < 6 ? null : quest;
    const ping = this.targets.find((t) => t.kind === "ping");
    if (ping) return ping;
    let best: ArrowTarget | null = null, bd = Infinity;
    for (const t of this.targets) {
      if (t.kind === "hotspot" || t.kind === "quest") continue;
      const live = !/\d\d:\d\d$/.test(t.label);
      const d = Math.hypot(t.x - px, t.z - pz) + (live ? 0 : 5000);
      if (d < bd) {
        bd = d;
        best = t;
      }
    }
    if (best && Math.hypot(best.x - px, best.z - pz) < 12) return null; // you're there
    return best;
  }

  // ------------------------------------------------------------------ helpers
  private y(x: number, z: number): number {
    return this.o.world.heightAt(x, z);
  }

  private say(text: string, x: number, y: number, z: number, small = true): void {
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
  private spectators(key: string, n: number, cx: number, cz: number, rIn: number, rOut: number, age: number, act: Act, face: [number, number] | null, outfit: Outfit = "street", role: Role = "tourist", tweak?: (l: Look, r: Rng) => void): void {
    const w = this.o.world;
    const k = Math.round(n * (0.6 + 0.4 * Math.min(1, (this.o.npcs as unknown as { stats(): { budget: number } }).stats?.().budget ?? 1)));
    for (let i = 0; i < k; i++) {
      const a = this.actors.get(`${key}:c${i}`, i % 5 === 4 ? "ski" : outfit, role, tweak);
      const ang = (i / k) * Math.PI * 2 + a.seed;
      const ri = rIn + ((a.seed * 7.3) % 1) * (rIn * 0.5);
      const tx = cx + Math.cos(ang) * ri, tz = cz + Math.sin(ang) * ri;
      const sx = cx + Math.cos(ang + 0.3) * rOut, sz = cz + Math.sin(ang + 0.3) * rOut;
      const arrive = 2 + (i % 7) * 0.8; // game minutes
      const f = smooth(age / arrive);
      const x = sx + (tx - sx) * f, z = sz + (tz - sz) * f;
      const fx = face ? face[0] : cx, fz = face ? face[1] : cz;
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
        this.actors.set(a, x, y, z, yaw, done ? "wave" : "torch", 7);
      }
      // flame: above the raised right hand
      const rx = Math.cos(yaw), rz = -Math.sin(yaw);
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
      const sx = bx + o4[2] * 14 + o4[3] * 6, sz = bz + o4[3] * 14 - o4[2] * 6;
      this.props.stalls.add(sx, this.y(sx, sz), sz, yawOf(bx - sx, bz - sz));
      for (let k = 0; k < 3; k++) this.puffs.add(sx + k * 0.4 - 0.4, this.y(sx, sz) + 1.4 + ((this.time * 0.6 + k * 0.33) % 1) * 1.5, sz, 0.8, 0.9, 0.9, 0.95, 0.35 * (1 - ((this.time * 0.6 + k * 0.33) % 1)));
      this.spectators(`${h.id}:fans`, 14, bx + o4[2] * 4, bz + o4[3] * 4, 11, 30, now - h.start, "point", [bx - o4[2] * 200, bz - o4[3] * 200], "ski", "skier");
      if (!done) this.chant(`${h.id}:fans`, ["Look, torches!", "Ooooh…", "Is that safe?", "Glögi is free?!", "Hyvää joulua!"], bx, this.y(bx, bz) + 2.4, bz, 5);
    }
  }

  private race(h: Happening, now: number): void {
    const { a, b, stand } = this.P.field;
    const dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz);
    const ux = dx / L, uz = dz / L, lx = -uz, lz = ux;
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
      const x = a[0] + ux * s + lx * lane, z = a[1] + uz * s + lz * lane;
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
    const bx = stand[0] + (a[0] - stand[0]) * 0.08, bz = stand[1] + (a[1] - stand[1]) * 0.08;
    this.actors.set(bk, bx, this.y(bx, bz), bz, yawOf(a[0] - bx, a[1] - bz), t < RACE_BETS ? "wave" : "cheer");
    if (t < RACE_BETS) this.chant(`${h.id}:bk`, ["Bets! Place your bets! (E)", "Pertti is a sure thing. Trust me.", "Salama never loses. Except Tuesdays."], bx, this.y(bx, bz) + 2.2, bz, 5);
    // spectators along the track
    const mid: [number, number] = [a[0] + ux * L * 0.55 + lx * 16, a[1] + uz * L * 0.55 + lz * 16];
    const n = 18;
    for (let i = 0; i < n; i++) {
      const side = i % 2 ? 1 : -1;
      const f = 0.15 + (i / n) * 0.8;
      const x = a[0] + ux * L * f + lx * side * (13 + (i % 3)), z = a[1] + uz * L * f + lz * side * (13 + (i % 3));
      const act: Act = t >= RACE_BETS && t < RACE_END + 4 ? "cheer" : "idle";
      const sp = this.actors.get(`${h.id}:s${i}`, i % 4 ? "street" : "kid", i % 4 ? "tourist" : "kid");
      this.actors.set(sp, x, this.y(x, z), z, yawOf(-lx * side, -lz * side), act);
    }
    if (t >= RACE_BETS && t < RACE_END) {
      this.chant(`${h.id}:crowd`, ["GO GO GO!", "Come on Pertti!!", "That one's going the wrong way!", "PORO! PORO!", "Rudolfin Serkku is eating snow!"], mid[0], this.y(mid[0], mid[1]) + 2.4, mid[1], 3);
      if (Math.floor(this.time * 0.5) !== Math.floor((this.time - 0.016) * 0.5)) audio.play("cheer", { x: mid[0], y: this.y(mid[0], mid[1]) + 1.5, z: mid[1] }, { gain: 0.6, ref: 15 });
    }
  }

  private slalom(h: Happening, now: number, live: boolean): void {
    const sl = this.P.slalom;
    sl.gates.forEach((g, i) => {
      const side = i % 2 ? 1 : -1;
      const y1 = this.y(g.x, g.z);
      const ox = g.x + g.ox * side * 1.0, oz = g.z + g.oz * side * 1.0;
      this.props.poles.add(g.x, y1, g.z);
      this.props.poles.add(ox, this.y(ox, oz), oz);
      this.props.flags.add((g.x + ox) / 2, y1, (g.z + oz) / 2, Math.atan2(g.ox, g.oz) + Math.PI / 2, 1, 1, 1);
      this.props.tint(this.props.flags, g.red ? C("#e01e1e") : C("#1e5fe0"));
    });
    const [sx, sz] = sl.start, [fx, fz] = sl.finish;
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
    const ex = o4[2], ez = o4[3]; // finish direction
    const [ofx, ofz] = sl.finish;
    const slot = (k: number): [number, number] => {
      const j = ((k % 3) + 3) % 3;
      const fwd = 9 + j * 1.2, lat = (j - 1) * 2.4;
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
      const x = ofx + (px - ofx) * e, z = ofz + (pz - ofz) * e;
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
      const x = px + (qx - px) * k, z = pz + (qz - pz) * k;
      this.actors.set(racer(n - 2), x, this.y(x, z), z, yawOf(qx - px, qz - pz), "walk", 1.3);
    }
    this.spectators(`${h.id}:fans`, 12, fx, fz, 12, 30, now - h.start, "cheer", null, "ski", "skier");
    this.chant(`${h.id}:fans`, ["Hop hop hop!", "Kovaa! Kovaa!", "Gate! GATE!", "Faster than my ex!"], fx, this.y(fx, fz) + 2.4, fz, 4);
  }

  private foam(h: Happening, now: number): void {
    const v = this.P.foam!;
    const [cx, cz] = doorFront(v, 6);
    const y0 = this.y(cx, cz);
    const grow = smooth((now - h.start) / 10) * smooth((h.end - now) / 6);
    const n = Math.round(110 * grow);
    for (let i = 0; i < n; i++) {
      const a = i * 2.399, r = Math.sqrt(i / 110) * 7;
      const x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r;
      const s = (0.9 + ((i * 0.37) % 0.6)) * (1.2 - r / 10) * grow;
      this.props.foam.add(x, y0 + s * 0.3 + Math.sin(this.time * 2 + i) * 0.06, z, i, s, s * 0.7, s);
    }
    for (let i = 0; i < 30 * grow; i++) {
      const k = (this.time * 0.35 + i * 0.137) % 1;
      const a = i * 1.7;
      this.puffs.add(cx + Math.cos(a) * 4 * k, y0 + 1 + k * 6, cz + Math.sin(a) * 4 * k, 0.35, 1, 1, 1, 0.8 * (1 - k));
    }
    this.props.banners.add(cx, y0, cz, yawOf(v.door[0] - v.x, v.door[1] - v.z) + Math.PI / 2);
    for (let i = 0; i < 16; i++) {
      const a = this.actors.get(`${h.id}:d${i}`, i % 2 ? "ski" : "street", "partier");
      a.drunk = (i % 3) * 0.3;
      const ang = i * 2.1, r = 1.5 + (i % 4) * 1.3;
      const x = cx + Math.cos(ang) * r, z = cz + Math.sin(ang) * r;
      this.actors.set(a, x, this.y(x, z) - 0.35 * grow, z, ang + this.time * 0.2, "dance");
    }
    this.chant(`${h.id}:d`, ["VAAHTOA!", "I lost a boot!", "Best. Day. Ever.", "It's in my ears!", "Ski boots are dance shoes now"], cx, y0 + 2.4, cz, 3.5);
  }

  private queue(h: Happening, x: number, z: number): void {
    const v = this.P.arena!;
    const ox = v.door[0] - v.x, oz = v.door[1] - v.z, l = Math.hypot(ox, oz) || 1;
    const tx = -oz / l, tz = ox / l;
    for (let i = 0; i < 16; i++) {
      const a = this.actors.get(`${h.id}:q${i}`, "street", i % 3 ? "partier" : "drunk");
      a.drunk = i % 3 ? 0.1 : 0.6;
      const qx = x + tx * (2 + i * 0.8), qz = z + tz * (2 + i * 0.8);
      this.actors.set(a, qx + (i % 2) * 0.4, this.y(qx, qz), qz, yawOf(-tx, -tz) + Math.sin(i) * 0.4, i % 4 === 0 ? "phone" : "idle");
    }
    this.chant(`${h.id}:q`, ["Who's playing tonight?", "I heard they cover Lordi… no, not THAT Lordi.", "Is this the queue for the queue?", "My toes are a rumour"], x + tx * 6, this.y(x, z) + 2.3, z + tz * 6, 6);
  }

  private sauna(h: Happening, x: number, z: number, now: number): void {
    const v = this.P.sauna!;
    const y0 = this.y(x, z);
    for (let i = 0; i < 20; i++) {
      const k = (this.time * 0.25 + i * 0.05) % 1;
      const a = i * 2.3;
      this.puffs.add(v.door[0] + Math.cos(a) * k * 2, this.y(v.door[0], v.door[1]) + 2 + k * 7, v.door[1] + Math.sin(a) * k * 2, 1.4 + k * 3, 0.85, 0.88, 0.95, 0.35 * (1 - k));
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

  private bus(h: Happening, now: number, cam: THREE.Vector3): void {
    const B = this.P.bus;
    const t = now - h.start;
    let s: number;
    if (t < 8) s = B.stop * (1 - (1 - t / 8) ** 2);
    else if (t < 28) s = B.stop;
    else s = Math.min(B.path.total, B.stop + ((t - 28) / 6) ** 2 * 120);
    B.path.at(s, o4);
    const bx = o4[0] - o4[3] * 2.2, bz = o4[1] + o4[2] * 2.2; // right lane
    const yaw = yawOf(o4[2], o4[3]);
    if (s < B.path.total - 1) this.props.bus.add(bx, this.y(bx, bz), bz, yaw);
    if (t >= 8 && !this.hooted.has(h.id + ":horn")) {
      this.hooted.add(h.id + ":horn");
      if (Math.hypot(bx - cam.x, bz - cam.z) < 300) audio.play("horn", { x: bx, y: this.y(bx, bz) + 2, z: bz }, { variant: 2, gain: 0.8, ref: 15 });
    }
    // tourists: get off at the stop (door on the right side), walk to hotels
    B.path.at(B.stop, o4);
    const dx = o4[0] - o4[3] * 4.2, dz = o4[1] + o4[2] * 4.2;
    const H = this.P.hotels;
    const CASE = [C("#e0302a"), C("#2a62e0"), C("#ffd21a"), C("#29a84a"), C("#ff5ad8"), C("#202020")];
    for (let i = 0; i < 14; i++) {
      const t0 = 9 + i * 0.7;
      if (t < t0) continue;
      const [hx, hz] = H[i % H.length];
      const L = Math.hypot(hx - dx, hz - dz);
      const k = ((t - t0) * 60 * 1.0) / Math.max(1, L); // 1 m/s game-time-ish
      if (k >= 1) continue;
      const scatter = ((i * 37) % 7) - 3;
      const x = dx + (hx - dx) * k + (-(hz - dz) / L) * scatter * (1 - k) * 0.5;
      const z = dz + (hz - dz) * k + ((hx - dx) / L) * scatter * (1 - k) * 0.5;
      const y = this.y(x, z);
      const yw = yawOf(hx - dx, hz - dz);
      const a = this.actors.get(`${h.id}:t${i}`, "street", "tourist");
      this.actors.set(a, x, y, z, yw, "walk", 1.1);
      // suitcase towed behind on the right
      const fx = -Math.sin(yw), fz = -Math.cos(yw), rx = Math.cos(yw), rz = -Math.sin(yw);
      const cx = x - fx * 0.55 + rx * 0.3, cz = z - fz * 0.55 + rz * 0.3;
      this.props.cases.add(cx, this.y(cx, cz), cz, yw, 1, 1, 1, -0.5);
      this.props.tint(this.props.cases, CASE[i % CASE.length]);
      if (i % 4 === 0) this.chant(`${h.id}:t${i}`, ["Where is Santa?", "It's so DARK", "My wheels don't work on snow!", "Is this Rovaniemi?", "Why is the sun broken?"], x, y + 2.2, z, 6);
    }
  }

  private polttarit(h: Happening, now: number, pos: number[]): void {
    const [x, z, dx, dz] = pos;
    const moving = dx !== 0 || dz !== 0;
    for (let i = 0; i < 7; i++) {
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
      if (moving) {
        const back = i * 1.3;
        const lat = (i % 2 ? 1 : -1) * 0.6 * (i > 0 ? 1 : 0);
        const px = x - dx * back - dz * lat, pz = z - dz * back + dx * lat;
        this.actors.set(a, px, this.y(px, pz), pz, yawOf(dx, dz), "walk", 1.3);
      } else {
        const ang = (i / 7) * Math.PI * 2;
        const r = groom ? 0 : 1.8;
        const px = x + Math.cos(ang) * r, pz = z + Math.sin(ang) * r;
        this.actors.set(a, px, this.y(px, pz), pz, groom ? this.time * 0.5 : yawOf(x - px, z - pz), groom ? "dance" : i % 2 ? "cheer" : "dance");
      }
    }
    this.chant(h.id, ["POLTTARIT! POLTTARIT!", "Hey you! Dare? (E)", "He's getting married on Saturday!", "One more bar!", "The banana must dance!"], x, this.y(x, z) + 2.4, z, 4);
  }

  private celeb(h: Happening, now: number, pos: number[]): void {
    const [x, z, dx, dz] = pos;
    const moving = dx !== 0 || dz !== 0;
    const c = this.actors.get(`${h.id}:star`, "ski", "skier", (l) => {
      l.jacket = C("#d4af37");
      l.pants = C("#111111");
      l.hatType = 1;
      l.hat = C("#ffffff");
      l.scale = 1.05;
    });
    const fyaw = moving ? yawOf(dx, dz) : this.time * 0.3;
    this.actors.set(c, x, this.y(x, z), z, fyaw, moving ? "walk" : "wave", 1.2);
    const fx = -Math.sin(fyaw), fz = -Math.cos(fyaw);
    for (let i = 0; i < 12; i++) {
      const a = this.actors.get(`${h.id}:f${i}`, i % 3 ? "street" : "kid", i % 3 ? "tourist" : "kid");
      const ang = (i / 12) * Math.PI * 2 + 0.3;
      const r = 2.6 + (i % 3) * 0.9;
      let px = x + Math.cos(ang) * r, pz = z + Math.sin(ang) * r;
      if (moving) {
        px -= fx * 2.5;
        pz -= fz * 2.5;
      }
      this.actors.set(a, px, this.y(px, pz), pz, yawOf(x - px, z - pz), moving ? "walk" : "phone", 1.2);
      // camera flashes
      if (!moving && Math.sin(this.time * 3.1 + i * 2.7) > 0.97) this.flames.add(px, this.y(px, pz) + 1.9, pz, 1.6, 1, 1, 1, 1);
    }
    const ce = celebOf(Math.floor(h.start / 1440) + 1);
    this.chant(h.id, [`It's ${ce.name.split(" ")[0]}!!`, "Can I get a selfie?!", "Sign my helmet!", "I'm your biggest fan (since today)", "Ho-hoo, autograph!"], x, this.y(x, z) + 2.5, z, 3.5);
  }

  private santa(h: Happening, x: number, z: number): void {
    const sq = this.P.square;
    const yaw = yawOf(sq[0] - x, sq[1] - z) + Math.PI / 2;
    const y = this.y(x, z);
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    this.props.sleighs.add(x, y, z, yaw, 1.3);
    for (const lat of [-0.7, 0.7]) {
      const rx = Math.cos(yaw) * lat, rz = -Math.sin(yaw) * lat;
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
    const qx = Math.cos(yaw + Math.PI / 2), qz = -Math.sin(yaw + Math.PI / 2);
    for (let i = 0; i < 9; i++) {
      const kid = i % 3 !== 2;
      const a = this.actors.get(`${h.id}:k${i}`, kid ? "kid" : "street", kid ? "kid" : "tourist");
      const px = x + qx * (2.5 + i * 0.9) + (i % 2) * 0.3, pz = z + qz * (2.5 + i * 0.9);
      this.actors.set(a, px, this.y(px, pz), pz, yawOf(x - px, z - pz), i === 0 ? "wave" : "idle");
    }
    this.chant(h.id, ["HO HO HOO!", "Have you been nice this year?", "Joulupukki has seen your bar tab", "Next! No pushing, Elias."], x, y + 2.6, z, 5);
  }

  private sculptures(h: Happening, now: number, cam: THREE.Vector3): void {
    const S = this.P.sculptures;
    if (!S.length || Math.hypot(S[0][0] - cam.x, S[0][1] - cam.z) > NEAR) return;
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
          const ax = x + Math.cos(ang) * 2.4, az = z + Math.sin(ang) * 2.4;
          this.actors.set(a, ax, this.y(ax, az), az, yawOf(x - ax, z - az), "shovel");
        }
      } else if (live && now >= h.end - 60) {
        for (let v = 0; v < 3; v++) {
          const a = this.actors.get(`${h.id}:v${i}:${v}`, "street", "tourist");
          const ang = i * 1.3 + v * 0.9;
          const ax = x + Math.cos(ang) * 4.2, az = z + Math.sin(ang) * 4.2;
          this.actors.set(a, ax, this.y(ax, az), az, yawOf(x - ax, z - az), v ? "point" : "phone");
        }
      }
      if (live && Math.hypot(x - cam.x, z - cam.z) < 25) this.chant(`${h.id}:${i}`, [`"${SCULPTURES[k]}"`, "Is that… a reindeer?", "Needs more nose", "Vote for this one! (E)"], x, y + 4.5 * build + 0.8, z, 7);
    });
  }

  private auroraWatchers(h: Happening, px: number, pz: number): void {
    const w = this.o.world;
    const cell = `${Math.round(px / 60)}:${Math.round(pz / 60)}`;
    if (cell !== this.auroraCell) {
      this.auroraCell = cell;
      this.auroraSpots.length = 0;
      for (let k = 0; k < 40 && this.auroraSpots.length < 16; k++) {
        const a = k * 2.4, r = 10 + (k % 5) * 5;
        const x = px + Math.cos(a) * r, z = pz + Math.sin(a) * r;
        if (w.isOnRoad(x, z)) this.auroraSpots.push(x, z);
      }
    }
    for (let i = 0; i < this.auroraSpots.length; i += 2) {
      const x = this.auroraSpots[i], z = this.auroraSpots[i + 1];
      const a = this.actors.get(`${h.id}:w${cell}:${i}`, i % 6 ? "street" : "local", "tourist");
      this.actors.set(a, x, w.heightAt(x, z), z, 0 + Math.sin(a.seed) * 0.5, i % 4 ? "point" : "phone");
    }
    if (this.auroraSpots.length) this.chant(`${h.id}:${cell}`, ["Revontulet!!", "Look, it's dancing!", "My phone can't see it", "Don't whistle at them, they'll take you!", "Wow…"], this.auroraSpots[0], w.heightAt(this.auroraSpots[0], this.auroraSpots[1]) + 2.2, this.auroraSpots[1], 6);
  }
}
