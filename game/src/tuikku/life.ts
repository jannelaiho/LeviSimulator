/**
 * Life outside Tuikkuu, from the shared world clock (wx.now) so every player sees the same people:
 *  - skiers glide in off the piste on the east side, click out at the rack and walk in; others come out, click
 *    in and ski off (opening hours, not in a blizzard);
 *  - a few people at the deck railing looking at the view, with a drink or a phone (opening hours);
 *  - on bluebird / spring days (the season terrace rule, src/season/mount.ts): the deckchairs and the picnic
 *    tables fill up. Sitters take a hard claim on their seat slot (src/world/seats.ts), so you can't sit in a lap.
 * Drawn through the NPC system's character batch (events/actors.ts), so they can be talked to / punched like any
 * scripted actor and cost no extra draw calls. Somebody new is only placed where the camera cannot see them (unseen());
 * those no longer placed walk off and vanish out of sight (Actors.end).
 */
import type { World } from "../types";
import type { SimState } from "../sim/types";
import { Actors } from "../events/actors";
import { FEAT } from "../npc/rig";
import { hash01 } from "../npc/rng";
import { wx } from "../weather/state";
import { quality } from "../render/quality";
import { SEASON_ENABLED } from "../flags";
import { claimSlot, releaseSlot } from "../world/seats";
import { unseen, type Ctx } from "../npc/common";
import { tuikkuPlan, type TuikkuPlan } from "../world/tuikkuPlan";

export interface TuikkuLife {
  update(dt: number, s: SimState): void;
  readonly actors: Actors;
}

/** world minutes per skier cycle (the game runs a world minute per real second) */
const CYCLE = 64;

interface Sitter {
  key: string;
  /** the outdoor seat slot it takes (world/seats.ts), null on the raised deck, which offers players no seats */
  seat: string | null;
  x: number;
  y: number;
  z: number;
  yaw: number;
}

