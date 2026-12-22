import { audio } from "../audio";
import { type EvMarker, eventMarkers } from "../events/markers";
import { livePos } from "../events/rules";
import { defineFeature } from "../features/context";
import { PRIORITY, registerAction } from "../player/actions";
import { escapeHtml } from "../ui/hud";
import { driveOf } from "../sim/vehicle";
import type { SimState } from "../sim/types";
import { Board, SELF, type Warning } from "./board";
import { heardLine, KNOWN, pressLine, thanksLine } from "./lines";
import { TokkaShare } from "./share";
import { doubted, loadLies, remembered, saveLies } from "./trust";
import { decodeTold, encodeTold, TOKKA_QID } from "./wire";

const SEE_M = 90;
const PRESS_GAP_MS = 3000;
const TICK_S = 0.5;
const LINE_S = 5;
const SHARE_AWAY_M = 600;

export default defineFeature("tokkatutka", {
  after: ["net", "events", "profiles"],
  mount(ctx) {
    const net = ctx.get("net");
    const rules = ctx.get("events").rules;
    const board = new Board();
    const share = new TokkaShare(board, (op, data) => net.sendQuest(op, TOKKA_QID, data));
    const deer = ctx.npcs.rideDeer;
    const traffic = ctx.npcs.traffic;
    const spot = { x: 0, z: 0 };
    const herdPos = [0, 0, 0, 0];
    const markers: EvMarker[] = [];
    let line = "";
    let lineT = 0;
    let tickT = 0;
    let pressedAt = -PRESS_GAP_MS;

    const who = () => ctx.get("profiles").playing?.id ?? "";
    const say = (text: string) => {
      line = text;
      lineT = LINE_S;
    };

    const seesReindeer = (x: number, z: number): boolean => {
      let best = deer.nearest(x, z, SEE_M, spot);
      best = ctx.npcs.forest.nearestDeer(x, z, best, spot);
      const herd = traffic.herd;
      for (let i = 0; i < herd.length; i += 2) {
        const d = Math.hypot(herd[i] - x, herd[i + 1] - z);
        if (d >= best) continue;
        best = d;
        spot.x = herd[i];
        spot.z = herd[i + 1];
      }
      return best < SEE_M;
    };

    const press = (s: SimState): void => {
      const now = performance.now();
      if (now - pressedAt < PRESS_GAP_MS) return;
      pressedAt = now;
      const { x, z } = s.player;
      const real = seesReindeer(x, z);
      if (real && board.known(spot.x, spot.z)) return say(KNOWN);
      const before = loadLies(who());
      const after = remembered(before, real);
      saveLies(who(), after);
      const told = { x: real ? spot.x : x, z: real ? spot.z : z, ageS: 0, real, doubted: doubted(real ? before : after) };
      board.put(SELF, "", told, now);
      net.sendQuest("mark", TOKKA_QID, encodeTold(told));
      ring(told.doubted, 0.35);
      say(pressLine(real, before, after));
    };

    const ring = (limp: boolean, gain: number): void => {
      if (limp) audio.play("canClank", null, { gain, pitch: 0.7 });
      else audio.play("herdBell", null, { gain });
    };

    const listen = (s: SimState): void => {
      const h = board.hear(s.player.x, s.player.z);
      if (!h) return;
      say(heardLine(h, escapeHtml(h.w.nick)));
      if (h.what !== "bell") return;
      ring(h.w.doubted, 0.7);
      if (h.w.from > 0) net.sendQuest("done", TOKKA_QID, [h.w.from]);
    };

    const showMarkers = (): void => {
      markers.length = 0;
      for (const w of board.all) if (!w.doubted) markers.push({ x: w.x, z: w.z, icon: "🦌", label: "Reindeer warning", active: false, kind: "hotspot" });
    };

    const tellVillage = (x: number, z: number): void => {
      traffic.warned.length = 0;
      let near: Warning | null = null;
      let nearD = SHARE_AWAY_M;
      for (const w of board.all) {
        const d = Math.hypot(w.x - x, w.z - z);
        if (!w.doubted && d < SHARE_AWAY_M) traffic.warned.push(w.x, w.z);
        if (!w.real || d >= nearD) continue;
        near = w;
        nearD = d;
      }
      deer.called.on = !!near;
      if (near) {
        deer.called.x = near.x;
        deer.called.z = near.z;
      }
    };

    const tick = (s: SimState): void => {
      const now = performance.now();
      board.expire(now);
      if (net.client.isOnline) share.tick(now);
      const h = rules.active(s.time, "herd");
      if (h) livePos(rules.P, h, s.time, herdPos);
      board.setBus(h?.id ?? "", herdPos[0], herdPos[1]);
      const { x, z } = s.player;
      tellVillage(x, z);
      showMarkers();
      if (s.player.mode === "drive" && !s.interior && !s.blackout) listen(s);
    };

    const prevWelcome = net.onWelcome;
    net.onWelcome = (room, resumed) => {
      prevWelcome?.(room, resumed);
      share.welcome(resumed, performance.now());
    };
    ctx.onDispose(
      net.listenQuest(TOKKA_QID, (id, nick, op, raw) => {
        if (id === net.selfId) return;
        const now = performance.now();
        if (op === "join") return share.asked(now);
        if (op === "done") {
          const mine = raw[0] === net.selfId && board.all.some((w) => w.from === SELF);
          if (mine) say(thanksLine(escapeHtml(nick), doubted(loadLies(who()))));
          return;
        }
        const told = op === "mark" || op === "prog" ? decodeTold(raw) : null;
        if (told) board.put(id, nick, told, now);
      }),
    );
    ctx.onDispose(
      registerAction({
        id: "tokkatutka",
        key: "C",
        priority: PRIORITY.drive,
        label: (s) => (ctx.drive.driving(s) ? "Reindeer!" : null),
        run: press,
      }),
    );
    ctx.onPromptOverride((s) => (lineT > 0 && driveOf(s).police?.phase !== "chase" ? line : null));
    ctx.onFrame("afterNpcs", (f) => {
      for (let i = 0; i < markers.length; i++) eventMarkers.push(markers[i]);
      if (f.paused) return;
      lineT = Math.max(0, lineT - f.dt);
      tickT -= f.dt;
      if (tickT > 0) return;
      tickT = TICK_S;
      tick(f.state);
    });
    ctx.debug("tokkatutka", { board, press: () => press(ctx.state()), line: () => (lineT > 0 ? line : "") });
  },
});
