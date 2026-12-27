import { keyText } from "../ui/keyLayout";
import { artMaterial } from "../art/hooks";
import { fuse } from "../render/fuse";
import { boardGeometry, paintLines } from "../world/signFace";
import * as THREE from "three";
import type { Command, SimState } from "../sim";
import { hourOfDay } from "../sim/state";
import { driveOf, taxiFee } from "../sim/vehicle";
import type { loadWorld } from "../world";
import { escapeHtml as esc } from "../ui/escapeHtml";
type World = Awaited<ReturnType<typeof loadWorld>>;
import type { Places } from "../events/places";
import { crimeSpots, type CrimeSpots } from "../player/crimeSpots";
import { registerAction, PRIORITY, aimAt, currentViewYaw } from "../player/actions";
import { COUNTER_LEAN_M, interactionSpots, makeSpot, SpotReach, type InteractionSpot, ANY_FACING } from "../world/spots";
import { notify } from "../ui/notif";
import type { PhoneScoresApp } from "../scores/app";
import type { TourId } from "../../../places/levi/content/tours/defs";
import { activeEntries, arrivedText, atMark, GROUPS, type GuideApp, type GuideCtx, type GuideEntry, type GuideRun, type Pos } from "./catalogue";
import { pickTonight, type Tonight } from "./evening";
import { winter } from "../season/winter";
import { type Passing, pickPassing } from "./passing";
import { pickWork, type Work } from "./work";
import { atNight, tipBeats, TipPace, type TipRank } from "./tipRules";
import { onTouch } from "../ui/touchTexts";

export interface GuideOptions {
  scene: THREE.Scene;
  world: World;
  getState: () => SimState;
  commands: Command[];
  toast: (text: string, kind?: "info" | "good" | "bad") => void;
  places: Places | null;
  target: (t: GuideTarget | null) => void;
  /** what the map points at now, also when the player set it on the big map */
  targeted: () => GuideTarget | null;
  openGuide: (id?: string) => void;
  closePhone: () => void;
  openApp: (app: GuideApp) => void;
  /** the arrival steps are still showing the way */
  arriving: () => boolean;
  online: () => boolean;
  tourStart: ((id: TourId) => Pos | null) | null;
  tourDesk: () => Pos | null;
  ice: () => Pos | null;
  molkky: () => Pos | null;
  fightSpot: () => Pos | null;
  fireworks: () => Pos | null;
  meet: () => Pos | null;
  lessons: () => readonly Pos[];
  helipad: () => Pos | null;
  cabins: () => readonly Pos[];
  hut: () => Pos | null;
  dayRun: () => GuideRun | null;
  coldPost: () => Pos | null;
  newsStand: () => Pos | null;
  coldNight: () => boolean;
  weather: GuideCtx["weather"];
  downhillM: () => number;
  crawlBest: () => number;
  ach: (id: string) => boolean;
  pb: (board: string) => boolean;
  live: (kind: string) => boolean;
  picture: (id: NonNullable<GuideEntry["picture"]>) => HTMLElement | null;
}

type GuideTarget = { x: number; z: number; label: string; icon: string };

export interface MapPoi {
  x: number;
  z: number;
  icon: string;
  name: string;
}

const RACK_REACH_M = 1.8;
const STORE = "levi.guide.v1";
const HINT_KEY = "levi.guide.hint";
const SAME_SPOT_M = 30;
const sameSpot = (a: Pos, b: Pos): boolean => Math.hypot(a.x - b.x, a.z - b.z) < SAME_SPOT_M;
const COMPASS = ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"];

const CSS = `
.gd-hero{padding:10px 12px;background:linear-gradient(160deg,#313b47,#1f252d);border-radius:12px;box-shadow:0 1px 2px rgba(35,42,51,.18);color:#f2f4f6;display:flex;flex-direction:column;gap:2px}
.gd-hero b{font:600 18px/1 var(--f-display)}
.gd-hero small{font-size:11px;opacity:.8}
.gd-tk{flex:none;width:12px;height:12px;box-sizing:border-box;border:2px solid currentColor;border-radius:4px;opacity:.55;position:relative}
.gd-tk.on{opacity:1;background:currentColor}
.gd-tk.on::after{content:"";position:absolute;left:2px;top:-1px;width:3px;height:6px;border:solid #f2f4f6;border-width:0 2px 2px 0;transform:rotate(45deg)}
.gd-tk.na{border-style:dotted}
.gd-open{font:600 11px/1 var(--f-display);padding:2px 6px 1px;border-radius:999px;border:1px solid currentColor;white-space:nowrap}
.gd-open.no{opacity:.5}
.gd-at{display:flex;align-items:center;gap:8px;margin-top:3px;font-size:12px}
.gd-at span:first-child:not(.gd-open){opacity:.85}
.gd-facts{padding:2px 2px 0;font-size:12.5px;line-height:1.45}
.gd-facts b{display:block;font-weight:600}
.gd-acts{display:flex;flex-direction:column;gap:5px;margin-top:4px}
`;

