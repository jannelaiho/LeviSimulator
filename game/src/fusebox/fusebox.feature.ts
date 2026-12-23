import { deed } from "../sim/deeds";
import * as THREE from "three";
import { type AppContext, defineFeature } from "../features/context";
import { audio } from "../audio";
import { Repeat } from "../audio/repeat";
import { PRIORITY, registerAction } from "../player/actions";
import { Claim, doneEncounters, loadClaimed, saveClaimed } from "../events/done";
import { seedT, type Happening } from "../events/schedule";
import { hash01 } from "../npc/rng";
import { power } from "../world/power";
import { blownFuse, FUSEBOX_QID, FUSES, LINES, LOCKOUT_SECS, payFor, REACH } from "./rules";
import { FixShare } from "./share";
import { Witness } from "../net/witness";
import { onFoot } from "../player/onFoot";
import { worldShift } from "../net/worldClock";

declare module "../sim/deeds" {
  interface Deeds {
    fuse: true;
  }
}

declare module "../features/context" {
  interface Handles {
    fusebox: { fixed: string; wrong: number };
  }
}

const FIXED_KEY = "levi.fusebox.fixed";
const ROOM_KEY = "levi.fusebox.room";
const OFFSET: [number, number] = [-8, -6];
/** The fix is told only once, and the fixer is drawn a moment late. */
const LOOK_AGAIN_SECS = 3;

function buildCabinet(): { group: THREE.Group; lamp: THREE.MeshBasicMaterial } {
  const group = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.9, 1.5, 0.5), new THREE.MeshLambertMaterial({ color: "#95a0aa" }));
  body.position.y = 0.75;
  body.castShadow = true;
  const door = new THREE.Mesh(new THREE.BoxGeometry(0.72, 1.2, 0.04), new THREE.MeshLambertMaterial({ color: "#b4bec6" }));
  door.position.set(0, 0.8, 0.27);
  const lamp = new THREE.MeshBasicMaterial({ color: "#ff3b30" });
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.07, 8, 6), lamp);
  bulb.position.set(0, 1.62, 0);
  group.add(body, door, bulb);
  return { group, lamp };
}

export default defineFeature("fusebox", {
  after: ["events", "popups", "net", "quests"],
  mount(ctx) {
    const st = createState(ctx);
    installFrame(st);
    installNet(st);
    installAction(st);
    const handle = {
      get fixed() {
        return st.share.own.id;
      },
      get wrong() {
        return st.state.wrong;
      },
      force(x: number, z: number) {
        const now = st.ctx.state().time;
        st.share.forget();
        st.claimed.forget();
        st.state.wrong = 0;
        st.lockUntil = 0;
        st.forced = {
          id: `debug:blackout:${Math.round(now + worldShift())}`,
          wofs: worldShift(),
          kind: "blackout",
          icon: "🔌",
          title: "",
          place: "",
          blurb: "",
          x: x - OFFSET[0],
          z: z - OFFSET[1],
          start: now - 1,
          end: now + 180,
          announce: -1,
          surprise: true,
        };
        st.lastMinute = -1;
      },
    };
    ctx.debug("fusebox", handle);
    ctx.onDispose(() => {
      hide(st);
      ctx.scene.remove(st.group);
      st.group.traverse((m) => {
        const mesh = m as THREE.Mesh;
        mesh.geometry?.dispose();
        (mesh.material as THREE.Material | undefined)?.dispose();
      });
    });
    return handle;
  },
});

type Sim = ReturnType<AppContext["state"]>;
type FuseSt = ReturnType<typeof createState>;

