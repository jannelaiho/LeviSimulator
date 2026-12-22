import { audio } from "../audio";
import { type EvMarker, eventMarkers } from "../events/markers";
import { livePos } from "../events/rules";
import { defineFeature } from "../features/context";
import { escapeHtml } from "../ui/hud";
import { driveOf } from "../sim/vehicle";
import type { SimState } from "../sim/types";
import { Board, SELF } from "./board";
import { heardLine, thanksLine, WARNED } from "./lines";
import { byRoad, tellVillage } from "./rules";
import { TokkaShare } from "./share";
import { decodeTold, encodeTold, TOKKA_QID } from "./wire";

const SEE_M = 90;
const TICK_S = 0.5;
const LINE_S = 5;
const AFTER_HORN_S = 0.6;

export default defineFeature("tokkatutka", {
  after: ["net", "events"],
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

    const say = (text: string) => {
      line = text;
      lineT = LINE_S;
    };

    const isNews = (x: number, z: number): boolean => !board.known(x, z) && byRoad(ctx.world.features.roads, x, z);

    const newReindeer = (x: number, z: number): boolean => {
      let best = deer.nearest(x, z, SEE_M, spot, isNews);
      best = ctx.npcs.forest.nearestDeer(x, z, best, spot, isNews);
      const herd = traffic.herd;
      for (let i = 0; i < herd.length; i += 2) {
        const d = Math.hypot(herd[i] - x, herd[i + 1] - z);
        if (d >= best || board.known(herd[i], herd[i + 1])) continue;
        best = d;
        spot.x = herd[i];
        spot.z = herd[i + 1];
      }
      return best < SEE_M;
    };

    ctx.drive.honkListeners.push((v) => {
      if (!newReindeer(v.x, v.z)) return;
      const told = { x: spot.x, z: spot.z, ageS: 0, real: true, doubted: false };
      const w = board.put(SELF, "", told, Date.now());
      if (!net.sendQuest("mark", TOKKA_QID, encodeTold(told))) share.later(w);
      say(WARNED);
      audio.play("herdBell", null, { gain: 0.35, delay: AFTER_HORN_S });
    });

    const listen = (s: SimState): void => {
      const h = board.hear(s.player.x, s.player.z);
      if (!h) return;
      say(heardLine(h, escapeHtml(h.w.nick)));
      if (h.what !== "bell") return;
      if (h.w.doubted) audio.play("canClank", null, { gain: 0.7, pitch: 0.7 });
      else audio.play("herdBell", null, { gain: 0.7 });
      if (h.w.from > 0) share.thank(h.w.from, h.w.doubted);
    };

    const showMarkers = (): void => {
      markers.length = 0;
      for (const w of board.all) if (!w.doubted) markers.push({ x: w.x, z: w.z, icon: "🦌", label: "Reindeer warning", active: false, kind: "hotspot" });
    };

    const tick = (s: SimState): void => {
      const now = Date.now();
      board.expire(now);
      board.forgetIds((id) => net.remotes.map.has(id));
      if (net.client.isOnline) share.tick(now);
      const h = rules.active(s.time, "herd");
      if (h) livePos(rules.P, h, s.time, herdPos);
      board.setBus(h?.id ?? "", herdPos[0], herdPos[1]);
      const { x, z } = s.player;
      tellVillage(board, x, z, traffic.warned, deer.called);
      showMarkers();
      if (s.player.mode === "drive" && !s.interior && !s.blackout) listen(s);
    };

    const prevWelcome = net.onWelcome;
    net.onWelcome = (room, resumed) => {
      prevWelcome?.(room, resumed);
      share.welcome(resumed, Date.now());
    };
    ctx.onDispose(
      net.listenQuest(TOKKA_QID, (id, nick, op, raw) => {
        if (id === net.selfId) return;
        const now = Date.now();
        if (op === "join") return share.asked(now);
        if (op === "done") {
          const mine = raw[0] === net.selfId && board.all.some((w) => w.from === SELF);
          if (mine) say(thanksLine(escapeHtml(nick)));
          return;
        }
        const told = op === "mark" || op === "prog" ? decodeTold(raw) : null;
        if (told) board.put(id, nick, told, now);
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
    ctx.debug("tokkatutka", { board, line: () => (lineT > 0 ? line : "") });
  },
});
