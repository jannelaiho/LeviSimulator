import { deed } from "../sim/deeds";
import { Actors } from "../events/actors";
import { FEAT, type Look } from "../npc/rig";
import { disposeCake, PieceView } from "./model";
import { SPAN_M } from "./barrow";
import { wallsOf } from "../npc/walls";
import { piecePose } from "./pose";
import { CakeShare } from "./share";
import * as THREE from "three";
import { type AppContext, defineFeature } from "../features/context";
import { audio, type PlayOpts } from "../audio";
import { PRIORITY, registerAction } from "../player/actions";
import { doneEncounters, keepStarted, recallClaimed, saveClaimed } from "../events/done";
import { seedDay, seedT, type Happening } from "../events/schedule";
import { pickFar } from "../lostTourist/rules";
import { hash01 } from "../npc/rng";
import { driveOf } from "../sim/vehicle";
import { CRASH_HIT, DRIVE_WOBBLE_CAP, LINES, payout, REACH, sharedPayout, SHOP_REACH, type Stage, TAXI_HIT, WARN, wobbleRate } from "./rules";
import { onFoot } from "../player/onFoot";

declare module "../sim/deeds" {
  interface Deeds {
    cake: true;
  }
}

declare module "../features/context" {
  interface Handles {
    weddingCake: { stage: Stage | null; cake: number; share: CakeShare };
  }
}

const CLAIMED_KEY = "levi.weddingcake.claimed";

const col = (hex: string) => new THREE.Color(hex);

function brideLook(l: Look): void {
  l.jacket = col("#f1eee6");
  l.pants = col("#f1eee6");
  l.boot = col("#8a7a66");
  l.glove = col("#b0302c");
  l.hair = col("#7a3a1e");
  l.hatless = true;
  l.feat = FEAT.HAIR | FEAT.BRAIDS | FEAT.MITTEN | FEAT.FUR_TRIM | FEAT.MOUTH_O;
}

function groomLook(l: Look): void {
  l.jacket = col("#17191e");
  l.pants = col("#17191e");
  l.accent = col("#e6e4de");
  l.scarf = col("#e6e4de");
  l.hatless = true;
  l.scale = 1.06;
  l.feat = FEAT.HAIR | FEAT.REFLECT | FEAT.GLOVE;
}

type Sim = ReturnType<AppContext["state"]>;
type WeddingSt = ReturnType<typeof createState>;

function createState(ctx: AppContext) {
  const events = ctx.get("events");
  const actors = new Actors();
  ctx.npcs.extras.push(actors.draw);
  return {
    ctx,
    events,
    P: events.places,
    actors,
    share: null as CakeShare | null,
    piece: null as PieceView | null,
    claimed: recallClaimed(CLAIMED_KEY),
    forced: null as Happening | null,
    today: null as Happening | null,
    stage: null as Stage | null,
    stageId: "",
    lastMinute: -1,
    lastState: null as Sim | null,
    asked: 0,
    shop: [0, 0] as [number, number],
    started: false,
    carried: false,
    cake: 100,
    secs: 0,
    metres: 0,
    /** asked the couple, so without the long cake there is still one to fetch */
    wanted: false,
    warned: 0,
    wasCrashed: false,
    wasTaxi: false,
    at: new THREE.Vector3(),
    target: { x: 0, z: 0, label: "", icon: "" },
  };
}

const dist = (s: Sim, x: number, z: number) => Math.hypot(s.player.x - x, s.player.z - z);

function live(st: WeddingSt): Happening | null {
  return st.today && st.claimed !== st.today.id ? st.today : null;
}

function aim(st: WeddingSt, x: number, z: number, label: string, icon: string) {
  st.target.x = x;
  st.target.z = z;
  st.target.label = label;
  st.target.icon = icon;
  const theirs = st.stage === "share" && !st.wanted && !st.carried;
  st.events.setErrand("wedding", st.target, theirs);
}

const shopFor = (st: WeddingSt, h: Happening): [number, number] => {
  const [x, z] = pickFar(st.P.shops, [h.x, h.z], hash01(seedT(h), 89, 0x7764));
  return [x, z];
};

function toShop(st: WeddingSt) {
  const h = live(st);
  if (!h) return reset(st);
  st.stage = "fetch";
  st.stageId = h.id;
  st.started = true;
  st.shop = shopFor(st, h);
  aim(st, st.shop[0], st.shop[1], "Shop: wedding cake", "🎂");
}