function createState(ctx: AppContext) {
  const { group, lamp } = buildCabinet();
  group.visible = false;
  ctx.scene.add(group);
  const net = ctx.get("net");
  const claimed = new Claim(FIXED_KEY);
  const st = {
    ctx,
    claimed,
    net,
    events: ctx.get("events"),
    group,
    lamp,
    target: { x: 0, z: 0, label: "Power cut: fuse box", icon: "🔌", end: 0 },
    state: {
      wrong: 0,
    },
    share: new FixShare(
      {
        send: (op, data) => net.sendCatchUp(op, FUSEBOX_QID, data),
        online: () => net.client.isOnline,
        heard: (id, nick): void => heardFixed(st, id, nick),
      },
      { id: claimed.world, room: loadClaimed(ROOM_KEY) },
    ),
    boxX: 0,
    boxZ: 0,
    wrongId: "",
    witness: new Witness(),
    watchedId: "",
    doubted: new Map<number, { nick: string; op: string; data: unknown[]; at: number }>(),
    lockUntil: 0,
    live: null as Happening | null,
    forced: null as Happening | null,
    lastState: null as Sim | null,
    lastMinute: -1,
    flip: 0,
    crackle: new Repeat(2.5, 6),
  };
  return st;
}

function heardFixed(st: FuseSt, id: string, nick: string | null): void {
  doneEncounters.add(id);
  if (nick === null || st.live?.id !== id) return;
  sound(st, "clunk", 1);
  st.ctx.toast(LINES.fixedByOther(nick), "good");
}

function near(st: FuseSt, s: Sim) {
  if (!st.live || !onFoot(s)) return false;
  return Math.hypot(s.player.x - st.boxX, s.player.z - st.boxZ) < REACH;
}

function sound(st: FuseSt, name: string, gain: number, pitch = 1): void {
  audio.playOutdoors(name, st.boxX, st.ctx.world.heightAt(st.boxX, st.boxZ) + 1, st.boxZ, { gain, pitch });
}

const order = (h: Happening): number[] => {
  const o = FUSES.map((_, i) => i);
  for (let i = o.length - 1; i > 0; i--) {
    const j = Math.floor(hash01(seedT(h), 71 + i, 0xf05e) * (i + 1));
    [o[i], o[j]] = [o[j], o[i]];
  }
  return o;
};

function hide(st: FuseSt) {
  st.live = null;
  st.group.visible = false;
  st.events.setErrand("fusebox", null);
}

function open(st: FuseSt) {
  const h = st.live;
  if (!h) return;
  sound(st, "creak", 0.6, 1.5);
  const blown = blownFuse(hash01(seedT(h), 73, 0xf05f));
  st.ctx.ui.choice.open({
    title: "Fuse box",
    line: LINES.clue(blown),
    key: "fusebox",
    keep: () => st.live?.id === h.id,
    choices: order(h).map((i) => ({ id: String(i), label: FUSES[i] })),
    onPick: (c) => {
      const cur = st.live;
      if (!cur || cur.id !== h.id) return;
      if (Number(c.id) === blown) {
        const eur = payFor(st.state.wrong);
        sound(st, "clunk", 1);
        st.share.fix(cur.id);
        deed(st.ctx.state(), "fuse");
        st.claimed.set(cur.id);
        if (st.claimed.world === cur.id) saveClaimed(ROOM_KEY, st.share.own.room);
        power.cut = 0;
        hide(st);
        st.ctx.push({ type: "crime", cmd: { a: "gain", amount: eur, text: LINES.fixed(eur), kind: "good" } });
        return;
      }
      st.state.wrong++;
      sound(st, "zap", 1, 0.8);
      st.lockUntil = performance.now() + LOCKOUT_SECS * 1000;
      st.ctx.toast(LINES.wrong, "bad");
    },
  });
}

function watch(st: FuseSt, h: Happening | null, time: number): void {
  const t = performance.now() / 1000;
  const id = h?.id ?? "";
  if (id !== st.watchedId) {
    st.watchedId = id;
    st.doubted.clear();
    st.witness.start(t, !!h && time - h.start < 1);
  }
  if (!h) return;
  st.witness.watch(st.net.remotes.map, t, h.x + OFFSET[0], h.z + OFFSET[1]);
  if (!st.doubted.size) return;
  for (const [from, d] of st.doubted) {
    if (t < d.at) continue;
    st.doubted.delete(from);
    if (st.net.remotes.map.has(from) && !st.witness.neverNear(from, t)) st.share.receive(d.op, d.data, d.nick, false);
  }
}

