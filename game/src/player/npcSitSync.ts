import type { NpcSystem } from "../npc";
import type { Net } from "../net";
import { senderAway } from "../net/heard";
import type { SimState } from "../sim";
import type { WxSample } from "../npc/sitSchedule";
import { worldNow } from "../weather/runtime";
import { wx } from "../weather/state";
import { weather, weatherAt } from "../render/weather";
import { baseTemp, eventAt, stillNight } from "../weather/events";
import { WORLD_EPOCH_MIN, worldMinutes } from "../net/worldClock";
import { TIME_SCALE } from "../sim/state";

const QID = "npcsit";
/** a rifle reaches 200 m */
const DISTURB_M = 300;

export function initNpcSitSync(o: { npcs: NpcSystem; net: Net; getState: () => SimState }): void {
  const sit = o.npcs.sitters;
  const online = () => o.net.client.isOnline && o.getState().clockShared;
  const dbgOffset = () => (window as { __leviClock?: { debugOffsetMs?: number } }).__leviClock?.debugOffsetMs ?? 0;
  sit.clock = () => (online() ? worldMinutes(o.net.remotes.serverNow() + dbgOffset()) : worldNow(o.getState(), 0));
  sit.wxAt = (t: number): WxSample | null => {
    if (!online()) return null;
    // whole minutes: two clients evaluating a few ms apart get exactly the same sample
    const m = Math.round(t);
    const w = weatherAt(((m - WORLD_EPOCH_MIN) * 1000) / TIME_SCALE - dbgOffset() + weather.offsetMs);
    const season = wx.season?.id ?? null;
    const ev = eventAt(m, season);
    const hush = stillNight(m);
    return {
      snow: w.snow * (1 - hush),
      wind: Math.hypot(w.windX, w.windZ) * (1 - 0.9 * hush),
      kind: ev && ev.phase !== "warning" ? ev.ev.kind : null,
      k: ev ? ev.k : 0,
      tempC: ev ? undefined : baseTemp(m, season),
    };
  };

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

  o.net.listenQuest(QID, (id, _nick, op, data) => {
    if (id === o.net.selfId || op !== "mark" || !Array.isArray(data)) return;
    sit.onRemote(data, (x, z) => senderAway(o.net.remotes.map, id, x, z, DISTURB_M));
  });
}
