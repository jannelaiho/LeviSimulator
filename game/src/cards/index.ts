/**
 * (cards) Bufo cards: collectible cards of the community bufo emoji set (game/public/cards/CREDITS.txt).
 * This module is the small, always-loaded part: it hands out packs and keeps the collection. Everything you
 * look at (the catalogue, the album phone app, the pack opening) is in ./album.ts, imported on first use, and
 * card images load one by one only when a card is shown.
 *
 * Packs (3 cards; at most MAX_PACKS unopened), all tied to playing:
 *   - finishing an event or a game: slalom, Big Air, cross-country trial, reindeer derby, karaoke, a conga,
 *     a fish through the ice, a legal kill, a tour (their reportScore() calls), darts / bar games and mölkky
 *     (their end commands). One per activity every COOLDOWN_MS.
 *   - a new personal best (beats your previous best on a board by 0.5 %+), one per board every 10 minutes
 *   - the first visit to each venue (door or walk-in interior)
 *   - PICKUPS hidden around the world (fell top, gondola top, a remote cabin, behind the sauna, …)
 *   - one free pack per in-game day (the first one when you start playing)
 *   - buying one at the village shop (€12)
 *   - sometimes in robbery loot: a robbed NPC, a lifted wallet, a till (ROB_P, tourists ROB_P_RICH; one per
 *     3 minutes, at most ROB_DAY_CAP a game day; never from kids or players). The robbery's own loot line says so.
 * One short notice per batch; (fix3) when calm it is an offer: "Card pack! O Open now" (touch: tap it) opens the phone
 * straight into the pack opening; unopened packs show as a badge on the phone button / album tile (desktop: a
 * "Packs N · phone O" chip under the clock), see offer() and ./nudge.ts.
 *
 * main.ts wiring (all marked "(cards)"): construct after Scores, phone.cardsApp = cards.phoneApp(),
 * cards.update(dt, state, playing) per frame, cards.onKey() first in controls.onPress (pack opening view),
 * cards.extendMenu / cards.onPick in the venue menus.
 * Debug: window.__leviCards (with ?debug).
 */
import * as THREE from "three";
import type { Command, SimState, Toast } from "../sim";
import { day } from "../sim";
import type { MenuEntry } from "../sim/items";
import type { World } from "../types";
import { audio } from "../audio";
import { PackNudge } from "./nudge"; // (fix3)
import { onScore, reportScore } from "../scores/report";
import { boardOf } from "../scores/boards";
import { CardStore, type CharCards } from "./store";
import type { PhoneScoresApp } from "../scores/app";
import type { Album } from "./album";

export const MAX_PACKS = 15;
const COOLDOWN_MS = 3 * 60_000;
const PB_COOLDOWN_MS = 10 * 60_000;
const PACK_PRICE = 12;
/** robbery: chance of a pack in the loot (tourists / party animals carry more), real-time cooldown, cap per game day */
export const ROB_P = 1 / 6;
export const ROB_P_RICH = 1 / 4;
const ROB_COOLDOWN_MS = 3 * 60_000;
export const ROB_DAY_CAP = 3;
/** boards whose report means "an activity just ended" (the watcher boards speed / jump / trick don't) */
const FINISH_BOARDS = /^(ski\.(slalom|bigair|xc)|town\.(derby|karaoke|conga)|fish\.|hunt\.|tours\.)/;

export interface CardsOptions {
  scene: THREE.Scene;
  world: World;
  commands: Command[];
  getState: () => SimState;
  toast: (text: string, kind?: "info" | "good" | "bad", after?: boolean, life?: number) => void; // (fix3) after: waits for a clear screen; life: ms on screen
  char: () => { id: string; name: string } | null;
  charIds?: () => string[];
  /** the leaderboards' personal bests of a character, so an old record doesn't count as a new one */
  pbs?: (charId: string) => Record<string, { v: number }>;
  /** false while the HUD hides its toasts (start-up): the "pack earned" toast waits for it */
  toastReady?: () => boolean;
  /** (fix3) the HUD root: unopened-pack badges / chip (./nudge.ts) */
  hudRoot?: HTMLElement;
  /** (fix3) a HUD toast with markup / a tap action (the "open it now" offer) */
  notice?: (t: Toast) => void;
  /** (fix3) open the phone on the Bufo Album */
  openAlbum?: () => void;
  /** (fix3) busy in a way the state does not show (riding a reindeer): no offer now */
  busy?: () => boolean;
}

