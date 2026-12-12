/**
 * Delivery runs: a "drivers wanted" board beside a few venues. E there takes a run to another venue's door, on the
 * clock; the waypoint arrow and the map lead there, and E at that door hands it over for the pay and a speed tip.
 * Then back to a board for the next one. The pay and limits are in rules.ts. Nothing is saved but the money: a run
 * in progress is dropped on a reload.
 */
import * as THREE from "three";
import { audio } from "../audio";
import { defineFeature } from "../features/context";
import { ODD_JOBS_ENABLED } from "../flags";
import { PRIORITY, registerAction } from "../player/actions";
import { BOARD_REACH, DOOR_REACH } from "../player/reach";
import type { SimState } from "../sim/types";
import { boardOf, JOB_BOARDS, type JobBoard, pickRun, type Run, settle, timeLeft, type Venue } from "./rules";

interface Placed {
  board: JobBoard;
  venue: Venue;
  x: number;
  z: number;
  /** the spot a step in front of the board, where a player reads it */
  stand: [number, number];
  /** prompt labels, built once so the prompt does not build strings every frame */
  takeLabel: string;
  swapLabel: string;
  handLabel: string;
}

/** seconds past the limit before the customer gives up and orders elsewhere */
const GIVE_UP_S = 180;

/** A post with a painted board, like the cabins' for-rent signs. */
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

