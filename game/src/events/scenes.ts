import { STAG } from "../../../places/levi/content/events/barWalk";
import type * as THREE from "three";
import { smooth01 } from "../math.ts";
import { MARKET_SOLIDS } from "../season/marketSolids";
import { solidsOf } from "../world/thinSolids";
import { HerdWalk } from "./herd";
import { bannerSpot, doorFront } from "./places";
import { polttaritAt, SCULPTURES, torchS } from "./rules";
import { HERD_SIZE, type Happening } from "./schedule";
import { C, NEAR, yawOf, type Stage } from "./stage";

const o4 = [0, 0, 0, 0];
const o6 = [0, 0, 0, 0, 0, 0];
const HERD_CHANT = ["Poro! Poro on the road!", "Honk if you must", "They have right of way. Always.", "Mind the antlers"];
const SKIN = [C("#f1c9a5"), C("#e0ac8a"), C("#c68863")];
const TORCH_AT = { x: 0, y: 0, z: 0 };

/** The happenings that are only looked at or joined on foot, one method each. */
export class Scenes {
  private readonly herdWalk = new HerdWalk();
  private herdFrame = -2;
  private foamBanner: { market: readonly number[] | undefined; at: [number, number] | null } | undefined;

  constructor(private readonly stage: Stage) {}

  torch(h: Happening, now: number, cam: THREE.Vector3): void {
    const P = this.stage.places.torch;
    const lead = torchS(this.stage.places, h, now);
    const N = 12;
    const flick = this.stage.time * 13;
    const done = lead >= P.path.total - 0.5;
    for (let i = 0; i < N; i++) {
      let s = lead - i * 9;
      if (s < 0) continue;
      let x: number, z: number, yaw: number;
      if (done) {
        const [bx, bz] = P.base;
        P.path.at(P.path.total - 20, o4);
        const a = Math.atan2(o4[3], o4[2]) + Math.PI * 0.5 + (i / (N - 1) - 0.5) * 2.4;
        x = bx + Math.cos(a) * 10;
        z = bz + Math.sin(a) * 10;
        yaw = yawOf(bx - x, bz - z) + Math.PI;
        s = P.path.total;
      } else {
        P.path.at(s, o4);
        const lat = Math.sin(s / 22 + 0.5) * 7;
        x = o4[0] - o4[3] * lat;
        z = o4[1] + o4[2] * lat;
        const dl = Math.cos(s / 22 + 0.5) * (7 / 22);
        yaw = yawOf(o4[2] - o4[3] * dl, o4[3] + o4[2] * dl);
      }
      const y = this.stage.y(x, z);
      const d = Math.hypot(x - cam.x, z - cam.z);
      const at = TORCH_AT;
      at.x = Math.cos(yaw) * 0.3;
      at.y = 2.35;
      at.z = -Math.sin(yaw) * 0.3;
      if (d < NEAR) {
        const a = this.stage.actors.get(`${h.id}:i${i}`, "ski", "instructor", (l) => {
          l.jacket = C("#d01818");
          l.pants = C("#1a1a1a");
          l.hatType = 0;
          l.hat = C("#d01818");
        });
        // in the line and in the half circle at the bottom, where torch bearers arrive at speed: never a body
        a.soft = true;
        this.stage.actors.set(a, x, y, z, yaw, "torch", done ? 0 : 7);
        if (a.flame) Object.assign(at, a.flame);
      }
      const fx = x + at.x,
        fy = y + at.y + 0.12 + Math.sin(flick + i) * 0.03,
        fz = z + at.z;
      const fl = 0.8 + 0.2 * Math.sin(flick * 1.3 + i * 2.1);
      this.stage.flames.add(fx, fy, fz, (d < 300 ? 0.8 : 2.2) * fl, 1, 0.5, 0.12, 1);
      this.stage.flames.add(fx, fy + 0.05, fz, 0.36 * fl, 1, 0.9, 0.5, 1);
      if (d < 400) this.stage.flames.add(fx, fy, fz, 3, 1, 0.45, 0.1, 0.18 * fl);
    }
    const [bx, bz] = P.base;
    if (Math.hypot(bx - cam.x, bz - cam.z) < NEAR) {
      P.path.at(P.path.total - 1, o4);
      const sx = bx + o4[2] * 14 + o4[3] * 6,
        sz = bz + o4[3] * 14 - o4[2] * 6;
      this.stage.props.stalls.add(sx, this.stage.y(sx, sz), sz, yawOf(bx - sx, bz - sz));
      for (let k = 0; k < 3; k++)
        this.stage.puffs.add(
          sx + k * 0.4 - 0.4,
          this.stage.y(sx, sz) + 1.4 + ((this.stage.time * 0.6 + k * 0.33) % 1) * 1.5,
          sz,
          0.8,
          0.9,
          0.9,
          0.95,
          0.35 * (1 - ((this.stage.time * 0.6 + k * 0.33) % 1)),
        );
      this.stage.spectators(
        `${h.id}:fans`,
        14,
        bx + o4[2] * 4,
        bz + o4[3] * 4,
        11,
        30,
        now - h.start,
        "point",
        [bx - o4[2] * 200, bz - o4[3] * 200],
        "ski",
        "skier",
      );
      if (!done)
        this.stage.chant(
          `${h.id}:fans`,
          ["Look, torches!", "Ooooh…", "Is that safe?", "Glögi is free?!", "Hyvää joulua!"],
          bx,
          this.stage.y(bx, bz) + 2.4,
          bz,
          5,
        );
    }
  }

