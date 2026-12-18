import * as THREE from "three";
import { audio } from "../audio";
import { type AppContext, defineFeature } from "../features/context";
import { PRIORITY, registerAction } from "../player/actions";
import { BOARD_REACH, DOOR_REACH } from "../player/reach";
import type { SimState } from "../sim/types";
import { boardOf, JOB_BOARDS, type JobBoard, pickRun, type Run, settle, timeLeft, type Venue } from "./rules";

interface Placed {
  board: JobBoard;
  venue: Venue;
  x: number;
  z: number;
  stand: [number, number];
  takeLabel: string;
  swapLabel: string;
  handLabel: string;
}

const GIVE_UP_S = 180;

function makeSign(text: string, post: THREE.BufferGeometry, postMat: THREE.Material, board: THREE.BufferGeometry): THREE.Group {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 224;
  const g = canvas.getContext("2d");
  if (g) {
    g.fillStyle = "#f3d23c";
    g.fillRect(0, 0, 512, 224);
    g.strokeStyle = "#1d1a14";
    g.lineWidth = 10;
    g.strokeRect(10, 10, 492, 204);
    g.fillStyle = "#1d1a14";
    g.textAlign = "center";
    g.font = "700 44px system-ui, sans-serif";
    g.fillText(text, 256, 96, 470);
    g.font = "34px system-ui, sans-serif";
    g.fillText("paid per run · tips for speed", 256, 160, 470);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const group = new THREE.Group();
  const p = new THREE.Mesh(post, postMat);
  p.position.y = 0.7;
  const b = new THREE.Mesh(board, new THREE.MeshLambertMaterial({ map: tex, side: THREE.DoubleSide }));
  b.position.set(0, 1.25, 0.07);
  group.add(p, b);
  group.name = "job-board";
  return group;
}

const onFoot = (s: SimState): boolean => (s.player.mode === "walk" || s.player.mode === "ski") && !s.interior;

type JobSt = ReturnType<typeof createState>;

function createState(ctx: AppContext) {
  return {
    ctx,
    events: ctx.get("events"),
    profiles: ctx.get("profiles"),
    venues: ctx.world.features.venues,
    post: new THREE.CylinderGeometry(0.05, 0.05, 1.4, 6),
    postMat: new THREE.MeshLambertMaterial({ color: "#3a2a1c" }),
    boardGeo: new THREE.PlaneGeometry(1.1, 0.48),
    signs: [] as THREE.Group[],
    placed: [] as Placed[],
    probe: new THREE.Vector3(),
    run: null as Run | null,
    from: null as Placed | null,
    last: "",
    runState: null as SimState | null,
    shownS: Number.NaN,
    target: { x: 0, z: 0, label: "", icon: "" },
  };
}

function placeBoards(st: JobSt): void {
  for (const b of JOB_BOARDS) {
    const v = st.venues.find((q) => q.id === b.venue);
    if (!v) continue;
    // out of the door, a couple of steps to one side, so it reads from the street and does not block the way in
    let ox = v.door[0] - v.x,
      oz = v.door[1] - v.z;
    const ol = Math.hypot(ox, oz) || 1;
    ox /= ol;
    oz /= ol;
    // either side of the door, else straight out from it where the street is
    let x = v.door[0] + ox * 2.4,
      z = v.door[1] + oz * 2.4;
    for (const side of [1, -1]) {
      st.probe.set(v.door[0] + ox * 1.2 + oz * 2.6 * side, 0, v.door[1] + oz * 1.2 - ox * 2.6 * side);
      if (!st.ctx.world.collide(st.probe, 0.4)) {
        x = st.probe.x;
        z = st.probe.z;
        break;
      }
    }
    const sign = makeSign(b.sign, st.post, st.postMat, st.boardGeo);
    sign.position.set(x, st.ctx.world.heightAt(x, z), z);
    sign.rotation.y = Math.atan2(-ox, -oz) + Math.PI;
    st.ctx.scene.add(sign);
    st.signs.push(sign);
    st.placed.push({
      board: b,
      venue: v,
      x,
      z,
      stand: [x + ox * 1.2, z + oz * 1.2],
      takeLabel: `Take a delivery run: ${b.what}`,
      swapLabel: `Swap your run for the ${b.what}`,
      handLabel: `Hand over the ${b.what}`,
    });
  }
}

function clear(st: JobSt) {
  st.run = null;
  st.from = null;
  st.events.jobTarget = null;
}

function boardAt(st: JobSt, s: SimState): Placed | null {
  if (!onFoot(s)) return null;
  for (const p of st.placed) {
    const d = Math.hypot(p.x - s.player.x, p.z - s.player.z);
    // nearer the board than the door, so the venue's own door keeps E when the player is on its step
    if (d < BOARD_REACH && d < Math.hypot(p.venue.door[0] - s.player.x, p.venue.door[1] - s.player.z)) return p;
  }
  return null;
}

function atDoor(st: JobSt, s: SimState): boolean {
  return !!st.run && onFoot(s) && Math.hypot(st.run.x - s.player.x, st.run.z - s.player.z) < DOOR_REACH;
}

function take(st: JobSt, s: SimState, p: Placed): boolean {
  const r = pickRun(p.venue, st.venues, Math.random(), st.last);
  if (!r) return false;
  const dropped = st.run ? boardOf(st.run.board) : undefined;
  st.run = r;
  st.from = p;
  st.runState = s;
  st.last = r.to;
  st.target.icon = p.board.icon;
  st.target.x = r.x;
  st.target.z = r.z;
  st.target.label = "";
  st.events.jobTarget = st.target;
  st.ctx.toast(
    `${dropped ? `You hand the ${dropped.what} back. ` : ""}${p.board.pickup} To ${r.toName}, ${r.dist} m away: ${timeLeft(r)} on the clock. €${r.pay} plus a tip for speed.`,
    "info",
  );
  return true;
}

function deliver(st: JobSt, s: SimState): boolean {
  if (!st.run) return false;
  const b = boardOf(st.run.board);
  const r = settle(st.run);
  s.stats.money += r.paid + r.tip;
  audio.play("cash", null, { gain: 0.6 });
  st.profiles.save(s);
  const what = b?.what ?? "delivery";
  st.ctx.toast(
    r.late
      ? `Late. At ${st.run.toName} they take the ${what}, count out €${r.paid} slowly and keep the tip.`
      : `${st.run.toName} signs for the ${what}. €${r.paid}${r.tip ? ` and a €${r.tip} tip` : ""}.`,
    r.late ? "info" : "good",
  );
  clear(st);
  return true;
}

function installBoardAction(st: JobSt): void {
  st.ctx.onDispose(
    registerAction({
      id: "jobs:board",
      priority: PRIORITY.door + 10,
      focus: "static",
      label: (s) => {
        const p = boardAt(st, s);
        if (!p) return null;
        // a run can end at a venue that has a board by its door: there E hands it over, never swaps it away
        if (st.run && (st.run.board === p.venue.id || atDoor(st, s))) return null;
        return st.run ? p.swapLabel : p.takeLabel;
      },
      at: (s) => {
        const p = boardAt(st, s);
        return p ? { x: p.x, z: p.z } : null;
      },
      run: (s) => {
        const p = boardAt(st, s);
        return p && !atDoor(st, s) ? take(st, s, p) : false;
      },
    }),
  );
}

function installDeliverAction(st: JobSt): void {
  st.ctx.onDispose(
    registerAction({
      id: "jobs:deliver",
      priority: PRIORITY.door + 10,
      focus: "static",
      // the venue's own door would win E on its doorstep (a faced door gets a bonus); the hand-over comes first
      blocks: true,
      label: (s) => (atDoor(st, s) && st.from ? st.from.handLabel : null),
      // the whole doorstep is the target, so a passer-by at the door (talk, pickpocket) does not take E from it
      at: (s) => (atDoor(st, s) && st.run ? { x: st.run.x, z: st.run.z, r: DOOR_REACH - 1 } : null),
      run: (s) => (atDoor(st, s) ? deliver(st, s) : false),
    }),
  );
}

function installRun(st: JobSt): void {
  st.ctx.onTick("afterStep", (t) => {
    if (!st.run) return;
    if (t.state !== st.runState) {
      clear(st);
      return;
    }
    st.run.t += t.dt;
    if (st.run.t > st.run.limit + GIVE_UP_S) {
      st.ctx.toast(`${st.run.toName} gave up waiting and ordered from somewhere else. The run is off.`, "bad");
      clear(st);
    }
  });
  // the label is rebuilt only when the shown second changes, not every frame
  st.ctx.onFrame("late", () => {
    if (!st.run) return;
    const left = Math.ceil(st.run.limit - st.run.t);
    const sec = left < 0 ? -1 : left;
    if (sec === st.shownS && st.target.label) return;
    st.shownS = sec;
    st.target.label = `${st.run.toName} · ${timeLeft(st.run)}`;
  });
}

export default defineFeature("jobs", {
  after: ["profiles", "events"],
  mount(ctx) {
    const st = createState(ctx);
    placeBoards(st);
    installBoardAction(st);
    installDeliverAction(st);
    installRun(st);
    ctx.debug("jobs", {
      boards: () => st.placed.map((p) => ({ venue: p.venue.id, x: p.x, z: p.z, stand: p.stand, door: p.venue.door, what: p.board.what })),
      run: () => st.run,
      take: (venue: string) => {
        const p = st.placed.find((q) => q.venue.id === venue);
        return p ? take(st, ctx.state(), p) : false;
      },
      deliver: () => deliver(st, ctx.state()),
    });
    ctx.onDispose(() => {
      clear(st);
      for (const s of st.signs) {
        s.removeFromParent();
        for (const c of s.children)
          if (c instanceof THREE.Mesh && c.material instanceof THREE.MeshLambertMaterial && c.material.map) {
            c.material.map.dispose();
            c.material.dispose();
          }
      }
      st.post.dispose();
      st.postMat.dispose();
      st.boardGeo.dispose();
    });
  },
});
