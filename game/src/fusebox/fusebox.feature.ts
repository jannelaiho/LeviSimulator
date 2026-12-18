import * as THREE from "three";
import { defineFeature } from "../features/context";
import { PRIORITY, registerAction } from "../player/actions";
import { doneEncounters } from "../events/done";
import { seedT, type Happening } from "../events/schedule";
import { hash01 } from "../npc/rng";
import { power } from "../world/power";
import { blownFuse, decodeFixed, encodeFixed, FUSEBOX_QID, FUSES, LINES, LOCKOUT_SECS, payFor, REACH } from "./rules";

declare module "../features/context" {
  interface Handles {
    fusebox: { fixed: string; wrong: number };
  }
}

const FIXED_KEY = "levi.fusebox.fixed";
const OFFSET: [number, number] = [-8, -6];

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
    const net = ctx.get("net");
    const events = ctx.get("events");
    const { group, lamp } = buildCabinet();
    group.visible = false;
    ctx.scene.add(group);
    const target = { x: 0, z: 0, label: "Fuse box", icon: "🔌" };
    const state = {
      fixed: ((): string => {
        try {
          return localStorage.getItem(FIXED_KEY) ?? "";
        } catch {
          return "";
        }
      })(),
      wrong: 0,
    };
    let remoteFixed = "";
    let unsent = "";
    let boxX = 0;
    let boxZ = 0;
    let wrongId = "";
    let lockUntil = 0;
    let live: Happening | null = null;
    let forced: Happening | null = null;
    let lastState: ReturnType<typeof ctx.state> | null = null;
    let lastMinute = -1;
    let flip = 0;

    const onFoot = (s: ReturnType<typeof ctx.state>) => !s.interior && (s.player.mode === "walk" || s.player.mode === "ski");
    const near = (s: ReturnType<typeof ctx.state>) => {
      if (!live || !onFoot(s)) return false;
      return Math.hypot(s.player.x - boxX, s.player.z - boxZ) < REACH;
    };
    const order = (h: Happening): number[] => {
      const o = FUSES.map((_, i) => i);
      for (let i = o.length - 1; i > 0; i--) {
        const j = Math.floor(hash01(seedT(h), 71 + i, 0xf05e) * (i + 1));
        [o[i], o[j]] = [o[j], o[i]];
      }
      return o;
    };
    const hide = () => {
      live = null;
      group.visible = false;
      events.setErrand("fusebox", null);
    };

    ctx.onFrame(
      "afterNpcs",
      (f) => {
        const s = f.state;
        if (s !== lastState) {
          lastState = s;
          lastMinute = -1;
          forced = null;
          state.wrong = 0;
          lockUntil = 0;
          unsent = "";
          hide();
        }
        const minute = Math.floor(s.time);
        const h = forced && s.time < forced.end ? forced : events.rules.active(s.time, "blackout");
        if (minute !== lastMinute) {
          lastMinute = minute;
          if (h?.id !== wrongId) state.wrong = 0;
          wrongId = h?.id ?? "";
        }
        if (unsent && (!net.client.isOnline || net.sendQuest("done", FUSEBOX_QID, encodeFixed(unsent)))) unsent = "";
        if (h && (state.fixed === h.id || remoteFixed === h.id)) {
          power.cut = 0;
          hide();
          return;
        }
        if (f.paused || !f.playing) return;
        if (h && forced === h) power.cut = 1;
        live = h && power.cut >= 1 ? h : null;
        group.visible = !!live;
        if (!live) {
          events.setErrand("fusebox", null);
          return;
        }
        boxX = live.x + OFFSET[0];
        boxZ = live.z + OFFSET[1];
        group.position.set(boxX, ctx.world.heightAt(boxX, boxZ), boxZ);
        flip += f.dt;
        lamp.color.setHex(Math.floor(flip * 2) % 2 ? 0xff3b30 : 0x5a1410);
        target.x = boxX;
        target.z = boxZ;
        events.setErrand("fusebox", target);
      },
      { after: ["popups"] },
    );

    const open = () => {
      const h = live;
      if (!h) return;
      const blown = blownFuse(hash01(seedT(h), 73, 0xf05f));
      ctx.ui.choice.open({
        title: "Fuse box",
        line: LINES.clue(blown),
        key: "fusebox",
        keep: () => live?.id === h.id,
        choices: order(h).map((i) => ({ id: String(i), label: FUSES[i] })),
        onPick: (c) => {
          const cur = live;
          if (!cur || cur.id !== h.id) return;
          if (Number(c.id) === blown) {
            const eur = payFor(state.wrong);
            state.fixed = cur.id;
            try {
              localStorage.setItem(FIXED_KEY, cur.id);
            } catch {}
            doneEncounters.add(cur.id);
            unsent = cur.id;
            power.cut = 0;
            hide();
            ctx.push({ type: "crime", cmd: { a: "gain", amount: eur, text: LINES.fixed(eur), kind: "good" } });
            return;
          }
          state.wrong++;
          lockUntil = performance.now() + LOCKOUT_SECS * 1000;
          ctx.toast(LINES.wrong, "bad");
        },
      });
    };

    const prevQ = net.onQuest;
    net.onQuest = (id, nick, op, qid, data) => {
      if (qid !== FUSEBOX_QID) {
        prevQ?.(id, nick, op, qid, data);
        return;
      }
      const fixedId = decodeFixed(op, data);
      if (!fixedId || fixedId === remoteFixed) return;
      remoteFixed = fixedId;
      doneEncounters.add(fixedId);
      if (live?.id === fixedId) ctx.toast(LINES.fixedByOther(nick), "good");
    };
    ctx.onDispose(() => {
      net.onQuest = prevQ;
    });

    ctx.onDispose(
      registerAction({
        id: "fusebox.open",
        key: "E",
        priority: PRIORITY.event - 10,
        label: (s) => (near(s) ? "Open the fuse box" : null),
        run: (s) => {
          if (!near(s)) return false;
          if (performance.now() < lockUntil) {
            ctx.toast(LINES.locked, "info");
            return;
          }
          open();
        },
        at: () => {
          if (!live) return null;
          return { x: boxX, y: ctx.world.heightAt(boxX, boxZ), z: boxZ };
        },
      }),
    );

    const handle = {
      get fixed() {
        return state.fixed;
      },
      get wrong() {
        return state.wrong;
      },
      force(x: number, z: number) {
        const now = ctx.state().time;
        state.fixed = "";
        state.wrong = 0;
        lockUntil = 0;
        forced = {
          id: `debug:blackout:${Math.round(now)}`,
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
        lastMinute = -1;
      },
    };
    ctx.debug("fusebox", handle);
    ctx.onDispose(() => {
      hide();
      ctx.scene.remove(group);
      group.traverse((m) => {
        const mesh = m as THREE.Mesh;
        mesh.geometry?.dispose();
        (mesh.material as THREE.Material | undefined)?.dispose();
      });
    });
    return handle;
  },
});
