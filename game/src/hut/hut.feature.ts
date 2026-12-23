import * as THREE from "three";
import { audio } from "../audio";
import { dayOf } from "../daily/clock";
import { type AppContext, defineFeature } from "../features/context";
import { addTodayLine, refreshTodayLines } from "../menu/todayLines";
import { HUT_QID } from "../net/protocol";
import { idlePose } from "../npc/anim";
import { wallsOf } from "../npc/walls";
import { aimAt, PRIORITY, registerAction } from "../player/actions";
import { emoteToBits, remoteEmoteFor } from "../player/emotes";
import type { SimState } from "../sim/types";
import { escapeHtml } from "../ui/hud";
import { popCard, type PopCard } from "../ui/popCard";
import { Plumes } from "../world/plumes";
import { setThinSolids } from "../world/thinSolids";
import { addRoomDoor } from "../world/wayFree";
import { BOOK_CSS, logs, newsText, renderBook } from "./book";
import { HutClient } from "./client";
import { BOOK_AT, BOX_AT, hutLayout, STOVE_AT } from "./layout";
import { BOOK_LINES, linesFor, lineText, NO_LINE } from "./lines";
import { fits, mayBurn } from "./limits";
import { axeModel, type HutModel, hutModel, logModel, PIPE } from "./model";
import { BLOCK, BLOCK_AT, BODY_D, BODY_W, DOOR, HUT_AT, HUT_DOOR, HUT_NAME, HUT_YAW, toWorld } from "./place";
import { armAngle, CHOP_EMOTE, CHOP_S, chopPose, HIT_AT, lifted } from "./pose";
import { ARMS_MAX, FIRE_LOGS, HUT_ID, type HutReply, LEFT_DAY_MAX } from "./proto";
import { armful, cleanHut, hutSigned, stoveBurns, tickHut } from "./rules";

declare module "../features/context" {
  interface Handles {
    hut: { at: { x: number; z: number } };
  }
}

const DOOR_REACH_M = 1.5;
const BLOCK_REACH_M = 1.7;
const SEE_M = 260;
const NEAR_M = 150;
const CHECK_S = 1;
const LINE_S = 7;
const NEWS_S = 11;
const BOOK_S = 60;
const ENTER_AGE_MS = 4000;
const FRIEND_JITTER_MS = 1500;
const SPOTS = [STOVE_AT, BOX_AT, BOOK_AT] as const;
const FRIEND_GAP_MS = 5000;
const AXES = 6;
const SHOULDER_M = 1.42;
const ARM_M = 0.58;
const FULL_DAY = "The book has no room for new names right now. Try again later.";
const NO_ANSWER = "Your fingers are too cold to manage it. Try again in a moment.";

const beenToday = ({ me }: HutReply): boolean => me.left > 0 || me.took > 0 || me.line !== NO_LINE;
const named = (nick: string): string => (nick === "The warden" ? "the warden" : nick);
const plain = (text: string): string => escapeHtml(text);

class Hut {
  private readonly client: HutClient;
  private readonly model: HutModel;
  private readonly smoke: Plumes;
  private readonly log = logModel();
  private readonly axes: THREE.Group[] = [];
  private readonly card = document.createElement("div");
  private readonly pop: PopCard;
  private readonly walls;
  private readonly blockY: number;
  private state: SimState | null = null;
  private line = "";
  private lineT = 0;
  private news: string | null = null;
  private checkT = 0;
  private swing = 0;
  private struck = false;
  /** saved only after the sim has run the commands that go with it */
  private unsaved = false;
  private saveSoon = false;
  private friendAt = 0;
  private unsigned = false;
  private signedBefore = false;
  private wasIn = false;
  private shownWood = 0;
  private shownLit = false;
  private listenT = 0;

