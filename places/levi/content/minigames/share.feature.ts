import type { QuestOp } from "../../../../game/src/net/protocol";
import { type AppContext, defineFeature, type Handles } from "../../../../game/src/features/context";
import { PRIORITY, registerAction } from "../../../../game/src/player/actions";
import type { SimState } from "../../../../game/src/sim";
import type { IceFishing } from "./iceFishing";
import type { Molkky } from "./molkky";
import { escapeHtml } from "../../../../game/src/ui/escapeHtml.ts";
import {
  FISH_ORDER,
  FISH_SEE_M,
  FRIEND_SEAT0,
  GAME_LOST_S,
  givesUpPitch,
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
} from "../../../../game/src/minigames/molkkyWire";

const RETRY_MAX = 4;
const ASK_S = 4;

type Net = Handles["net"];
/** a guest's own throw until its result is heard, with the seat's score before it */
type OwnThrow = { data: number[]; at: number; score: number; misses: number };
type Link = ReturnType<typeof createLink>;

/** a throw the host has not answered for this long never reached it */
const RESEND_S = 8;
/** how long a player whose own connection is away keeps their place in a friend's game; the room holds their id a little longer */
const AWAY_S = 25;
/** the result of a finished game is told again this often, for as long as a friend may be away */
const RESULT_EVERY_S = 5;
/** a friend who asks for the seat they have and leaves at once got the stake back; one who only leaves has given it up */
const REFUND_S = 2;

const now = (): number => performance.now() / 1000;
/** goes on while a phone sleeps, unlike performance.now() */
const wallNow = (): number => Date.now() / 1000;

function createLink(ctx: AppContext, net: Net, molkky: Molkky, ice: IceFishing) {
  const online = (): boolean => net.client.isOnline && net.selfId > 0;
  return {
    ctx,
    net,
    molkky,
    ice,
    follow: new MolkkyFollow(() => (online() ? net.selfId : 0)),
    retry: [] as [QuestOp, string, (number | string)[]][],
    run: 0,
    lastOpen: -99,
    askedHost: 0,
    askedRun: 0,
    askedT: -99,
    opens: 0,
    awayAt: 0,
    id: 0,
    mine: null as OwnThrow | null,
    /** the friend's game we took our stake back from while the host could not hear it */
    unpaid: 0,
    result: null as { data: (number | string)[]; next: number; until: number } | null,
    stakes: {
      run: 0,
      asked: new Map<number, number>(),
      left: new Map<number, "refunded" | "forfeited">(),
      playing: new Set<number>(),
      quitUnheard: new Set<number>(),
    },
    /** we were offline and have not heard the host since */
    missed: false,
    hostNick: "",
    /** when the friends last heard our game, by the wall clock */
    toldAt: 0,
  };
}

function online(w: Link): boolean {
  return w.net.client.isOnline && w.net.selfId > 0;
}

function send(w: Link, op: QuestOp, qid: string, data: (number | string)[]): void {
  if (!online(w)) return;
  if (!w.net.sendQuest(op, qid, data) && w.retry.length < RETRY_MAX) w.retry.push([op, qid, data]);
}

function nickOf(w: Link, id: number): string {
  return w.net.remotes.map.get(id)?.nick || "A friend";
}

function names(w: Link, g: HeardGame): string[] {
  return [nickOf(w, g.host), "", "", ...g.friends.map((f) => (f ? nickOf(w, f) : ""))];
}

function distToPitch(w: Link, x: number, z: number): number {
  const st = w.molkky.site;
  return st ? Math.hypot(st.x - x, st.z - z) : Infinity;
}

function sendOpen(w: Link): void {
  const g = w.molkky.seatsNow();
  w.lastOpen = now();
  if (online(w)) w.toldAt = wallNow();
  send(w, "open", MOLKKY_QID, [w.net.selfId, w.run, g.bet, g.turn, packSeats(g.seats), g.friends[0], g.friends[1]]);
  // someone who starts watching partway through sees the pins where they are, not freshly set up
  if (w.opens++ % 3 === 1 && w.molkky.phase !== "fly" && w.molkky.phase !== "settle")
    send(w, "prog", MOLKKY_QID, [w.net.selfId, w.run, ...packPins(w.molkky.pinsNow())]);
}

