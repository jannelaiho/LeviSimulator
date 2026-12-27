import * as THREE from "three";
import { person } from "../airporterrands/tourist";
import { audio } from "../audio";
import { sceneTaken } from "../cutscene/holdSkip";
import { type AppContext, defineFeature } from "../features/context";
import { cueBend, cueHand } from "../hands/cue";
import { type HandFrame, handPose } from "../hands/pose";
import { VESSEL } from "../hands/proto";
import { type Act, type HandItem, newAct } from "../hands/timing";
import { idlePose } from "../npc/anim";
import type { Look, Pose } from "../npc/rig";
import { unseen } from "../npc/sight";
import { PRIORITY, registerAction } from "../player/actions";
import { onFoot } from "../player/onFoot";
import { hourOfDay } from "../sim/state";
import type { SimState } from "../sim/types";
import { wantedStars } from "../sim/wanted";
import { LyingPhone } from "./model";
import { OWNERS, type Owner } from "./owners";
import { type At, inVillage, lyingPlace, venueAt, waitingPlace } from "./places";
import { BACK_HEAT, decide, find, giveBack, LOCKED_HEAT, ownerOf, pass, phoneOf, rest, SOLD_HEAT, sell } from "./rules";
import type { Held, Plan } from "./types";
import "./sounds";

declare module "../features/context" {
  interface Handles {
    foundphone: { lying: () => At | null; ringNow: () => boolean };
  }
}

const ID = "foundphone";
/** Flat and dark in the hand: the shape people hand over that looks most like a phone. */
const IN_HAND: HandItem = "card";
const HOURS = [8, 23] as const;
const LOOK_S = 1;
const TRY_AGAIN_S = 10;
const LEFT_BEHIND_M = 80;
const PICK_M = 1.9;
const HAND_M = 2.8;
const RING_EVERY_S = 4.5;
const RING_LASTS_S = 1.6;
const RINGS = 40;
const ANSWER_S = 1.2;
const NOTE_S = 7;
/** The money comes with a later command, so a save right away would keep neither the phone nor the euros. */
const SAVE_S = 1;
const SPARK_M = 9;
const APPEARS_M = 110;
const LEAVES_M = 60;
const SEES_M = 14;
const NIGHT_FROM = 1.5;

class FoundPhone {
  private readonly phone = new LyingPhone();
  private readonly owner;
  private readonly sight;
  private readonly pv = new THREE.Matrix4();
  private readonly said = new THREE.Vector3();
  private readonly mark = { x: 0, z: 0, label: "", icon: "📱" };
  private state: SimState | null = null;
  private place: At | null = null;
  private waits: At | null = null;
  private lookIn = 0;
  private ringT = 0;
  private ringsLeft = 0;
  private saveIn = 0;
  private answerIn = 0;
  private note = "";
  private noteLeft = 0;
  private marked: Plan | null = null;
  private cast = -1;
  private greeted = false;
  private taking: Act | null = null;
  private readonly frame: HandFrame = { yaw: 0, turn: false };

  constructor(private readonly ctx: AppContext) {
    this.owner = person(ctx, ID);
    this.sight = { cam: ctx.camera.position, frustum: new THREE.Frustum() };
    ctx.scene.add(this.phone.group);
    ctx.onDispose(
      registerAction({
        id: "foundphone:answer",
        priority: PRIORITY.pickUp - 14,
        blocks: true,
        label: (s) => (this.inReach(s) ? "Answer the ringing phone" : null),
        at: () => this.place,
        run: (s) => this.answer(s),
      }),
    );
    ctx.onDispose(
      registerAction({
        id: "foundphone:back",
        priority: PRIORITY.vehicle + 11,
        blocks: true,
        label: (s) => (this.atOwner(s) ? `Give ${ownerOf(this.held(s)!).name} the phone` : null),
        at: (s) => this.held(s),
        run: (s) => this.handBack(s),
      }),
    );
    ctx.onDispose(
      registerAction({
        id: "foundphone:sell",
        priority: PRIORITY.vehicle + 10,
        blocks: true,
        label: (s) => (this.atBuyer(s) ? `Sell ${ownerOf(this.held(s)!).name}'s phone for €${ownerOf(this.held(s)!).worth}` : null),
        at: () => this.ctx.get("crime").buyer,
        run: (s) => this.sellIt(s),
      }),
    );
    ctx.get("wheels").equipExtras.push((s) => {
      const h = this.held(s);
      if (!h) return [];
      return [
        {
          icon: "phone",
          label: `${ownerOf(h).name}'s phone`,
          sub: "return, sell or keep",
          what: ID,
          disabled: s.player.mode === "drive",
          run: () => this.choose((o, venue) => `${o.name} waits outside ${venue}.`),
        },
      ];
    });
    ctx.onPromptNote(() => (this.noteLeft > 0 ? this.note : null));
    ctx.onFrame("afterNpcs", (f) => {
      if (f.playing) this.update(f.paused ? 0 : f.dt, f.state);
    });
    ctx.onDispose(() => {
      ctx.get("events").setErrand(ID, null);
      ctx.scene.remove(this.phone.group);
      this.phone.dispose();
    });
  }

