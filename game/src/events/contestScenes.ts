import { audio } from "../audio";
import { hash01 } from "../npc/rng";
import type { SimState } from "../sim";
import { bendyPoles } from "../world/bendyPoles";
import type { Act } from "./actors";
import { AIR_EVERY, AIR_LIP_T, AirRider, type AirPlace } from "./airRider";
import { airStand, raceStands, slalomStand, standHeight, standYaw, type BannerStand } from "./bannerStand";
import { RACE_DEER_M, RACE_SLEIGH_M, raceLane, raceWay } from "./raceRun";
import { JUDGES, RACE_BETS, RACE_END, RAMP_L, type Rules } from "./rules";
import { bigairField, raceOrder, REINDEER, slalomField, type Happening } from "./schedule";
import { SLALOM_EVERY, SLALOM_OUT, slalomLine, SlalomRacer, type SlalomPlace } from "./slalomRacer";
import { C, yawOf, type Stage } from "./stage";
import { turnAt, type Turn } from "./turns";

const SKIER_M = 0.4;

/** The reindeer race, the slalom and Big Air: their courses, crowds and the computer's racers. */
export class ContestScenes {
  private readonly turn: Turn = { n: 0, t: 0 };
  private slalomTimes: { id: string; field: { t: number }[] } | null = null;
  private readonly racerPlace: SlalomPlace = { x: 0, z: 0, yaw: 0, speed: 0, act: "ski" };
  private airRider: AirRider | null = null;
  private readonly airPlace: AirPlace = { x: 0, y: 0, z: 0, yaw: 0, speed: 0, act: "ski" };
  private airCardT = -99;
  private airShown = "";
  private readonly stands: { race: BannerStand[]; slalom: BannerStand; air: BannerStand };
  private readonly slalomRacer: SlalomRacer;

  constructor(
    private readonly stage: Stage,
    private readonly rules: Rules,
  ) {
    const { field, slalom, kicker } = stage.places;
    this.stands = { race: raceStands(field), slalom: slalomStand(slalom), air: airStand(kicker) };
    this.slalomRacer = new SlalomRacer(slalomLine(slalom), slalom.office);
  }

  private readonly offCourse = (x: number, z: number, r: number): boolean => this.slalomRacer.inWay(x, z) || this.stage.solid(x, z, r);

  private hang(stand: BannerStand): void {
    this.stage.props.banners[stand.use].add(stand.x, standHeight(stand, this.stage.y), stand.z, standYaw(stand));
  }

  race(h: Happening, now: number): void {
    const { a, b, stand } = this.stage.places.field;
    const dx = b[0] - a[0],
      dz = b[1] - a[1],
      L = Math.hypot(dx, dz);
    const ux = dx / L,
      uz = dz / L,
      lx = -uz,
      lz = ux;
    const yaw = yawOf(ux, uz);
    const t = now - h.start;
    const order = raceOrder(h);
    const rank = new Array(REINDEER.length);
    order.forEach((d, i) => (rank[d] = i));
    for (let i = 0; i < REINDEER.length; i++) {
      const lane = raceLane(i),
        s = raceWay(i, rank[i], t, L);
      const x = a[0] + ux * s + lx * lane,
        z = a[1] + uz * s + lz * lane;
      const y = this.stage.y(x, z);
      this.stage.props.reindeer(x + ux * RACE_DEER_M, y, z + uz * RACE_DEER_M, yaw, i);
      this.stage.props.sleighs.add(x + ux * RACE_SLEIGH_M, y, z + uz * RACE_SLEIGH_M, yaw);
      const drv = this.stage.actors.get(
        `${h.id}:d${i}`,
        "local",
        "local",
        (l) => (l.hat = C(["#e0302a", "#2a62e0", "#ffd21a", "#29a84a", "#9a3ae0", "#ff8a1a"][i])),
      );
      this.stage.actors.set(drv, x - ux * 0.6, y + 0.45, z - uz * 0.6, yaw, "sit");
    }
    for (const stand of this.stands.race) this.hang(stand);
    this.stage.props.stalls.add(stand[0], this.stage.y(stand[0], stand[1]), stand[1], yawOf(a[0] - stand[0], a[1] - stand[1]));
    const bk = this.stage.actors.get(`${h.id}:bookie`, "local", "local", (l) => {
      l.hatType = 2;
      l.jacket = C("#1f3f9f");
    });
    const bx = stand[0] + (a[0] - stand[0]) * 0.08,
      bz = stand[1] + (a[1] - stand[1]) * 0.08;
    this.stage.actors.set(bk, bx, this.stage.y(bx, bz), bz, yawOf(a[0] - bx, a[1] - bz), t < RACE_BETS ? "wave" : "cheer");
    if (t < RACE_BETS)
      this.stage.chant(
        `${h.id}:bk`,
        ["Bets! Place your bets! (E)", "Pertti is a sure thing. Trust me.", "Salama never loses. Except Tuesdays."],
        bx,
        this.stage.y(bx, bz) + 2.2,
        bz,
        5,
      );
    const mid: [number, number] = [a[0] + ux * L * 0.55 + lx * 16, a[1] + uz * L * 0.55 + lz * 16];
    const n = 18;
    for (let i = 0; i < n; i++) {
      const side = i % 2 ? 1 : -1;
      const f = 0.15 + (i / n) * 0.8;
      const x = a[0] + ux * L * f + lx * side * (13 + (i % 3)),
        z = a[1] + uz * L * f + lz * side * (13 + (i % 3));
      const act: Act = t >= RACE_BETS && t < RACE_END + 4 ? "cheer" : "idle";
      const sp = this.stage.actors.get(`${h.id}:s${i}`, i % 4 ? "street" : "kid", i % 4 ? "tourist" : "kid");
      this.stage.setClear(sp, x, z, yawOf(-lx * side, -lz * side), act);
    }
    if (t >= RACE_BETS && t < RACE_END) {
      this.stage.chant(
        `${h.id}:crowd`,
        ["GO GO GO!", "Come on Pertti!!", "That one's going the wrong way!", "PORO! PORO!", "Rudolfin Serkku is eating snow!"],
        mid[0],
        this.stage.y(mid[0], mid[1]) + 2.4,
        mid[1],
        3,
      );
      if (Math.floor(this.stage.time * 0.5) !== Math.floor((this.stage.time - 0.016) * 0.5))
        audio.play("cheer", { x: mid[0], y: this.stage.y(mid[0], mid[1]) + 1.5, z: mid[1] }, { gain: 0.6, ref: 15 });
    }
  }