export class Guide {
  private sel: string | null = null;
  private listScroll = 0;
  private body: HTMLElement | null = null;
  private crime: CrimeSpots | null = null;
  private pois: MapPoi[] | null = null;
  private wp: (Pos & { id: string; name: string; byGame: boolean }) | null = null;
  private pin: GuideTarget | null = null;
  private readonly pace = new TipPace();
  private checkT = 0;
  private d: { tipped: string[] } = { tipped: [] };
  readonly log: string[] = [];
  private racks: { x: number; z: number; kind: "rack" | "hunt" }[] = [];

  constructor(private o: GuideOptions) {
    try {
      const v = JSON.parse(localStorage.getItem(STORE) ?? "{}") as { tipped?: unknown };
      if (Array.isArray(v.tipped)) this.d.tipped = v.tipped.filter((x): x is string => typeof x === "string");
    } catch {}
    if (!document.getElementById("guide-css")) {
      const st = document.createElement("style");
      st.id = "guide-css";
      st.textContent = CSS;
      document.head.append(st);
    }
    try {
      this.crime = crimeSpots(o.world);
    } catch {
      this.crime = null;
    }
    this.placeProps();
    this.registerActions();
    (globalThis as { __leviGuide?: Guide }).__leviGuide = this;
  }

  private seenPrompts: Set<string> | null = null;
  ctx(): GuideCtx {
    const s = this.o.getState();
    if (!this.seenPrompts) {
      try {
        const a = JSON.parse(localStorage.getItem("levi.prompt.seen") ?? "[]") as unknown;
        this.seenPrompts = new Set(Array.isArray(a) ? (a as string[]) : []);
      } catch {
        this.seenPrompts = new Set();
      }
    }
    const seen = this.seenPrompts;
    const o = this.o;
    return {
      s,
      world: o.world,
      hour: hourOfDay(s),
      places: o.places,
      tourSpot: (id) => o.tourStart?.(id) ?? null,
      tourDesk: o.tourDesk(),
      ice: o.ice(),
      molkky: o.molkky(),
      fightSpot: o.fightSpot(),
      fireworks: o.fireworks(),
      meet: o.meet(),
      lessons: o.lessons,
      helipad: o.helipad,
      cabins: o.cabins,
      hut: o.hut,
      dayRun: o.dayRun,
      coldPost: o.coldPost,
      newsStand: o.newsStand,
      coldNight: o.coldNight,
      weather: o.weather,
      downhillM: o.downhillM,
      crawlBest: o.crawlBest,
      crime: this.crime,
      online: o.online(),
      ach: (id) => {
        try {
          return o.ach(id);
        } catch {
          return false;
        }
      },
      pb: (b) => {
        try {
          return o.pb(b);
        } catch {
          return false;
        }
      },
      seen: (id) => seen.has(id),
      live: (k) => {
        try {
          return o.live(k);
        } catch {
          return false;
        }
      },
      ls: (k) => {
        try {
          return !!localStorage.getItem(k);
        } catch {
          return false;
        }
      },
    };
  }

  private posOf(e: GuideEntry, c: GuideCtx): Pos | null {
    try {
      const p = e.at?.(c) ?? null;
      return p && Number.isFinite(p.x) && Number.isFinite(p.z) ? p : null;
    } catch {
      return null;
    }
  }

  private doneOf(e: GuideEntry, c: GuideCtx): boolean | null {
    if (!e.done) return null;
    try {
      return e.done(c);
    } catch {
      return false;
    }
  }

  private openOf(e: GuideEntry, c: GuideCtx): boolean | null {
    if (!e.open) return null;
    try {
      return e.open(c);
    } catch {
      return null;
    }
  }

