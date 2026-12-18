import type { World } from "../../../../game/src/types";
import type { SimState } from "../../../../game/src/sim/types";
import { Actors } from "../../../../game/src/events/actors";
import { FEAT } from "../../../../game/src/npc/rig";
import { hash01 } from "../../../../game/src/npc/rng";
import { wx } from "../../../../game/src/weather/state";
import { quality } from "../../../../game/src/render/quality";
import { claimSlot, releaseSlot } from "../../../../game/src/world/seats";
import { unseen, type Ctx } from "../../../../game/src/npc/common";
import { tuikkuPlan, type TuikkuPlan } from "../../../../game/src/world/tuikkuPlan";

export interface TuikkuLife {
  update(dt: number, s: SimState): void;
  readonly actors: Actors;
}

const CYCLE = 64;

interface Sitter {
  key: string;
  seat: string | null;
  x: number;
  y: number;
  z: number;
  yaw: number;
}

type Life = ReturnType<typeof createLife>;

function buildSitters(P: TuikkuPlan, W: World): Sitter[] {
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
  return sitters;
}

function createLife(W: World, P: TuikkuPlan) {
  const path = extend(P.skiIn, 110);
  return {
    P,
    W,
    actors: new Actors(),
    view: null as Ctx | null,
    claims: new Map<string, object>(),
    owner: {},
    sitters: buildSitters(P, W),
    path,
    rack: path[path.length - 1] as [number, number],
    door: [P.door[0] + 1.2, P.door[1] - 1.6] as [number, number],
  };
}

function may(L: Life, key: string, x: number, y: number, z: number): boolean {
  return L.actors.placed(key) || (L.view !== null && unseen(L.view, x, y, z));
}

function claim(L: Life, key: string, on: boolean): boolean {
  if (on) {
    if (L.claims.has(key)) return true;
    if (!claimSlot(key, L.owner, true)) return false;
    L.claims.set(key, L.owner);
    return true;
  }
  if (L.claims.has(key)) {
    releaseSlot(key, L.owner);
    L.claims.delete(key);
  }
  return false;
}

function place(L: Life): void {
  const now = wx.now;
  const h = (((now % 1440) + 1440) % 1440) / 60;
  const open = h >= 10 && h < 17 && wx.kind !== "blizzard";
  const low = quality.tier === "low";
  const sea = wx.season;
  const terrace =
    (wx.kind === "bluebird" && wx.k > 0.3 && h > 9.5 && h < 16.5) ||
    ((sea.id === "spring" || sea.id === "vappu") && h > 10 && h < 18.5 && wx.tempC > -8 && !wx.kind);

  if (open) {
    const n = low ? 3 : 6;
    for (let k = 0; k < n; k++) {
      const t = now + (k * CYCLE) / n;
      const cyc = Math.floor(t / CYCLE),
        u = t - cyc * CYCLE;
      const inbound = hash01(k * 31 + cyc, 7) < 0.55;
      const key = `tk:${k}:${cyc}`;
      if (inbound) skierIn(L, key, u);
      else skierOut(L, key, u);
    }
  }

  if (open) {
    const n = terrace ? 5 : low ? 2 : 3;
    for (let k = 0; k < n; k++) {
      const slot = Math.floor(now / 37 + k * 0.37);
      if (hash01(slot * 13 + k, 3) < 0.25) continue;
      const z = L.P.deck.z0 + 1.2 + ((k * 2.1 + hash01(slot, k) * 1.2) % (L.P.deck.z1 - L.P.deck.z0 - 2.4));
      const key = `tk:rail:${k}:${slot}`;
      if (!may(L, key, L.P.deck.x0 + 0.75, L.P.deck.top, z)) continue;
      const a = L.actors.get(key, hash01(slot, k + 9) < 0.7 ? "ski" : "street", "tourist", (l) => (l.feat = (l.feat ?? 0) | FEAT.GOGGLES_UP));
      const act = (["idle", "phone", "point", "idle"] as const)[Math.floor(hash01(slot, k + 4) * 4)];
      L.actors.set(a, L.P.deck.x0 + 0.75, L.P.deck.top, z, Math.atan2(1, -0.25 + hash01(k, slot) * 0.5), act);
    }
  }

  const share = terrace ? (low ? 0.4 : 0.7) : 0;
  const hourSlot = Math.floor(now / 90);
  for (let i = 0; i < L.sitters.length; i++) {
    const st = L.sitters[i];
    const key = `tk:sit:${st.key}:${hourSlot}`;
    const want = share > 0 && hash01(i * 17 + hourSlot, 5) < share && may(L, key, st.x, st.y, st.z);
    if (!want || (st.seat && !claim(L, st.seat, true))) {
      if (st.seat) claim(L, st.seat, false);
      continue;
    }
    const a = L.actors.get(key, hash01(i, hourSlot) < 0.6 ? "ski" : "street", "tourist", (l) => (l.feat = (l.feat ?? 0) | FEAT.GOGGLES_UP));
    L.actors.set(a, st.x, st.y, st.z, st.yaw, "sit");
  }
}