  lying = (): At | null => this.place;

  ringNow = (): boolean => this.start(this.ctx.state());

  private held(s: SimState): Held | null {
    return s.foundPhone?.held ?? null;
  }

  private inReach(s: SimState): boolean {
    const p = s.player;
    return !!this.place && this.ringsLeft > 0 && onFoot(s) && Math.hypot(this.place.x - p.x, this.place.z - p.z) < PICK_M;
  }

  private atOwner(s: SimState): boolean {
    const h = this.held(s);
    return !!h && this.owner.at.visible && !!h.plan && onFoot(s) && Math.hypot(h.x - s.player.x, h.z - s.player.z) < HAND_M;
  }

  private atBuyer(s: SimState): boolean {
    const b = this.held(s)?.plan && onFoot(s) ? this.ctx.get("crime").buyer : null;
    return !!b && Math.hypot(b.x - s.player.x, b.z - s.player.z) < HAND_M;
  }

  private start(s: SimState): boolean {
    const { world } = this.ctx;
    const p = s.player;
    if (this.place || this.held(s)) return false;
    const at = lyingPlace(world, p.x, p.z, p.yaw);
    const waits = at && waitingPlace(world, at.x, at.z, Math.random());
    if (!at || !waits) return false;
    this.place = at;
    this.waits = waits;
    this.ringT = 0;
    this.ringsLeft = RINGS;
    const { group } = this.phone;
    group.position.set(at.x, world.heightAt(at.x, at.z) + (world.snowBankAt?.(at.x, at.z) ?? 0), at.z);
    group.rotation.y = Math.atan2(p.x - at.x, p.z - at.z);
    group.visible = true;
    return true;
  }

  private clear(): void {
    this.place = this.waits = null;
    this.phone.group.visible = false;
  }

  /** Whether nothing covers the prompt line or waits for another answer. */
  private free(s: SimState): boolean {
    return !s.blackout && !this.ctx.ui.overlayOpen() && !this.ctx.get("wheels").isOpen && !sceneTaken();
  }

  private answer(s: SimState): boolean {
    if (!this.inReach(s) || !this.place || !this.waits) return false;
    const { x, z } = this.place;
    cueBend("pickup", { x, y: this.phone.group.position.y, z }, "pocket");
    find(s, this.waits, Math.random());
    this.clear();
    this.answerIn = ANSWER_S;
    this.ctx.get("profiles").save(s);
    return true;
  }

  private choose(line: (o: Owner, venue: string) => string): void {
    const s = this.ctx.state();
    const h = this.held(s);
    if (!h) return;
    const o = ownerOf(h);
    const p = s.player;
    const buyer = this.ctx.get("crime").buyer;
    const metres = (at: At) => `${Math.round(Math.hypot(at.x - p.x, at.z - p.z) / 10) * 10} m away`;
    const choices: { id: Plan; label: string; sub: string }[] = [
      { id: "back", label: "Give it back", sub: metres(h) },
      ...(buyer ? [{ id: "sell" as const, label: "Sell it", sub: metres(buyer) }] : []),
      { id: "keep", label: "Keep it", sub: "and be nosy" },
    ];
    this.ctx.ui.choice.open({
      title: `${o.name}'s phone`,
      line: line(o, venueAt(this.ctx.world, h)),
      choices,
      keep: () => this.held(this.ctx.state()) === h,
      onPick: (c) => {
        decide(this.ctx.state(), c.id);
        if (c.id === "sell") this.tell("The man in the tracksuit buys things without asking.");
        if (c.id === "keep") this.tell("Finders keepers. It is not locked.");
      },
      onLeave: () => {
        if (this.held(this.ctx.state()) !== h || h.plan) return;
        h.plan = "keep";
        this.tell("It stays in your pocket for now. Hold I to give it back or sell it.");
      },
    });
  }