  foam(h: Happening, now: number): void {
    const v = this.stage.places.foam!;
    const [cx, cz] = doorFront(v, 6);
    const y0 = this.stage.y(cx, cz);
    const grow = smooth01((now - h.start) / 10) * smooth01((h.end - now) / 6);
    const n = Math.round(110 * grow);
    for (let i = 0; i < n; i++) {
      const a = i * 2.399,
        r = Math.sqrt(i / 110) * 7;
      const x = cx + Math.cos(a) * r,
        z = cz + Math.sin(a) * r;
      const s = (0.9 + ((i * 0.37) % 0.6)) * (1.2 - r / 10) * grow;
      this.stage.props.foam.add(x, y0 + s * 0.3 + Math.sin(this.stage.time * 2 + i) * 0.06, z, i, s, s * 0.7, s);
    }
    for (let i = 0; i < 30 * grow; i++) {
      const k = (this.stage.time * 0.35 + i * 0.137) % 1;
      const a = i * 1.7;
      this.stage.puffs.add(cx + Math.cos(a) * 4 * k, y0 + 1 + k * 6, cz + Math.sin(a) * 4 * k, 0.35, 1, 1, 1, 0.8 * (1 - k));
    }
    const by = yawOf(v.door[0] - v.x, v.door[1] - v.z) + Math.PI / 2;
    const market = solidsOf(MARKET_SOLIDS);
    // Its own posts are solid until the frame after it is taken down, so it is placed again only then.
    if (this.foamBanner && this.foamBanner.market !== market) this.foamBanner = undefined;
    else this.foamBanner ??= { market, at: bannerSpot(v, (x, z) => this.stage.world.isOnRoad(x, z), this.stage.solid) };
    const at = this.foamBanner?.at;
    if (at) this.stage.props.banners.foam.add(at[0], this.stage.y(at[0], at[1]), at[1], by);
    for (let i = 0; i < 16; i++) {
      const a = this.stage.actors.get(`${h.id}:d${i}`, i % 2 ? "ski" : "street", "partier");
      a.drunk = (i % 3) * 0.3;
      const ang = i * 2.1,
        r = 1.5 + (i % 4) * 1.3;
      const x = cx + Math.cos(ang) * r,
        z = cz + Math.sin(ang) * r;
      this.stage.setClear(a, x, z, ang + this.stage.time * 0.2, "dance", 0, 0.35 * grow);
    }
    this.stage.chant(
      `${h.id}:d`,
      ["VAAHTOA!", "I lost a boot!", "Best. Day. Ever.", "It's in my ears!", "Ski boots are dance shoes now"],
      cx,
      y0 + 2.4,
      cz,
      3.5,
    );
  }