export function mountTuikkuLife(o: { world: World; extras: ((c: Ctx) => void)[] }): TuikkuLife | null {
  const plan = tuikkuPlan(o.world.features, o.world.heightAt);
  if (!plan) return null;
  const P: TuikkuPlan = plan;
  const actors = new Actors();
  // the NPC system's frame context (camera, frustum): last frame's view decides where somebody new may appear
  let view: Ctx | null = null;
  o.extras.push((c) => {
    view = c;
    actors.draw(c);
  });
  /** may the actor for `key` be placed at (x, y, z) this frame: already there, or appearing out of sight */
  const may = (key: string, x: number, y: number, z: number): boolean => actors.placed(key) || (view !== null && unseen(view, x, y, z));
  const W = o.world;
  const claims = new Map<string, object>();
  const owner = {};
  const claim = (key: string, on: boolean): boolean => {
    if (on) {
      if (claims.has(key)) return true;
      if (!claimSlot(key, owner, true)) return false;
      claims.set(key, owner);
      return true;
    }
    if (claims.has(key)) {
      releaseSlot(key, owner);
      claims.delete(key);
    }
    return false;
  };

  const sitters: Sitter[] = [];
  P.deckChairs.forEach((c, i) => sitters.push({ key: `dc${i}`, seat: null, x: c.x, y: P.deck.top + 0.3, z: c.z, yaw: c.yaw }));
  P.terraceChairs.forEach((c, i) => sitters.push({ key: `tc${i}`, seat: `tuikku:tc${i}:0`, x: c.x, y: W.heightAt(c.x, c.z) + 0.3, z: c.z, yaw: c.yaw }));
  P.deckTables.forEach((t, i) => {
    const px = Math.sin(t.yaw),
      pz = Math.cos(t.yaw),
      cx = Math.cos(t.yaw),
      cz = -Math.sin(t.yaw);
    for (const sd of [-1, 1])
      for (const o2 of [-0.5, 0.5])
        sitters.push({
          key: `dt${i}${sd}${o2}`,
          seat: null,
          x: t.x + px * sd * 0.66 + cx * o2 * 1.2,
          y: P.deck.top + 0.42,
          z: t.z + pz * sd * 0.66 + cz * o2 * 1.2,
          yaw: Math.atan2(px * sd, pz * sd),
        });
  });

  // the skier path: far out on the piste -> the rack; then rack -> door
  const path = extend(P.skiIn, 110);
  const rack: [number, number] = path[path.length - 1];
  const door: [number, number] = [P.door[0] + 1.2, P.door[1] - 1.6];

  return {
    actors,
    update(_dt: number, s: SimState) {
      actors.begin();
      const indoors = !!s.interior || s.player.mode === "inside";
      const near = (s.player.x - P.cx) ** 2 + (s.player.z - P.cz) ** 2 < 420 * 420;
      if (!indoors && near) place();
      else for (const k of claims.keys()) claim(k, false);
      actors.end();
    },
  };

  function place(): void {
    const now = wx.now;
    const h = (((now % 1440) + 1440) % 1440) / 60;
    const open = h >= 10 && h < 17 && wx.kind !== "blizzard";
    const low = quality.tier === "low";
    const sea = wx.season;
    const terrace =
      (wx.kind === "bluebird" && wx.k > 0.3 && h > 9.5 && h < 16.5) ||
      (SEASON_ENABLED && (sea.id === "spring" || sea.id === "vappu") && h > 10 && h < 18.5 && wx.tempC > -8 && !wx.kind);

    // ---- skiers in / out
    if (open) {
      const n = low ? 3 : 6;
      for (let k = 0; k < n; k++) {
        const t = now + (k * CYCLE) / n;
        const cyc = Math.floor(t / CYCLE),
          u = t - cyc * CYCLE;
        const inbound = hash01(k * 31 + cyc, 7) < 0.55;
        const key = `tk:${k}:${cyc}`;
        if (inbound) skierIn(key, u);
        else skierOut(key, u);
      }
    }

    // ---- people at the deck railing (winter too: the view, a phone, a drink)
    if (open) {
      const n = terrace ? 5 : low ? 2 : 3;
      for (let k = 0; k < n; k++) {
        const slot = Math.floor(now / 37 + k * 0.37);
        if (hash01(slot * 13 + k, 3) < 0.25) continue;
        const z = P.deck.z0 + 1.2 + ((k * 2.1 + hash01(slot, k) * 1.2) % (P.deck.z1 - P.deck.z0 - 2.4));
        const key = `tk:rail:${k}:${slot}`;
        if (!may(key, P.deck.x0 + 0.75, P.deck.top, z)) continue;
        const a = actors.get(key, hash01(slot, k + 9) < 0.7 ? "ski" : "street", "tourist", (l) => (l.feat = (l.feat ?? 0) | FEAT.GOGGLES_UP));
        const act = (["idle", "phone", "point", "idle"] as const)[Math.floor(hash01(slot, k + 4) * 4)];
        actors.set(a, P.deck.x0 + 0.75, P.deck.top, z, Math.atan2(1, -0.25 + hash01(k, slot) * 0.5), act);
      }
    }

    // ---- terrace days: deckchairs and picnic tables fill up
    const share = terrace ? (low ? 0.4 : 0.7) : 0;
    const hourSlot = Math.floor(now / 90);
    for (let i = 0; i < sitters.length; i++) {
      const st = sitters[i];
      const key = `tk:sit:${st.key}:${hourSlot}`;
      const want = share > 0 && hash01(i * 17 + hourSlot, 5) < share && may(key, st.x, st.y, st.z);
      if (!want || (st.seat && !claim(st.seat, true))) {
        if (st.seat) claim(st.seat, false);
        continue;
      }
      const a = actors.get(key, hash01(i, hourSlot) < 0.6 ? "ski" : "street", "tourist", (l) => (l.feat = (l.feat ?? 0) | FEAT.GOGGLES_UP));
      actors.set(a, st.x, st.y, st.z, st.yaw, "sit");
    }
  }

  function skierIn(key: string, u: number): void {
    // 0..22 glide in, 22..26 click out at the rack, 26..36 walk to the door, then inside
    if (u < 22) {
      const [x, z, yaw] = along(path, u / 22);
      if (!may(key, x, W.heightAt(x, z), z)) return;
      const a = actors.get(key, "ski", "skier");
      actors.set(a, x, W.heightAt(x, z), z, yaw, "ski", 6);
    } else if (u < 26) {
      if (!may(key, rack[0] + 0.8, W.heightAt(rack[0] + 0.8, rack[1]), rack[1])) return;
      const a = actors.get(key, "ski", "skier");
      actors.set(a, rack[0] + 0.8, W.heightAt(rack[0] + 0.8, rack[1]), rack[1], Math.atan2(1, 0), "idle");
    } else if (u < 36) {
      const k = (u - 26) / 10;
      const x = rack[0] + 0.8 + (door[0] - rack[0] - 0.8) * k,
        z = rack[1] + (door[1] - rack[1]) * k;
      if (!may(key, x, W.heightAt(x, z), z)) return;
      const a = actors.get(key, "ski", "skier");
      actors.set(a, x, W.heightAt(x, z), z, Math.atan2(-(door[0] - rack[0]), -(door[1] - rack[1])), "walk", 1.2);
    } else actors.remove(key); // went in through the door
  }

  function skierOut(key: string, u: number): void {
    // 0..10 walk from the door to the rack, 10..14 click in, 14..40 ski off (fades out far up the piste)
    if (u < 10) {
      const k = u / 10;
      const x = door[0] + (rack[0] + 0.8 - door[0]) * k,
        z = door[1] + (rack[1] - door[1]) * k;
      if (!may(key, x, W.heightAt(x, z), z)) return;
      const a = actors.get(key, "ski", "skier");
      actors.set(a, x, W.heightAt(x, z), z, Math.atan2(-(rack[0] - door[0]), -(rack[1] - door[1])), "walk", 1.2);
    } else if (u < 14) {
      if (!may(key, rack[0] + 0.8, W.heightAt(rack[0] + 0.8, rack[1]), rack[1])) return;
      const a = actors.get(key, "ski", "skier");
      actors.set(a, rack[0] + 0.8, W.heightAt(rack[0] + 0.8, rack[1]), rack[1], Math.atan2(-1, 0), "idle");
    } else if (u < 40) {
      const [x, z, yaw] = along(path, 1 - (u - 14) / 26);
      if (!may(key, x, W.heightAt(x, z), z)) return;
      const a = actors.get(key, "ski", "skier");
      actors.set(a, x, W.heightAt(x, z), z, yaw + Math.PI, "ski", 6);
    }
  }
}

/** the polyline with its first point pushed `far` metres further out */
function extend(p: [number, number][], far: number): [number, number][] {
  const [ax, az] = p[0],
    [bx, bz] = p[1];
  const d = Math.hypot(ax - bx, az - bz) || 1;
  return [[ax + ((ax - bx) / d) * far, az + ((az - bz) / d) * far], ...p];
}
/** point at fraction t of the polyline + the yaw of travel */
function along(p: [number, number][], t: number): [number, number, number] {
  let total = 0;
  for (let i = 1; i < p.length; i++) total += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]);
  let s = Math.max(0, Math.min(1, t)) * total;
  for (let i = 1; i < p.length; i++) {
    const L = Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]);
    if (s <= L || i === p.length - 1) {
      const k = L > 0 ? Math.min(1, s / L) : 0;
      const dx = p[i][0] - p[i - 1][0],
        dz = p[i][1] - p[i - 1][1];
      return [p[i - 1][0] + dx * k, p[i - 1][1] + dz * k, Math.atan2(-dx, -dz)];
    }
    s -= L;
  }
  return [p[0][0], p[0][1], 0];
}

export type { TuikkuPlan };
