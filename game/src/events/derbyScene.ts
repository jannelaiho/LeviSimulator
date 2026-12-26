import { derbyOf } from "../bus/wire";
import type { SimState } from "../sim";
import { DERBY_CPS, DERBY_HEAT, DERBY_HERDER, DERBY_LAPS, DERBY_LINEUP, derbyHeat, RIVAL_DEER_M, rivalPlace, rivalWay } from "./derbyRun";
import type { EventsNet } from "./eventsNet";
import { grazing, type Rules } from "./rules";
import type { Happening } from "./schedule";
import { newRig, SLED_AHEAD_M } from "./sledRoom";
import { C, yawOf, type Stage } from "./stage";

const NOBODY: [] = [];
const o4 = [0, 0, 0, 0];

/** The reindeer derby: its course, the rivals, and the sleighs of the player and their friends. */
export class DerbyScene {
  private readonly rival = { x: 0, z: 0, yaw: 0 };

  constructor(
    private readonly stage: Stage,
    private readonly rules: Rules,
    private readonly net: EventsNet | null | undefined,
  ) {}

  show(h: Happening, now: number, live: boolean, s: SimState, at: { x: number; z: number } | null): void {
    const D = this.stage.places.derby;
    const L = D.loop;
    const lap = L.total;
    for (let k = 0; k < DERBY_CPS; k++) {
      const c = this.rules.derbyCp(k, o4);
      const nx = -c[3],
        nz = c[2];
      for (const side of [-1, 1]) {
        const px = c[0] + nx * side * 7,
          pz = c[1] + nz * side * 7;
        this.stage.props.poles.add(px, this.stage.y(px, pz), pz);
      }
      this.stage.props.flags.add(c[0] + nx * 7.4, this.stage.y(c[0], c[1]), c[1] + nz * 7.4, Math.atan2(nx, nz) + Math.PI / 2, 1, 1, 1);
      this.stage.props.tint(this.stage.props.flags, k === DERBY_CPS - 1 ? C("#ffd21a") : k % 2 ? C("#e01e1e") : C("#1e5fe0"));
    }
    const [sx, sz] = D.start,
      [dx, dz] = D.dir;
    this.stage.props.banners.derby.add(sx, this.stage.y(sx, sz), sz, yawOf(dx, dz));
    const [tx, tz] = D.tent;
    this.stage.props.stalls.add(tx, this.stage.y(tx, tz), tz, yawOf(sx - tx, sz - tz));
    const herder = this.stage.actors.get(`${h.id}:herder`, "local", "local", (l) => {
      l.jacket = C("#1f3f9f");
      l.hat = C("#c8141c");
      l.hatType = 2;
    });
    const hx = tx + (sx - tx) * DERBY_HERDER,
      hz = tz + (sz - tz) * DERBY_HERDER;
    this.stage.actors.set(herder, hx, this.stage.y(hx, hz), hz, yawOf(sx - hx, sz - hz), "wave");
    this.stage.props.reindeer(hx + 2.2, this.stage.y(hx + 2.2, hz), hz, yawOf(sx - hx, sz - hz) + 0.8);
    this.stage.chant(
      `${h.id}:herder`,
      ["Sign up here! (E)", "Pertti bites. Only a little.", "Hold the reins, not the antlers!", "Next heat soon!"],
      hx,
      this.stage.y(hx, hz) + 2.2,
      hz,
      5,
    );
    const ox = (tx - sx) / 9,
      oz = (tz - sz) / 9;
    this.stage.spectators(`${h.id}:fans`, 12, tx + ox * 7 + oz * 6, tz + oz * 7 - ox * 6, 4, 22, now - h.start, "cheer", [sx, sz], "street", "tourist");
    if (!live) return;
    const clock = this.rules.clock();
    const heat = Math.floor(clock / DERBY_HEAT);
    const t = clock - heat * DERBY_HEAT - DERBY_LINEUP;
    const total = lap * DERBY_LAPS;
    derbyHeat(heat, lap).forEach((nn, i) => {
      const { x, z, yaw } = rivalPlace(D, rivalWay(nn, t, total), i, this.rival);
      const eats = nn.stopAt > 0 && t > nn.stopAt * nn.T && t < nn.stopAt * nn.T + 3;
      if (eats) this.stage.chant(`${h.id}:lichen${i}`, ["…munch…", "LICHEN!", "Not now!!"], x, this.stage.y(x, z) + 2.3, z, 2);
      this.sled(`${h.id}:npc${i}`, x, z, yaw, i);
    });
    const r = this.rules.sledStatus(s);
    if (r) {
      this.playerSled(at ? at.x : r.x, at ? at.z : r.z, r.yaw, grazing(r.stop), 0);
    }
    if (t > 0 && t < 70)
      this.stage.chant(
        `${h.id}:fans`,
        ["PORO! PORO!", "Go left! LEFT!", "Hyvä poro!", "That one's eating the course!"],
        tx,
        this.stage.y(tx, tz) + 2.4,
        tz,
        3.5,
      );
  }

  /** Also after the derby has closed, while a friend finishes the last heat. */
  showFriends(dt: number): void {
    const friends = this.net?.remotes.list ?? NOBODY;
    for (let i = 0; i < friends.length; i++) {
      const f = friends[i],
        c = f.cur;
      if (!c || !f.visible) continue;
      const graze = derbyOf(c);
      // friends move on after this in the frame, so the sleigh is put where its driver is about to be
      if (graze >= 0) this.playerSled(c.x + f.velocityX * dt, c.z + f.velocityZ * dt, c.yaw, graze, i + 1);
    }
  }

  meetFriends(): void {
    const friends = this.net?.remotes.list ?? NOBODY;
    const room = this.rules.sledRoom;
    room.me = this.net?.selfId ?? 0;
    let n = 0;
    for (let i = 0; i < friends.length; i++) {
      const f = friends[i],
        c = f.cur;
      if (!c || !f.visible || f.muted || derbyOf(c) < 0) continue;
      if (n === room.friends.length) room.friends.push(newRig());
      const rig = room.friends[n++];
      rig.id = f.id;
      rig.yaw = c.yaw;
      rig.x = c.x - Math.sin(c.yaw) * SLED_AHEAD_M;
      rig.z = c.z - Math.cos(c.yaw) * SLED_AHEAD_M;
      rig.vx = f.velocityX;
      rig.vz = f.velocityZ;
      rig.yields = true;
    }
    room.friendCount = n;
  }

  private playerSled(x: number, z: number, yaw: number, graze: number, who: number): void {
    const y = this.stage.y(x, z);
    const fx = -Math.sin(yaw),
      fz = -Math.cos(yaw);
    this.stage.props.sleighs.add(x + fx * SLED_AHEAD_M, y, z + fz * SLED_AHEAD_M, yaw);
    this.stage.props.reindeer(x + fx * 3.3, y, z + fz * 3.3, yaw, who, graze);
  }

  private sled(key: string, x: number, z: number, yaw: number, i: number): void {
    const y = this.stage.y(x, z);
    const fx = -Math.sin(yaw),
      fz = -Math.cos(yaw);
    this.stage.props.sleighs.add(x, y, z, yaw);
    this.stage.props.reindeer(x + fx * RIVAL_DEER_M, y, z + fz * RIVAL_DEER_M, yaw, i);
    const drv = this.stage.actors.get(key, "local", "local", (l) => (l.hat = C(["#e0302a", "#2a62e0", "#29a84a"][i % 3])));
    this.stage.actors.set(drv, x - fx * 0.3, y + 0.45, z - fz * 0.3, yaw, "sit");
  }
}