function installMolkkyShare(w: Link): void {
  w.molkky.share = {
    opened: () => {
      w.lastOpen = -99;
    },
    threw: (seat, yaw, power, from) => {
      const g = w.follow.game;
      const head = w.molkky.guest && g ? [g.host, g.run] : w.run ? [w.net.selfId, w.run] : null;
      if (!head) return;
      const data = [...head, seat, Math.round(yaw * 1000), Math.round(power * 1000), Math.round(from.x * 100), Math.round(from.z * 100)];
      const own = w.molkky.guest && g ? g.seats[seat] : null;
      w.mine = own ? { data, at: now(), score: own.score, misses: own.misses } : null;
      send(w, "mark", MOLKKY_QID, data);
    },
    resolved: (seat, next, winner, pts) => {
      if (!w.run) return;
      const [a, b] = packPins(w.molkky.pinsNow());
      const g = w.molkky.seatsNow();
      const data = [w.net.selfId || w.id, w.run, seat, a, b, packSeats(g.seats), resultCode(next, winner), pts];
      send(w, "done", MOLKKY_QID, data);
      if (online(w)) w.toldAt = wallNow();
      const t = now();
      if (winner !== -1 && (g.friends[0] || g.friends[1])) w.result = { data, next: t + RESULT_EVERY_S, until: t + AWAY_S + RESULT_EVERY_S };
    },
    ended: () => {
      const g = w.follow.game;
      if (w.molkky.guest && g) send(w, "leave", MOLKKY_QID, [g.host, g.run]);
      else if (w.run) send(w, "leave", MOLKKY_QID, [w.net.selfId, w.run]);
      w.run = 0;
    },
    staked: (friend) => {
      const { left, quitUnheard } = w.stakes;
      const how = left.get(friend) ?? (quitUnheard.has(friend) ? "forfeited" : undefined);
      if (how) return how === "forfeited";
      const friendsGaveUp = w.molkky.hosting && wallNow() - w.toldAt >= GAME_LOST_S;
      return !friendsGaveUp && w.net.remotes.map.has(friend);
    },
  };
}

function installIceShare(w: Link): void {
  w.ice.share = {
    sat: (x, z) => send(w, "mark", ICEFISH_QID, [Math.round(x * 100), Math.round(z * 100)]),
    caught: (x, z, sp, kg) => send(w, "done", ICEFISH_QID, [Math.round(x * 100), Math.round(z * 100), FISH_ORDER.indexOf(sp), Math.round(kg * 1000)]),
  };
}

function toMyGame(w: Link, id: number, nick: string, op: string, data: unknown[]): void {
  if (!w.molkky.hosting) return;
  const seat = 3 + w.molkky.seatsNow().friends.indexOf(id);
  if (op === "join") {
    const c = w.net.remotes.map.get(id)?.cur;
    if (c && !c.interior && distToPitch(w, c.x, c.z) <= JOIN_M * 1.5) w.molkky.addFriend(id, nick || nickOf(w, id));
  } else if (op === "mark" && seat >= 3 && data[2] === seat && data.length === 7) {
    const [yaw, power, x, z] = data.slice(3) as number[];
    w.molkky.remoteThrow(seat, yaw / 1000, Math.max(0, Math.min(1, power / 1000)), x / 100, z / 100);
  } else if (op === "leave" && seat >= 3) w.molkky.friendGone(seat, true);
}

/** Sends a lost throw again; true when the throw did count but the whole round after it was missed, so it is our turn anew. */
function missedRound(w: Link, g: HeardGame): boolean {
  const o = w.mine;
  if (!o || w.molkky.phase !== "wait") return false;
  const seat = g.seats[o.data[2]];
  const answered = !seat || seat.score !== o.score || seat.misses !== o.misses;
  if (o.data[0] !== g.host || o.data[1] !== g.run || g.turn !== o.data[2] || answered) {
    w.mine = null;
    return answered && !seat?.out;
  }
  if (now() - o.at >= RESEND_S) {
    o.at = now();
    send(w, "mark", MOLKKY_QID, o.data);
  }
  return false;
}

function leaveUnpaid(w: Link, g: HeardGame): void {
  send(w, "join", MOLKKY_QID, [g.host, g.run]);
  send(w, "leave", MOLKKY_QID, [g.host, g.run]);
}

function stakesOf(w: Link, run: number): Link["stakes"] {
  const st = w.stakes;
  if (st.run !== run) {
    st.run = run;
    st.asked.clear();
    st.left.clear();
    st.playing.clear();
    st.quitUnheard.clear();
  }
  return st;
}

/**
 * A friend who was in the room and goes out while we are offline has most likely quit: we only missed their goodbye.
 * Not one with two misses, whom the third puts out with the stake still theirs to take back.
 */
function noteOuts(w: Link, g: HeardGame): void {
  const st = stakesOf(w, g.run);
  g.friends.forEach((id, i) => {
    if (!id) return;
    const seat = g.seats[FRIEND_SEAT0 + i];
    const was = st.playing.delete(id);
    if (seat && !seat.out) {
      if (seat.misses < 2 && w.net.remotes.map.has(id)) st.playing.add(id);
    } else if (was && w.missed) st.quitUnheard.add(id);
  });
  w.missed = false;
}