export default defineFeature(
  "jobs",
  ODD_JOBS_ENABLED && {
    after: ["profiles", "events"],
    mount(ctx) {
      const profiles = ctx.get("profiles");
      const events = ctx.get("events");
      const venues = ctx.world.features.venues;

      const post = new THREE.CylinderGeometry(0.05, 0.05, 1.4, 6);
      const postMat = new THREE.MeshLambertMaterial({ color: "#3a2a1c" });
      const boardGeo = new THREE.PlaneGeometry(1.1, 0.48);
      const signs: THREE.Group[] = [];
      const placed: Placed[] = [];
      const probe = new THREE.Vector3();
      for (const b of JOB_BOARDS) {
        const v = venues.find((q) => q.id === b.venue);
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
          probe.set(v.door[0] + ox * 1.2 + oz * 2.6 * side, 0, v.door[1] + oz * 1.2 - ox * 2.6 * side);
          if (!ctx.world.collide(probe, 0.4)) {
            x = probe.x;
            z = probe.z;
            break;
          }
        }
        const sign = makeSign(b.sign, post, postMat, boardGeo);
        sign.position.set(x, ctx.world.heightAt(x, z), z);
        sign.rotation.y = Math.atan2(-ox, -oz) + Math.PI;
        ctx.scene.add(sign);
        signs.push(sign);
        placed.push({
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

      let run: Run | null = null;
      /** the board the running run came from, for its hand-over label */
      let from: Placed | null = null;
      let last = "";
      let runState: SimState | null = null;
      const target = { x: 0, z: 0, label: "", icon: "" };

      const clear = () => {
        run = null;
        from = null;
        events.jobTarget = null;
      };

      /** the board the player stands at, or null; no allocation, it runs for the prompt every frame */
      const boardAt = (s: SimState): Placed | null => {
        if (!onFoot(s)) return null;
        for (const p of placed) {
          const d = Math.hypot(p.x - s.player.x, p.z - s.player.z);
          // nearer the board than the door, so the venue's own door keeps E when the player is on its step
          if (d < BOARD_REACH && d < Math.hypot(p.venue.door[0] - s.player.x, p.venue.door[1] - s.player.z)) return p;
        }
        return null;
      };

      const atDoor = (s: SimState): boolean => !!run && onFoot(s) && Math.hypot(run.x - s.player.x, run.z - s.player.z) < DOOR_REACH;

      const take = (s: SimState, p: Placed): boolean => {
        const r = pickRun(p.venue, venues, Math.random(), last);
        if (!r) return false;
        const dropped = run ? boardOf(run.board) : undefined;
        run = r;
        from = p;
        runState = s;
        last = r.to;
        target.icon = p.board.icon;
        target.x = r.x;
        target.z = r.z;
        target.label = "";
        events.jobTarget = target;
        ctx.toast(
          `${dropped ? `You hand the ${dropped.what} back. ` : ""}${p.board.pickup} To ${r.toName}, ${r.dist} m away: ${timeLeft(r)} on the clock. €${r.pay} plus a tip for speed.`,
          "info",
        );
        return true;
      };

      const deliver = (s: SimState): boolean => {
        if (!run) return false;
        const b = boardOf(run.board);
        const r = settle(run);
        s.stats.money += r.paid + r.tip;
        audio.play("cash", null, { gain: 0.6 });
        profiles.save(s);
        const what = b?.what ?? "delivery";
        ctx.toast(
          r.late
            ? `Late. At ${run.toName} they take the ${what}, count out €${r.paid} slowly and keep the tip.`
            : `${run.toName} signs for the ${what}. €${r.paid}${r.tip ? ` and a €${r.tip} tip` : ""}.`,
          r.late ? "info" : "good",
        );
        clear();
        return true;
      };

      ctx.onDispose(
        registerAction({
          id: "jobs:board",
          priority: PRIORITY.door + 10,
          focus: "static",
          label: (s) => {
            const p = boardAt(s);
            if (!p) return null;
            // a run can end at a venue that has a board by its door: there E hands it over, never swaps it away
            if (run && (run.board === p.venue.id || atDoor(s))) return null;
            return run ? p.swapLabel : p.takeLabel;
          },
          at: (s) => {
            const p = boardAt(s);
            return p ? { x: p.x, z: p.z } : null;
          },
          run: (s) => {
            const p = boardAt(s);
            return p && !atDoor(s) ? take(s, p) : false;
          },
        }),
      );

      ctx.onDispose(
        registerAction({
          id: "jobs:deliver",
          priority: PRIORITY.door + 10,
          focus: "static",
          // the venue's own door would win E on its doorstep (a faced door gets a bonus); the hand-over comes first
          blocks: true,
          label: (s) => (atDoor(s) && from ? from.handLabel : null),
          // the whole doorstep is the target, so a passer-by at the door (talk, pickpocket) does not take E from it
          at: (s) => (atDoor(s) && run ? { x: run.x, z: run.z, r: DOOR_REACH - 1 } : null),
          run: (s) => (atDoor(s) ? deliver(s) : false),
        }),
      );

      ctx.onTick("afterStep", (t) => {
        if (!run) return;
        if (t.state !== runState) {
          // another character or a restored save: the run was not theirs
          clear();
          return;
        }
        run.t += t.dt;
        if (run.t > run.limit + GIVE_UP_S) {
          ctx.toast(`${run.toName} gave up waiting and ordered from somewhere else. The run is off.`, "bad");
          clear();
        }
      });

      // the label is rebuilt only when the shown second changes, not every frame
      let shownS = Number.NaN;
      ctx.onFrame("late", () => {
        if (!run) return;
        const left = Math.ceil(run.limit - run.t);
        const sec = left < 0 ? -1 : left;
        if (sec === shownS && target.label) return;
        shownS = sec;
        target.label = `${run.toName} · ${timeLeft(run)}`;
      });

      ctx.debug("jobs", {
        boards: () => placed.map((p) => ({ venue: p.venue.id, x: p.x, z: p.z, stand: p.stand, door: p.venue.door, what: p.board.what })),
        run: () => run,
        take: (venue: string) => {
          const p = placed.find((q) => q.venue.id === venue);
          return p ? take(ctx.state(), p) : false;
        },
        deliver: () => deliver(ctx.state()),
      });
      ctx.onDispose(() => {
        clear();
        for (const s of signs) {
          s.removeFromParent();
          for (const c of s.children)
            if (c instanceof THREE.Mesh && c.material instanceof THREE.MeshLambertMaterial && c.material.map) {
              c.material.map.dispose();
              c.material.dispose();
            }
        }
        post.dispose();
        postMat.dispose();
        boardGeo.dispose();
      });
    },
  },
);