interface Pickup {
  x: number;
  z: number;
  name: string;
  mesh?: THREE.Object3D;
}

/** the parts of a crime command (src/sim/crime.ts CrimeCommand) the robbery packs look at */
interface CrimeLike {
  a: string;
  crime?: boolean;
  text?: string;
  reason?: string;
  venueId?: string;
}

export class Cards {
  readonly store = new CardStore();
  private album: Album | null = null;
  private loading: Promise<Album> | null = null;
  private pickups: Pickup[] = [];
  private earnedN = 0;
  /** (fix3) unopened-pack badges and the first-pack how-to */
  private nudge: PackNudge | null = null;
  private fullN = 0;
  /** performance.now() when the pending "pack earned" toast is due (0 = none); real time, so a paused game still shows it */
  private toastAt = 0;
  private saveT = 0;
  private t = 0;
  private packMat: THREE.MeshStandardMaterial | null = null;
  /** tests / debug: every pack earned and why */
  readonly log: string[] = [];
  /** the robbery roll (tests may replace it) */
  rng: () => number = Math.random;

  constructor(private o: CardsOptions) {
    const ids = o.charIds?.();
    if (ids && ids.length) this.store.keepOnly(ids);
    onScore((r) => this.onReport(r.board, r.value));
    // darts / bar games / mölkky report their end as a command to the sim: listen on the queue
    const push = o.commands.push.bind(o.commands);
    o.commands.push = (...cs: Command[]) => {
      for (const c of cs) this.onCommand(c);
      return push(...cs);
    };
    this.pickups = placePickups(o.world);
    this.nudge = o.hudRoot ? new PackNudge(o.hudRoot) : null; // (fix3)
    if (location.search.includes("debug")) (window as unknown as Record<string, unknown>).__leviCards = this;
  }

  private mine(): CharCards | null {
    const c = this.o.char();
    return c ? this.store.of(c.id) : null;
  }

  // ------------------------------------------------------------------ earning

  /** Give a pack (if the reason's cooldown allows). Returns true if one was given. */
  give(reason: string, cooldownMs = 0, quiet = false): boolean {
    const c = this.mine();
    if (!c) return false;
    const now = Date.now();
    if (cooldownMs && now - (c.cd[reason] ?? 0) < cooldownMs) return false;
    c.cd[reason] = now;
    this.log.push(reason);
    if (c.packs >= MAX_PACKS) {
      this.fullN++;
      this.toastAt ||= performance.now() + 1200;
      this.store.touch();
      return false;
    }
    c.packs++;
    c.earned++;
    if (quiet) return (this.store.touch(), true); // the caller tells the player (a line in the robbery's own loot text)
    this.earnedN++;
    this.toastAt ||= performance.now() + 1200; // several reasons at once (a PB at the end of a race) share one toast
    this.store.touch();
    return true;
  }

  /** (achv) Quietly add up to n packs (claimed achievement rewards, src/achievements): no toast, no cooldown. Returns how many fit under MAX_PACKS. */
  grantPacks(n: number): number {
    const c = this.mine();
    const k = c ? Math.max(0, Math.min(Math.floor(n), MAX_PACKS - c.packs)) : 0;
    if (!c || !k) return 0;
    c.packs += k;
    c.earned += k;
    this.log.push(`achv:${k}`);
    this.store.touch();
    this.store.flush(true);
    return k;
  }

  private onReport(board: string, value: number): void {
    if (board.startsWith("cards.") || board.startsWith("achv.") || board.startsWith("daily.")) return; // (daily) nor is a challenge streak // (achv) achievement points are not a personal best worth a pack
    const c = this.mine();
    const def = boardOf(board);
    if (!c || !def || !(value >= def.min && value <= def.max)) return;
    if (FINISH_BOARDS.test(board)) this.give(`done:${board.split(".").slice(0, 2).join(".")}`, COOLDOWN_MS);
    const old = c.best[board];
    const better = old === undefined || (def.best === "max" ? value > old : value < old);
    if (!better) return;
    c.best[board] = value;
    this.store.touch();
    if (old !== undefined && Math.abs(value - old) >= Math.abs(old) * 0.005) this.give(`pb:${board}`, PB_COOLDOWN_MS);
  }