  constructor(private readonly ctx: AppContext) {
    const profiles = ctx.get("profiles");
    this.client = new HutClient({
      link: ctx.get("scores").link,
      who: () => (profiles.playing ?? profiles.store.active)?.id ?? "",
      day: () => dayOf(ctx.maybe("daily")?.now() ?? Date.now()),
      heard: (r) => this.heard(r),
    });
    const y = ctx.world.heightAt(HUT_AT.x, HUT_AT.z);
    this.model = hutModel(y);
    this.blockY = y + 0.465;
    this.log.group.position.set(BLOCK_AT.x, this.blockY, BLOCK_AT.z);
    this.log.group.rotation.y = HUT_YAW;
    this.model.group.visible = this.log.group.visible = false;
    const pipe = toWorld(PIPE.x, PIPE.z);
    this.smoke = new Plumes([pipe.x, y + PIPE.y, pipe.z], []);
    this.smoke.group.visible = false;
    for (let i = 0; i < AXES; i++) {
      const axe = axeModel();
      axe.visible = false;
      axe.rotation.order = "YXZ";
      this.axes.push(axe);
      ctx.scene.add(axe);
    }
    ctx.scene.add(this.model.group, this.log.group, this.smoke.group);
    this.card.className = "hutbook pop-card";
    this.card.setAttribute("role", "dialog");
    this.card.setAttribute("aria-label", "Guest book");
    this.card.onclick = (e) => {
      const b = (e.target as HTMLElement).closest<HTMLButtonElement>("button[data-a]");
      if (b?.dataset.a === "close") this.pop.hide();
      if (b?.dataset.a === "sign") this.openSigning();
    };
    ctx.hud.root.append(this.card);
    this.pop = popCard(this.card, BOOK_S);
    this.walls = [toWorld(-BODY_W / 2, -BODY_D / 2), toWorld(BODY_W / 2, -BODY_D / 2), toWorld(BODY_W / 2, BODY_D / 2), toWorld(-BODY_W / 2, BODY_D / 2)];
    this.makeSolid(y);
  }

  private makeSolid(y: number): void {
    const { world } = this.ctx;
    const pile = toWorld(BODY_W / 2 + 0.65, -0.3);
    const list = [
      HUT_AT.x,
      HUT_AT.z,
      BODY_W / 2 + 0.2,
      BODY_D / 2 + 0.2,
      HUT_YAW,
      pile.x,
      pile.z,
      0.45,
      1.35,
      HUT_YAW,
      BLOCK_AT.x,
      BLOCK_AT.z,
      0.25,
      0.25,
      HUT_YAW,
    ];
    const heights = [y - 0.3, 3.4, y - 0.3, 1.9, y - 0.3, 0.76];
    for (const side of [-1, 1]) {
      const post = toWorld(side * 2.1, 2.9);
      list.push(post.x, post.z, 0.09, 0.09, HUT_YAW);
      heights.push(y - 0.3, 2.3);
    }
    setThinSolids(HUT_ID, list, heights);
    wallsOf(world).addFootprint(this.walls.map((p): [number, number] => [p.x, p.z]));
    world.clearGround(HUT_AT.x, HUT_AT.z, 8);
    const front = toWorld(0, 7);
    world.clearGround(front.x, front.z, 4);
  }

  private say(text: string, seconds = LINE_S): void {
    this.line = plain(text);
    this.lineT = seconds;
  }

  prompt(): string | null {
    return this.lineT > 0 ? this.line : null;
  }

  private nearDoor(s: SimState): boolean {
    const p = s.player;
    return p.mode === "walk" && p.grounded && Math.hypot(p.x - DOOR.x, p.z - DOOR.z) < DOOR_REACH_M;
  }

  private atBlock(s: SimState): boolean {
    const p = s.player;
    return !s.interior && p.mode === "walk" && p.grounded && Math.hypot(p.x - BLOCK_AT.x, p.z - BLOCK_AT.z) < BLOCK_REACH_M;
  }

  private at(s: SimState, q: { x: number; z: number; r: number }): boolean {
    const it = s.interior;
    if (it?.id !== HUT_ID) return false;
    const d = Math.hypot(it.x - q.x, it.z - q.z);
    if (d > q.r) return false;
    for (const o of SPOTS) if (o !== q && Math.hypot(it.x - o.x, it.z - o.z) < d) return false;
    return true;
  }

  private chopLabel(s: SimState): string | null {
    if (!this.atBlock(s)) return null;
    const have = armful(s);
    if (have >= ARMS_MAX) return "Look at the armful of firewood";
    return have ? `Chop firewood (${have} of ${ARMS_MAX})` : "Chop firewood";
  }

  private chop(s: SimState): void {
    if (this.swing > 0) return;
    if (armful(s) >= ARMS_MAX) return this.say("Your arms are full. The box is inside.");
    this.swing = CHOP_S;
    this.struck = false;
  }

  private boxLabel(s: SimState): string | null {
    if (!this.at(s, BOX_AT)) return null;
    const have = armful(s);
    return have ? `Put ${logs(have)} in the box` : "Look in the wood box";
  }

