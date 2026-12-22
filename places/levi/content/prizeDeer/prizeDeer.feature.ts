import { audio } from "../../../../game/src/audio";
import { type EvMarker, eventMarkers } from "../../../../game/src/events/markers";
import { type AppContext, defineFeature } from "../../../../game/src/features/context";
import { mountFromWire, NICK_MAX } from "../../../../game/src/net/protocol";
import { PRIORITY, registerAction } from "../../../../game/src/player/actions";
import { PrizeDeerLink } from "../../../../game/src/prizeDeer/link";
import { cleanDeerName, cleanPrizeDeer } from "../../../../game/src/prizeDeer/rules";
import { PRIZE_DEER_QID, type WireDeer } from "../../../../game/src/prizeDeer/wire";
import type { SimState } from "../../../../game/src/sim/types";
import type { SocialPlace } from "../../../../game/src/social";
import { TOUCH } from "../../../../game/src/ui/device";
import type { Boarder } from "../tours";
import { HERDER } from "../tours/defs";
import { PADDOCK_R } from "../tours/paddock";
import { BOARDS, Boards, type BoardText } from "./boards";

const FARM_M = 160;
const BOARD_REACH_M = 2.2;
const PET_REACH_M = 2.3;
const INVITE_M = 30;
const CHECK_S = 0.5;
const LINE_S = 5;
const PET_S = 4;
const PET_FUN = 2;
const PET_FUN_GAP_S = 60;

const ASK = `A name for your reindeer${TOUCH ? "" : "  (Enter done · Esc cancel)"}`;
const WON = "And you won a reindeer. It lives at the safari farm, and it needs a name.";

const PETTED = [
  "leans on you. That is ninety kilos of leaning.",
  "checks your pockets for lichen, finds none, and lets you stay anyway.",
  "closes its eyes. A little snow falls off its back and into your sleeve.",
  "breathes on your glove. It smells of moss and old hay.",
];

interface Resident extends Boarder {
  id: number;
  owner: string;
  mark: number;
  petLabel: string;
  petAt: number;
}

const MINE = 0;

function resident(id: number, at: { x: number; z: number }, slot: number): Resident {
  const a = slot * 2.4 + 0.3;
  const r = 2 + ((slot * 1.7) % 6);
  return {
    x: at.x + Math.cos(a) * r,
    z: at.z + Math.sin(a) * r,
    yaw: a * 2,
    v: 0,
    phase: slot * 1.3,
    graze: 0,
    tx: 0,
    tz: 0,
    t: slot * 1.1,
    fed: true,
    spook: 0,
    eatT: 0,
    name: "",
    tint: 0,
    scale: 1,
    mine: id === MINE,
    id,
    owner: "",
    mark: 0,
    petLabel: "",
    petAt: -Infinity,
  };
}