  private onCommand(c: Command): void {
    const x = c as unknown as { type?: string; game?: string; outcome?: string; cmd?: { a?: string; quit?: boolean } };
    if (x.type === "bargame" && x.outcome) this.give(`done:bar.${x.game ?? "game"}`, COOLDOWN_MS);
    else if (x.type === "minigame" && x.cmd?.a === "molkkyEnd" && !x.cmd.quit) this.give("done:molkky", COOLDOWN_MS);
    else if (x.type === "crime" && x.cmd) this.onCrime(x.cmd as CrimeLike);
  }

  /**
   * Robbery loot (src/player/crime.ts sends it to the sim as a "crime" command; we look before the sim does):
   * a robbed knocked-down NPC, a lifted wallet, a till held up. Sometimes there is a card pack in it. The command
   * itself is untouched except for one more line in its loot text, so heat / police / bans work as before.
   * Never from children, never from players (collections live in each browser: a transfer could be faked).
   */
  private onCrime(cmd: CrimeLike): void {
    let rich = false;
    if (cmd.a === "gain") {
      if (!cmd.crime || typeof cmd.text !== "string") return;
      if (!/^robbing a knocked-out /.test(cmd.reason ?? "") && cmd.reason !== "pickpocketing") return; // not "robbing <player>"
      if (/rob a child/.test(cmd.text)) return;
      rich = /tourist|party animal/.test(cmd.text);
    } else if (cmd.a === "till") {
      // the sim decides the hold-up: it pays out only with a weapon and a till not emptied in the last day
      const s = this.o.getState();
      const until = s.crime?.tills[cmd.venueId ?? ""];
      if (!s.crime?.weapon || (until !== undefined && s.time < until)) return;
    } else return;
    const c = this.mine();
    if (!c || c.packs >= MAX_PACKS) return; // a full bag: no pack, and no word about it
    if (this.rng() >= (rich ? ROB_P_RICH : ROB_P)) return;
    const d = day(this.o.getState());
    if (!c.rob || c.rob.d !== d) c.rob = { d, n: 0 };
    if (c.rob.n >= ROB_DAY_CAP) return;
    if (!this.give("rob", ROB_COOLDOWN_MS, cmd.a === "gain")) return;
    c.rob.n++;
    if (cmd.a === "gain") cmd.text += " Tucked behind it: a sealed bufo card pack.";
  }

  /** Seed "best" from the leaderboards' personal bests (once per character and session). */
  private seeded = new Set<string>();
  private seed(id: string, c: CharCards): void {
    if (this.seeded.has(id)) return;
    this.seeded.add(id);
    for (const [b, pb] of Object.entries(this.o.pbs?.(id) ?? {})) if (c.best[b] === undefined && Number.isFinite(pb.v)) c.best[b] = pb.v;
  }

  // ------------------------------------------------------------------ per frame