  private stoveLabel(s: SimState): string | null {
    if (!this.at(s, STOVE_AT)) return null;
    return stoveBurns(s) ? "Warm your hands" : "Light the stove";
  }

  private bookLabel(s: SimState): string | null {
    if (!this.at(s, BOOK_AT)) return null;
    if (!this.pop.isOpen()) return "Read the guest book";
    return this.unsigned ? "Sign the guest book" : "Close the guest book";
  }

  private maySign(r: HutReply | null): boolean {
    return !!r && r.me.line === NO_LINE;
  }

  private hutNow(s: SimState): HutReply | null {
    const r = this.client.now(s);
    if (!r) {
      this.say("It is too dark to see. Give your eyes a moment.");
      void this.client.read(0);
    }
    return r;
  }

  private lookInBox(r: HutReply): void {
    if (!r.wood) return this.say("Bark, dust and one mitten. No wood.");
    const from = r.from ? ` The ones on top are from ${named(r.from)}.` : "";
    this.say(`${r.wood === 1 ? "One log" : `${r.wood} logs`}, dry.${from}`);
  }

  private async useBox(s: SimState): Promise<void> {
    const r = this.hutNow(s);
    if (!r) return;
    if (this.client.busy) return this.say("One thing at a time. It is cold.");
    const have = armful(s);
    if (!have) return this.lookInBox(r);
    const n = fits(have, r.wood, r.me.left);
    if (!n)
      return this.say(
        r.me.left >= LEFT_DAY_MAX ? "You have done enough for one day. Leave some for the others to do." : "The box is full. Somebody has been busy.",
      );
    if (!this.client.shared()) {
      this.ctx.push({ type: "hut", cmd: { a: "ownStack", day: r.day } });
      return this.stacked(n);
    }
    const got = await this.client.act({ a: "stack", n });
    if (s !== this.state) return;
    if (!got) return this.say(NO_ANSWER);
    if (got.full) return this.say(FULL_DAY);
    if (!got.done) return this.say("The box is full. Somebody was faster.");
    this.ctx.push({ type: "hut", cmd: { a: "stack", n: got.done, first: got.me.left === got.done } });
    this.stacked(got.done);
    this.tellOthers();
  }

  private stacked(n: number): void {
    audio.play("woodKnock", null, { gain: 0.6 });
    const put = n === 1 ? "One log" : `${n} logs`;
    this.say(
      this.client.shared()
        ? `${put} for whoever comes next. The guest book is on the table.`
        : `${put} in the box. You are offline, so the next one to come is you.`,
    );
  }

  private async useStove(s: SimState): Promise<void> {
    const r = this.hutNow(s);
    if (!r) return;
    if (this.client.busy) return this.say("One thing at a time. It is cold.");
    if (stoveBurns(s)) {
      const min = Math.max(1, Math.round((s.hut?.fire ?? 0) / 60));
      const by = r.lit && r.lit !== this.ctx.get("scores").link.nick() ? ` ${r.lit} lit it.` : "";
      return this.say(`It burns for about ${min === 1 ? "one more minute" : `${min} more minutes`}.${by}`);
    }
    if (r.wood < FIRE_LOGS) return this.say(`A fire takes ${FIRE_LOGS} logs and the box has ${r.wood || "none"}. The axe is outside, by the block.`);
    if (!mayBurn(r.wood, r.me.took)) return this.say("You have had your two fires for today. The rest is for the next one.");
    const thanks =
      r.from && r.from !== this.ctx.get("scores").link.nick() ? `The wood is from ${named(r.from)}. Chop some for the next one.` : "It catches at once.";
    if (!this.client.shared()) {
      this.ctx.push({ type: "hut", cmd: { a: "ownLight", day: r.day } });
      return this.caught(thanks);
    }
    const got = await this.client.act({ a: "light" });
    if (s !== this.state) return;
    if (!got) return this.say(NO_ANSWER);
    if (got.full) return this.say(FULL_DAY);
    if (!got.done) return this.say(got.fire > 0 ? `${got.lit || "Somebody"} was faster with the matches.` : "The wood ran out before you got it lit.");
    this.ctx.push({ type: "hut", cmd: { a: "lit", s: got.fire / 1000 } });
    this.caught(thanks);
    this.tellOthers();
  }

  private caught(text: string): void {
    audio.play("fireCrackle", null, { gain: 0.8 });
    this.say(text, NEWS_S);
  }