function mountPrizeDeer(ctx: AppContext) {
  const tours = ctx.get("tours");
  const net = ctx.get("net");
  const social = ctx.get("social");
  const rules = ctx.get("events").rules;
  const paddock = tours.sites.reindeer.paddock;
  const residents = tours.boarders as Resident[];
  const now = (): number => performance.now() / 1000;
  let boards: Boards | null = null;
  let state: SimState | null = null;
  let saved = "";
  let checkT = 0;
  let line = "";
  let lineT = 0;

  const link = new PrizeDeerLink({
    online: () => net.client.isOnline,
    self: () => net.selfId,
    room: () => net.client.room,
    present: (id) => net.remotes.map.has(id),
    send: (op, data) => net.sendQuest(op, PRIZE_DEER_QID, data),
    random: Math.random,
  });

  const say = (text: string): void => {
    line = text;
    lineT = LINE_S;
  };

  const farmDistance = (s: SimState): number => Math.hypot(s.player.x - paddock.x, s.player.z - paddock.z);

  const mine = (s: SimState): WireDeer | null => {
    const d = s.prizeDeer;
    return d?.name ? { name: d.name, tint: d.tint, mark: d.mark } : null;
  };

  const place = (id: number, owner: string, d: WireDeer): void => {
    let r = residents.find((q) => q.id === id);
    if (!r) {
      r = resident(id, paddock, residents.length);
      if (id === MINE) residents.unshift(r);
      else residents.push(r);
      if (residents.length > BOARDS) residents.pop();
    }
    Object.assign(r, { owner, name: d.name, tint: d.tint, mark: d.mark, scale: 0.9 + (d.mark % 6) * 0.025, petLabel: `Pet ${d.name}` });
  };

  const settle = (s: SimState): void => {
    const own = s.prizeDeer;
    if (own) place(MINE, net.id.nick, { name: own.name ?? "", tint: own.tint, mark: own.mark });
    for (const [id, d] of link.others) {
      const r = net.remotes.map.get(id);
      if (!r || social.isMuted(id)) continue;
      if (residents.length < BOARDS || residents.some((q) => q.id === id)) place(id, r.nick, d);
    }
    for (let i = residents.length - 1; i >= 0; i--) {
      const { id, ridden } = residents[i];
      const stays = id === MINE ? !!own || ridden : link.others.has(id) && net.remotes.map.has(id) && !social.isMuted(id);
      if (!stays) residents.splice(i, 1);
    }
  };

  const paintBoards = (): void => {
    if (!residents.length) return boards?.show([]);
    if (!boards) {
      boards = new Boards(paddock, (x, z) => ctx.world.heightAt(x, z));
      ctx.scene.add(boards.mesh);
    }
    boards.show(residents.map((r): BoardText => ({ name: r.name || null, owner: r.owner, mark: r.mark })));
  };

  /** Another player who rides off on their reindeer takes it out of the paddock here too. */
  const followRiders = (): void => {
    for (const r of residents) {
      if (r.mine) continue;
      const c = net.remotes.map.get(r.id)?.cur;
      const mount = c && c.mode === "walk" && c.veh === 0 ? mountFromWire(c.vcol) : null;
      r.ridden = !!mount && mount.tint === r.tint && Math.abs(mount.scale - r.scale) < 0.013;
    }
  };

  const bringHome = (s: SimState): void => {
    for (const r of residents) {
      if (!r.out || r.ridden || Math.hypot(r.x - s.player.x, r.z - s.player.z) < FARM_M) continue;
      Object.assign(r, { x: paddock.x + 4, z: paddock.z, out: false });
    }
  };

  const check = (s: SimState): void => {
    link.tick(now(), mine(s), farmDistance(s) < FARM_M);
    settle(s);
    paintBoards();
    followRiders();
    bringHome(s);
  };

  const ownBoard = (s: SimState): { x: number; z: number } | null => (s.prizeDeer && residents[0]?.mine ? (boards?.spots[0] ?? null) : null);

  const rename = (s: SimState): void => {
    net.ask(ASK, s.prizeDeer?.name ?? "", NICK_MAX, (text) => {
      const name = cleanDeerName(text);
      if (!name) return say("A name needs two letters or more. Even a reindeer has standards.");
      const first = !ctx.state().prizeDeer?.name;
      ctx.push({ type: "prizeDeer", cmd: { a: "name", name } });
      audio.play("thump", { ...paddock, y: ctx.world.heightAt(paddock.x, paddock.z) }, { gain: 0.5, pitch: 1.6 });
      say(
        first
          ? `${HERDER} burns "${name}" into the board, one letter at a time. ${name} tries to eat the board.`
          : `${HERDER} turns the board over and burns "${name}" on the other side.`,
      );
    });
  };

  const petted = (s: SimState): Resident | null => {
    const p = s.player;
    if (p.mode !== "walk") return null;
    let best: Resident | null = null;
    let reach = PET_REACH_M;
    for (const r of residents) {
      if (r.mine || r.ridden || r.out || r.eatT > 0) continue;
      const d = Math.hypot(r.x - p.x, r.z - p.z);
      if (d < reach) {
        reach = d;
        best = r;
      }
    }
    return best;
  };

  ctx.onDispose(
    registerAction({
      id: "prizedeer:board",
      priority: PRIORITY.talk + 5,
      focus: "static",
      label: (s) => {
        const at = ownBoard(s);
        if (!at || (s.player.mode !== "walk" && s.player.mode !== "ski") || Math.hypot(at.x - s.player.x, at.z - s.player.z) > BOARD_REACH_M) return null;
        return s.prizeDeer?.name ? "Change the name on the board" : "Name your reindeer";
      },
      at: ownBoard,
      run: rename,
    }),
  );
  ctx.onDispose(
    registerAction({
      id: "prizedeer:pet",
      priority: PRIORITY.talk + 4,
      focus: "mobile",
      label: (s) => petted(s)?.petLabel ?? null,
      at: petted,
      run: (s) => {
        const r = petted(s);
        if (!r) return;
        r.eatT = PET_S;
        if (now() - r.petAt > PET_FUN_GAP_S) s.stats.fun += PET_FUN;
        r.petAt = now();
        say(`${r.name} ${PETTED[Math.floor(Math.random() * PETTED.length)]}`);
      },
    }),
  );

  rules.onSlalomWin = (s) => {
    if (s.prizeDeer) return null;
    ctx.push({ type: "prizeDeer", cmd: { a: "win" } });
    return WON;
  };

  ctx.onDispose(net.listenQuest(PRIZE_DEER_QID, (id, _nick, op, data) => link.hear(id, op, data, now())));

  const visit: SocialPlace = { act: "meet", x: paddock.x + PADDOCK_R + 3, z: paddock.z, interior: "", label: "", need: 0 };
  social.addPlace((s) => {
    const name = s.prizeDeer?.name;
    if (!name || s.interior || farmDistance(s) > INVITE_M) return null;
    visit.label = `Meet ${name} the reindeer`;
    return visit;
  });

  const marker: EvMarker = { x: paddock.x + PADDOCK_R + 1, z: paddock.z, icon: "🦌", label: "Your reindeer needs a name", active: true, kind: "quest" };

  const saveKey = (s: SimState): string => (s.prizeDeer ? `${s.prizeDeer.name}|${s.prizeDeer.mark}` : "");

  ctx.onFrame("afterNpcs", (f) => {
    const s = f.state;
    if (s !== state) {
      if (state) link.changed(now());
      state = s;
      cleanPrizeDeer(s);
      saved = saveKey(s);
      checkT = lineT = 0;
    }
    if (lineT > 0) lineT -= f.paused ? 0 : f.dt;
    if (s.prizeDeer && !s.prizeDeer.name) eventMarkers.push(marker);
    checkT -= f.dt;
    if (checkT > 0) return;
    checkT = CHECK_S;
    const key = saveKey(s);
    if (key !== saved) {
      saved = key;
      ctx.get("profiles").save(s);
      link.changed(now());
    }
    check(s);
  });
  ctx.onPromptOverride(() => (lineT > 0 ? line : null));
  ctx.onDispose(() => boards?.dispose());
  ctx.debug("prizeDeer", { residents, link, boards: () => boards });
}

export default defineFeature("prizeDeer", {
  after: ["tours", "events", "net", "social", "profiles"],
  mount: mountPrizeDeer,
});
