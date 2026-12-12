/**
 * The village minigames seen and joined by other players (messages in molkkyWire.ts). Mölkky: whoever starts a game
 * hosts it and tells the room about it; players near the pitch see the throws and where the pins end up, and one at
 * the pitch can take a friend's seat (E). Ice fishing: a player's hole appears on others' ice when they sit down,
 * and a fish they land flops beside it while they call out what it is.
 */
import { defineFeature } from "../features/context";
import { MINIGAME_SHARE_ENABLED } from "../flags";
import { PRIORITY, registerAction } from "../player/actions";
import type { SimState } from "../sim";
import type { IceFishing } from "./iceFishing";
import type { Molkky } from "./molkky";
import { escapeHtml } from "../ui/hud";
import {
  FISH_ORDER,
  FISH_SEE_M,
  ICEFISH_QID,
  JOIN_M,
  MOLKKY_QID,
  MolkkyFollow,
  OPEN_EVERY_S,
  packPins,
  packSeats,
  resultCode,
  WATCH_M,
  type HeardGame,
} from "./molkkyWire";

/** messages the relay budget turned away wait this many at most for the next frame */
const RETRY_MAX = 4;
const ASK_S = 4;

export default defineFeature(
  "minigameShare",
  MINIGAME_SHARE_ENABLED && {
    // the quests set net.onQuest without chaining, so this wraps it after them
    after: ["minigames", "net", "quests"],
    mount(ctx) {
      const net = ctx.get("net");
      // the games load in their own chunk: until then nothing is played, so there is nothing to share
      let link: ReturnType<typeof wire> | null = null;
      ctx.get("minigames").whenLoaded((molkky, ice) => (link = wire(molkky, ice)));
      const prevQ = net.onQuest;
      net.onQuest = (id, nick, op, qid, data) => {
        if (qid === MOLKKY_QID) link?.onMolkky(id, nick, op, data);
        else if (qid === ICEFISH_QID) link?.onFish(id, op, data);
        else prevQ?.(id, nick, op, qid, data);
      };
      const offJoin = registerAction({
        id: "outgames:molkkyJoin",
        priority: PRIORITY.talk - 3,
        focus: "static",
        label: (s) => link?.label(s) ?? null,
        run: (s) => link?.join(s),
      });
      ctx.onFrame("afterVehicles", () => link?.frame());
      ctx.onDispose(() => {
        offJoin();
        link?.dispose();
      });
      ctx.debug("minigameShare", { link: () => link });

      function wire(molkky: Molkky, ice: IceFishing) {
        const now = (): number => performance.now() / 1000;
        const online = (): boolean => net.client.isOnline && net.selfId > 0;
        const follow = new MolkkyFollow(() => (online() ? net.selfId : 0));
        const retry: [string, string, (number | string)[]][] = [];
        const send = (op: string, qid: string, data: (number | string)[]): void => {
          if (!online()) return;
          if (!net.sendQuest(op, qid, data) && retry.length < RETRY_MAX) retry.push([op, qid, data]);
        };

        let run = 0;
        let lastOpen = -99;
        let askedHost = 0;
        let askedRun = 0;
        let askedT = -99;
        const nickOf = (id: number): string => net.remotes.map.get(id)?.nick || "A friend";
        const names = (g: HeardGame): string[] => [nickOf(g.host), "", "", ...g.friends.map((f) => (f ? nickOf(f) : ""))];
        const distToPitch = (x: number, z: number): number => {
          const st = molkky.site;
          return st ? Math.hypot(st.x - x, st.z - z) : Infinity;
        };
        let opens = 0;
        const sendOpen = (): void => {
          const g = molkky.seatsNow();
          lastOpen = now();
          send("open", MOLKKY_QID, [net.selfId, run, g.bet, g.turn, packSeats(g.seats), g.friends[0], g.friends[1]]);
          // someone who starts watching partway through sees the pins where they are, not freshly set up
          if (opens++ % 3 === 1 && molkky.phase !== "fly" && molkky.phase !== "settle")
            send("prog", MOLKKY_QID, [net.selfId, run, ...packPins(molkky.pinsNow())]);
        };

        molkky.share = {
          opened: () => {
            lastOpen = -99;
          },
          threw: (seat, yaw, power, from) => {
            const g = follow.game;
            const head = molkky.guest && g ? [g.host, g.run] : run ? [net.selfId, run] : null;
            if (head)
              send("mark", MOLKKY_QID, [...head, seat, Math.round(yaw * 1000), Math.round(power * 1000), Math.round(from.x * 100), Math.round(from.z * 100)]);
          },
          resolved: (seat, next, winner, pts) => {
            if (!run) return;
            const [a, b] = packPins(molkky.pinsNow());
            send("done", MOLKKY_QID, [net.selfId, run, seat, a, b, packSeats(molkky.seatsNow().seats), resultCode(next, winner), pts]);
          },
          ended: () => {
            const g = follow.game;
            if (molkky.guest && g) send("leave", MOLKKY_QID, [g.host, g.run]);
            else if (run) send("leave", MOLKKY_QID, [net.selfId, run]);
            run = 0;
          },
        };

        ice.share = {
          sat: (x, z) => send("mark", ICEFISH_QID, [Math.round(x * 100), Math.round(z * 100)]),
          caught: (x, z, sp, kg) => send("done", ICEFISH_QID, [Math.round(x * 100), Math.round(z * 100), FISH_ORDER.indexOf(sp), Math.round(kg * 1000)]),
        };

        /** a message to the game this player hosts: a join, a friend's throw, a friend leaving */
        const toMyGame = (id: number, nick: string, op: string, data: unknown[]): void => {
          if (!molkky.hosting) return;
          const seat = 3 + molkky.seatsNow().friends.indexOf(id);
          if (op === "join") {
            const c = net.remotes.map.get(id)?.cur;
            if (c && !c.interior && distToPitch(c.x, c.z) <= JOIN_M * 1.5) molkky.addFriend(id, nick || nickOf(id));
          } else if (op === "mark" && seat >= 3 && data[2] === seat && data.length === 7) {
            const [yaw, power, x, z] = data.slice(3) as number[];
            molkky.remoteThrow(seat, yaw / 1000, Math.max(0, Math.min(1, power / 1000)), x / 100, z / 100);
          } else if (op === "leave" && seat >= 3) molkky.friendGone(seat, true);
        };

        const onMolkky = (id: number, nick: string, op: string, data: unknown[]): void => {
          if (id === net.selfId) return;
          if (data[0] === net.selfId) return run && data[1] === run ? toMyGame(id, nick, op, data) : undefined;
          const before = follow.game;
          // a game is announced by a host standing at the pitch, so nobody can fake one from across the map
          const hc = op === "open" ? net.remotes.map.get(id)?.cur : null;
          if (op === "open" && (!hc || hc.interior || distToPitch(hc.x, hc.z) > JOIN_M * 2)) return;
          const m = follow.onMsg(id, op, data, now());
          if (!m) return;
          const p = ctx.state().player;
          // a host plays only its own game; another game's throws and results are not for it
          const near = distToPitch(p.x, p.z) <= WATCH_M && !molkky.hosting;
          switch (m.op) {
            case "open": {
              const g = m.game;
              molkky.othersGame(true, !before || before.host !== g.host || before.run !== g.run);
              if (molkky.guest) molkky.guestRoster(g, names(g));
              else if (askedHost === g.host && askedRun === g.run && follow.mySeat() >= 0) {
                askedHost = askedRun = 0;
                if (molkky.active || distToPitch(p.x, p.z) > JOIN_M * 1.5 || !molkky.joinGame(g, follow.mySeat(), names(g)))
                  send("leave", MOLKKY_QID, [g.host, g.run]);
              }
              return;
            }
            case "prog":
              if (near) molkky.remotePins(m.pins);
              return;
            case "mark":
              if (near || molkky.guest) molkky.remoteThrow(m.seat, m.yaw, m.power, m.x, m.z);
              return;
            case "done":
              if (near || molkky.guest) molkky.remoteResult(m);
              return;
            case "leave":
              if (m.who !== before?.host) return;
              molkky.hostGone();
              molkky.othersGame(false, false);
              return;
          }
        };

        const onFish = (id: number, op: string, data: unknown[]): void => {
          const [xc, zc, sp, g] = data as number[];
          if (id === net.selfId || typeof xc !== "number" || typeof zc !== "number") return;
          const x = xc / 100,
            z = zc / 100;
          const s = ctx.state();
          if (s.interior || Math.hypot(s.player.x - x, s.player.z - z) > FISH_SEE_M) return;
          if (op === "mark" && data.length === 2) ice.remoteHole(x, z);
          else if (op === "done" && data.length === 4 && FISH_ORDER[sp] && typeof g === "number" && g > 0)
            ice.remoteCatch(x, z, FISH_ORDER[sp], g / 1000, net.remotes.map.get(id)?.cur?.yaw ?? 0);
        };

        /** the game E would join: someone else's at the pitch, with a seat free, that we can pay into */
        const joinable = (s: SimState): HeardGame | null => {
          const g = follow.game;
          const p = s.player;
          if (!g || !online() || molkky.active || s.interior || p.mode !== "walk" || distToPitch(p.x, p.z) > JOIN_M) return null;
          if (g.friends.includes(net.selfId) || !g.friends.includes(0) || s.stats.money < g.bet) return null;
          return g;
        };
        const label = (s: SimState): string | null => {
          const g = joinable(s);
          if (!g) return null;
          if (askedHost === g.host && now() - askedT < ASK_S) return "Asking to join…";
          return `Join ${escapeHtml(nickOf(g.host))}'s mölkky game${g.bet ? ` (€${g.bet} stake)` : ""}`;
        };
        const join = (s: SimState): void => {
          const g = joinable(s);
          if (!g || (askedHost === g.host && now() - askedT < ASK_S)) return;
          askedHost = g.host;
          askedRun = g.run;
          askedT = now();
          send("join", MOLKKY_QID, [g.host, g.run]);
        };

        const frame = (): void => {
          while (retry.length && net.sendQuest(retry[0][0], retry[0][1], retry[0][2])) retry.shift();
          if (!online()) {
            // our own connection dropped: a friend's game is over for us, with the stake back
            if (follow.game && follow.expire(Infinity)) {
              molkky.hostGone();
              molkky.othersGame(false, false);
            }
            return;
          }
          const t = now();
          if (molkky.hosting) {
            if (!run) run = 1 + Math.floor(Math.random() * 999_999);
            if (t - lastOpen >= OPEN_EVERY_S) sendOpen();
          } else if (run) run = 0;
          if (follow.expire(t)) {
            molkky.hostGone();
            molkky.othersGame(false, false);
          }
        };
        const dispose = (): void => {
          molkky.share = null;
          ice.share = null;
        };
        return { onMolkky, onFish, label, join, frame, dispose, follow };
      }
    },
  },
);