  update(dt: number, state: SimState, playing: boolean): void {
    this.t += dt;
    const ch = playing ? this.o.char() : null;
    const c = ch ? this.store.of(ch.id) : null;
    this.drawPickups(c, state);
    this.nudge?.update(dt, c?.packs ?? 0, state, playing); // (fix3)
    if (!c || !ch) return;
    this.seed(ch.id, c);
    // a new game day: a free pack (also the first time you play)
    const d = day(state);
    if (d !== c.day) {
      c.day = d;
      this.give(`day:${d}`);
    }
    // first visit to a venue
    const p = state.player;
    const vid = state.interior?.id.split(":")[0] ?? (p.mode === "inside" ? p.venueId : null);
    if (vid && !c.ven.includes(vid) && this.o.world.features.venues.some((v) => v.id === vid)) {
      c.ven.push(vid);
      this.give(`venue:${vid}`);
    }
    // hidden packs
    if (!state.interior)
      for (let i = 0; i < this.pickups.length; i++) {
        const k = this.pickups[i];
        if (c.got.includes(i) || Math.abs(k.x - p.x) > 3 || Math.abs(k.z - p.z) > 3 || Math.hypot(k.x - p.x, k.z - p.z) > 2.2) continue;
        c.got.push(i);
        audio.play("ding", null, { bus: "ui", gain: 0.4 });
        this.give(`pickup:${i}`);
      }
    if (this.toastAt && performance.now() >= this.toastAt && (this.o.toastReady?.() ?? true)) {
      this.toastAt = 0;
      // (fix3) after: never on top of another toast (the day-1 pack came with the intro's ski hint). Calm: the
      // "open it now" offer; busy (skiing, driving, riding, a weapon, a fight, a minigame…): the short notice now and
      // the offer once when you next come to rest
      if (this.earnedN && this.canOffer(state)) this.offer(c.packs);
      else if (this.earnedN) {
        this.o.toast(this.earnedN > 1 ? `${this.earnedN} card packs earned` : "Card pack earned", "good", true);
        this.offerLater = !!this.o.openAlbum;
      } else if (this.fullN) this.o.toast(`Card pack bag full (${MAX_PACKS}): open some`, "info", true);
      this.earnedN = this.fullN = 0;
    }
    // (fix3) the offer held back while busy: once, when calm and nothing else is being said
    if (this.offerLater && c.packs > 0 && (this.offerT += dt) > 1) {
      this.offerT = 0;
      if (this.canOffer(state) && !document.querySelector(".toast:not(.out)")) {
        this.offerLater = false;
        this.offer(c.packs);
      }
    } else if (c.packs <= 0) this.offerLater = false;
    if ((this.saveT += dt) > 3) {
      this.saveT = 0;
      this.store.flush();
    }
  }

  private drawPickups(c: CharCards | null, state: SimState): void {
    const p = state.player;
    for (let i = 0; i < this.pickups.length; i++) {
      const k = this.pickups[i];
      const show = !!c && !c.got.includes(i) && !state.interior && Math.hypot(k.x - p.x, k.z - p.z) < 160;
      if (!show) {
        if (k.mesh) k.mesh.visible = false;
        continue;
      }
      if (!k.mesh) {
        k.mesh = this.packMesh();
        const g = this.o.world.heightAt(k.x, k.z) + (this.o.world.snowBankAt?.(k.x, k.z) ?? 0);
        k.mesh.position.set(k.x, g + 1.0, k.z);
        k.mesh.userData.y = g + 1.0;
        this.o.scene.add(k.mesh);
      }
      k.mesh.visible = true;
      k.mesh.rotation.y = this.t * 1.4 + i;
      k.mesh.position.y = (k.mesh.userData.y as number) + Math.sin(this.t * 2 + i) * 0.12;
    }
  }