/** A host who lost the connection may come back under another number: it is still the same game. */
function followRenumberedHost(w: Link, id: number, nick: string, data: unknown[]): void {
  const g = w.follow.game;
  if (!g || data[0] !== id || data[1] !== g.run) return;
  if (id !== g.host && nick === w.hostNick) {
    g.host = id;
    if (w.mine) w.mine.data[0] = id;
  }
}

function noteStake(w: Link, id: number, op: string, data: unknown[]): void {
  const g = w.follow.game;
  const [host, run, friends] = w.molkky.hosting ? [w.net.selfId, w.run, w.molkky.seatsNow().friends] : [g?.host, g?.run, g?.friends];
  if (!run || data[0] !== host || data[1] !== run) return;
  const st = stakesOf(w, run);
  if (id === data[0] || (op !== "join" && op !== "leave") || st.left.has(id)) return;
  if (op === "join") {
    if (friends?.includes(id)) st.asked.set(id, now());
  } else st.left.set(id, now() - (st.asked.get(id) ?? -99) < REFUND_S ? "refunded" : "forfeited");
}

function tellResult(w: Link, t: number): void {
  const r = w.result;
  if (!r || t < r.next) return;
  r.data[0] = w.net.selfId;
  r.next = t + RESULT_EVERY_S;
  send(w, "done", MOLKKY_QID, r.data);
  send(w, "leave", MOLKKY_QID, [r.data[0], r.data[1]]);
  if (t >= r.until) w.result = null;
}

function onMolkky(w: Link, id: number, nick: string, op: string, data: unknown[]): void {
  if (id === w.net.selfId) return;
  followRenumberedHost(w, id, nick, data);
  noteStake(w, id, op, data);
  if (data[0] === w.net.selfId) return w.run && data[1] === w.run ? toMyGame(w, id, nick, op, data) : undefined;
  const before = w.follow.game;
  // a game is announced by a host standing at the pitch, so nobody can fake one from across the map
  const hc = op === "open" ? w.net.remotes.map.get(id)?.cur : null;
  if (op === "open" && (!hc || hc.interior || distToPitch(w, hc.x, hc.z) > JOIN_M * 2)) return;
  const m = w.follow.onMsg(id, op, data, now());
  if (!m) return;
  if ((m.op === "open" || m.op === "done") && w.follow.game && !w.molkky.hosting) noteOuts(w, w.follow.game);
  const p = w.ctx.state().player;
  // a host plays only its own game; another game's throws and results are not for it
  const near = distToPitch(w, p.x, p.z) <= WATCH_M && !w.molkky.hosting;
  switch (m.op) {
    case "open": {
      const g = m.game;
      w.hostNick = nick;
      if (w.molkky.hosting && givesUpPitch(w.net.selfId, w.molkky.seatsNow(), g)) w.molkky.giveUpPitch();
      w.molkky.othersGame(true, !before || before.host !== g.host || before.run !== g.run);
      if (w.molkky.guest) w.molkky.guestRoster(g, names(w, g), missedRound(w, g));
      else if (w.askedHost === g.host && w.askedRun === g.run && w.follow.mySeat() >= 0) {
        w.askedHost = w.askedRun = 0;
        if (w.molkky.active || distToPitch(w, p.x, p.z) > JOIN_M * 1.5 || !w.molkky.joinGame(g, w.follow.mySeat(), names(w, g))) leaveUnpaid(w, g);
      } else if (w.unpaid === g.run && w.follow.mySeat() >= 0) {
        leaveUnpaid(w, g);
        w.unpaid = 0;
      } else if (w.follow.keepsMySeat()) send(w, "leave", MOLKKY_QID, [g.host, g.run]);
      return;
    }
    case "prog":
      if (near) w.molkky.remotePins(m.pins);
      return;
    case "mark":
      if (near || w.molkky.guest) w.molkky.remoteThrow(m.seat, m.yaw, m.power, m.x, m.z);
      return;
    case "done":
      if (m.seat === w.mine?.data[2]) w.mine = null;
      if (near || w.molkky.guest) w.molkky.remoteResult(m);
      return;
    case "leave":
      if (m.who !== before?.host) return;
      w.molkky.hostGone();
      w.molkky.othersGame(false, false);
      return;
  }
}