function skierIn(L: Life, key: string, u: number): void {
  if (u < 22) {
    const [x, z, yaw] = along(L.path, u / 22);
    if (!may(L, key, x, L.W.heightAt(x, z), z)) return;
    const a = L.actors.get(key, "ski", "skier");
    L.actors.set(a, x, L.W.heightAt(x, z), z, yaw, "ski", 6);
  } else if (u < 26) {
    if (!may(L, key, L.rack[0] + 0.8, L.W.heightAt(L.rack[0] + 0.8, L.rack[1]), L.rack[1])) return;
    const a = L.actors.get(key, "ski", "skier");
    L.actors.set(a, L.rack[0] + 0.8, L.W.heightAt(L.rack[0] + 0.8, L.rack[1]), L.rack[1], Math.atan2(1, 0), "idle");
  } else if (u < 36) {
    const k = (u - 26) / 10;
    const x = L.rack[0] + 0.8 + (L.door[0] - L.rack[0] - 0.8) * k,
      z = L.rack[1] + (L.door[1] - L.rack[1]) * k;
    if (!may(L, key, x, L.W.heightAt(x, z), z)) return;
    const a = L.actors.get(key, "ski", "skier");
    L.actors.set(a, x, L.W.heightAt(x, z), z, Math.atan2(-(L.door[0] - L.rack[0]), -(L.door[1] - L.rack[1])), "walk", 1.2);
  } else L.actors.remove(key);
}

function skierOut(L: Life, key: string, u: number): void {
  if (u < 10) {
    const k = u / 10;
    const x = L.door[0] + (L.rack[0] + 0.8 - L.door[0]) * k,
      z = L.door[1] + (L.rack[1] - L.door[1]) * k;
    if (!may(L, key, x, L.W.heightAt(x, z), z)) return;
    const a = L.actors.get(key, "ski", "skier");
    L.actors.set(a, x, L.W.heightAt(x, z), z, Math.atan2(-(L.rack[0] - L.door[0]), -(L.rack[1] - L.door[1])), "walk", 1.2);
  } else if (u < 14) {
    if (!may(L, key, L.rack[0] + 0.8, L.W.heightAt(L.rack[0] + 0.8, L.rack[1]), L.rack[1])) return;
    const a = L.actors.get(key, "ski", "skier");
    L.actors.set(a, L.rack[0] + 0.8, L.W.heightAt(L.rack[0] + 0.8, L.rack[1]), L.rack[1], Math.atan2(-1, 0), "idle");
  } else if (u < 40) {
    const [x, z, yaw] = along(L.path, 1 - (u - 14) / 26);
    if (!may(L, key, x, L.W.heightAt(x, z), z)) return;
    const a = L.actors.get(key, "ski", "skier");
    L.actors.set(a, x, L.W.heightAt(x, z), z, yaw + Math.PI, "ski", 6);
  }
}

export function mountTuikkuLife(o: { world: World; extras: ((c: Ctx) => void)[] }): TuikkuLife | null {
  const plan = tuikkuPlan(o.world.features, o.world.heightAt);
  if (!plan) return null;
  const L = createLife(o.world, plan);
  o.extras.push((c) => {
    L.view = c;
    L.actors.draw(c);
  });
  return {
    actors: L.actors,
    update(_dt: number, s: SimState) {
      L.actors.begin();
      const indoors = !!s.interior || s.player.mode === "inside";
      const near = (s.player.x - L.P.cx) ** 2 + (s.player.z - L.P.cz) ** 2 < 420 * 420;
      if (!indoors && near) place(L);
      else for (const k of L.claims.keys()) claim(L, k, false);
      L.actors.end();
    },
  };
}

/** the polyline with its first point pushed `far` metres further out */
function extend(p: [number, number][], far: number): [number, number][] {
  const [ax, az] = p[0],
    [bx, bz] = p[1];
  const d = Math.hypot(ax - bx, az - bz) || 1;
  return [[ax + ((ax - bx) / d) * far, az + ((az - bz) / d) * far], ...p];
}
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