  slalom(h: Happening, now: number, live: boolean): void {
    const sl = this.stage.places.slalom;
    sl.gates.forEach((g, i) => {
      const side = i % 2 ? 1 : -1;
      const y1 = this.stage.y(g.x, g.z);
      const ox = g.x + g.ox * side * 1.0,
        oz = g.z + g.oz * side * 1.0;
      this.stage.props.poles.add(g.x, y1, g.z);
      this.stage.props.poles.add(ox, this.stage.y(ox, oz), oz);
      this.stage.props.flags.add((g.x + ox) / 2, y1, (g.z + oz) / 2, Math.atan2(g.ox, g.oz) + Math.PI / 2, 1, 1, 1);
      this.stage.props.tint(this.stage.props.flags, g.red ? C("#e01e1e") : C("#1e5fe0"));
    });
    const [sx, sz] = sl.start,
      [fx, fz] = sl.finish;
    const sp = sl.path.at(1);
    this.stage.props.huts.add(sx - sp[3] * 6, this.stage.y(sx - sp[3] * 6, sz + sp[2] * 6), sz + sp[2] * 6, yawOf(sp[2], sp[3]));
    this.stage.props.huts.add(sl.office[0], this.stage.y(sl.office[0], sl.office[1]), sl.office[1], yawOf(fx - sl.office[0], fz - sl.office[1]));
    this.hang(this.stands.slalom);
    if (!live) return;
    if (this.slalomTimes?.id !== h.id) this.slalomTimes = { id: h.id, field: slalomField(h, sl.path.total) };
    const { field } = this.slalomTimes;
    const { n, t } = turnAt(now, h.start, SLALOM_EVERY, this.turn);
    const at = this.racerPlace;
    for (let k = Math.max(0, n - SLALOM_OUT + 1); k <= n && k < field.length; k++) {
      if (!this.slalomRacer.at(k, t + (n - k) * SLALOM_EVERY, field[k].t, at)) continue;
      const a = this.stage.actors.get(`${h.id}:racer${k}`, "ski", "skier", (l) => (l.hatType = 1));
      const y = this.stage.y(at.x, at.z);
      if (at.act === "ski") bendyPoles.pass(a.x, a.z, at.x, at.z, y, SKIER_M, this.stage.dt);
      this.stage.actors.set(a, at.x, y, at.z, at.yaw, at.act, at.speed);
    }
    this.stage.spectators(`${h.id}:fans`, 12, fx, fz, 12, 30, now - h.start, "cheer", null, "ski", "skier", undefined, this.offCourse);
    this.stage.chant(`${h.id}:fans`, ["Hop hop hop!", "Kovaa! Kovaa!", "Gate! GATE!", "Faster than my ex!"], fx, this.stage.y(fx, fz) + 2.4, fz, 4);
  }