  private distText(p: Pos, s: SimState): string {
    const dx = p.x - s.player.x,
      dz = p.z - s.player.z;
    const d = Math.hypot(dx, dz);
    const brg = Math.atan2(dx, -dz);
    const dir = COMPASS[((Math.round(brg / (Math.PI / 4)) % 8) + 8) % 8];
    const m = d < 1000 ? `${Math.max(10, Math.round(d / 10) * 10)} m` : `${(d / 1000).toFixed(1)} km`;
    return `${m} ${dir}`;
  }

  focus(id?: string | number): void {
    this.sel = typeof id === "string" && activeEntries().some((e) => e.id === id) ? id : null;
  }

  phoneApp(): PhoneScoresApp & { focus: (id?: string | number) => void } {
    return {
      name: "Visit Sirkka",
      sub: "things to do",
      color: "#8a3b2a",
      title: "Visit Sirkka",
      render: (body) => {
        this.body = body;
        this.listScroll = 0;
        this.draw();
      },
      back: () => {
        const from = this.sel;
        if (!from) return false;
        this.sel = null;
        this.draw();
        if (this.body) this.body.scrollTop = this.listScroll;
        this.body?.querySelector<HTMLButtonElement>(`[data-g="${from}"]`)?.focus({ preventScroll: true });
        return true;
      },
      key: () => false,
      focus: (id) => this.focus(id),
    };
  }

  private draw(): void {
    const body = this.body;
    if (!body || !body.isConnected) return;
    const c = this.ctx();
    const e = this.sel ? activeEntries().find((q) => q.id === this.sel) : null;
    if (e) return this.drawEntry(body, e, c);
    this.sel = null;
    const list = activeEntries();
    let done = 0,
      known = 0;
    let html = "";
    for (const g of GROUPS) {
      const es = list.filter((q) => q.group === g.id);
      if (!es.length) continue;
      html += `<div class="ph-sec">${esc(g.name)}</div>`;
      for (const q of es) {
        const dn = this.doneOf(q, c);
        if (dn !== null) known++;
        if (dn) done++;
        const op = this.openOf(q, c);
        const p = this.posOf(q, c);
        const m =
          op === false
            ? `<span class="gd-open no">closed</span>`
            : op === true
              ? `<span class="gd-open">open</span>`
              : p
                ? `<span class="m">${this.distText(p, c.s).replace(/ (\S+)$/, "")}</span>`
                : "";
        html += `<button class="ph-row" data-g="${q.id}" title="${esc(q.pitch)}"><span class="gd-tk${dn ? " on" : dn === null ? " na" : ""}"></span><span class="n">${esc(q.name)}</span>${m}</button>`;
      }
    }
    body.innerHTML =
      `<div class="gd-hero"><b>Welcome to Sirkka</b><small>You have done ${done} of ${known}. The tourist office believes in you. Mostly.</small></div>` + html;
    body.querySelectorAll<HTMLButtonElement>("[data-g]").forEach((b) => {
      b.onclick = () => {
        this.sel = b.dataset.g ?? null;
        this.listScroll = body.scrollTop;
        this.draw();
        body.scrollTop = 0;
      };
    });
  }