  queue(h: Happening, x: number, z: number): void {
    const v = this.stage.places.arena!;
    const ox = v.door[0] - v.x,
      oz = v.door[1] - v.z,
      l = Math.hypot(ox, oz) || 1;
    const tx = -oz / l,
      tz = ox / l;
    for (let i = 0; i < 16; i++) {
      const a = this.stage.actors.get(`${h.id}:q${i}`, "street", i % 3 ? "partier" : "drunk");
      a.drunk = i % 3 ? 0.1 : 0.6;
      const qx = x + tx * (2 + i * 0.8),
        qz = z + tz * (2 + i * 0.8);
      this.stage.setClear(a, qx + (i % 2) * 0.4, qz, yawOf(-tx, -tz) + Math.sin(i) * 0.4, i % 4 === 0 ? "phone" : "idle");
    }
    this.stage.chant(
      `${h.id}:q`,
      ["Who's playing tonight?", "I heard the singer is a monster… no, a real one.", "Is this the queue for the queue?", "My toes are a rumour"],
      x + tx * 6,
      this.stage.y(x, z) + 2.3,
      z + tz * 6,
      6,
    );
  }

  sauna(h: Happening, x: number, z: number, now: number): void {
    const v = this.stage.places.sauna!;
    const y0 = this.stage.y(x, z);
    for (let i = 0; i < 20; i++) {
      const k = (this.stage.time * 0.25 + i * 0.05) % 1;
      const a = i * 2.3;
      this.stage.puffs.add(
        v.door[0] + Math.cos(a) * k * 2,
        this.stage.y(v.door[0], v.door[1]) + 2 + k * 7,
        v.door[1] + Math.sin(a) * k * 2,
        1.4 + k * 3,
        0.85,
        0.88,
        0.95,
        0.35 * (1 - k),
      );
    }
    this.stage.props.stoves.add(x + 3, y0, z + 2);
    this.stage.spectators(h.id, 12, x, z, 4, 20, now - h.start, "cheer", [v.door[0], v.door[1]], "street", "local", (l, r) => {
      l.jacket = SKIN[r.int(3)];
      l.pants = C("#f4f4f4");
      l.hatType = 0;
      l.hat = C("#e8e2d0");
      l.bulk = 0.85;
      l.feat = (l.feat ?? 0) & ~(1 << 13);
    });
    this.stage.chant(h.id, ["Lisää löylyä!", "105 degrees is for beginners", "Veikko hasn't blinked in 20 minutes", "AVANTOON!"], x, y0 + 2.3, z, 5);
  }

  herd(h: Happening, now: number): void {
    const traffic = this.stage.npcs.traffic;
    const fresh = this.herdFrame < this.stage.frame - 1;
    this.herdFrame = this.stage.frame;
    let x = 0,
      z = 0;
    for (let i = 0; i < HERD_SIZE; i++) {
      const m = this.herdWalk.place(this.stage.places, h, now, i, o6, this.stage.dt, fresh, traffic);
      if (this.stage.props.reindeer(m[0], this.stage.y(m[0], m[1]), m[1], yawOf(m[2], m[3]), i)) this.herdWalk.block(i, traffic.herd);
      if (i === 0) {
        x = m[0];
        z = m[1];
      }
    }
    this.stage.chant(h.id, HERD_CHANT, x, this.stage.y(x, z) + 2.6, z, 5);
  }

