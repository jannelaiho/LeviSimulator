import { audio } from "../audio";
import type { SimState } from "../sim";
import { deed } from "../sim/deeds";
import { PING_HERE, pingPlace } from "../social/pingPlace";
import type { EventsNet } from "./eventsNet";
import { doorFront } from "./places";
import type { Stage } from "./stage";

interface Ping {
  id: number;
  nick: string;
  x: number;
  z: number;
  label: string;
  until: number;
}

/** Meet-up pings, and the places where several players are together. */
export class Pings {
  private list: Ping[] = [];
  private pingSentAt = -1e9;

  constructor(
    private readonly stage: Stage,
    private readonly net: EventsNet | null | undefined,
    private readonly onNew: () => void,
  ) {}

  live(): readonly Ping[] {
    this.list = this.list.filter((q) => q.until > this.stage.time);
    return this.list;
  }

  private placeLabel(s: SimState): { x: number; z: number; label: string } {
    const w = this.stage.world;
    const p = s.player;
    const vid = s.interior?.id?.split(":")[0] ?? p.venueId;
    const v = (vid && w.features.venues.find((q) => q.id === vid)) || w.venueNear(p.x, p.z, 40);
    if (v) {
      const [x, z] = doorFront(v, 3);
      return { x, z, label: v.name };
    }
    const lift = w.liftNear(p.x, p.z, 60);
    if (lift) return { x: p.x, z: p.z, label: `${lift.name} lift` };
    const pis = w.pisteAt(p.x, p.z);
    if (pis?.name) return { x: p.x, z: p.z, label: pis.name };
    return { x: p.x, z: p.z, label: PING_HERE };
  }

  drop(s: SimState): void {
    const now = performance.now();
    if (now - this.pingSentAt < 20000) {
      s.events.push({ text: `You can ping again in ${Math.ceil((20000 - (now - this.pingSentAt)) / 1000)} s.`, kind: "info" });
      return;
    }
    this.pingSentAt = now;
    const { x, z, label } = this.placeLabel(s);
    const net = this.net;
    if (net?.client.isOnline && net.sendPing?.(x, z, label)) {
      deed(s, "ping");
      s.events.push({ text: `📍 Ping sent: "Meet me ${pingPlace(label)}!" Everyone online sees it for 3 minutes.`, kind: "good" });
    } else {
      this.receive(net?.selfId ?? 0, "You", x, z, label);
      s.events.push({ text: `📍 Meet-up ping dropped ${pingPlace(label)}. (Offline: only the reindeer can see it.)`, kind: "info" });
    }
  }

  receive(id: number, nick: string, x: number, z: number, label: string): void {
    this.list = this.list.filter((p) => p.id !== id);
    this.list.push({ id, nick, x, z, label, until: this.stage.time + 180 });
    if (this.net && nick !== "You") this.net.chat.line("sys", `📍 ${nick}: meet me ${pingPlace(label)}! (follow the cyan beacon)`);
    this.onNew();
    audio.play("jingle", null, { bus: "ui", gain: 0.5 });
  }

  hotspots(s: SimState | null): { x: number; z: number; n: number; names: string[] }[] {
    const net = this.net;
    if (!net?.client.isOnline) return [];
    const pts: { x: number; z: number; nick: string }[] = [];
    const venues = this.stage.world.features.venues;
    for (const r of net.remotes.map.values()) {
      const c = r.cur;
      if (!c) continue;
      if (c.interior) {
        const v = venues.find((q) => q.id === c.interior.split(":")[0]);
        if (v) pts.push({ x: v.door[0], z: v.door[1], nick: r.nick });
      } else pts.push({ x: c.x, z: c.z, nick: r.nick });
    }
    if (s) {
      const v = s.interior ? venues.find((q) => q.id === s.interior!.id.split(":")[0]) : null;
      pts.push({ x: v ? v.door[0] : s.player.x, z: v ? v.door[1] : s.player.z, nick: "you" });
    }
    const used = new Set<number>();
    const out: { x: number; z: number; n: number; names: string[] }[] = [];
    for (let i = 0; i < pts.length; i++) {
      if (used.has(i)) continue;
      const g = [i];
      for (let j = i + 1; j < pts.length; j++) if (!used.has(j) && Math.hypot(pts[j].x - pts[i].x, pts[j].z - pts[i].z) < 40) g.push(j);
      if (g.length < 2) continue;
      for (const k of g) used.add(k);
      let x = 0,
        z = 0;
      for (const k of g) {
        x += pts[k].x / g.length;
        z += pts[k].z / g.length;
      }
      out.push({ x, z, n: g.length, names: g.map((k) => pts[k].nick) });
    }
    return out;
  }
}