  private useBook(s: SimState): void {
    const r = this.hutNow(s);
    if (!r) return;
    if (this.pop.isOpen()) {
      if (this.maySign(r)) this.openSigning();
      else this.pop.hide();
      return;
    }
    this.lineT = 0;
    this.drawBook(r);
    this.pop.show(true);
  }

  private drawBook(r: HutReply): void {
    this.unsigned = this.maySign(r);
    this.card.innerHTML = renderBook(r, this.news, this.unsigned);
  }

  private openSigning(): void {
    const s = this.ctx.state();
    const r = this.client.now(s);
    if (!this.maySign(r)) return;
    const left = r!.me.left > 0;
    this.pop.hide();
    this.ctx.ui.choice.open({
      title: "Sign the guest book",
      line: left ? "You left wood. You may be proud." : "You left no wood. The book expects a reason.",
      choices: linesFor(left).map((i) => ({ id: String(i), label: BOOK_LINES[i].short, full: BOOK_LINES[i].text })),
      keep: () => this.at(this.ctx.state(), BOOK_AT),
      onPick: (c) => void this.sign(Number(c.id)),
    });
  }

  private async sign(line: number): Promise<void> {
    const s = this.ctx.state();
    const r = this.client.now(s);
    if (!r) return;
    if (!this.client.shared()) this.ctx.push({ type: "hut", cmd: { a: "ownSign", day: r.day, line } });
    else {
      const got = await this.client.act({ a: "sign", line });
      if (s !== this.state) return;
      if (got?.full) return this.say(FULL_DAY);
      if (!got?.done) return this.say(got ? "The page changed while you were writing. Try again." : NO_ANSWER);
      this.ctx.push({ type: "hut", cmd: { a: "signed", day: got.day } });
      this.tellOthers();
    }
    this.news = null;
    const after = this.client.shared() ? "Come back tomorrow and see who was here after you." : "You are offline, so only you will read it.";
    this.say(`You wrote: "${lineText(line)}" ${after}`, NEWS_S);
    this.unsaved = true;
  }

  private tellOthers(): void {
    this.ctx.get("net").sendQuest("mark", HUT_QID, []);
    this.unsaved = true;
  }

  private friendActed(id: number): void {
    if (this.listenT || id === this.ctx.get("net").selfId || this.ctx.state().interior?.id !== HUT_ID) return;
    const wait = Math.max(Math.random() * FRIEND_JITTER_MS, this.friendAt + FRIEND_GAP_MS - Date.now());
    this.listenT = window.setTimeout(() => {
      this.listenT = 0;
      this.friendAt = Date.now();
      void this.client.read(0);
    }, wait);
  }

  private heard(r: HutReply): void {
    if (this.state) {
      const fire = this.client.fireChange(r, this.state);
      if (fire !== null) this.ctx.push({ type: "hut", cmd: { a: "fire", s: fire } });
    }
    refreshTodayLines();
    if (this.pop.isOpen()) this.drawBook(r);
  }

  layout() {
    const s = this.ctx.state();
    this.shownWood = this.client.woodNow(s);
    this.shownLit = stoveBurns(s);
    return hutLayout(this.shownWood, this.shownLit);
  }

  private async stepIn(s: SimState): Promise<void> {
    await this.client.read(ENTER_AGE_MS);
    if (s !== this.state || s.interior?.id !== HUT_ID) return;
    const r = this.client.now(s);
    if (!r || beenToday(r)) return;
    this.news = newsText(r.since);
    if (this.news) this.say(this.news, NEWS_S);
  }

  private indoors(s: SimState): void {
    const inside = s.interior?.id === HUT_ID;
    if (inside !== this.wasIn) {
      this.wasIn = inside;
      this.lineT = 0;
      this.pop.hide();
      if (inside) void this.stepIn(s);
    }
    if (this.pop.isOpen() && !this.at(s, BOOK_AT)) this.pop.hide();
    if (inside && (this.shownLit !== stoveBurns(s) || this.shownWood !== this.client.woodNow(s))) this.ctx.get("interiors").refreshRoom(HUT_ID);
  }

  private check(s: SimState): void {
    const near = Math.hypot(s.player.x - HUT_AT.x, s.player.z - HUT_AT.z) < NEAR_M;
    if (near) void this.client.read();
    else if (this.signedBefore) void this.client.readNews();
    if (!s.interior) {
      const lit = stoveBurns(s);
      if (lit !== this.shownLit || this.shownWood !== this.client.woodNow(s)) {
        this.shownLit = lit;
        this.shownWood = this.client.woodNow(s);
        this.ctx.get("interiors").refreshRoom(HUT_ID);
      }
    }
  }

