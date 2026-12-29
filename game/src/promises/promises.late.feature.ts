import * as THREE from "three";
import { audio } from "../audio";
import { type AppContext, defineFeature } from "../features/context";
import { cueReach } from "../hands/cue";
import { pointAnchor } from "../place/anchors";
import { PRIORITY, registerAction } from "../player/actions";
import { season } from "../season";
import { newYearShowing } from "../season/newYearNow";
import { winter } from "../season/winter";
import type { SimState } from "../sim/types";
import { escapeHtml } from "../ui/escapeHtml.ts";
import { setThinSolids } from "../world/thinSolids";
import { FACE, FEET, LANTERN, noteAt, notesOn, PromiseBoard } from "./board";
import { type Pinned, PromiseBook } from "./book";
import { BROKEN, HOLDING, KEPT, KINDS } from "./limits.ts";
import { brokeText, friendText, KEPT_TEXT, lastedText, VILLAGE, wordsOf } from "./lines";
import { mayPromise, type PromiseState, promiseOf } from "./sim";
import { PROMISE_QID } from "./wire";

declare module "../features/context" {
  interface Handles {
    promises: Promises;
  }
}

const SEEN_M = 150;
const COMES_M = 70;
const DRAWN_M = 45;
const REACH_M = 1.9;
const LEAVES_M = 0.7;
const VIEW_M = 2.3;
const PIN_VIEW_S = 6;
const NOTE_S = 7;
const OWNER = "new-year-promises";
const NOWHERE_Y = -9999;
const LIGHT = { power: 5, reach: 7 };

class Promises {
  readonly at = pointAnchor("newyear.promises");
  readonly yaw: number;
  readonly book: PromiseBook;
  private board: PromiseBoard | null = null;
  private readonly feet: { x: number; z: number; r: number };
  private readonly light = { x: 0, y: NOWHERE_Y, z: 0, color: new THREE.Color("#ffb566"), intensity: LIGHT.power, distance: LIGHT.reach, flicker: true };
  private readonly look = new THREE.Vector3();
  private readonly from = { x: 0, z: 0 };
  private viewLeft = 0;
  private looking = false;
  private state: SimState | null = null;
  private fresh = true;
  private wasState = -1;
  private wasTries = 0;
  private drawnBook = -1;
  private drawnNick = "";
  private dirty = true;
  private readonly notes: string[] = [];
  private noteLeft = 0;

  constructor(private readonly ctx: AppContext) {
    const { world } = ctx;
    const to = pointAnchor("newyear.promisesFace");
    this.yaw = Math.atan2(to.x - this.at.x, to.z - this.at.z);
    const p = this.place(FEET.x, FEET.z);
    this.feet = { ...p, r: 0.9 };
    const lamp = this.place(LANTERN.x, LANTERN.z);
    this.light.x = lamp.x;
    this.light.z = lamp.z;
    world.addLight?.(this.light);
    const net = ctx.get("net");
    this.book = new PromiseBook({
      online: () => net.selfId > 0 && net.client.isOnline && !net.holdSend,
      send: (op, data) => net.sendQuest(op, PROMISE_QID, data),
      sendCatchUp: (op, data) => net.sendCatchUp(op, PROMISE_QID, data),
      person: (id) => (id === net.selfId ? undefined : net.remotes.map.get(id)),
    });
    this.book.onNews = (_id, who, p) => this.tell(friendText(escapeHtml(who.nick), p.kind, p.state, p.held));
  }

  private place(lx: number, lz: number): { x: number; z: number } {
    const [s, c] = [Math.sin(this.yaw), Math.cos(this.yaw)];
    return { x: this.at.x + lx * c + lz * s, z: this.at.z - lx * s + lz * c };
  }

  private setUp(): void {
    const { world, scene } = this.ctx;
    const { x, z } = this.at;
    const y = world.heightAt(x, z);
    const { group } = (this.board = new PromiseBoard());
    group.position.set(x, y, z);
    group.rotation.y = this.yaw;
    group.updateMatrixWorld(true);
    scene.add(group);
    world.clearGround(x, z, 2.2);
    setThinSolids(OWNER, PromiseBoard.solids(x, z, this.yaw));
    this.light.y = y + LANTERN.y;
    this.dirty = true;
  }

  private takeDown(): void {
    this.lookAway();
    this.board?.dispose();
    this.board = null;
    setThinSolids(OWNER, []);
    this.light.y = NOWHERE_Y;
  }

  private fromFeet(s: SimState): number {
    return Math.hypot(s.player.x - this.feet.x, s.player.z - this.feet.z);
  }

  private mine(s: SimState): PromiseState | null {
    return promiseOf(s, winter());
  }

  private here(s: SimState): boolean {
    return !!this.board && !s.interior && s.player.mode === "walk" && this.fromFeet(s) <= REACH_M;
  }

  readonly spot = (): { x: number; z: number; r: number } => this.feet;

  label(s: SimState): string | null {
    if (!this.here(s) || this.looking) return null;
    return mayPromise(s, winter()) ? "Make a New Year's promise" : "Read the New Year's promises";
  }

  use(s: SimState): boolean {
    if (!this.label(s)) return false;
    if (!mayPromise(s, winter())) {
      this.view(s, Number.POSITIVE_INFINITY);
      return true;
    }
    const last = this.mine(s);
    this.ctx.ui.choice.open({
      title: "This year I promise…",
      line: last?.state === BROKEN ? `Your last one lasted ${lastedText(last.held)}.` : "Your name goes on the board.",
      choices: KINDS.map((id, i) => ({ id, label: wordsOf(i).short, full: wordsOf(i).full })),
      keep: () => this.here(this.ctx.state()),
      onPick: (c) => this.pin(s, KINDS.indexOf(c.id)),
    });
    return true;
  }