function reset(st: WeddingSt) {
  st.stage = null;
  st.stageId = "";
  st.started = false;
  st.events.setErrand("wedding", null);
}

function atCouple(st: WeddingSt, s: Sim) {
  const h = live(st);
  return !!h && onFoot(s) && dist(s, h.x, h.z) < REACH;
}

function atShop(st: WeddingSt, s: Sim) {
  return st.stage === "fetch" && st.started && onFoot(s) && dist(s, st.shop[0], st.shop[1]) < SHOP_REACH;
}

function sound(st: WeddingSt, name: string, x: number, z: number, opts?: PlayOpts): void {
  audio.playOutdoors(name, x, st.ctx.world.heightAt(x, z) + 1.4, z, opts);
}

function hurt(st: WeddingSt, by: number) {
  const before = st.cake;
  const p = st.ctx.state().player;
  st.cake = Math.max(0, st.cake - by);
  if (st.cake <= 0) {
    st.stage = "fetch";
    if (st.share) st.share.job.ruined++;
    aim(st, st.shop[0], st.shop[1], "Shop: another cake", "🎂");
    st.ctx.toast(LINES.ruined, "bad");
    sound(st, "splat", p.x, p.z);
    return;
  }
  for (let i = 0; i < WARN.length; i++) {
    if (before > WARN[i] && st.cake <= WARN[i] && i >= st.warned) {
      st.warned = i + 1;
      st.ctx.toast(LINES.warn[i], "info");
      sound(st, "cutlery", p.x, p.z);
    }
  }
}

function drawCouple(st: WeddingSt, s: Sim, h: Happening | null): void {
  st.actors.begin();
  if (h) {
    const yaw = Math.atan2(h.x - s.player.x, h.z - s.player.z);
    for (let side = -1; side <= 1; side += 2) {
      const x = h.x + Math.cos(yaw) * 0.42 * side;
      const z = h.z - Math.sin(yaw) * 0.42 * side;
      const a = side < 0 ? st.actors.get("wedding:bride", "local", "local", brideLook) : st.actors.get("wedding:groom", "local", "local", groomLook);
      st.actors.set(a, x, st.ctx.world.heightAt(x, z), z, yaw + side * 0.25, "idle");
    }
  }
  st.actors.end();
}

function drawPiece(st: WeddingSt, s: Sim, pos: THREE.Vector3): void {
  const shown = st.stage === "carry" && !s.interior && s.player.mode === "walk";
  if (shown && !st.piece) {
    st.piece = new PieceView();
    st.ctx.scene.add(st.piece.root);
  }
  if (!st.piece) return;
  st.piece.root.visible = shown;
  if (shown) st.piece.set(pos.x, pos.y, pos.z, s.player.yaw, st.cake);
}

function startCarry(st: WeddingSt, h: Happening, cond: number, secs: number): void {
  st.stage = "carry";
  st.cake = cond;
  st.secs = secs;
  st.warned = WARN.filter((w) => cond <= w).length;
  st.wasCrashed = false;
  st.wasTaxi = false;
  aim(st, h.x, h.z, "Wedding", "💒");
}

function tripMetres(st: WeddingSt, h: Happening): number {
  const [x, z] = shopFor(st, h);
  return Math.hypot(x - h.x, z - h.z);
}

function claim(st: WeddingSt, h: Happening, eur: number, text: string): void {
  st.claimed = h.id;
  doneEncounters.add(h.id);
  saveClaimed(CLAIMED_KEY, h.id);
  sound(st, "cheer", h.x, h.z, { gain: 0.8 });
  sound(st, "applause", h.x, h.z, { gain: 0.8, delay: 0.4 });
  reset(st);
  deed(st.ctx.state(), "cake");
  st.ctx.push({ type: "crime", cmd: { a: "gain", amount: eur, text, kind: "good" } });
}