function onFish(w: Link, id: number, op: string, data: unknown[]): void {
  const [xc, zc, sp, g] = data as number[];
  if (id === w.net.selfId || typeof xc !== "number" || typeof zc !== "number") return;
  const x = xc / 100,
    z = zc / 100;
  const s = w.ctx.state();
  if (s.interior || Math.hypot(s.player.x - x, s.player.z - z) > FISH_SEE_M) return;
  if (op === "mark" && data.length === 2) w.ice.remoteHole(x, z);
  else if (op === "done" && data.length === 4 && FISH_ORDER[sp] && typeof g === "number" && g > 0)
    w.ice.remoteCatch(x, z, FISH_ORDER[sp], g / 1000, w.net.remotes.map.get(id)?.cur?.yaw ?? 0);
}

function joinable(w: Link, s: SimState): HeardGame | null {
  const g = w.follow.game;
  const p = s.player;
  if (!g || !online(w) || w.molkky.active || s.interior || p.mode !== "walk" || distToPitch(w, p.x, p.z) > JOIN_M) return null;
  if (g.friends.includes(w.net.selfId) || !g.friends.includes(0) || s.stats.money < g.bet) return null;
  return g;
}

function label(w: Link, s: SimState): string | null {
  const g = joinable(w, s);
  if (!g) return null;
  if (w.askedHost === g.host && now() - w.askedT < ASK_S) return "Asking to join…";
  return `Join ${escapeHtml(nickOf(w, g.host))}'s mölkky game${g.bet ? ` (€${g.bet} stake)` : ""}`;
}

function join(w: Link, s: SimState): void {
  const g = joinable(w, s);
  if (!g || (w.askedHost === g.host && now() - w.askedT < ASK_S)) return;
  w.askedHost = g.host;
  w.askedRun = g.run;
  w.askedT = now();
  send(w, "join", MOLKKY_QID, [g.host, g.run]);
}

function dropGame(w: Link, t: number): void {
  const g = w.follow.game;
  if (!w.follow.expire(t)) return;
  w.mine = null;
  if (w.molkky.hostGone() && g) w.unpaid = g.run;
  w.molkky.othersGame(false, false);
}

function frame(w: Link): void {
  while (w.retry.length && w.net.sendQuest(w.retry[0][0], w.retry[0][1], w.retry[0][2])) w.retry.shift();
  const t = now();
  if (!online(w)) {
    const wall = wallNow();
    w.awayAt ||= wall;
    w.missed = true;
    if (wall - w.awayAt >= AWAY_S) dropGame(w, Infinity);
    return;
  }
  if (w.awayAt) {
    w.awayAt = 0;
    // the host knows us by our id: back under another one, the seat is no longer ours
    if (!w.net.resumed || w.net.selfId !== w.id) dropGame(w, Infinity);
    else {
      if (w.follow.game) w.follow.game.heard = t;
      if (w.mine) w.mine.at = -Infinity;
    }
  }
  w.id = w.net.selfId;
  tellResult(w, t);
  if (w.molkky.hosting) {
    if (!w.run) w.run = 1 + Math.floor(Math.random() * 999_999);
    if (t - w.lastOpen >= OPEN_EVERY_S) sendOpen(w);
  } else if (w.run) w.run = 0;
  // not heard for a while: a friend's game is over for us, with the stake back
  dropGame(w, t);
}

function wire(ctx: AppContext, net: Net, molkky: Molkky, ice: IceFishing) {
  const w = createLink(ctx, net, molkky, ice);
  installMolkkyShare(w);
  installIceShare(w);
  return {
    onMolkky: (id: number, nick: string, op: string, data: unknown[]): void => onMolkky(w, id, nick, op, data),
    onFish: (id: number, op: string, data: unknown[]): void => onFish(w, id, op, data),
    label: (s: SimState): string | null => label(w, s),
    join: (s: SimState): void => join(w, s),
    frame: (): void => frame(w),
    dispose: (): void => {
      molkky.share = null;
      ice.share = null;
    },
    follow: w.follow,
  };
}

export default defineFeature("minigameShare", {
  after: ["minigames", "net", "quests"],
  mount(ctx) {
    const net = ctx.get("net");
    // the games load in their own chunk: until then nothing is played, so there is nothing to share
    let link: ReturnType<typeof wire> | null = null;
    ctx.get("minigames").whenLoaded((molkky, ice) => (link = wire(ctx, net, molkky, ice)));
    const stopMolkky = net.listenQuest(MOLKKY_QID, (id, nick, op, data) => link?.onMolkky(id, nick, op, data));
    const stopFish = net.listenQuest(ICEFISH_QID, (id, _nick, op, data) => link?.onFish(id, op, data));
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
      stopMolkky();
      stopFish();
      link?.dispose();
    });
    ctx.debug("minigameShare", { link: () => link });
  },
});