  /** a small foil pack with the frog on it, slowly turning above the snow */
  private packMesh(): THREE.Object3D {
    if (!this.packMat) {
      const cv = document.createElement("canvas");
      cv.width = 64;
      cv.height = 96;
      const g = cv.getContext("2d")!;
      const grd = g.createLinearGradient(0, 0, 64, 96);
      grd.addColorStop(0, "#2f7d3b");
      grd.addColorStop(0.5, "#5cbf5a");
      grd.addColorStop(1, "#1d5a2b");
      g.fillStyle = grd;
      g.fillRect(0, 0, 64, 96);
      g.fillStyle = "#e9c46a";
      g.fillRect(0, 0, 64, 9);
      g.fillRect(0, 87, 64, 9);
      g.fillStyle = "#c6e8a8";
      g.beginPath();
      g.ellipse(32, 52, 20, 16, 0, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = "#16301b";
      g.beginPath();
      g.arc(24, 46, 4, 0, Math.PI * 2);
      g.arc(40, 46, 4, 0, Math.PI * 2);
      g.fill();
      g.font = "bold 13px sans-serif";
      g.textAlign = "center";
      g.fillText("BUFO", 32, 80);
      const tex = new THREE.CanvasTexture(cv);
      tex.colorSpace = THREE.SRGBColorSpace;
      this.packMat = new THREE.MeshStandardMaterial({
        map: tex,
        emissive: new THREE.Color("#3a8a40"),
        emissiveIntensity: 0.55,
        roughness: 0.35,
        metalness: 0.3,
      });
    }
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.62, 0.06), this.packMat);
    m.castShadow = true;
    m.name = "cards-pickup";
    return m;
  }

  // ------------------------------------------------------------------ shop

  /** venue / counter menus: the village shop sells packs */
  extendMenu(sub: string, entries: MenuEntry[]): MenuEntry[] {
    if (sub !== "shop" && sub !== "checkout") return entries; // the shop door menu, or the walk-in shop's checkout
    return [...entries, { kind: "action", id: "cards:buy", label: "Bufo card pack (3 cards)", short: "Bufo card pack", price: PACK_PRICE }];
  }

  onPick(e: MenuEntry): boolean {
    if (e.id !== "cards:buy") return false;
    const st = this.o.getState().stats;
    const c = this.mine();
    if (!c) return true;
    if (c.packs >= MAX_PACKS) return (this.o.toast(`Your pack bag is full (${MAX_PACKS}). Open some first.`, "info"), true);
    if (st.money < PACK_PRICE) return (this.o.toast(`A pack is €${PACK_PRICE}. You have €${Math.floor(st.money)}.`, "bad"), true);
    st.money -= PACK_PRICE;
    audio.play("cash", null, { bus: "ui", gain: 0.6 });
    c.packs++;
    c.earned++;
    this.log.push("shop");
    this.store.touch();
    this.o.toast("Card pack bought", "good");
    return true;
  }

  // ------------------------------------------------------------------ the album (lazy)

  // ------------------------------------------------------------------ (fix3) "open it now"

  private offerLater = false;
  private offerT = 0;

  private canOffer(s: SimState): boolean {
    return !!this.o.openAlbum && !!this.nudge && this.nudge.calm(s, this.o.busy?.() ?? false);
  }

  /**
   * The pack offer in the bottom text area: "Card pack! O Open now" (touch: tap it). O, the phone key, opens the phone
   * straight into the pack opening while the offer is on screen (phone.onOpenKey → takeOffer); the first one ever
   * also says where packs live. Ignored, it fades; the badge and the reminder pulse stay.
   */
  private offer(n: number): void {
    const touch = document.documentElement.classList.contains("touch");
    const first = this.nudge?.firstSeen() ?? false;
    const what = n > 1 ? `${n} card packs!` : "Card pack!";
    const where = first ? " Packs wait in the phone's Bufo Album." : "";
    const act = touch ? "Tap here to open now" : "Open now";
    const text = `${what}${where} ${touch ? act : `O: ${act}`}`;
    const html = `<b>${what}</b>${where} ${touch ? `<u>${act}</u>` : `<kbd>O</kbd> ${act}`}`;
    this.o.notice?.({ text, html, kind: "good", after: true, life: first ? 10000 : 8500, tap: () => this.openNow() });
    this.nudge?.pulse();
  }

  /** phone.onOpenKey: O while the offer shows = straight into the pack opening. */
  takeOffer(): boolean {
    const t = document.querySelector<HTMLElement>(".toast.act:not(.out)");
    if (!t || (this.mine()?.packs ?? 0) <= 0) return false;
    t.classList.add("out");
    this.openNow();
    return true;
  }

  /** Open the phone on the Bufo Album and start tearing the first pack (the view offers the next ones). */
  openNow(): void {
    if (!this.o.openAlbum || (this.mine()?.packs ?? 0) <= 0) return;
    this.offerLater = false;
    this.o.openAlbum();
    void this.load().then((a) => window.setTimeout(() => a.openPack(), 60));
  }

  private load(): Promise<Album> {
    return (this.loading ??= import("./album").then((m) => {
      this.album = m.createAlbum({
        data: () => this.mine(),
        touch: () => this.store.touch(),
        save: () => this.store.flush(true),
        gameDay: () => day(this.o.getState()),
        report: (distinct, score) => {
          reportScore("cards.distinct", distinct);
          if (score > 0) reportScore("cards.score", score);
        },
        maxPacks: MAX_PACKS,
      });
      return this.album;
    }));
  }

  phoneApp(): PhoneScoresApp {
    return {
      name: "Bufo Album",
      sub: "cards · packs",
      color: "#3f8f4a",
      title: "Bufo Album",
      foot: "",
      render: (body) => {
        const foot = body.parentElement?.querySelector<HTMLElement>(".ph-foot");
        if (this.album) return this.album.render(body, foot ?? null);
        body.innerHTML = `<div class="ph-card">Opening the album…</div>`;
        void this.load().then((a) => body.isConnected && a.render(body, foot ?? null));
      },
      back: () => this.album?.back() ?? false,
      key: (code) => this.album?.key(code) ?? false,
    };
  }

  /** Keys while the pack opening view is up (called first in controls.onPress). True = used. */
  onKey(code: string, e: KeyboardEvent): boolean {
    return this.album?.overlayKey(code, e) ?? false;
  }

  get overlayOpen(): boolean {
    return !!this.album?.overlayOpen;
  }
}