function installFrame(st: FuseSt): void {
  st.ctx.onFrame(
    "afterNpcs",
    (f) => {
      const s = f.state;
      if (s !== st.lastState) {
        st.lastState = s;
        st.lastMinute = -1;
        st.forced = null;
        st.state.wrong = 0;
        st.lockUntil = 0;
        st.share.newTrip();
        if (st.share.own.id !== st.claimed.world) st.share.forget();
        st.watchedId = "";
        hide(st);
      }
      const minute = Math.floor(s.time);
      const h = st.forced && s.time < st.forced.end ? st.forced : st.events.rules.active(s.time, "blackout");
      if (minute !== st.lastMinute) {
        st.lastMinute = minute;
        if (h?.id !== st.wrongId) st.state.wrong = 0;
        st.wrongId = h?.id ?? "";
      }
      watch(st, h, s.time);
      if (f.playing) st.share.tick(h, s.time);
      if (h && (st.share.knows(h.id) || st.claimed.has(h.id))) {
        power.cut = 0;
        hide(st);
        return;
      }
      if (f.paused || !f.playing) return;
      if (h && st.forced === h) power.cut = 1;
      st.live = h && power.cut >= 1 ? h : null;
      st.group.visible = !!st.live;
      if (!st.live) {
        st.events.setErrand("fusebox", null);
        return;
      }
      st.boxX = st.live.x + OFFSET[0];
      st.boxZ = st.live.z + OFFSET[1];
      st.group.position.set(st.boxX, st.ctx.world.heightAt(st.boxX, st.boxZ), st.boxZ);
      st.flip += f.dt;
      if (st.crackle.tick(f.dt)) sound(st, "zap", 0.35, 1.2);
      st.lamp.color.setHex(Math.floor(st.flip * 2) % 2 ? 0xff3b30 : 0x5a1410);
      st.target.x = st.boxX;
      st.target.end = st.live.end;
      st.target.z = st.boxZ;
      st.events.setErrand("fusebox", st.target, true);
    },
    { after: ["popups"] },
  );
}

function installNet(st: FuseSt): void {
  const stopListening = st.net.listenQuest(FUSEBOX_QID, (id, nick, op, data) => {
    const t = performance.now() / 1000;
    if (op === "done" && st.witness.neverNear(id, t)) {
      if (!st.doubted.has(id)) st.doubted.set(id, { nick, op, data, at: t + LOOK_AGAIN_SECS });
    } else st.share.receive(op, data, nick, id === st.net.selfId);
  });
  const prevW = st.net.onWelcome;
  st.net.onWelcome = (room, resumed) => {
    prevW?.(room, resumed);
    st.witness.missedSome();
    st.doubted.clear();
    st.share.welcome(room);
  };
  st.ctx.onDispose(() => {
    stopListening();
    st.net.onWelcome = prevW;
    st.share.dispose();
  });
}

function installAction(st: FuseSt): void {
  st.ctx.onDispose(
    registerAction({
      id: "fusebox.open",
      key: "E",
      priority: PRIORITY.event - 10,
      label: (s) => (near(st, s) ? "Open the fuse box" : null),
      run: (s) => {
        if (!near(st, s)) return false;
        if (performance.now() < st.lockUntil) {
          st.ctx.toast(LINES.locked, "info");
          return;
        }
        open(st);
      },
      at: () => {
        if (!st.live) return null;
        return { x: st.boxX, y: st.ctx.world.heightAt(st.boxX, st.boxZ), z: st.boxZ };
      },
    }),
  );
}
