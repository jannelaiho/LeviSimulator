import * as THREE from "three";
import { audio } from "../audio";
import { type AppContext, defineFeature } from "../features/context";
import { cueBend } from "../hands/cue";
import { sparkle } from "../loot/models";
import type { Body } from "../npc/common";
import { unseen } from "../npc/sight";
import { roleName } from "../npc/talk";
import { PRIORITY, registerAction } from "../player/actions";
import { onFoot } from "../player/onFoot";
import { season } from "../season";
import type { SimState } from "../sim/types";
import { touchesSolid } from "../world/standingRoom";
import { ALL_GONE } from "./limits.ts";
import { Litter } from "./model";
import { bits, LAST_ONE, leftText, liesNow, NAMES, type Piece, scatter, THANKS } from "./rules";
import { SPENT_QID, validSpent } from "./wire";

declare module "../features/context" {
  interface Handles {
    spentrockets: SpentRockets;
  }
}

const DAY_MIN = 1440;
const SEEN_M = 150;
const REACH_M = 1.7;
const ROOM_M = 1;
const LOOK_S = 0.4;
const CHANGES_UNSEEN_M = 60;
const SPARK_M = 9;
const NOTE_S = 5;
const THANKS_M = 9;
const THANKS_EVERY_S = 4;
const ANSWER_S = [0.5, 2.5] as const;
const ASKS = 2;
const ASKS_AGAIN_S = 6;
const ASKS_WITHIN_S = 2;

class SpentRockets {
  private readonly litter: Litter;
  private readonly spark = sparkle();
  private readonly sight;
  private readonly pv = new THREE.Matrix4();
  private readonly mouth = new THREE.Vector3();
  private readonly near: Body[] = [];
  private readonly target = { x: 0, y: 0, z: 0, r: 0 };
  private readonly cx: number;
  private readonly cz: number;
  private pieces: (Piece | null)[] = [];
  private state: SimState | null = null;
  private room = "";
  private online = false;
  private day = -1;
  private gone = 0;
  private shown = 0;
  private lookIn = 0;
  private time = 0;
  private note = "";
  private noteLeft = 0;
  private thanksIn = 0;
  private asks = 0;
  private askIn = 0;
  private answerIn = 0;

  constructor(private readonly ctx: AppContext) {
    const { world, scene, camera } = ctx;
    [this.cx, this.cz] = world.stats.square;
    this.litter = new Litter(this.cx, world.heightAt(this.cx, this.cz), this.cz);
    this.sight = { cam: camera.position, frustum: new THREE.Frustum() };
    this.spark.visible = false;
    scene.add(this.litter.mesh, this.spark);
  }

  private readonly heightAt = (x: number, z: number): number => this.ctx.world.heightAt(x, z) + (this.ctx.world.snowBankAt?.(x, z) ?? 0);

  private lies(i: number): boolean {
    return ((this.shown >> i) & 1) === 1;
  }