  private tell(text: string): void {
    this.note = text;
    this.noteLeft = NOTE_S;
  }

  private speak(text: string, who: string, x: number, z: number): void {
    this.ctx.npcs.bubbles.say(`"${text}"`, this.said.set(x, this.ctx.world.heightAt(x, z) + 2.1, z), { who });
  }

  private handBack(s: SimState): boolean {
    const h = this.held(s);
    if (!h || !this.atOwner(s)) return false;
    const back = giveBack(s);
    if (!back) return false;
    cueHand({ kind: "give", item: IN_HAND, at: h });
    this.taking = newAct("take", VESSEL.card, Number.NaN, true);
    this.owner.act(this.takes);
    this.speak(back.line, back.owner.name, h.x, h.z);
    audio.play("cash", null, { gain: 0.6 });
    this.ctx.push({ type: "crime", cmd: { a: "gain", amount: back.eur, text: `€${back.eur} from ${back.owner.name}.`, kind: "good" } });
    this.ctx.push({ type: "crime", cmd: { a: "heat", amount: BACK_HEAT, reason: "" } });
    this.saveIn = SAVE_S;
    return true;
  }

  private sellIt(s: SimState): boolean {
    const buyer = this.ctx.get("crime").buyer;
    if (!buyer || !this.atBuyer(s)) return false;
    const sold = sell(s);
    if (!sold) return false;
    cueHand({ kind: "give", item: IN_HAND, body: buyer, at: buyer });
    this.speak("Nice phone. It was always mine.", "Man in a tracksuit", buyer.x, buyer.z);
    audio.play("cash", null, { gain: 0.6 });
    this.ctx.push({
      type: "crime",
      cmd: {
        a: "gain",
        amount: sold.eur,
        crime: true,
        heat: SOLD_HEAT,
        reason: "selling a stranger's phone",
        text: `€${sold.eur} for ${sold.owner.name}'s phone.`,
      },
    });
    this.saveIn = SAVE_S;
    return true;
  }

  private messages(s: SimState, dt: number): void {
    const h = this.held(s);
    if (!h || !this.free(s)) return;
    const news = pass(s, dt);
    if (!news) return;
    if (news === "locked") {
      audio.play("foundAlarm", null, { gain: 0.7 });
      this.tell(`${ownerOf(h).name} locks the phone from afar. It screams until you throw it away.`);
      this.ctx.push({ type: "crime", cmd: { a: "heat", amount: LOCKED_HEAT, reason: "keeping a stranger's phone" } });
      this.saveIn = SAVE_S;
      return;
    }
    audio.play("foundBuzz", null, { gain: 0.6 });
    this.tell(news.text);
    if (news.eur) this.ctx.push({ type: "crime", cmd: { a: "gain", amount: news.eur, crime: true, text: "" } });
  }

  private setMark(s: SimState): void {
    const h = this.held(s);
    const plan = h?.plan ?? null;
    if (plan === this.marked) return;
    this.marked = plan;
    const buyer = plan === "sell" ? this.ctx.get("crime").buyer : null;
    const to = plan === "back" ? h : buyer;
    if (h && to) {
      this.mark.x = to.x;
      this.mark.z = to.z;
      this.mark.label = plan === "back" ? ownerOf(h).name : "Man in a tracksuit";
    }
    this.ctx.get("events").setErrand(ID, to ? this.mark : null);
  }

  private dress = (l: Look): void => {
    const o = OWNERS[this.cast] ?? OWNERS[0];
    l.jacket = new THREE.Color(o.jacket);
    l.hat = new THREE.Color(o.hat);
    l.hatType = o.hatType;
  };

  private readonly takes = (pose: Pose, a: { seed: number }, time: number): void => {
    idlePose(pose, time, 0, a.seed);
    if (this.taking) handPose(pose, this.taking, this.frame);
  };