/** Where the hidden packs lie: from the world data, so the same on every client. */
function placePickups(w: World): Pickup[] {
  const f = w.features;
  const out: Pickup[] = [];
  const sp = (id: string) => f.spawns.find((q) => q.id === id);
  const village = sp("village") ?? f.spawns[0] ?? { x: 0, z: 0 };
  const add = (x: number, z: number, name: string) => {
    if (Number.isFinite(x) && Number.isFinite(z)) out.push({ x, z, name });
  };
  const summit = sp("summit");
  if (summit) add(summit.x + 4, summit.z + 3, "the summit cairn");
  // the top station of the longest gondola
  const gond = f.lifts.filter((l) => l.type === "gondola" && l.points.length > 1).sort((a, b) => len(b.points) - len(a.points))[0];
  if (gond) {
    const [a, b] = gond.points.slice(-2);
    const dx = b[0] - a[0],
      dz = b[1] - a[1],
      d = Math.hypot(dx, dz) || 1;
    add(b[0] + (dx / d) * 9 - (dz / d) * 4, b[1] + (dz / d) * 9 + (dx / d) * 4, "past the gondola top station");
  }
  // the cabin farthest from the village: on its far side
  let far: { x: number; z: number; r: number } | null = null,
    fd = 0;
  for (const b of f.buildings) {
    if (b.kind !== "cabin" || b.points.length < 3) continue;
    const cx = b.points.reduce((s, q) => s + q[0], 0) / b.points.length;
    const cz = b.points.reduce((s, q) => s + q[1], 0) / b.points.length;
    const dd = Math.hypot(cx - village.x, cz - village.z);
    if (dd > fd) {
      fd = dd;
      far = { x: cx, z: cz, r: Math.max(...b.points.map((q) => Math.hypot(q[0] - cx, q[1] - cz))) };
    }
  }
  if (far) {
    const ux = (far.x - village.x) / fd,
      uz = (far.z - village.z) / fd;
    add(far.x + ux * (far.r + 2.5), far.z + uz * (far.r + 2.5), "behind a remote cabin");
  }
  // behind the sauna and behind the first club (opposite the door)
  for (const kind of ["sauna", "club"]) {
    const v = f.venues.find((q) => q.kind === kind);
    if (!v) continue;
    const dx = v.x - v.door[0],
      dz = v.z - v.door[1],
      d = Math.hypot(dx, dz) || 1;
    add(v.x + (dx / d) * (d + 4), v.z + (dz / d) * (d + 4), `behind the ${kind}`);
  }
  // the middle of the fun park
  const park = f.pistes.find((q) => q.type === "snow_park" && q.points.length);
  if (park)
    add(park.points.reduce((s, q) => s + q[0], 0) / park.points.length, park.points.reduce((s, q) => s + q[1], 0) / park.points.length, "in the fun park");
  // out on the biggest lake
  const lake = [...(f.lakes ?? [])].sort((a, b) => b.area - a.area)[0];
  if (lake && lake.outline.length) {
    const cx = lake.outline.reduce((s, q) => s + q[0], 0) / lake.outline.length;
    const cz = lake.outline.reduce((s, q) => s + q[1], 0) / lake.outline.length;
    add(cx, cz, "out on the lake");
  }
  // the top of the longest black run
  const black = f.pistes
    .filter((q) => q.type === "downhill" && (q.difficulty === "advanced" || q.difficulty === "expert") && !q.area && q.points.length > 1)
    .sort((a, b) => len(b.points) - len(a.points))[0];
  if (black) {
    const a = black.points[0],
      b = black.points[black.points.length - 1];
    const top = w.heightAt(a[0], a[1]) >= w.heightAt(b[0], b[1]) ? a : b;
    add(top[0] + 3, top[1] - 3, "at the top of the black run");
  }
  return out;
}

const len = (pts: [number, number][] | number[][]) => {
  let s = 0;
  for (let i = 1; i < pts.length; i++) s += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  return s;
};
