/**
 * (npcsit2) Wires the shared seat schedule (src/npc/sitSchedule.ts, presented by src/npc/sitters.ts) to the game:
 *
 * - clock: absolute world minutes. Online that is the shared world clock (src/weather/runtime.ts worldNow: the
 *   server's world time, the same for everyone in the room); offline the trip clock.
 * - weather at a world minute: online the pure, shared weather (src/render/weather.ts weatherAt at the matching
 *   server time, src/weather/events.ts eventAt / baseTemp), so every client sees the same keenness; offline the
 *   live weather.
 * - interruptions (a sitter scared off, knocked off, its chair taken, gone for a bus) go out over the existing quest
 *   relay as ["q", "mark", "npcsit", [kMod, reason, seatHash, slot, …]] (no worker change: unknown quest ids pass
 *   the room's validQuest). The relay keeps no history: a player who joins later never hears of an interruption
 *   from before, so that visit is shown to them (seated) until its scheduled end.
 */
import type { NpcSystem } from "../npc";
import type { Net } from "../net";
import type { SimState } from "../sim";
import type { WxSample } from "../npc/sitSchedule";
import { worldNow } from "../weather/runtime";
import { wx } from "../weather/state";
import { weather, weatherAt } from "../render/weather";
import { baseTemp, eventAt } from "../weather/events";
import { WORLD_EPOCH_MIN, worldMinutes } from "../net/worldClock";
import { TIME_SCALE } from "../sim/state";

const QID = "npcsit";

export function initNpcSitSync(o: { npcs: NpcSystem; net: Net; getState: () => SimState }): void {
  const sit = o.npcs.sitters;
  const online = () => o.net.client.isOnline && o.getState().clockShared;
  const dbgOffset = () => (window as unknown as { __leviClock?: { debugOffsetMs?: number } }).__leviClock?.debugOffsetMs ?? 0;
  // online: straight from the server clock (what worldNow follows), so two clients agree to the frame; offline the trip clock
  sit.clock = () => (online() ? worldMinutes(o.net.remotes.serverNow() + dbgOffset()) : worldNow(o.getState(), 0));
  sit.wxAt = (t: number): WxSample | null => {
    if (!online()) return null; // offline: the live weather (src/npc/sitters.ts)
    // whole minutes: two clients evaluating a few ms apart get exactly the same sample
    const m = Math.round(t);
    const w = weatherAt(((m - WORLD_EPOCH_MIN) * 1000) / TIME_SCALE - dbgOffset() + weather.offsetMs); // (as the live weather: real time + its debug offset)
    const season = wx.season?.id ?? null;
    const ev = eventAt(m, season);
    return {
      snow: w.snow,
      wind: Math.hypot(w.windX, w.windZ),
      kind: ev && ev.phase !== "warning" ? ev.ev.kind : null,
      k: ev ? ev.k : 0,
      tempC: ev ? undefined : baseTemp(m, season),
    };
  };

  // relay out: a small budget of our own under the room's quest limit (3/s shared with other quests)
  let tok = 3,
    tokT = performance.now();
  const queue: number[][] = [];
  const pump = () => {
    const now = performance.now();
    tok = Math.min(3, tok + (now - tokT) / 1000);
    tokT = now;
    while (queue.length && tok >= 1) {
      if (!o.net.sendQuest("mark", QID, queue[0])) break;
      queue.shift();
      tok--;
    }
    if (queue.length) setTimeout(pump, 400);
  };
  sit.send = (data) => {
    if (!o.net.client.isOnline) return;
    if (queue.length < 20) queue.push(data);
    pump();
  };

  // relay in
  const prevQ = o.net.onQuest;
  o.net.onQuest = (id, nick, op, qid, data) => {
    if (qid !== QID) {
      prevQ?.(id, nick, op, qid, data);
      return;
    }
    if (id === o.net.selfId || op !== "mark" || !Array.isArray(data)) return;
    sit.onRemote(data);
  };
}