  bigair(h: Happening, now: number, live: boolean, s: SimState): void {
    const K = this.stage.places.kicker;
    const [lx, lz] = K.lip;
    const [dx, dz] = K.dir;
    const yaw = yawOf(dx, dz);
    const ly = this.stage.y(lx, lz);
    const back = this.stage.y(lx - dx * RAMP_L, lz - dz * RAMP_L);
    this.stage.props.kickers.add(lx, ly, lz, yaw, 1, 1, 1, -Math.atan2(back - ly, RAMP_L));
    const [sx, sz] = K.start;
    this.stage.props.huts.add(sx - dz * 6, this.stage.y(sx - dz * 6, sz + dx * 6), sz + dx * 6, yaw);
    const [tx, tz] = K.table,
      [ax, az] = K.land;
    this.stage.props.stalls.add(tx, this.stage.y(tx, tz), tz, yawOf(ax - tx, az - tz) + Math.PI);
    this.hang(this.stands.air);
    const fx = (ax - tx) / 16,
      fz = (az - tz) / 16;
    const rs = this.rules.airStatus(s);
    const shown = rs?.last ? `${rs.id}:${rs.tries}` : "";
    const fresh = shown && shown !== this.airShown;
    JUDGES.forEach((name, i) => {
      const lat = (i - 1) * 1.1;
      const jx = tx - fx * 0.9 - fz * lat,
        jz = tz - fz * 0.9 + fx * lat;
      const a = this.stage.actors.get(`${h.id}:j${i}`, "local", "local", (l) => {
        l.jacket = C(["#1f3f9f", "#c8141c", "#ffd21a"][i]);
        l.hatType = 2;
      });
      const card = !!rs?.last && this.stage.time - this.airCardT < 6;
      this.stage.actors.set(a, jx, this.stage.y(jx, jz), jz, yawOf(fx, fz), card ? "cheer" : i === 1 ? "phone" : "idle");
      if (fresh && rs?.last) this.stage.say(`${name.split(" ")[0]}: ${rs.last.judges[i].toFixed(1)}`, jx, this.stage.y(jx, jz) + 2.3, jz, false);
    });
    if (fresh) {
      this.airShown = shown;
      this.airCardT = this.stage.time;
      audio.play(rs!.last!.landed ? "cheer" : "groan", { x: ax, y: this.stage.y(ax, az) + 1.5, z: az }, { gain: 0.8, ref: 20 });
    }
    this.stage.spectators(`${h.id}:fans`, 14, ax - dz * 13, az + dx * 13, 6, 25, now - h.start, "cheer", [ax, az], "ski", "skier");
    if (!live) return;
    const field = bigairField(h);
    const { n, t } = turnAt(now, h.start, AIR_EVERY, this.turn);
    const rider = field[((n % field.length) + field.length) % field.length];
    const a = this.stage.actors.get(`${h.id}:rider${n % 5}`, "ski", "skier", (l) => (l.hatType = 1));
    const way = (this.airRider ??= new AirRider(K, (x, z) => this.stage.y(x, z)));
    const { x, y, z, yaw: facing, speed, act } = way.at(t, rider.spin, this.airPlace);
    this.stage.actors.set(a, x, y, z, facing, act, speed);
    const ro = t - AIR_LIP_T - way.flight;
    if (ro >= 0 && ro < 0.2) {
      this.stage.say(`${rider.name.split(" ")[0]}: ${rider.trick}!`, x, y + 2.4, z, false);
      audio.play("cheer", { x: ax, y: this.stage.y(ax, az) + 1.5, z: az }, { gain: 0.6, ref: 15 });
    }
    if (ro > 2 && ro < 2.4)
      JUDGES.forEach((_, i) => {
        const lat = (i - 1) * 1.1;
        const jx = tx - fx * 0.9 - fz * lat,
          jz = tz - fz * 0.9 + fx * lat;
        this.stage.say((Math.round((rider.score / 3 + (hash01(n, i) - 0.5) * 1.5) * 2) / 2).toFixed(1), jx, this.stage.y(jx, jz) + 2.3, jz);
      });
    this.stage.chant(
      `${h.id}:fans`,
      ["SEND IT!", "Hyvä!", "Was that a 720 or a fall?", "Do a backflip! (S)", "Land it, land it!"],
      ax - dz * 13,
      this.stage.y(ax - dz * 13, az + dx * 13) + 2.4,
      az + dx * 13,
      5,
    );
  }
}