  private inReach(s: SimState): number {
    if (!this.shown || !onFoot(s)) return -1;
    const p = s.player;
    let best = -1,
      bestD = REACH_M;
    for (let i = 0; i < this.pieces.length; i++) {
      const c = this.pieces[i];
      if (!c || !this.lies(i)) continue;
      const d = Math.hypot(c.x - p.x, c.z - p.z);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    return best;
  }

  label(s: SimState): string | null {
    const c = this.pieces[this.inReach(s)];
    return c ? NAMES[c.kind] : null;
  }

  readonly at = (s: SimState): { x: number; y: number; z: number; r: number } | null => {
    const c = this.pieces[this.inReach(s)];
    if (!c) return null;
    this.target.x = c.x;
    this.target.z = c.z;
    return this.target;
  };

  use(s: SimState): boolean {
    const i = this.inReach(s);
    const c = this.pieces[i];
    if (!c) return false;
    const y = this.heightAt(c.x, c.z);
    cueBend("pickup", { x: c.x, y, z: c.z }, "pocket");
    audio.play("click", null, { gain: 0.4, pitch: 0.7 });
    this.gone |= 1 << i;
    this.shown &= ~(1 << i);
    this.redraw();
    if (!this.ctx.get("net").sendQuest("mark", SPENT_QID, [this.day, this.gone])) this.answerIn = LOOK_S;
    this.thank(c, this.left());
    return true;
  }

  left(): number {
    return bits(this.shown);
  }

  private thank(c: Piece, left: number): void {
    if (left === 0) return this.tell(LAST_ONE);
    const b = this.thanksIn > 0 ? null : this.passerBy(c.x, c.z);
    if (!b) return this.tell(leftText(left));
    this.thanksIn = THANKS_EVERY_S;
    this.ctx.npcs.bubbles.say(THANKS[Math.floor(Math.random() * THANKS.length)], this.mouth.set(b.x, b.y + b.h + 0.3, b.z), { who: roleName(b.role) });
  }

  private passerBy(x: number, z: number): Body | null {
    let best: Body | null = null,
      bestD = THANKS_M;
    this.near.length = 0;
    for (const b of this.ctx.npcs.bodiesNear(x, z, THANKS_M, this.near)) {
      if (b.fight || b.r > 1.2 || !b.role || b.role === "driver") continue;
      const d = Math.hypot(b.x - x, b.z - z);
      if (d < bestD) {
        bestD = d;
        best = b;
      }
    }
    return best;
  }

  private tell(text: string): void {
    this.note = text;
    this.noteLeft = NOTE_S;
  }

  prompt(): string | null {
    return this.noteLeft > 0 ? this.note : null;
  }

  hear(id: number, op: string, data: readonly unknown[]): void {
    const net = this.ctx.get("net");
    if (id === net.selfId || !validSpent(op, data) || data[0] !== this.day) return;
    if (op === "pass") return this.answerSoon();
    const theirs = data[1] as number;
    this.asks = 0;
    if ((theirs & this.gone) === this.gone) this.answerIn = 0;
    else this.answerSoon();
    if ((theirs | this.gone) === this.gone) return;
    this.gone |= theirs;
    this.shown &= ~theirs;
    this.redraw();
  }

  private answerSoon(): void {
    if (this.gone && this.answerIn <= 0) this.answerIn = ANSWER_S[0] + Math.random() * (ANSWER_S[1] - ANSWER_S[0]);
  }

  private redraw(): void {
    this.litter.write(this.pieces, this.shown, this.heightAt);
  }

  private talk(dt: number, close: boolean): void {
    const net = this.ctx.get("net");
    if (close && this.asks > 0 && (this.askIn -= dt) <= 0) {
      const sent = net.sendCatchUp("pass", SPENT_QID, [this.day]);
      if (sent) this.asks--;
      this.askIn = sent ? ASKS_AGAIN_S : LOOK_S;
    }
    if (this.answerIn <= 0 || !this.online) return;
    this.answerIn -= dt;
    if (this.answerIn <= 0 && !net.sendCatchUp("roster", SPENT_QID, [this.day, this.gone])) this.answerIn = LOOK_S;
  }

  /** A piece comes and goes where nobody looks, except when the player picks it up. */
  private settle(fresh: boolean, lying: boolean): void {
    const { camera } = this.ctx;
    this.sight.frustum.setFromProjectionMatrix(this.pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    let next = this.shown;
    for (let i = 0; i < this.pieces.length; i++) {
      const c = this.pieces[i];
      const wanted = !!c && lying && !((this.gone >> i) & 1);
      if (!c || wanted === this.lies(i)) continue;
      if (fresh || unseen(this.sight, c.x, this.litter.mesh.position.y, c.z, CHANGES_UNSEEN_M)) next ^= 1 << i;
    }
    if (next === this.shown) return;
    this.shown = next;
    this.redraw();
  }

  private twinkle(s: SimState, dt: number): void {
    const { spark } = this;
    const p = s.player;
    let best: Piece | null = null,
      bestD = SPARK_M;
    for (let i = 0; i < this.pieces.length; i++) {
      const c = this.pieces[i];
      if (!c || !this.lies(i)) continue;
      const d = Math.hypot(c.x - p.x, c.z - p.z);
      if (d < bestD) {
        bestD = d;
        best = c;
      }
    }
    spark.visible = !!best && !s.interior;
    if (!best) return;
    this.time += dt;
    const k = 0.5 + 0.5 * Math.sin(this.time * 3);
    spark.position.set(best.x, this.heightAt(best.x, best.z) + 0.3, best.z);
    spark.material.opacity = Math.min(1, (SPARK_M - bestD) / 3) * (0.35 + 0.55 * k);
    spark.scale.setScalar(0.25 + 0.2 * k);
  }

  /** `real` runs on while the game is paused, so that a friend who asks is still answered. */
  update(dt: number, real: number, s: SimState): void {
    const fresh = s !== this.state;
    this.state = s;
    if (this.noteLeft > 0) this.noteLeft -= dt;
    if (this.thanksIn > 0) this.thanksIn -= dt;
    const { client } = this.ctx.get("net");
    const day = Math.floor(s.time / DAY_MIN) + this.ctx.get("worldClock").dayShift;
    const lying = liesNow(s.time, season().id === "nye");
    const p = s.player;
    const close = Math.hypot(p.x - this.cx, p.z - this.cz) < SEEN_M;
    if (day !== this.day || fresh) {
      this.day = day;
      this.gone = this.shown = 0;
      this.pieces.length = 0;
      this.online = false;
      this.answerIn = this.asks = 0;
      this.redraw();
    }
    if (client.isOnline !== this.online || (client.isOnline && client.room !== this.room)) {
      if (client.isOnline && this.room && client.room !== this.room) this.gone = this.answerIn = 0;
      this.online = client.isOnline;
      if (client.isOnline) this.room = client.room;
      this.asks = this.online ? ASKS : 0;
      this.askIn = Math.random() * ASKS_WITHIN_S;
    }
    if (lying && close && !this.pieces.length) this.pieces = scatter(day, this.cx, this.cz, (x, z) => !touchesSolid(this.ctx.world, x, z, ROOM_M));
    if (lying) this.talk(real, close);
    this.lookIn -= dt;
    if (fresh || this.lookIn <= 0) {
      this.lookIn = LOOK_S;
      this.settle(fresh, lying);
    }
    this.litter.mesh.visible = this.shown !== 0 && close && !s.interior;
    this.twinkle(s, dt);
  }

  stop(): void {
    this.litter.mesh.visible = this.spark.visible = false;
  }

  debug(): { day: number; shown: number; gone: number; left: number; all: number; pieces: readonly (Piece | null)[] } {
    return { day: this.day, shown: this.shown, gone: this.gone, left: this.left(), all: ALL_GONE, pieces: this.pieces };
  }

  dispose(): void {
    this.ctx.scene.remove(this.litter.mesh, this.spark);
    this.litter.dispose();
    this.spark.material.dispose();
  }
}

export default defineFeature("spentrockets", {
  after: ["season", "net", "worldClock", "hands"],
  mount(ctx) {
    const rockets = new SpentRockets(ctx);
    ctx.onDispose(
      registerAction({
        id: "spentrockets:pick",
        priority: PRIORITY.pickUp - 16,
        label: (s) => rockets.label(s),
        at: rockets.at,
        run: (s) => rockets.use(s),
      }),
    );
    ctx.onDispose(ctx.get("net").listenQuest(SPENT_QID, (id, _nick, op, data) => rockets.hear(id, op, data)));
    ctx.onPromptNote(() => rockets.prompt());
    ctx.onFrame("afterNpcs", (f) => {
      if (f.playing) rockets.update(f.paused ? 0 : f.dt, f.dt, f.state);
      else rockets.stop();
    });
    ctx.onDispose(() => rockets.dispose());
    ctx.debug("spentrockets", rockets);
    return rockets;
  },
});