  private look(): void {
    const { camera } = this.ctx;
    this.sight.frustum.setFromProjectionMatrix(this.pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  }

  private showOwner(s: SimState, dt: number, fresh: boolean): void {
    const { at } = this.owner;
    const h = this.held(s);
    const { world } = this.ctx;
    if (!h && !at.visible) return;
    this.look();
    if (this.taking && (this.taking.t += dt) >= this.taking.dur) {
      this.taking = null;
      this.owner.act(undefined);
    }
    if (!h) {
      if (at.visible && (fresh || unseen(this.sight, at.position.x, at.position.y, at.position.z, LEAVES_M))) at.visible = false;
      return;
    }
    const y = world.heightAt(h.x, h.z);
    const elsewhere = at.position.x !== h.x || at.position.z !== h.z;
    if (!at.visible || elsewhere) {
      if (!fresh && !unseen(this.sight, h.x, y, h.z, APPEARS_M)) return;
      if (this.cast !== h.owner) {
        this.cast = h.owner;
        this.owner.recast(`${ID}:${h.owner}`, this.dress);
      }
      at.position.set(h.x, y, h.z);
      at.rotation.y = h.x;
      at.visible = true;
      this.greeted = false;
    }
    const dx = s.player.x - h.x,
      dz = s.player.z - h.z;
    if (Math.hypot(dx, dz) > SEES_M || s.interior) return;
    const turn = Math.atan2(dx, dz) - at.rotation.y;
    at.rotation.y += Math.atan2(Math.sin(turn), Math.cos(turn)) * (1 - Math.exp(-dt * 5));
    if (this.greeted) return;
    this.greeted = true;
    this.speak(ownerOf(h).here, ownerOf(h).name, h.x, h.z);
  }

  private ring(s: SimState, dt: number): void {
    const { place, phone } = this;
    if (!place) return;
    const p = s.player;
    const d = Math.hypot(place.x - p.x, place.z - p.z);
    const quiet = this.ringsLeft <= 0;
    if (quiet) this.look();
    if (d > LEFT_BEHIND_M || (quiet && unseen(this.sight, place.x, phone.group.position.y, place.z, SPARK_M))) {
      this.clear();
      rest(s, Math.random());
      return;
    }
    if (quiet) {
      phone.light(0, 0, 0, 0);
      return;
    }
    if (this.ringT <= 0) {
      this.ringT = RING_EVERY_S;
      audio.playOutdoors("foundRing", place.x, phone.group.position.y + 0.3, place.z, { gain: 0.9, ref: 7 });
    }
    this.ringT -= dt;
    if (this.ringT <= 0) this.ringsLeft--;
    const since = RING_EVERY_S - this.ringT;
    const ring = since < RING_LASTS_S ? 0.75 + 0.25 * Math.sin(since * 22) : 0;
    const night = Math.min(1, Math.max(0, (Math.abs(hourOfDay(s) - 12) - NIGHT_FROM) / NIGHT_FROM));
    phone.light(ring, night, Math.min(1, Math.max(0, (SPARK_M - d) / 3)), 0.5 + 0.5 * Math.sin(since * 3));
  }

  private lookForPlace(s: SimState, dt: number): void {
    if (this.place || this.held(s)) return;
    const f = phoneOf(s);
    this.lookIn -= dt;
    if (this.lookIn > 0) return;
    this.lookIn = LOOK_S;
    const p = s.player;
    const hour = hourOfDay(s);
    if (s.interior || s.blackout || p.mode !== "walk" || hour < HOURS[0] || hour >= HOURS[1] || wantedStars(s) > 0) return;
    if (Math.hypot(p.vx, p.vz) < 0.5 || this.ctx.get("events").holdSurprises() || !inVillage(this.ctx.world, p.x, p.z)) return;
    f.wait -= LOOK_S;
    if (f.wait <= 0 && !this.start(s)) f.wait = TRY_AGAIN_S;
  }

  private ask(s: SimState, dt: number): void {
    const h = this.held(s);
    if (!h || h.plan) return;
    if (!onFoot(s) || !this.free(s)) {
      this.answerIn = ANSWER_S;
      return;
    }
    this.answerIn -= dt;
    if (this.answerIn > 0) return;
    this.choose((o, venue) => `${o.name}: "${o.call} I am outside ${venue}."`);
  }

  private update(dt: number, s: SimState): void {
    const fresh = s !== this.state;
    if (fresh) {
      this.state = s;
      this.clear();
      this.answerIn = ANSWER_S;
      this.noteLeft = this.saveIn = 0;
    }
    if (this.noteLeft > 0 && this.free(s)) this.noteLeft -= dt;
    if (this.saveIn > 0 && (this.saveIn -= dt) <= 0) this.ctx.get("profiles").save(s);
    this.ask(s, dt);
    this.lookForPlace(s, dt);
    this.ring(s, dt);
    this.messages(s, dt);
    this.setMark(s);
    this.showOwner(s, dt, fresh);
  }
}

export default defineFeature("foundphone", {
  after: ["crime", "wheels", "events", "profiles", "hands"],
  mount(ctx) {
    const f = new FoundPhone(ctx);
    ctx.debug(ID, f);
    return f;
  },
});