  private drawEntry(body: HTMLElement, e: GuideEntry, c: GuideCtx): void {
    const s = c.s;
    const p = this.posOf(e, c);
    const op = this.openOf(e, c);
    const dn = this.doneOf(e, c);
    const marked = this.wp?.id === e.id;
    const canRide = (s.player.mode === "walk" || s.player.mode === "ski") && !s.interior && !driveOf(s).taxi;
    const far = p ? Math.hypot(p.x - s.player.x, p.z - s.player.z) > 120 : false;
    const pills =
      (dn ? `<span class="gd-open">done</span>` : "") + (op === null ? "" : `<span class="gd-open${op ? "" : " no"}">${op ? "open" : "closed"}</span>`);
    const where = p ? this.distText(p, s) : esc(e.where ?? "");
    const at = where || pills ? `<div class="gd-at">${where ? `<span>${where}</span>` : ""}${pills}</div>` : "";
    const facts = [e.when, e.price].filter(Boolean).join(" · ");
    const how = e.how ? esc(keyText(onTouch(e.how))) : "";
    let acts = "";
    if (p) acts += `<button class="ph-btn" data-a="map">${marked ? "Remove the map marker" : "Show on map"}</button>`;
    if (p && far) {
      const why = canRide
        ? `€${taxiFee(s, s.player.x, s.player.z, p.x, p.z)}`
        : s.interior
          ? "go outside first"
          : driveOf(s).taxi
            ? "one at a time"
            : "get off first";
      acts += `<button class="ph-btn alt" data-a="taxi" ${canRide ? "" : "disabled"}>Taxi · ${why}</button>`;
    }
    if (e.app) acts += `<button class="ph-btn alt" data-a="app">${esc(e.app.label)}</button>`;
    body.innerHTML =
      `<div class="gd-hero"><b>${esc(e.name)}</b>${at}</div>` +
      `<div class="ph-card">${esc(keyText(onTouch(e.pitch)))}</div>` +
      (facts || how ? `<div class="gd-facts">${facts ? `<b>${esc(facts)}</b>` : ""}${how}</div>` : "") +
      `<div class="gd-acts">${acts}</div>`;
    const picture = e.picture && this.o.picture(e.picture);
    if (picture) body.querySelector(".gd-hero")?.after(picture);
    const btn = (a: string) => body.querySelector<HTMLButtonElement>(`[data-a="${a}"]`);
    const bm = btn("map");
    if (bm && p) bm.onclick = () => (marked ? this.clearWaypoint() : this.setWaypoint(e, p));
    const bt = btn("taxi");
    if (bt && p) bt.onclick = () => this.taxi(e, p);
    const ba = btn("app");
    if (ba && e.app) ba.onclick = () => this.o.openApp(e.app!.id);
    body.querySelector<HTMLButtonElement>(".gd-acts button:not([disabled])")?.focus({ preventScroll: !!picture });
  }

  tonight(): Tonight | null {
    const c = this.ctx();
    return pickTonight(activeEntries(), c, (e) => this.posOf(e, c));
  }

  /** What comes back every winter is told of again then. */
  private tipKey(e: GuideEntry): string {
    return e.passing ? `${e.id}:${winter()}` : e.id;
  }

  passing(): Passing | null {
    const c = this.ctx();
    return pickPassing(activeEntries(), c, (e) => this.posOf(e, c));
  }

  workToday(): Work | null {
    const c = this.ctx();
    return pickWork(activeEntries(), c, (e) => this.posOf(e, c));
  }

  /** A mark the game set by itself (`byGame`) does not hold the tips back, one the player asked for does. */
  setWaypoint(e: Pick<GuideEntry, "id" | "name" | "icon">, p: Pos, byGame = false): void {
    this.mark(e, p, byGame);
    this.o.closePhone();
    this.o.toast(`${e.name}: follow the arrow.`, "info");
  }

  hasMark(): boolean {
    return !!this.o.targeted();
  }

  private mark(e: Pick<GuideEntry, "id" | "name" | "icon">, p: Pos, byGame = false): void {
    this.wp = { id: e.id, x: p.x, z: p.z, name: e.name, reach: p.reach, byGame };
    this.pin = { x: p.x, z: p.z, label: e.name, icon: e.icon };
    this.o.target(this.pin);
  }

  private unmark(): void {
    this.wp = null;
    if (this.o.targeted() === this.pin) this.o.target(null);
    this.pin = null;
  }

  isMarked(id: string, at?: Pos): boolean {
    return this.wp?.id === id && (!at || sameSpot(this.wp, at));
  }

  clearWaypoint(): void {
    this.unmark();
    this.draw();
  }

  taxi(e: Pick<GuideEntry, "id" | "name" | "icon">, p: Pos): void {
    const s = this.o.getState();
    if (s.interior || driveOf(s).taxi || (s.player.mode !== "walk" && s.player.mode !== "ski")) return;
    this.o.commands.push({ type: "drive", cmd: { a: "callTaxi", name: e.name, x: p.x, z: p.z } });
    this.mark(e, p);
    window.setTimeout(() => this.o.openApp("taxi"), 150);
  }

  mapPois(): MapPoi[] {
    if (this.pois) return this.pois;
    const c = this.ctx();
    const out: MapPoi[] = [];
    for (const e of activeEntries()) {
      const p = e.daily ? null : this.posOf(e, c);
      if (!p) continue;
      const near = out.find((q) => Math.hypot(q.x - p.x, q.z - p.z) < 12);
      if (near) near.name += ` · ${e.name}`;
      else out.push({ x: p.x, z: p.z, icon: e.icon, name: e.name });
    }
    if (out.length) this.pois = out;
    return out;
  }