  private pin(s: SimState, kind: number): void {
    if (s !== this.ctx.state() || !this.here(s) || !mayPromise(s, winter())) return;
    this.ctx.push({ type: "promise", cmd: { kind, winter: winter() } });
    this.view(s, PIN_VIEW_S);
    const at = this.notePlace();
    cueReach("give", { x: at.x, y: at.y, z: at.z });
    audio.play("knock", at, { gain: 0.35, pitch: 1.4 });
  }

  /** Where the player's own note hangs, in the world. */
  private notePlace(): THREE.Vector3 {
    const at = noteAt(0, new THREE.Vector3());
    return this.board!.group.localToWorld(at);
  }

  private view(s: SimState, seconds: number): void {
    this.viewLeft = seconds;
    this.looking = true;
    this.from.x = s.player.x;
    this.from.z = s.player.z;
    const c = this.place(0, FACE.z);
    this.look.set(c.x, this.ctx.world.heightAt(this.at.x, this.at.z) + FACE.y - 0.1, c.z);
    this.ctx.rig.focus = this.look;
    this.ctx.rig.focusYaw = this.yaw;
  }

  private lookAway(): void {
    if (this.looking) this.ctx.rig.focus = null;
    this.looking = false;
  }

  /** The view is given back when the player walks off. */
  private watch(dt: number, s: SimState): void {
    if (!this.looking) return;
    this.viewLeft -= dt;
    const off = Math.hypot(s.player.x - this.from.x, s.player.z - this.from.z) > LEAVES_M;
    if (this.viewLeft <= 0 || off || !this.here(s)) return this.lookAway();
    this.ctx.rig.focusDist = VIEW_M;
  }

  private tell(text: string): void {
    this.notes.push(text);
  }

  prompt(): string | null {
    return this.noteLeft > 0 ? this.notes[0] : null;
  }

  /** One at a time, and never over the midnight countdown and the show. */
  private readOut(dt: number): void {
    if (this.noteLeft > 0) {
      this.noteLeft -= dt;
      if (this.noteLeft <= 0) this.notes.shift();
    } else if (this.notes.length && !newYearShowing()) this.noteLeft = NOTE_S;
  }

  private follow(p: PromiseState | null): void {
    const state = p?.state ?? -1;
    const tries = p?.tries ?? 0;
    if (state === this.wasState && tries === this.wasTries) return;
    const ended = this.wasState === HOLDING && tries === this.wasTries;
    const loaded = this.wasTries < 0;
    this.wasState = state;
    this.wasTries = tries;
    this.dirty = true;
    if (!p || loaded) return;
    this.book.changed();
    if (!ended) return;
    this.tell(state === KEPT ? KEPT_TEXT : brokeText(p.kind, p.held));
    audio.play("scratch", null, { gain: 0.3, pitch: 0.9 });
  }

  private redraw(mine: Pinned | null): void {
    const nick = this.ctx.get("net").id.nick;
    if (!this.dirty && this.drawnBook === this.book.version && this.drawnNick === nick) return;
    this.dirty = false;
    this.drawnBook = this.book.version;
    this.drawnNick = nick;
    this.board?.draw(notesOn(mine, nick, this.book.friends.values(), VILLAGE, lastedText));
  }

  /** `real` runs on while the game is paused. */
  update(dt: number, real: number, s: SimState): void {
    if (s !== this.state) {
      this.state = s;
      this.fresh = true;
      this.wasState = this.wasTries = -1;
      this.notes.length = 0;
      this.noteLeft = 0;
      this.lookAway();
      this.book.welcome();
    }
    const wanted = season().id === "nye";
    const d = s.interior ? Infinity : Math.hypot(s.player.x - this.at.x, s.player.z - this.at.z);
    if (wanted !== !!this.board && (this.fresh || d > COMES_M)) wanted ? this.setUp() : this.takeDown();
    this.fresh = false;
    if (!wanted && !this.board) return;
    const mine = this.mine(s);
    this.follow(mine);
    this.book.tick(real, mine);
    this.readOut(dt);
    if (!this.board) return;
    this.board.group.visible = d < SEEN_M;
    if (d < DRAWN_M) this.redraw(mine);
    this.watch(dt, s);
  }

  stop(): void {
    this.lookAway();
  }

  dispose(): void {
    this.takeDown();
  }
}

export default defineFeature("promises", {
  after: ["season", "net", "hands"],
  mount(ctx) {
    const promises = new Promises(ctx);
    const net = ctx.get("net");
    ctx.onDispose(
      registerAction({
        id: "newyear:promise",
        priority: PRIORITY.vehicle + 11,
        label: (s) => promises.label(s),
        at: promises.spot,
        run: (s) => promises.use(s),
      }),
    );
    ctx.onDispose(net.listenQuest(PROMISE_QID, (id, _nick, op, data) => promises.book.hear(id, op, data)));
    const prevWelcome = net.onWelcome;
    net.onWelcome = (room, resumed) => {
      prevWelcome?.(room, resumed);
      promises.book.welcome();
    };
    ctx.onDispose(() => {
      net.onWelcome = prevWelcome;
    });
    ctx.onPromptNote(() => promises.prompt());
    ctx.onFrame("afterNpcs", (f) => {
      if (f.playing) promises.update(f.paused ? 0 : f.dt, f.dt, f.state);
      else promises.stop();
    });
    ctx.onDispose(() => promises.dispose());
    ctx.debug("promises", promises);
    return promises;
  },
});