  tick(s: SimState, dt: number): void {
    tickHut(s, dt);
    if (this.unsaved) {
      this.unsaved = false;
      this.saveSoon = true;
    }
    if (this.swing <= 0 || !this.atBlock(s)) return;
    const p = s.player;
    const want = Math.atan2(p.x - BLOCK_AT.x, p.z - BLOCK_AT.z);
    const turn = Math.atan2(Math.sin(want - p.yaw), Math.cos(want - p.yaw));
    p.yaw += turn * Math.min(1, dt * 12);
  }

  private work(s: SimState, dt: number): void {
    if (this.swing <= 0) return;
    if (!this.atBlock(s)) {
      this.swing = 0;
      return;
    }
    this.swing -= dt;
    if (!this.struck && CHOP_S - this.swing >= HIT_AT * CHOP_S) {
      this.struck = true;
      this.ctx.push({ type: "hut", cmd: { a: "chop" } });
      audio.playOutdoors("treeCrack", BLOCK_AT.x, this.blockY, BLOCK_AT.z, { gain: 0.7, ref: 8 });
      audio.playOutdoors("woodKnock", BLOCK_AT.x, this.blockY, BLOCK_AT.z, { gain: 0.8, ref: 8 });
    }
  }

  private placeAxe(axe: THREE.Group, x: number, y: number, z: number, yaw: number, at: number): void {
    const a = armAngle(lifted(at));
    const fx = -Math.sin(yaw);
    const fz = -Math.cos(yaw);
    const out = Math.sin(a) * ARM_M + 0.12;
    axe.position.set(x + fx * out, y + SHOULDER_M - Math.cos(a) * ARM_M, z + fz * out);
    axe.rotation.set(-(Math.PI - a - 0.35), yaw, 0);
    axe.visible = true;
  }

  private drawAxes(s: SimState): void {
    for (const a of this.axes) a.visible = false;
    let i = 0;
    let since = -1;
    const p = s.player;
    if (this.swing > 0) {
      since = CHOP_S - this.swing;
      this.placeAxe(this.axes[i++], p.x, p.y, p.z, p.yaw, since);
    }
    for (const r of this.ctx.get("net").remotes.list) {
      if (i >= AXES) break;
      const c = r.cur;
      if (!r.visible || !c || c.interior) continue;
      const at = remoteEmoteFor(r.id, CHOP_EMOTE);
      if (at < 0 || Math.hypot(c.x - BLOCK_AT.x, c.z - BLOCK_AT.z) > BLOCK_REACH_M + 2) continue;
      this.placeAxe(this.axes[i++], c.x, c.y, c.z, c.yaw, at);
      if (since < 0) since = at % CHOP_S;
    }
    const fallen = since < 0 ? 0 : THREE.MathUtils.clamp((since / CHOP_S - HIT_AT) / 0.16, 0, 1);
    this.log.halves[0].rotation.z = fallen * 1.35;
    this.log.halves[1].rotation.z = -fallen * 1.35;
  }

  frame(s: SimState, dt: number, realDt: number): void {
    if (s !== this.state) {
      this.state = s;
      cleanHut(s);
      this.swing = this.lineT = this.checkT = 0;
      this.news = null;
      this.pop.hide();
      this.ctx.get("interiors").refreshRoom(HUT_ID);
    }
    if (this.lineT > 0) this.lineT -= dt;
    this.checkT -= realDt;
    if (this.checkT <= 0) {
      this.checkT = CHECK_S;
      this.check(s);
    }
    if (this.saveSoon) {
      this.saveSoon = false;
      this.ctx.get("profiles").save(s);
    }
    this.indoors(s);
    this.work(s, realDt);
    const eye = this.ctx.camera.position;
    const show = !s.interior && Math.hypot(HUT_AT.x - eye.x, HUT_AT.z - eye.z) < SEE_M;
    this.model.group.visible = this.log.group.visible = show;
    const burns = show && stoveBurns(s);
    this.model.lit.visible = burns;
    this.smoke.group.visible = burns;
    if (!show) {
      for (const a of this.axes) a.visible = false;
      return;
    }
    this.drawAxes(s);
    if (!burns) return;
    this.smoke.setLight(this.ctx.world.sky, this.ctx.gfx.night, 0);
    this.smoke.update(dt, this.ctx.renderer.domElement.height);
  }