  update(dt: number, playing: boolean, paused: boolean): void {
    if (!playing) return;
    const s = this.o.getState();
    // the player put their own pin on the big map instead
    if (this.wp && this.o.targeted() !== this.pin) this.unmark();
    if (this.wp && atMark(this.wp, s.player, !!s.interior)) {
      const e = activeEntries().find((q) => q.id === this.wp!.id);
      this.unmark();
      if (e) this.o.toast(arrivedText(e), "good");
    }
    if (paused) return;
    this.pace.play(s, dt);
    if ((this.checkT -= dt) > 0) return;
    this.checkT = 5;
    if (this.o.arriving()) {
      this.pace.arriving();
      return;
    }
    const turn = this.pace.turn(atNight(hourOfDay(s)));
    if (turn === "none" || (this.wp && !this.wp.byGame)) return;
    if (s.blackout || s.player.mode === "drive") return;
    const c = this.ctx();
    const secondDay = s.time >= 1440;
    let best: (TipRank & { e: GuideEntry; text: string }) | null = null;
    for (const e of activeEntries()) {
      const night = !!e.night && atNight(c.hour);
      const done = this.doneOf(e, c);
      if (!e.tip || this.d.tipped.includes(this.tipKey(e)) || done || (done === null && !night) || this.openOf(e, c) === false) continue;
      if (turn === "night" && !night) continue;
      const p = this.posOf(e, c);
      if (!p) continue;
      const d = Math.hypot(p.x - s.player.x, p.z - s.player.z);
      if (d > 2500 || d < 40) continue;
      let text: string | null = null;
      try {
        text = e.tip(c, this.distText(p, s));
      } catch {
        text = null;
      }
      const rank = { passing: !!e.passing, job: secondDay && !!e.job, night, d };
      if (text && tipBeats(rank, best)) best = { e, text, ...rank };
    }
    if (!best) return;
    if (!notify({ app: "guide", key: "guide.tip", text: best.text, item: best.e.id, icon: "guide" })) return;
    this.pace.tipped();
    this.log.push(best.text);
    this.d.tipped.push(this.tipKey(best.e));
    try {
      localStorage.setItem(STORE, JSON.stringify(this.d));
    } catch {}
  }

  firstHint(touch: boolean): string | null {
    try {
      if (localStorage.getItem(HINT_KEY)) return null;
      localStorage.setItem(HINT_KEY, "1");
    } catch {
      return null;
    }
    return touch ? "New here? Phone → Visit Sirkka lists everything there is to do." : "New here? Phone (P) → Visit Sirkka lists everything there is to do.";
  }

  private freeSpot(cx: number, cz: number, r0: number, r1: number): { x: number; z: number } | null {
    const w = this.o.world;
    const pl = w.placement;
    const V = new THREE.Vector3();
    for (const loose of [false, true, null]) {
      for (let r = r0; r <= r1; r += 1.5) {
        for (let k = 0; k < 16; k++) {
          const a = (k / 16) * Math.PI * 2 + r * 0.7;
          const x = cx + Math.cos(a) * r,
            z = cz + Math.sin(a) * r;
          if (loose === false && pl && (pl.nearBuilding(x, z, 1.2) || pl.roadEdge(x, z) < 1.5 || pl.occHit(x, z, 1) || pl.obstacleNear(x, z, 1))) continue;
          if (loose && pl && (pl.roadEdge(x, z) < 0.8 || pl.occHit(x, z, 0.6))) continue;
          if (loose !== null && (w.isOnRoad(x, z) || w.pisteAt(x, z))) continue;
          V.set(x, 0, z);
          if (w.collide(V, 0.8)) continue;
          pl?.addBox(x, z, 0.5, 0.5, 0);
          return { x, z };
        }
      }
    }
    return null;
  }