function createShare(st: WeddingSt): CakeShare {
  const { ctx } = st;
  const say = (text: string, kind: "info" | "bad" = "info") => ctx.toast(text, kind);
  return new CakeShare(ctx, {
    dropped: (b) => {
      say(LINES.dropped, "bad");
      sound(st, "splat", b.x, b.z, { gain: 0.6 });
    },
    lost: (why, b) => {
      if (why === "ruined") {
        sound(st, "splat", b.x, b.z);
        say(st.wanted ? LINES.ruined : LINES.ruinedOther, "bad");
      } else if (why === "gone") say(st.wanted ? LINES.gone : LINES.goneOther);
      if (st.wanted) toShop(st);
      else reset(st);
    },
    inherited: () => say(LINES.inherited),
    returned: () => say(LINES.returned),
    delivered: (b, _mate, ruined) => {
      const h = live(st);
      if (!h) {
        reset(st);
        return say(LINES.helped);
      }
      const eur = sharedPayout(b.cond, b.secs, tripMetres(st, h), ruined);
      claim(st, h, eur, LINES.doneShared(eur, b.cond));
    },
    handsFull: () => st.stage === "carry",
    alone: (b) => {
      const h = live(st);
      if (!h) return reset(st);
      say(LINES.cut);
      st.shop = shopFor(st, h);
      st.metres = tripMetres(st, h);
      startCarry(st, h, b.cond, b.secs);
    },
  });
}

/** While a long cake is under way the marker shows the couple, or the cake when it lies somewhere. */
function followShare(st: WeddingSt, share: CakeShare): void {
  const b = share.job.current;
  const h = st.today;
  if (!b || !h) return;
  if (st.stage !== "share") {
    st.wanted = st.stage !== null;
    st.carried = false;
    st.stage = "share";
    st.stageId = h.id;
    st.started = true;
    st.warned = 0;
  }
  if (share.job.held) st.carried = true;
  if (share.job.held) aim(st, h.x, h.z, "Wedding", "💒");
  else aim(st, b.x, b.z, "The cake", "🎂");
  for (let i = st.warned; i < WARN.length; i++) {
    if (b.cond > WARN[i]) return;
    st.warned = i + 1;
    st.ctx.toast(LINES.warn[i], "info");
    sound(st, "cutlery", b.x, b.z);
  }
}

function installShare(st: WeddingSt): void {
  const share = createShare(st);
  st.share = share;
  st.ctx.onFrame("afterRemotes", (f) => {
    if (!f.playing) return;
    const h = st.today;
    share.job.sync(h ? seedDay(h) : -1, h?.x ?? 0, h?.z ?? 0);
    // with others around the world goes on behind an open map
    share.update(f.paused && !st.ctx.get("net").client.isOnline ? 0 : f.dt, f.state);
    followShare(st, share);
    share.draw(f.dt, f.pos);
    drawPiece(st, f.state, f.pos);
  });
  const { avatar } = st.ctx;
  const prev = avatar.emote;
  avatar.emote = (t, mode, time) => {
    const em = prev?.(t, mode, time) ?? null;
    if (st.stage === "carry" && mode === "walk") piecePose(t);
    return em;
  };
}

function installFrame(st: WeddingSt): void {
  st.ctx.onFrame("afterNpcs", (f) => {
    if (f.paused || !f.playing) return;
    const s = f.state;
    if (s !== st.lastState) {
      st.lastState = s;
      st.share?.job.clear();
      reset(st);
      st.forced = null;
      st.lastMinute = -1;
    }
    const minute = Math.floor(s.time);
    if (minute !== st.lastMinute) {
      st.lastMinute = minute;
      const next = st.forced && s.time < st.forced.end ? st.forced : st.events.rules.active(s.time, "wedding");
      st.today = keepStarted(next, st.today, st.stage !== null, s.time);
      if (st.stage && (!st.today || st.today.id !== st.stageId)) reset(st);
    }
    const h = live(st);
    drawCouple(st, s, h ?? (st.share?.job.current ? st.today : null));
    if (!h) return;
    const y = st.ctx.world.heightAt(h.x, h.z);
    if (st.stage === "carry") {
      st.secs += f.dt;
      const p = s.player;
      const crashed = p.mode === "crashed";
      if (crashed && !st.wasCrashed) hurt(st, CRASH_HIT);
      st.wasCrashed = crashed;
      const taxi = driveOf(s).taxi?.phase === "riding";
      if (taxi && !st.wasTaxi) hurt(st, TAXI_HIT);
      st.wasTaxi = taxi;
      if (!crashed) {
        const rate = wobbleRate(Math.hypot(p.vx, p.vz));
        hurt(st, (p.mode === "drive" ? Math.min(rate, DRIVE_WOBBLE_CAP) : rate) * f.dt);
      }
    }
    if (st.asked > 0) st.asked -= f.dt;
    else if (st.stage === null && onFoot(s) && dist(s, h.x, h.z) < 12) {
      st.asked = 25;
      sound(st, "sob", h.x, h.z, { gain: 0.8 });
      st.ctx.npcs.bubbles.say(LINES.wait[Math.floor(Math.random() * LINES.wait.length)], st.at.set(h.x, y + 2.1, h.z), { who: "Bride" });
    }
  });
}