  todayLine(): string | null {
    this.signedBefore = hutSigned(this.ctx.get("profiles").activeSave());
    if (!this.signedBefore) return null;
    const r = this.client.known();
    return r?.since?.n ? `The open hut. ${newsText(r.since)}` : null;
  }

  install(): void {
    const { ctx } = this;
    const block = { x: BLOCK_AT.x, z: BLOCK_AT.z, r: BLOCK_REACH_M };
    const indoors = (id: string, spot: { x: number; z: number; r: number }, label: (s: SimState) => string | null, run: (s: SimState) => void) =>
      registerAction({ id, priority: PRIORITY.interior + 5, where: "indoors", label, at: () => spot, run });
    const offs = [
      registerAction({
        id: "hut:door",
        priority: PRIORITY.door + 10,
        focus: "static",
        label: (s) => (this.nearDoor(s) ? `Go into ${HUT_NAME.toLowerCase()}` : null),
        at: () => DOOR,
        run: () => ctx.get("interiors").requestEnter(HUT_ID),
      }),
      registerAction({
        id: "hut:chop",
        priority: PRIORITY.talk + 5,
        focus: "static",
        label: (s) => this.chopLabel(s),
        at: () => block,
        aim: (s) => aimAt(s.player.x, s.player.z, s.player.yaw, BLOCK_AT.x, BLOCK_AT.z),
        run: (s) => this.chop(s),
      }),
      indoors(
        "hut:stove",
        STOVE_AT,
        (s) => this.stoveLabel(s),
        (s) => void this.useStove(s),
      ),
      indoors(
        "hut:box",
        BOX_AT,
        (s) => this.boxLabel(s),
        (s) => void this.useBox(s),
      ),
      indoors(
        "hut:book",
        BOOK_AT,
        (s) => this.bookLabel(s),
        (s) => this.useBook(s),
      ),
      addTodayLine({ id: "hut", order: 6, text: () => this.todayLine() }),
      ctx.get("net").listenQuest(HUT_QID, (id) => this.friendActed(id)),
    ];
    this.installPose();
    ctx.onDispose(() => {
      for (const off of offs) off();
      this.dispose();
    });
  }

  private installPose(): void {
    const { avatar } = this.ctx;
    const prev = avatar.emote;
    avatar.emote = (t, mode, time) => {
      if (this.swing <= 0 || mode !== "walk") return prev ? prev(t, mode, time) : null;
      idlePose(t, time, 5, 0);
      return chopPose(t, CHOP_S - this.swing);
    };
    const net = this.ctx.get("net");
    const prevBits = net.emoteBits;
    net.emoteBits = () => (this.swing > 0 ? emoteToBits(CHOP_EMOTE) : (prevBits?.() ?? 0));
  }

  debug() {
    return {
      door: DOOR,
      block: BLOCK_AT,
      yaw: HUT_YAW,
      y: this.model.group.position.y,
      reply: this.client.now(this.ctx.state()),
      shared: this.client.shared(),
      line: this.line,
      lineT: this.lineT,
      local: BLOCK,
    };
  }

  private dispose(): void {
    clearTimeout(this.listenT);
    this.pop.hide();
    this.card.remove();
    setThinSolids(HUT_ID, []);
    this.smoke.dispose();
    for (const g of [this.model.group, this.log.group, this.smoke.group, ...this.axes]) {
      g.removeFromParent();
      g.traverse((o) => {
        if (o instanceof THREE.Mesh) o.geometry.dispose();
      });
    }
  }
}

export default defineFeature("hut", {
  after: ["profiles", "interiors", "net", "scores", "fishnet"],
  mount(ctx) {
    const style = document.createElement("style");
    style.textContent = BOOK_CSS;
    document.head.append(style);
    ctx.onDispose(() => style.remove());
    const hut = new Hut(ctx);
    ctx.get("interiors").addRoom({ ...HUT_DOOR, layout: () => hut.layout() });
    addRoomDoor(...HUT_DOOR.door);
    hut.install();
    ctx.onPromptNote(() => hut.prompt());
    ctx.onTick("afterStep", (t) => hut.tick(t.state, t.dt));
    ctx.onFrame("afterNpcs", (f) => hut.frame(f.state, f.paused ? 0 : f.dt, f.dt));
    ctx.debug("hut", { get: () => hut.debug() });
    return { at: { x: HUT_AT.x, z: HUT_AT.z } };
  },
});