  polttarit(h: Happening, now: number, pos: number[]): void {
    const [x, z] = pos;
    for (let i = 0; i < STAG.n; i++) {
      const groom = i === 0;
      const a = this.stage.actors.get(`${h.id}:p${i}`, "street", groom ? "drunk" : "partier", (l, r) => {
        if (groom) {
          l.jacket = C("#ffe11a");
          l.pants = C("#ffe11a");
          l.hat = C("#ffe11a");
          l.hatType = 0;
        } else {
          l.jacket = C(r.chance(0.5) ? "#ff5ad8" : "#1fd1c1");
          l.hat = C("#ffffff");
          l.hatType = 0;
        }
      });
      a.drunk = groom ? 0.8 : 0.35;
      const m = polttaritAt(this.stage.places, h, now, i, o6);
      const px = m[0],
        pz = m[1];
      if (m[2] !== 0 || m[3] !== 0) this.stage.setClear(a, px, pz, yawOf(m[2], m[3]), "walk", 1.3);
      else this.stage.setClear(a, px, pz, groom ? this.stage.time * 0.5 : yawOf(m[4] - px, m[5] - pz), groom ? "dance" : i % 2 ? "cheer" : "dance");
    }
    this.stage.chant(
      h.id,
      ["POLTTARIT! POLTTARIT!", "Hey you! Dare? (E)", "He's getting married on Saturday!", "One more bar!", "The banana must dance!"],
      x,
      this.stage.y(x, z) + 2.4,
      z,
      4,
    );
  }

  santa(h: Happening, x: number, z: number): void {
    const sq = this.stage.places.square;
    const yaw = yawOf(sq[0] - x, sq[1] - z) + Math.PI / 2;
    const fx = -Math.sin(yaw),
      fz = -Math.cos(yaw);
    const y = this.stage.y(x, z);
    this.stage.props.sleighs.add(x, y, z, yaw, 1.3);
    for (const lat of [-0.7, 0.7]) {
      const rx = Math.cos(yaw) * lat,
        rz = -Math.sin(yaw) * lat;
      this.stage.props.reindeer(x + fx * 4 + rx, y, z + fz * 4 + rz, yaw);
    }
    const s = this.stage.actors.get(`${h.id}:santa`, "local", "local", (l) => {
      l.jacket = C("#c8141c");
      l.pants = C("#c8141c");
      l.hat = C("#c8141c");
      l.hatType = 0;
      l.hair = C("#f4f4f4");
      l.feat = ((l.feat ?? 0) | (1 << 1) | (1 << 2) | (1 << 12) | (1 << 5)) & ~(1 << 13);
      l.bulk = 1.35;
      l.scale = 1.08;
    });
    this.stage.actors.set(s, x - fx * 0.3, y + 0.55, z - fz * 0.3, yaw + Math.PI / 2, "sit");
    const qx = Math.cos(yaw + Math.PI / 2),
      qz = -Math.sin(yaw + Math.PI / 2);
    for (let i = 0; i < 9; i++) {
      const kid = i % 3 !== 2;
      const a = this.stage.actors.get(`${h.id}:k${i}`, kid ? "kid" : "street", kid ? "kid" : "tourist");
      const px = x + qx * (2.5 + i * 0.9) + (i % 2) * 0.3,
        pz = z + qz * (2.5 + i * 0.9);
      this.stage.setClear(a, px, pz, yawOf(x - px, z - pz), i === 0 ? "wave" : "idle");
    }
    this.stage.chant(h.id, ["HO HO HOO!", "Have you been nice this year?", "Joulupukki has seen your bar tab", "Next! No pushing, Elias."], x, y + 2.6, z, 5);
  }