  private placeProps(): void {
    const w = this.o.world;
    const P = this.o.places;
    const spots: { x: number; z: number; kind: "rack" | "hunt"; fx: number; fz: number }[] = [];
    const add = (base: Pos | null, kind: "rack" | "hunt", r0: number, r1: number) => {
      if (!base) return;
      const q = this.freeSpot(base.x, base.z, r0, r1);
      if (q) spots.push({ ...q, kind, fx: base.x, fz: base.z });
    };
    const home = w.features.spawns.find((q) => q.id === "village");
    if (home) add({ x: home.x, z: home.z }, "rack", 3, 9);
    else if (P?.hotels[0]) add({ x: P.hotels[0][0], z: P.hotels[0][1] }, "rack", 2, 8);
    const [sx, sz] = w.stats.square;
    add({ x: sx, z: sz }, "rack", 6, 22);
    const rent = w.features.venues.find((v) => v.kind === "rental");
    if (rent) add({ x: rent.door[0], z: rent.door[1] }, "hunt", 2.5, 7);
    if (!spots.length) return;
    const g = new THREE.Group();
    g.name = "guide-racks";
    const wood = new THREE.MeshLambertMaterial({ color: "#6b4a2e" });
    const mat = (lines: [string, string, string, string]) => {
      const c = document.createElement("canvas");
      c.width = 512;
      c.height = 320;
      const x = c.getContext("2d")!;
      x.fillStyle = lines[2];
      x.fillRect(0, 0, 512, 320);
      paintLines(x, { x: 28, y: 24, w: 456, h: 272 }, [
        { text: lines[0], px: 80, color: lines[3], bold: true },
        { text: lines[1], px: 54, color: lines[3] },
      ]);
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      return artMaterial("signs", new THREE.MeshLambertMaterial({ map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.45 }));
    };
    const rackM = mat(["VISIT SIRKKA", "things to do · brochures", "#8a3b2a", "#fff4e0"]);
    const huntM = mat(["ERÄ-PÖLLÖ", "hunting licences · back counter", "#2f4a2a", "#f2e6c0"]);
    const leaflet = new THREE.MeshLambertMaterial({ color: "#f2e6c0" });
    for (const sp of spots) {
      const s = new THREE.Group();
      s.position.set(sp.x, w.heightAt(sp.x, sp.z), sp.z);
      s.rotation.y = Math.atan2(sp.x - sp.fx, sp.z - sp.fz);
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.7, 0.1), wood);
      post.position.y = 0.85;
      const b = new THREE.Mesh(boardGeometry(1.0, 0.62, 0.12), sp.kind === "rack" ? rackM : huntM);
      b.position.y = 1.6;
      s.add(post, b);
      if (sp.kind === "rack") {
        const box = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.35, 0.18), wood);
        box.position.set(0, 0.95, 0.12);
        const lf = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.12, 0.12), leaflet);
        lf.position.set(0, 1.17, 0.12);
        s.add(box, lf);
        fuse(s);
      }
      g.add(s);
      const rack = { x: sp.x, z: sp.z, kind: sp.kind };
      this.racks.push(rack);
      const fx = Math.sin(s.rotation.y),
        fz = Math.cos(s.rotation.y);
      const spot = interactionSpots.add(
        makeSpot({
          kind: "board",
          ref: `${sp.kind}:${Math.round(sp.x)}:${Math.round(sp.z)}`,
          name: sp.kind === "rack" ? "Visit Sirkka" : "Erä-Pöllö",
          room: "",
          x: sp.x + fx * 0.2,
          z: sp.z + fz * 0.2,
          nx: fx,
          nz: fz,
          half: 0.75,
          depth: RACK_REACH_M,
          back: COUNTER_LEAN_M,
          aim: ANY_FACING,
        }),
      );
      this.rackSpots.push(spot);
      this.rackBySpot.set(spot, rack);
    }
    this.o.scene.add(g);
  }

  private rackNear(s: SimState): { x: number; z: number; kind: "rack" | "hunt" } | null {
    const p = s.player;
    const sp = this.rackReach.pick(p.x, p.z, p.yaw, currentViewYaw());
    return sp ? (this.rackBySpot.get(sp) ?? null) : null;
  }
  private rackSpots: InteractionSpot[] = [];
  private rackBySpot = new Map<InteractionSpot, { x: number; z: number; kind: "rack" | "hunt" }>();
  private rackReach = new SpotReach(() => this.rackSpots);

  private registerActions(): void {
    registerAction({
      id: "guide:rack",
      priority: PRIORITY.door - 14,
      focus: "static",
      label: (s) => {
        if (s.player.mode !== "walk" || s.player.bench) return null;
        const r = this.rackNear(s);
        return r ? (r.kind === "rack" ? "Take a Visit Sirkka brochure" : "Read the Erä-Pöllö sign") : null;
      },
      aim: (s) => {
        const r = this.rackNear(s);
        return r ? aimAt(s.player.x, s.player.z, s.player.yaw, r.x, r.z) : 0;
      },
      at: (s) => this.rackNear(s),
      run: (s) => {
        const r = this.rackNear(s);
        if (!r) return false;
        this.o.openGuide(r.kind === "hunt" ? "hunt" : undefined);
      },
    });
  }
}