function installCoupleAction(st: WeddingSt): void {
  st.ctx.onDispose(
    registerAction({
      id: "weddingCake.couple",
      key: "E",
      priority: PRIORITY.event - 10,
      blocks: true,
      label: (s) => {
        if (!atCouple(st, s)) return null;
        return st.stage === null ? "Ask the couple what is wrong" : st.stage === "carry" ? "Hand over the wedding cake" : null;
      },
      run: (s) => {
        const h = live(st);
        if (!h || !atCouple(st, s)) return false;
        if (st.stage === null) {
          if (st.share) st.share.job.ruined = 0;
          toShop(st);
          st.ctx.toast(LINES.ask, "info");
          return;
        }
        if (st.stage !== "carry") return false;
        const eur = payout(st.cake, st.secs, st.metres, st.share?.job.ruined ?? 0);
        claim(st, h, eur, LINES.done(eur, st.cake));
      },
      at: () => {
        const h = live(st);
        return h && (st.stage === null || st.stage === "carry") ? { x: h.x, y: st.ctx.world.heightAt(h.x, h.z), z: h.z } : null;
      },
    }),
  );
}

const withFriend = (st: WeddingSt): boolean => !!st.share?.friendNear(st.shop[0], st.shop[1]);

/** The barrow comes out with one end at the player, turned to where neither end stands in a wall. */
function takeOut(st: WeddingSt, s: Sim): boolean {
  const { x, z, yaw } = s.player;
  const walls = wallsOf(st.ctx.world);
  const half = SPAN_M / 2;
  let to = yaw;
  for (let i = 0; i < 8; i++) {
    to = yaw + (i * Math.PI) / 4;
    const dx = -Math.sin(to) * half;
    const dz = -Math.cos(to) * half;
    if (!walls.pushOut(x + dx, z + dz, 0.6) && !walls.pushOut(x + dx * 2, z + dz * 2, 0.6)) break;
  }
  if (!st.share?.job.start(x - Math.sin(to) * half, z - Math.cos(to) * half, to)) return false;
  st.ctx.toast(LINES.long, "info");
  return true;
}

function installShopAction(st: WeddingSt): void {
  st.ctx.onDispose(
    registerAction({
      id: "weddingCake.shop",
      key: "E",
      priority: PRIORITY.event - 10,
      blocks: true,
      label: (s) => (atShop(st, s) ? (withFriend(st) ? "Take the long cake out" : "Collect the wedding cake") : null),
      run: (s) => {
        const h = live(st);
        if (!h || !atShop(st, s)) return false;
        sound(st, "door", st.shop[0], st.shop[1], { variant: 1 });
        if (withFriend(st) && takeOut(st, s)) return;
        startCarry(st, h, 100, 0);
        st.metres = Math.hypot(st.shop[0] - h.x, st.shop[1] - h.z);
        st.ctx.toast(LINES.take, "info");
      },
      at: () => (st.stage === "fetch" ? { x: st.shop[0], y: st.ctx.world.heightAt(st.shop[0], st.shop[1]), z: st.shop[1] } : null),
    }),
  );
}

export default defineFeature("weddingCake", {
  after: ["events", "net", "sledHill", "join", "conga", "hands"],
  mount(ctx) {
    const st = createState(ctx);
    installFrame(st);
    installShare(st);
    installCoupleAction(st);
    installShopAction(st);
    const handle = {
      get stage() {
        return st.stage;
      },
      get cake() {
        return st.cake;
      },
      get share() {
        return st.share as CakeShare;
      },
      force(x: number, z: number) {
        const now = st.ctx.state().time;
        st.claimed = "";
        reset(st);
        st.forced = {
          id: `debug:wedding:${Math.round(now)}`,
          kind: "wedding",
          icon: "💒",
          title: "",
          place: "",
          blurb: "",
          x,
          z,
          start: now - 1,
          end: now + 240,
          announce: -1,
          surprise: true,
        };
        st.lastMinute = -1;
      },
    };
    ctx.debug("weddingCake", handle);
    ctx.onDispose(() => {
      reset(st);
      ctx.npcs.extras.splice(ctx.npcs.extras.indexOf(st.actors.draw), 1);
      if (st.piece) {
        ctx.scene.remove(st.piece.root);
        disposeCake(st.piece.root);
      }
    });
    return handle;
  },
});