  santaLeave(h: Happening, x0: number, z0: number, leave: number): void {
    const sq = this.stage.places.square;
    const yaw = yawOf(sq[0] - x0, sq[1] - z0) + Math.PI / 2;
    const fx = -Math.sin(yaw),
      fz = -Math.cos(yaw);
    const go = leave < 1.5 ? 0 : (leave - 1.5) * (leave - 1.5) * 3;
    const x = x0 + fx * go,
      z = z0 + fz * go;
    const lift = Math.max(0, go - 10) * 0.35;
    const y = this.stage.y(x, z) + lift;
    this.stage.props.sleighs.add(x, y, z, yaw, 1.3, 1.3, 1.3, -Math.min(0.35, lift * 0.02));
    if (!this.stage.props.sleighs.ok) return;
    for (const lat of [-0.7, 0.7]) this.stage.props.reindeer(x + fx * 4 + Math.cos(yaw) * lat, y + lift * 0.15, z + fz * 4 - Math.sin(yaw) * lat, yaw);
    this.stage.actors.ghost = false;
    const s = this.stage.actors.get(`${h.id}:santa`, "local", "local");
    this.stage.actors.set(s, x - fx * 0.3, y + 0.55, z - fz * 0.3, yaw, leave < 1.5 ? "wave" : "sit");
    this.stage.actors.ghost = true;
    this.stage.quiet = false;
    if (leave < 6) this.stage.chant(`${h.id}:bye`, ["HO HO HOO! Hyvää joulua!", "Be nice, everyone!", "See you next year!"], x, y + 2.6, z, 3);
    this.stage.quiet = true;
  }

  sculptures(h: Happening, now: number, cam: THREE.Vector3): boolean {
    const S = this.stage.places.sculptures;
    if (!S.length || Math.hypot(S[0][0] - cam.x, S[0][1] - cam.z) > NEAR) return false;
    const build = Math.min(1, Math.max(0.12, (now - h.start) / (6 * 60)));
    const live = now < h.end;
    S.forEach(([x, z], i) => {
      const k = i % this.stage.props.sculpt.length;
      const y = this.stage.y(x, z);
      const yaw = yawOf(this.stage.places.square[0] - x, this.stage.places.square[1] - z);
      this.stage.props.sculpt[k].add(x, y, z, yaw, 1, build * (1 + 0.05 * Math.sin(i)), 1);
      if (build < 1) {
        this.stage.props.blocks.add(x + 2.4, y, z + 1.2, i, 1.4, 1.2 * (1 - build) + 0.2, 1.2);
        for (let w = 0; w < 2; w++) {
          const a = this.stage.actors.get(`${h.id}:w${i}:${w}`, "local", "local");
          const ang = i + w * 3.1;
          const ax = x + Math.cos(ang) * 2.4,
            az = z + Math.sin(ang) * 2.4;
          this.stage.actors.set(a, ax, this.stage.y(ax, az), az, yawOf(x - ax, z - az), "shovel");
        }
      } else if (live && now >= h.end - 60) {
        for (let v = 0; v < 3; v++) {
          const a = this.stage.actors.get(`${h.id}:v${i}:${v}`, "street", "tourist");
          const ang = i * 1.3 + v * 0.9;
          const ax = x + Math.cos(ang) * 4.2,
            az = z + Math.sin(ang) * 4.2;
          this.stage.setClear(a, ax, az, yawOf(x - ax, z - az), v ? "point" : "phone");
        }
      }
      if (live && Math.hypot(x - cam.x, z - cam.z) < 25)
        this.stage.chant(
          `${h.id}:${i}`,
          [`"${SCULPTURES[k]}"`, "Is that… a reindeer?", "Needs more nose", "Vote for this one! (E)"],
          x,
          y + 4.5 * build + 0.8,
          z,
          7,
        );
    });
    return true;
  }

  karaokeDoor(h: Happening): void {
    const [x, z] = this.stage.places.karaoke!.crowd;
    for (let i = 0; i < 5; i++) {
      const a = this.stage.actors.get(`${h.id}:smk${i}`, "street", "partier");
      a.drunk = 0.3 + (i % 2) * 0.3;
      const ang = i * 1.3,
        r = 1.8 + (i % 2);
      const px = x + Math.cos(ang) * r,
        pz = z + Math.sin(ang) * r;
      this.stage.setClear(a, px, pz, yawOf(x - px, z - pz), i % 2 ? "dance" : "phone");
    }
    this.stage.chant(
      `${h.id}:door`,
      ["Who's singing?!", "Somebody is murdering a tango in there", "I'm doing 'Kossu ja kyyneleet' next", "Sign up on stage! (E)"],
      x,
      this.stage.y(x, z) + 2.4,
      z,
      5,
    );
  }
}
