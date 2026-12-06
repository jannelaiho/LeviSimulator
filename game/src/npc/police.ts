/**
 * The poliisi on the ground (render side of the wanted system, src/sim/wanted.ts): up to two vans with
 * blue lights drive to you (or to where you were last seen), two officers per van jump out and chase
 * you on foot shouting Finnish, slip on the ice, search around your last known position, wait outside
 * the door you hid behind (★★★), then walk back to the van and drive off.
 *
 * Purely visual + a few callbacks: onSeen (they can see the player), onCaught (tackled / grabbed),
 * onAssault (somebody flattened an officer). Orders come from the sim each frame (setOrders).
 * Vans are drawn through Vehicles (the first one as Vehicles.police, so the siren audio and beacons
 * follow it; the second as an extra).
 */
import * as THREE from "three";
import type { World } from "../types";
import { crashPose, idlePose, walkPose, stridePhase } from "./anim";
import { lodFor, spawnHidden, unseen, type Body, type Ctx } from "./common"; // (popin) spawnHidden
import type { Brawl } from "./fight";
import { FEAT, newPose, type Look, type Pose } from "./rig";
import { angDiff, clamp, Rng } from "./rng";
import type { Vehicles } from "./vehicles";
import { GridNav } from "./nav";
import { OUT as WALL, wallsOf } from "./walls"; // (navcol)
import { CONE_OFFICER, CONE_VAN, SP_AHEAD, SP_CAR, SP_DOOR, SP_LKP, canSeeFrom } from "../sim/policeIntel"; // (policeintel)

type VanV = NonNullable<Vehicles["police"]>;

export interface PoliceOrders {
  /** a pursuit is on (chase or search) */
  active: boolean;
  stars: number;
  phase: "none" | "chase" | "search" | "lost";
  /** seconds since the poliisi last saw the player */
  unseen: number;
  /** last known position */
  lx: number;
  lz: number;
  /** door to stake out (player hiding indoors at ★★★) */
  door: { x: number; z: number } | null;
  /** player is driving: the drive pursuit (sim/vehicle.ts) takes over, officers stand down */
  driving: boolean;
  /** player flattened / tumbling: easy pickings */
  playerDown: boolean;
  /** 0..1 */
  drunk: number;
  /** drive pursuit -> foot: a van parks here and the officers bail out (consumed) */
  handoff: { x: number; z: number; yaw: number } | null;
  /** they just want a word: walk up, then onTalk (src/player/policeTalk.ts) instead of a tackle */
  talk?: boolean;
  /** (police) being booked (sim/wanted.ts BustState): hold on to the player, walk them to the van, talk, let go */
  bust?: { stage: "cuff" | "walk" | "talk" | "release"; t: number; tx: number | null; tz: number | null; fine: number; gun: boolean; drunk: boolean } | null;
  /** (police) roadside stop (sim/vehicle.ts PoliceState.seq): an officer walks from the van to the driver's window and back */
  stop?: { stage: "walk" | "talk" | "back"; t: number; walk: number; cx: number; cz: number; cyaw: number; impound: boolean; drunk: boolean } | null;
  /** (police) the drive-pursuit van (sim/vehicle.ts d.police) while it exists */
  dvan?: { x: number; z: number; yaw: number; phase: string } | null;
  /** (policeintel) they can see the player right now (sim/policeIntel.ts seeing); off = they go by lx / lz only */
  seeing?: boolean;
  /** (policeintel) view range (m) for spotting the player */
  seeR?: number;
  /** (policeintel) LKP generation (changes when the LKP moves) and the search plan for it: [x, z, kind, sub] (policeIntel searchPoints; sub = venue index for doors) */
  gen?: number;
  pts?: number[];
}

/** (police) exit / board: stepping out of / into the van through the side door; winded: gave up running, catching breath;
 * bust: holding / escorting / talking to the arrested player; stop: the roadside-stop officer */
type OfficerMode = "ride" | "exit" | "board" | "chase" | "search" | "wait" | "return" | "winded" | "bust" | "stop";

interface Van {
  v: VanV;
  state: "arrive" | "parked" | "leave";
  t: number;
  stuckT: number;
  lastD: number;
  officers: Officer[];
  sirenT: number;
  /** road route to the goal (x,z pairs) and the waypoint being driven to */
  path: number[];
  wp: number;
  routeT: number;
  gx: number;
  gz: number;
  /** next line-of-sight check while arriving */
  losT?: number;
}

interface Officer extends Body {
  bestD?: number;
  /** grid-A* waypoints around buildings (src/npc/nav.ts) */
  nav?: number[] | null;
  navI?: number;
  navT?: number;
  navGX?: number;
  navGZ?: number;
  stuckT?: number;
  ghostT?: number;
  /** grabbing the player: seconds held (undefined = not grabbing). The arrest fires after GRAB_HOLD. */
  grabT?: number;
  /** closest this officer got to the player recently, and how long they've failed to close in (can't reach) */
  closeD?: number;
  blockT?: number;
  /** wall-following detour: seconds left and side (-1 / 1) */
  detT?: number;
  detDir?: number;
  /** (police) door point to step out to (exit); seconds to wait before stepping out */
  ex?: number;
  ez?: number;
  delay?: number;
  /** (police) catching breath (winded): seconds left; puffed = already gave up once this pursuit */
  windT?: number;
  puffed?: boolean;
  /** (police) bust pose: "hold" (hands on the player), "reach" (taking the gun), null */
  hold?: "hold" | "reach" | null;
  /** (police) the van side picked for getting back in (kept, so the target doesn't flip-flop) */
  boardSide?: number;
  /** (policeintel) reached the LKP without seeing anyone (-> sweep), for LKP generation lkGen; search plan generation */
  atLkp?: boolean;
  lkGen?: number;
  sGen?: number;
  look: Look;
  pose: Pose;
  van: Van;
  mode: OfficerMode;
  phase: number;
  spd: number;
  tx: number;
  tz: number;
  wanderT: number;
  touchT: number;
  shoutT: number;
  slipT: number;
  /** already reported as assaulted for the current fight */
  hit: boolean;
  side: number;
  seed: number;
}

/** Police positions for the minimap (rebuilt each frame). */
export const POLICE_BLIPS: { x: number; z: number; car: boolean }[] = [];

const RUN = 4.6;
/** (police) seconds of the booking talk (sim/brawl.ts BUST_TALK) */
const BUST_TALK_S = 5; // the player sprints 7.8 m/s on a road: easy to outrun
const SEE_R = 120;
const MAX_VANS = 2;
/** grab: start within GRAB_R (after TOUCH_T in touch range), hold for GRAB_HOLD s, the player slips free past FREE_R */
const GRAB_R = 1.2;
const TOUCH_T = 0.9;
const GRAB_HOLD = 1.6;
const FREE_R = 2.6;
/** an officer who hasn't closed in on the player for this long can't reach them: stops counting as a lookout */
const UNREACH_T = 12;

const SHOUTS = [
  "Seis! Poliisi!",
  "Pysähdy!",
  "Seis tai… tai… SEIS!",
  "Poliisi! Seis!",
  "Älä juokse!",
  "Hei! Sinä siellä!",
  "Pysähdy heti!",
  "Me tiedetään missä sun hotelli on!",
  "Juokseminen on turhaa!",
];
const SLIP = ["Hups!", "Voi pyhä sylvi!", "Liukasta!", "Perkele, jäätä!", "Voi rähmä!", "Auts!"];
const SEARCH = ["Missä se on?", "Se meni tuonne!", "Huhuu? Tule esiin!", "Tarkista lumikasat.", "Ei näy…", "Kahvi jäähtyy…"];
const WAIT = ["Me odotetaan.", "Kyllä se sieltä tulee.", "Termos on täynnä.", "Meillä on aikaa.", "Ovi on tässä. Me ollaan tässä."];
const GRAB = ["KIINNI!", "Sain sut!", "Nyt jäit kiinni!", "Käsi selän taakse!"];
const SLIPPED = ["Hups! Se pääsi irti!", "Perkele, liukas!", "Hei! Takaisin!"];
const GIVEUP = ["No, ei sitten.", "Kahville.", "Ensi kerralla!", "Paperitöitä…"];
// (policeintel) lost sight / sweeping the search spots (sim/policeIntel.ts searchPoints kinds)
const LOSTSIGHT = [
  "Missä se on? (Where did they go?)",
  "Hetkinen… minne se meni? (Wait… where'd they go?)",
  "Se oli tässä just! (They were RIGHT here!)",
  "Kadotin sen! (Lost 'em!)",
];
const AT_LKP = ["Tässä se oli. (This is where they were.)", "Ei ketään. (Nobody.)", "Jäljet loppuu tähän… (The tracks end here…)"];
const AHEAD = ["Se meni tuonne! (They went that way!)", "Tuohon suuntaan! (That way!)", "Seuraa jälkiä! (Follow the tracks!)"];
const CARS = ["Katso autojen takaa! (Check behind the cars!)", "Tarkista parkkipaikka! (Check the car park!)", "Onko se auton alla? (Under a car?!)"];
const WENT_IN = ["Se meni tuonne sisään! (They went in there!)", "Ovelle! (Cover the door!)"];
const DOOR_BARK: Record<string, string> = {
  bar: "Tarkista baari! (Check the bar!)",
  club: "Tarkista klubi! (Check the club! …ugh, the bass.)",
  restaurant: "Tarkista ravintola! (Check the restaurant!)",
  cafe: "Tarkista kahvila! (Check the café! …and grab a munkki.)",
  hotel: "Tarkista hotellin aula! (Check the hotel lobby!)",
  shop: "Tarkista kauppa! (Check the shop!)",
  rental: "Tarkista vuokraamo! (Check the ski rental!)",
  sauna: "Tarkista sauna! (Check the sauna!) …No, YOU check the sauna.",
};
const PHONE = [
  "*on the phone* Poliisi? Yes, they're RIGHT here!",
  "*dials 112* Hei, the one you're after just ran past me!",
  "*whispers into phone* …by the snowbank. Wearing a hat. Yes, a hat.",
];
const TALK_CALL = ["Hei! Hetkinen!", "Moi! A word, please?", "Ei hätää — just talking!", "Odota vähän! (Wait a sec!)", "Hei, sinä! Ei mitään vakavaa."];
const TALK_HI = ["Noniin. Mitäs täällä?", "Moi. So… what happened here?", "Iltaa. (Evening.) We had a call about you."];
const BAIL = ["SEIS! POLIISI!", "Pysähdy!", "Poliisi! Seis!"];
// (police) booking / roadside-stop / giving-up lines
const PUFF = ["Huh… huh… ensi kerralla!", "*puuh* …liian monta munkkia.", "Huh. Se oli nopea.", "Ei jaksa… kahville."];
const CUFF = ["Käsi selän taakse!", "Rauhallisesti nyt.", "Noniin. Rauhassa."];
const ESCORT = ["Tännepäin, kiitos.", "Autolle, ole hyvä.", "Kävellään vähän."];
const BOOK_HI = ["Noniin. Mitäs täällä on tapahtunut?", "Henkilöllisyystodistus, kiitos.", "Tiedätkö miksi me ollaan täällä?"];
const ADVICE = ["Pipo päähän, on kylmä.", "Mene saunaan, rauhoitu.", "Ei enää tänään, okei?", "Juo vettä välillä."];
const BYE = ["Hyvää illanjatkoa!", "Ei nähdä enää tänään, eihän?", "Ja kotiin siitä."];
const STOP_HI = ["Iltaa. Poliisi. Puhalla tähän, kiitos.", "Päivää. Rutiinitarkastus. Puhalla, kiitos.", "Moi. Ajokortti ja puhallus, kiitos."];

const NAVY = new THREE.Color("#1b2846");
const DARK = new THREE.Color("#141a2a");
const REFLECT = new THREE.Color("#dfe8ff");
const SKINS = ["#f3d2bd", "#eac0a2", "#dca587", "#f6dccb"].map((h) => new THREE.Color(h));
const HAIRS = ["#2a1c14", "#6b4a2e", "#d8b46a", "#9a9a9a"].map((h) => new THREE.Color(h));
const GLOVE = new THREE.Color("#111111");
const BOOT = new THREE.Color("#151515");
const VAN_WHITE = new THREE.Color("#f4f6f8");
const P = new THREE.Vector3();

function officerLook(r: Rng): Look {
  let feat = FEAT.REFLECT | FEAT.POCKETS | FEAT.GLOVE | FEAT.LACES | FEAT.HAIR | FEAT.STRIPE | FEAT.TWO_TONE;
  if (r.chance(0.35)) feat |= FEAT.MUSTACHE;
  if (r.chance(0.2)) feat |= FEAT.BEARD;
  return {
    jacket: NAVY,
    pants: DARK,
    hat: NAVY,
    glove: GLOVE,
    boot: BOOT,
    scarf: DARK,
    skin: r.pick(SKINS),
    gear: NAVY,
    hatType: 0,
    scale: r.range(0.97, 1.08),
    bulk: r.range(1.08, 1.18),
    accent: REFLECT,
    hair: r.pick(HAIRS),
    feat,
    mouth: FEAT.FLAT,
    stoop: 0,
    limb: r.range(1, 1.12),
    seed: r.next(),
  };
}

export class PoliceForce {
  private vans: Van[] = [];
  private rng: Rng;
  private orders: PoliceOrders = {
    active: false,
    stars: 0,
    phase: "none",
    unseen: 99,
    lx: 0,
    lz: 0,
    door: null,
    driving: false,
    playerDown: false,
    drunk: 0,
    handoff: null,
  };
  private seeT = 0;
  private spawnCd = 0;
  private probe = new THREE.Vector3();
  onSeen: ((x: number, z: number) => void) | null = null;
  /** (police) (x, z): beside the van, where the player is walked to for the booking */
  onCaught: ((x?: number, z?: number) => void) | null = null;
  onAssault: (() => void) | null = null;
  /** an officer walked up for a chat (orders.talk); fired once per approach */
  onTalk: (() => void) | null = null;
  private talking = false;
  private talkT = 0;
  /** after an arrest: no second grab for a moment (the sim clears the pursuit on the next step) */
  private caughtCd = 0;
  /** an officer started grabbing the player (UI toast hook) */
  onGrab: (() => void) | null = null;
  private nav: GridNav;
  private frameNo = 0;
  /** (police) the officer holding the player during a bust, lines said so far (bit mask), last frame's context */
  private bustGrab: Officer | null = null;
  private bustSaid = 0;
  private lastC: Ctx | null = null;
  /** (police) the roadside-stop officer + a stand-in "van" following the sim's drive-pursuit van */
  private stopCop: Officer | null = null;
  private stopVan: Van | null = null;
  private stopSaid = 0;
  /** (police) seconds spent failing to find an out-of-sight spawn point */
  private spawnFail = 0;
  /** (policeintel) a bystander phoned in where the player is (x, z): the glue queues a witness report */
  onWitness: ((x: number, z: number) => void) | null = null;
  private witnessT = 2;
  /** (policeintel) next search spot handed out (fans the officers out over the plan), for plan generation planGen */
  private searchNext = 0;
  private planGen = -1;
  /** (policeintel) line-of-sight probe for canSeeFrom (bound once: no per-check closure) */
  private readonly blocked = (x: number, z: number): boolean => {
    this.probe.set(x, 0, z);
    return this.world.collide(this.probe, 0.2);
  };

  constructor(
    private world: World,
    private vehicles: Vehicles,
    private brawl: Brawl,
    seed: number,
  ) {
    this.rng = new Rng(seed);
    this.nav = new GridNav(world, 0.45);
    vehicles.policeExternal = true;
  }

  setOrders(o: PoliceOrders): void {
    const h = o.handoff ?? this.orders.handoff;
    Object.assign(this.orders, o);
    this.orders.handoff = h;
  }

  /** Vans on their way / parked (not driving off). */
  get active(): boolean {
    return this.vans.some((v) => v.state !== "leave");
  }
  get vanCount(): number {
    return this.vans.length;
  }
  get officerCount(): number {
    let n = 0;
    for (const v of this.vans) for (const o of v.officers) if (o.mode !== "ride") n++;
    return n;
  }
  /** debug / tests: officers and vans */
  debug(): {
    vans: { x: number; z: number; state: string }[];
    officers: { x: number; z: number; mode: string; fight: string | null; slip: boolean; grab: number | null; block: number }[];
  } {
    return {
      vans: this.vans.map((v) => ({ x: v.v.x, z: v.v.z, state: v.state })),
      officers: [...this.vans.flatMap((v) => v.officers), ...(this.stopCop ? [this.stopCop] : [])]
        .filter((o) => o.mode !== "ride")
        .map((o) => ({ x: o.x, z: o.z, mode: o.mode, fight: o.fight?.mode ?? null, slip: o.slipT > 0, grab: o.grabT ?? null, block: o.blockT ?? 0 })),
    };
  }

  isOfficer(b: Body | null | undefined): boolean {
    if (!b) return false;
    for (const v of this.vans) if ((v.officers as Body[]).includes(b)) return true;
    return false;
  }

  /** Spawn a van ~110 m from (x, z), on a road if there is one, or parked right there (handoff). */
  private spawnVan(c: Ctx, x: number, z: number, parkedYaw: number | null): boolean {
    // (police) arrives from somewhere nobody is looking (after ~8 s of trying, from the best spot anyway)
    const at = parkedYaw === null ? this.approach(c, x, z) : null;
    if (parkedYaw === null && !at) return false;
    const v: VanV = {
      active: true,
      x,
      y: 0,
      z,
      r: 2,
      h: 2.2,
      role: null,
      type: 6,
      cur: { r: 0, i: 0, dir: 1, t: 0 },
      v: 0,
      vmax: 11,
      yaw: parkedYaw ?? 0,
      pitch: 0,
      color: VAN_WHITE,
      look: null,
      honkT: 0,
      stopT: 0,
      run: 0,
      s: 0,
    };
    if (parkedYaw === null && at) {
      v.x = at[0];
      v.z = at[1];
      v.yaw = Math.atan2(-(x - v.x), -(z - v.z));
      v.v = 6;
    }
    v.y = this.world.heightAt(v.x, v.z);
    const van: Van = {
      v,
      state: parkedYaw === null ? "arrive" : "parked",
      t: 0,
      stuckT: 0,
      lastD: 1e9,
      officers: [],
      sirenT: 0,
      path: [],
      wp: 0,
      routeT: 4,
      gx: x,
      gz: z,
    };
    if (parkedYaw === null) this.reroute(van, x, z);
    for (let i = 0; i < 2; i++) {
      const o: Officer = {
        x: v.x,
        y: v.y,
        z: v.z,
        yaw: v.yaw,
        r: 0.36,
        h: 1.8,
        role: "police",
        kind: "patrol",
        drunk: 0,
        fight: null,
        look: officerLook(this.rng),
        pose: newPose(),
        van,
        mode: "ride",
        phase: this.rng.next() * 6,
        spd: 0,
        tx: v.x,
        tz: v.z,
        wanderT: 0,
        touchT: 0,
        shoutT: this.rng.range(0.5, 2),
        slipT: 0,
        hit: false,
        side: i === 0 ? -1 : 1,
        seed: this.rng.next() * 7,
      };
      van.officers.push(o);
    }
    this.vans.push(van);
    if (parkedYaw !== null) this.unload(c, van);
    return true;
  }

  /**
   * (police) Vans are solid: push a walker (the player via NpcSystem.pushPlayer, pedestrians every frame) out of
   * each van's box. Returns true when it pushed. Officers aren't pushed (they get in through the side).
   */
  pushOut(p: { x: number; z: number; vx?: number; vz?: number }, r = 0.35): boolean {
    let pushed = false;
    for (const van of this.vans) {
      const v = van.v;
      const dx = p.x - v.x,
        dz = p.z - v.z;
      if (Math.abs(dx) > 5 || Math.abs(dz) > 5) continue;
      const fx = -Math.sin(v.yaw),
        fz = -Math.cos(v.yaw),
        rx = Math.cos(v.yaw),
        rz = -Math.sin(v.yaw);
      const lf = dx * fx + dz * fz,
        lr = dx * rx + dz * rz;
      const hl = 2.5 + r,
        hw = 1.0 + r;
      if (Math.abs(lf) >= hl || Math.abs(lr) >= hw) continue;
      let nx: number, nz: number, k: number;
      if (hl - Math.abs(lf) < hw - Math.abs(lr)) {
        k = (hl - Math.abs(lf)) * Math.sign(lf || 1);
        nx = fx;
        nz = fz;
      } else {
        k = (hw - Math.abs(lr)) * Math.sign(lr || 1);
        nx = rx;
        nz = rz;
      }
      p.x += nx * k;
      p.z += nz * k;
      if (p.vx !== undefined && p.vz !== undefined) {
        const sx = nx * Math.sign(k),
          sz = nz * Math.sign(k);
        const vn = p.vx * sx + p.vz * sz;
        if (vn < 0) {
          p.vx -= sx * vn;
          p.vz -= sz * vn;
        }
      }
      pushed = true;
    }
    return pushed;
  }

  /** (police) a door point on the van's side (side -1 = left / driver, 1 = right), `out` m from its centre line, pushed out of walls */
  private door(van: Van, side: number, out = 1.7): [number, number] {
    const v = van.v;
    const rx = Math.cos(v.yaw),
      rz = -Math.sin(v.yaw);
    this.probe.set(v.x + rx * side * out, 0, v.z + rz * side * out);
    this.world.collide(this.probe, 0.4);
    return [this.probe.x, this.probe.z];
  }

  /** (police) which side of the van (x, z) is on */
  private sideOf(van: Van, x: number, z: number): number {
    const v = van.v;
    return (x - v.x) * Math.cos(v.yaw) - (z - v.z) * Math.sin(v.yaw) >= 0 ? 1 : -1;
  }

  /** (police) true when the camera can't see (x, z) (for the glue: drop the departing drive van / tow impounded cars) */
  unseenAt(x: number, y: number, z: number, minCam = 0): boolean {
    const c = this.lastC;
    if (!c) return false;
    if (Math.hypot(x - c.cam.x, z - c.cam.z) < minCam) return false;
    return unseen(c, x, y, z);
  }

  /**
   * Dijkstra over the road network (main roads + streets) outwards from the vertex nearest to (x, z),
   * limited to `radius`. Keys are road * 100000 + vertex. Null if there is no road near.
   */
  private roadTree(x: number, z: number, radius: number): { cost: Map<number, number>; prev: Map<number, number> } | null {
    const net = this.vehicles.net;
    const cur = net.nearest(x, z, 120);
    if (!cur) return null;
    const cost = new Map<number, number>();
    const prev = new Map<number, number>();
    const heap: [number, number][] = [];
    const push = (k: number, c: number, from: number) => {
      const old = cost.get(k);
      if (old !== undefined && old <= c) return;
      cost.set(k, c);
      prev.set(k, from);
      heap.push([c, k]);
      let i = heap.length - 1;
      while (i > 0) {
        const pi = (i - 1) >> 1;
        if (heap[pi][0] <= heap[i][0]) break;
        [heap[pi], heap[i]] = [heap[i], heap[pi]];
        i = pi;
      }
    };
    const pop = (): [number, number] => {
      const top = heap[0];
      const last = heap.pop()!;
      if (heap.length) {
        heap[0] = last;
        let i = 0;
        for (;;) {
          const l = i * 2 + 1,
            r = l + 1;
          let m = i;
          if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
          if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
          if (m === i) break;
          [heap[m], heap[i]] = [heap[i], heap[m]];
          i = m;
        }
      }
      return top;
    };
    for (const i of [cur.i, cur.i + 1]) {
      const p = net.roads[cur.r].pts;
      if (i < net.roads[cur.r].n) push(cur.r * 100000 + i, Math.hypot(p[i * 2] - x, p[i * 2 + 1] - z), -1);
    }
    let guard = 0;
    while (heap.length && guard++ < 20000) {
      const [c, k] = pop();
      if (c > (cost.get(k) ?? Infinity)) continue;
      if (c > radius) break;
      const r = Math.floor(k / 100000),
        i = k % 100000;
      const road = net.roads[r];
      const p = road.pts;
      for (const j of [i - 1, i + 1]) {
        if (j < 0 || j >= road.n) continue;
        push(r * 100000 + j, c + Math.hypot(p[j * 2] - p[i * 2], p[j * 2 + 1] - p[i * 2 + 1]), k);
      }
      const node = road.node[i];
      if (node >= 0) {
        const l = net.links[node];
        for (let q = 0; q < l.length; q += 2) push(l[q] * 100000 + l[q + 1], c, k);
      }
    }
    return { cost, prev };
  }

  private vertex(k: number, out: number[]): void {
    const p = this.vehicles.net.roads[Math.floor(k / 100000)].pts;
    const i = k % 100000;
    out.push(p[i * 2], p[i * 2 + 1]);
  }

  /** Follow the tree from vertex k back to the root (the goal), as x,z pairs, then the goal itself. */
  private pathFrom(tree: { prev: Map<number, number> }, k: number, gx: number, gz: number): number[] {
    const out: number[] = [];
    let guard = 0;
    while (k >= 0 && guard++ < 5000) {
      this.vertex(k, out);
      k = tree.prev.get(k) ?? -1;
    }
    out.push(gx, gz);
    return out;
  }

  /**
   * Where a van comes in from: a road vertex 110-200 m (by road) from the goal, preferring main roads, and
   * (police) out of sight; null = none hidden right now (try again shortly; after ~8 s take the best anyway).
   */
  private approach(cx: Ctx, x: number, z: number): [number, number] | null {
    const tree = this.roadTree(x, z, 320);
    const anyway = this.spawnFail > 8;
    // (popin) camera forward (towards the player) for the fallback: never pop a van in on screen or close by
    const cam = cx.cam,
      fdx = cx.px - cam.x,
      fdz = cx.pz - cam.z,
      fl = Math.hypot(fdx, fdz) || 1;
    if (tree) {
      let best = -1,
        bs = Infinity;
      for (const [k, c] of tree.cost) {
        if (c < 100 || c > 300) continue;
        const r = Math.floor(k / 100000),
          i = k % 100000;
        const p = this.vehicles.net.roads[r].pts;
        if (Math.hypot(p[i * 2] - x, p[i * 2 + 1] - z) < 60) continue;
        const sx = p[i * 2],
          sz = p[i * 2 + 1],
          sy = this.world.heightAt(sx, sz);
        const dc = Math.hypot(sx - cam.x, sz - cam.z);
        // (popin) out of sight now and over the next seconds of camera travel, >= 60 m from the camera; after ~8 s
        // of failing ("anyway"): still >= 60 m away, the least visible spot (behind the camera, far) wins
        let pen = 0;
        if (!anyway) {
          if (!spawnHidden(cx, sx, sy, sz, 380, 60)) continue;
        } else {
          if (dc < 60) continue;
          if (!unseen(cx, sx, sy, sz)) pen = 400 + Math.max(0, 300 - dc) * 2 + Math.max(0, ((sx - cam.x) * fdx + (sz - cam.z) * fdz) / fl);
        }
        const sc = pen + Math.abs(c - 140) + (c > 220 ? 40 : 0) + (this.vehicles.net.roads[r].kind === "main" ? 0 : 25) + this.rng.next() * 30;
        if (sc < bs) {
          bs = sc;
          best = k;
        }
      }
      if (best >= 0) {
        const out: number[] = [];
        this.vertex(best, out);
        return [out[0], out[1]];
      }
    }
    if (!anyway) return null;
    // (popin) no road around: come in from behind the camera, ~90 m out (was a fixed offset that could be on screen)
    return [cam.x - (fdx / fl) * 90, cam.z - (fdz / fl) * 90];
  }

  /** Plan the van's route to (x, z) along the roads (straight line if there are none). */
  private reroute(van: Van, x: number, z: number): void {
    van.gx = x;
    van.gz = z;
    van.routeT = 4;
    van.wp = 0;
    const tree = this.roadTree(x, z, 400);
    const cur = tree ? this.vehicles.net.nearest(van.v.x, van.v.z, 40) : null;
    if (!tree || !cur) {
      van.path = [x, z];
      return;
    }
    // start from whichever end of the van's segment is cheaper
    const a = cur.r * 100000 + cur.i,
      b = cur.r * 100000 + cur.i + 1;
    const ca = tree.cost.get(a),
      cb = tree.cost.get(b);
    const k = ca === undefined ? (cb === undefined ? -1 : b) : cb === undefined || ca <= cb ? a : b;
    van.path = k >= 0 ? this.pathFrom(tree, k, x, z) : [x, z];
  }

  /** Parked: (police) the doors open and the officers step out of the side doors (from inside the van body). */
  private unload(c: Ctx, van: Van): void {
    const v = van.v;
    van.state = "parked";
    v.v = 0;
    van.officers.forEach((o, i) => {
      o.x = v.x;
      o.z = v.z;
      o.y = this.world.heightAt(o.x, o.z);
      o.yaw = v.yaw + (o.side > 0 ? -Math.PI / 2 : Math.PI / 2);
      [o.ex, o.ez] = this.door(van, o.side);
      o.delay = 0.25 + i * 0.35;
      o.mode = "exit";
      o.touchT = 0;
      o.spd = 0;
    });
    void c;
  }

  /** (police) step out through the door (exit) or in (board); returns true while it lasts */
  private doorStep(c: Ctx, of: Officer): boolean {
    const dt = c.dt;
    const v = of.van.v;
    if (of.mode === "exit") {
      if ((of.delay ?? 0) > 0) {
        of.delay! -= dt;
        of.x = v.x;
        of.z = v.z;
        return true;
      }
      const dx = of.ex! - of.x,
        dz = of.ez! - of.z,
        d = Math.hypot(dx, dz);
      const st = Math.min(d, 2.4 * dt);
      if (d > 1e-3) {
        of.x += (dx / d) * st;
        of.z += (dz / d) * st;
        of.yaw += angDiff(of.yaw, Math.atan2(-dx, -dz)) * Math.min(1, dt * 10);
      }
      of.spd = 2.4;
      of.phase += stridePhase(st, 2.4);
      of.y = this.world.heightAt(of.x, of.z);
      if (d < 0.08) {
        of.mode = "chase"; // the mode is picked properly next frame
        of.boardSide = undefined;
        of.spd = 0;
        if (of === of.van.officers[0] && of.van !== this.stopVan) c.say(this.rng.pick(BAIL), of.x, of.y + of.h + 0.3, of.z, false, "Poliisi");
      }
      c.bodies.push(of);
      return true;
    }
    if (of.mode === "board") {
      const dx = v.x - of.x,
        dz = v.z - of.z,
        d = Math.hypot(dx, dz);
      const st = Math.min(d, 2 * dt);
      if (d > 1e-3) {
        of.x += (dx / d) * st;
        of.z += (dz / d) * st;
      }
      of.spd = 2;
      of.phase += stridePhase(st, 2);
      of.y = this.world.heightAt(of.x, of.z);
      if (d < 0.3) {
        of.mode = "ride";
        of.spd = 0;
        of.grabT = undefined;
        of.hold = null;
      }
      return true;
    }
    return false;
  }

  update(c: Ctx): void {
    const o = this.orders;
    const dt = c.dt;
    POLICE_BLIPS.length = 0;
    this.lastC = c;
    if (dt <= 0) {
      this.publish(c);
      return;
    }
    this.spawnCd -= dt;
    this.caughtCd -= dt;
    this.frameNo++;
    if (!o.active || !o.talk) this.talking = false;
    else if (this.talking && this.nearestOfficer(c.px, c.pz) > 6) this.talking = false; // walked off before the chat opened: ask again
    // (police) the chat never opened (a menu was up…): ask again rather than standing there forever
    if (this.talking) {
      this.talkT += dt;
      if (this.talkT > 10) this.talking = false;
    } else this.talkT = 0;
    const pursue = o.active && !o.driving;
    if (o.handoff) {
      // (police) count only vans still on the job: departing ones (kept until out of sight) used to block the
      // hand-off, so the drive van vanished and nobody got out
      let onJob = 0;
      for (const v of this.vans) if (v.state !== "leave") onJob++;
      if (pursue && onJob < MAX_VANS + 1) this.spawnVan(c, o.handoff.x, o.handoff.z, o.handoff.yaw);
      o.handoff = null;
    }
    const want = pursue ? (o.stars >= 3 ? 2 : 1) : 0;
    let busy = 0;
    for (const v of this.vans) if (v.state !== "leave") busy++;
    if (busy < want && this.spawnCd <= 0 && (c.pmode !== "inside" || busy === 0)) {
      // the first van heads for the call; backup comes in towards the player. (police) Only from out of sight:
      // no hidden road spot right now = try again in a moment
      // (policeintel) backup heads for the last known position too, never straight for the player
      if (this.spawnVan(c, o.lx, o.lz, null)) {
        this.spawnCd = busy === 0 ? 6 : 10;
        this.spawnFail = 0;
      } else {
        this.spawnCd = 0.5;
        this.spawnFail += 0.5;
      }
    }
    if (!o.bust) {
      this.bustGrab = null;
      this.bustSaid = 0;
    }

    for (let i = this.vans.length - 1; i >= 0; i--) {
      const van = this.vans[i];
      van.t += dt;
      this.updateVan(c, van, pursue);
      for (const of of van.officers) this.updateOfficer(c, of, pursue);
      // (police) gone only when nobody sees it go: out of sight and well away (or really far)
      const dc = Math.hypot(van.v.x - c.cam.x, van.v.z - c.cam.z);
      if (van.state === "leave" && van.officers.every((q) => q.mode === "ride") && ((dc > 90 && unseen(c, van.v.x, van.v.y ?? 0, van.v.z)) || dc > 420))
        this.vans.splice(i, 1);
    }
    this.updateStop(c);
    // (police) pedestrians / skiers don't walk through a van either
    if (this.vans.length) for (const b of c.bodies) if (b.role !== "police" && b.kind !== "deer" && !b.fight) this.pushOut(b, b.r);

    // can they see the player?
    this.seeT -= dt;
    if (this.seeT <= 0 && pursue) {
      this.seeT = 0.2;
      if (this.canSee(c)) this.onSeen?.(c.px, c.pz);
    }
    // (policeintel) out of their sight, a bystander nearby may phone it in
    this.witnessT -= dt;
    if (this.witnessT <= 0) {
      this.witnessT = 1;
      if (pursue && !o.seeing && o.phase !== "none" && o.phase !== "lost" && c.pmode !== "inside" && c.pmode !== "lift" && this.witness(c)) this.witnessT = 9;
    }
    this.publish(c);
  }

  /** Vehicles.police = the lead van (siren audio + beacons), the rest drawn as extras. Minimap blips. */
  private publish(c: Ctx): void {
    let lead: Van | null = null;
    for (const v of this.vans) if (v.state !== "leave" && !lead) lead = v;
    if (!lead && this.vans.length) lead = this.vans[0];
    this.vehicles.police = lead ? lead.v : null;
    for (const v of this.vans) {
      if (v !== lead) this.vehicles.drawExtra(6, v.v.x, v.v.y, v.v.z, v.v.yaw, v.v.pitch, v.v.color);
      POLICE_BLIPS.push({ x: v.v.x, z: v.v.z, car: true });
      for (const of of v.officers) if (of.mode !== "ride") POLICE_BLIPS.push({ x: of.x, z: of.z, car: false });
    }
    if (this.stopCop && this.stopCop.mode !== "ride") POLICE_BLIPS.push({ x: this.stopCop.x, z: this.stopCop.z, car: false });
    void c;
  }

  /**
   * (policeintel) Can any van / officer see the player: view range (orders.seeR: night, blizzard, car lights, open
   * piste), view cone (officers look where they're going; up close they notice anyway) and buildings in between.
   * A player at the wheel can be seen too (they then radio it in: the drive pursuit takes over).
   */
  private canSee(c: Ctx): boolean {
    if (c.pmode === "inside" || c.pmode === "lift") return false;
    const range = this.orders.seeR ?? SEE_R;
    for (const van of this.vans) {
      if (van.state === "leave") continue;
      if (van.state === "arrive" && canSeeFrom(van.v.x, van.v.z, van.v.yaw, CONE_VAN, c.px, c.pz, range, this.blocked)) return true;
      for (const of of van.officers) {
        if (of.mode === "ride" || of.mode === "return" || of.slipT > 0 || (of.fight && of.fight.mode === "down")) continue;
        // can't reach the player (walls, outran them): they stop reporting, so the pursuit fades to a search
        if ((of.blockT ?? 0) > UNREACH_T && Math.hypot(of.x - c.px, of.z - c.pz) > 3) continue;
        if (canSeeFrom(of.x, of.z, of.yaw, CONE_OFFICER, c.px, c.pz, range, this.blocked)) return true;
      }
    }
    return false;
  }

  /** (policeintel) a bystander within ~20 m with a clear view of the player phones it in (sometimes). */
  private witness(c: Ctx): boolean {
    for (const b of c.bodies) {
      if (!b.role || b.role === "police" || b.role === "driver" || b.fight || b.r > 1.2) continue;
      const d = Math.hypot(b.x - c.px, b.z - c.pz);
      if (d > 20 || d < 1.5) continue;
      if (!this.rng.chance(0.3)) return false; // one roll per check: not everybody calls
      if (!this.los(b.x, b.z, c.px, c.pz, d)) return false;
      c.say(this.rng.pick(PHONE), b.x, b.y + b.h + 0.3, b.z, true);
      this.onWitness?.(c.px, c.pz);
      return true;
    }
    return false;
  }

  /** Line of sight at street level: no building footprint in between (sampled every 4 m). */
  private los(ax: number, az: number, bx: number, bz: number, d: number): boolean {
    const n = Math.ceil(d / 4);
    for (let i = 1; i < n; i++) {
      const t = i / n;
      this.probe.set(ax + (bx - ax) * t, 0, az + (bz - az) * t);
      if (this.world.collide(this.probe, 0.2)) return false;
    }
    return true;
  }

  private leave(van: Van): void {
    van.state = "leave";
    van.t = 0;
    van.stuckT = 0;
    // reverse the arrival route (minus the off-road bit to the goal)
    const p = van.path;
    const out: number[] = [];
    for (let i = p.length / 2 - 2; i >= 0; i--) out.push(p[i * 2], p[i * 2 + 1]);
    van.path = out;
    van.wp = 0;
  }

  private updateVan(c: Ctx, van: Van, pursue: boolean): void {
    const v = van.v;
    const dt = c.dt;
    const o = this.orders;
    if (van.state === "parked") {
      // (police) everyone back in: a moment for the doors to shut, then off
      if (van.officers.every((q) => q.mode === "ride")) {
        van.losT = (van.losT ?? 0) + dt;
        if (van.losT > 0.9) this.leave(van);
      } else van.losT = 0;
      return;
    }
    let tx: number, tz: number;
    if (van.state === "leave") {
      // back the way we came, then away from the player
      while (van.wp < van.path.length / 2 && Math.hypot(van.path[van.wp * 2] - v.x, van.path[van.wp * 2 + 1] - v.z) < 6) van.wp++;
      if (van.wp < van.path.length / 2) {
        tx = van.path[van.wp * 2];
        tz = van.path[van.wp * 2 + 1];
      } else {
        tx = v.x + (v.x - c.px);
        tz = v.z + (v.z - c.pz);
      }
      // (police) someone on foot in front of the van: stop, toot, then edge round them
      const fx = -Math.sin(v.yaw),
        fz = -Math.cos(v.yaw);
      const ax = c.px - v.x,
        az = c.pz - v.z;
      const ahead = ax * fx + az * fz,
        lat = ax * -fz + az * fx;
      const blocked = c.pmode !== "drive" && c.pmode !== "inside" && ahead > 0 && ahead < 8 && Math.abs(lat) < 2.3;
      van.stuckT = blocked ? van.stuckT + dt : 0;
      if (blocked && van.stuckT < 2.5) {
        v.v = Math.max(0, v.v - 8 * dt);
        if (van.stuckT > 1 && van.stuckT - dt <= 1) c.say("TÖÖT! (Anteeksi, mennään ohi.)", v.x, v.y + 2.6, v.z, true);
        tx = v.x + fx * 10;
        tz = v.z + fz * 10;
      } else if (blocked) {
        const sd = lat > 0 ? -1 : 1; // steer away from them, slowly
        tx = v.x + fx * 8 - fz * sd * 4;
        tz = v.z + fz * 8 + fx * sd * 4;
        v.v = Math.min(2.5, v.v + 2 * dt);
      } else v.v = Math.min(10, v.v + 3 * dt);
    } else {
      const seenNow = !!o.seeing; // (policeintel) was o.unseen < 2 (which stayed 0 before the first sighting: omniscient)
      const gx = seenNow ? c.px : o.lx;
      const gz = seenNow ? c.pz : o.lz;
      van.routeT -= dt;
      if (van.routeT <= 0 && Math.hypot(gx - van.gx, gz - van.gz) > 25) this.reroute(van, gx, gz);
      // next waypoint (skip the ones we've reached)
      while (van.wp < van.path.length / 2 - 1 && Math.hypot(van.path[van.wp * 2] - v.x, van.path[van.wp * 2 + 1] - v.z) < 6) van.wp++;
      const last = van.wp >= van.path.length / 2 - 1;
      tx = last ? gx : van.path[van.wp * 2];
      tz = last ? gz : van.path[van.wp * 2 + 1];
      const d = Math.hypot(gx - v.x, gz - v.z);
      const want = !pursue ? 0 : d < 30 || (o.phase === "search" && !seenNow) ? 5 : v.vmax; // (policeintel) cruising a search: slow
      v.v += clamp(want - v.v, -8 * dt, 3 * dt);
      // no progress towards the goal for a while (blocked, circling) counts as stuck too
      if (d < van.lastD - 1) {
        van.lastD = d;
        van.stuckT = 0;
      } else van.stuckT += dt * (v.v < 2 ? 1.5 : 0.6);
      // park as soon as the officers have a clear line to the player (no pocket behind the van)
      if (pursue && d < 40 && d > 14) {
        van.losT = (van.losT ?? 0) - dt;
        if (van.losT <= 0) {
          van.losT = 0.5;
          if (this.nav.clear(v.x, v.z, gx, gz, 0.4)) {
            this.unload(c, van);
            return;
          }
        }
      }
      // (police) never park on top of another van: stop behind it
      let other = false;
      for (const q of this.vans) if (q !== van && q.state === "parked" && Math.hypot(q.v.x - v.x, q.v.z - v.z) < 9) other = true;
      if (pursue && (other || d < 14 || van.stuckT > (d < 45 ? 1.5 : 4) || van.t > 45)) {
        this.unload(c, van);
        return;
      }
      if (!pursue) this.leave(van);
      van.sirenT -= dt;
      if (van.sirenT <= 0 && Math.hypot(v.x - c.px, v.z - c.pz) < 140) {
        van.sirenT = 3;
        c.say("NII-NAU NII-NAU!", v.x, v.y + 3.2, v.z, true);
      }
    }
    // steer: head for the waypoint; off the roads, try a few angles if something is in the way
    const ty = Math.atan2(-(tx - v.x), -(tz - v.z));
    let pickYaw = ty;
    const onRoad = this.world.isOnRoad(v.x, v.z);
    if (Math.abs(angDiff(v.yaw, ty)) > 0.8) v.v = Math.min(v.v, 5); // slow for corners
    for (const off of onRoad ? [] : [0, 0.45, -0.45, 0.9, -0.9, 1.4, -1.4, 2.0, -2.0]) {
      const a = ty + off;
      this.probe.set(v.x - Math.sin(a) * 7, 0, v.z - Math.cos(a) * 7);
      if (!this.world.collide(this.probe, 1.8)) {
        pickYaw = a;
        break;
      }
    }
    v.yaw += angDiff(v.yaw, pickYaw) * Math.min(1, dt * 2.5);
    v.x += -Math.sin(v.yaw) * v.v * dt;
    v.z += -Math.cos(v.yaw) * v.v * dt;
    this.probe.set(v.x, 0, v.z);
    if (this.world.collide(this.probe, onRoad ? 1.0 : 1.6)) {
      v.x = this.probe.x;
      v.z = this.probe.z;
      v.v *= 0.9;
    }
    const fx = -Math.sin(v.yaw),
      fz = -Math.cos(v.yaw);
    const fy = this.world.heightAt(v.x + fx * 2.5, v.z + fz * 2.5),
      by = this.world.heightAt(v.x - fx * 2.5, v.z - fz * 2.5);
    v.y = (fy + by) / 2;
    v.pitch = Math.atan2(fy - by, 5);
    for (const of of van.officers)
      if (of.mode === "ride") {
        of.x = v.x;
        of.z = v.z;
        of.y = v.y;
      }
  }

  private updateOfficer(c: Ctx, of: Officer, pursue: boolean): void {
    if (of.mode === "ride") return;
    if (this.doorStep(c, of)) return; // (police) stepping out of / into the van
    const o = this.orders;
    const dt = c.dt;
    const f = of.fight;
    if (f) {
      // the brawl system moves / poses them; report the assault once
      of.grabT = undefined; // punched / shoved off: they let go
      if (!of.hit && (f.mode === "stagger" || f.mode === "down" || f.mode === "air")) {
        of.hit = true;
        this.onAssault?.();
      }
      c.bodies.push(of);
      return;
    }
    of.hit = false;
    // (police) the arrest being played out: hold on, escort, talk
    if (o.bust && pursue) {
      this.bustStep(c, of, o.bust);
      return;
    }
    of.hold = null;
    // what to do
    let mode: OfficerMode;
    if (!pursue) mode = of.mode === "winded" && (of.windT ?? 0) > 0 ? "winded" : "return";
    else if (o.door && o.stars >= 3) mode = "wait";
    else {
      // (policeintel) chase only while they see you, or (lost sight mid-chase) on the way to where they last did;
      // at the LKP with nobody there: sweep the search spots
      if (o.seeing || of.lkGen !== o.gen) {
        of.atLkp = false;
        of.lkGen = o.gen;
      }
      mode = o.seeing || (o.phase === "chase" && !of.atLkp) ? "chase" : "search";
      if (of.mode === "chase" && mode === "search" && !o.talk && this.rng.chance(0.6))
        c.say(this.rng.pick(LOSTSIGHT), of.x, of.y + of.h + 0.3, of.z, true, "Poliisi");
    }
    if (mode === "return" && of.mode !== "return" && of.mode !== "winded") {
      // (police) a runner stops, hands on knees, catches their breath first; then the walk back
      if (of.spd > 2.8 && of.mode === "chase") {
        mode = "winded";
        of.windT = 2.4;
        c.say(this.rng.pick(PUFF), of.x, of.y + of.h + 0.3, of.z, true, "Poliisi");
      } else if (of.mode !== "bust" && this.rng.chance(0.5)) c.say(this.rng.pick(GIVEUP), of.x, of.y + of.h + 0.3, of.z, true, "Poliisi");
    }
    if (!pursue) of.puffed = false;
    of.mode = mode;

    const dx = c.px - of.x,
      dz = c.pz - of.z;
    const dp = Math.hypot(dx, dz) || 1e-3;
    // only a player out in the open, at the officer's level, can be grabbed
    // ((police) 2.5 m: standing on a snowbank (sim snowbank physics) must not make you un-arrestable)
    const canGrab = c.pmode !== "inside" && c.pmode !== "lift" && c.pmode !== "drive" && Math.abs(c.py - of.y) < 2.5;
    if (!pursue) {
      of.closeD = undefined;
      of.blockT = 0;
    }
    // the grab: an officer has hold of the player. Hang on for GRAB_HOLD s (arms out, at the player's
    // side), then the arrest. Get more than FREE_R away (sprint, punch them) and you wriggle free.
    if (of.grabT !== undefined) {
      if (mode !== "chase" || o.talk || !canGrab || dp > FREE_R || of.slipT > 0) {
        of.grabT = undefined;
        of.touchT = 0;
        if (mode === "chase") c.say(this.rng.pick(SLIPPED), of.x, of.y + of.h + 0.3, of.z, false, "Poliisi");
      } else {
        of.grabT += dt;
        if (dp > 0.8) {
          // (police) arm's length (0.8 m): closer and the body push (npcs.pushPlayer) shoves the player along
          const st = Math.min(dp - 0.8, RUN * 1.3 * dt);
          of.x += (dx / dp) * st;
          of.z += (dz / dp) * st;
        }
        of.yaw += angDiff(of.yaw, Math.atan2(-dx, -dz)) * Math.min(1, dt * 10);
        of.spd = 0;
        of.y = this.world.heightAt(of.x, of.z);
        if (of.grabT >= GRAB_HOLD && this.caughtCd <= 0) {
          this.caughtCd = 4;
          for (const v of this.vans)
            for (const q of v.officers) {
              q.grabT = undefined;
              q.touchT = 0;
            }
          // (police) this officer keeps hold for the booking; the player is walked to the van's near side
          this.bustGrab = of;
          const side = this.sideOf(of.van, c.px, c.pz);
          const [dx2, dz2] = this.door(of.van, side, 2.6);
          this.onCaught?.(dx2, dz2);
        }
        c.bodies.push(of);
        c.obstacles.push(of.x, of.z);
        return;
      }
    }
    let speed = 0;
    if (of.slipT > 0) {
      of.slipT -= dt;
      of.spd *= Math.exp(-3 * dt);
      speed = of.spd;
    } else {
      switch (mode) {
        case "winded": {
          // (police) hands on knees, puffing
          of.windT = (of.windT ?? 0) - dt;
          speed = 0;
          break;
        }
        case "chase": {
          // (police) can't close in for ages and far behind: stop, catch breath (once), then jog on
          if ((of.windT ?? 0) > 0) {
            of.windT! -= dt;
            speed = 0;
            break;
          }
          if (!of.puffed && !o.talk && (of.blockT ?? 0) > UNREACH_T && dp > 15) {
            of.puffed = true;
            of.windT = 2.6;
            c.say(this.rng.pick(PUFF), of.x, of.y + of.h + 0.3, of.z, true, "Poliisi");
            speed = 0;
            break;
          }
          const seenNow = !!o.seeing; // (policeintel) was o.unseen < 1.5
          of.tx = seenNow ? c.px : o.lx;
          of.tz = seenNow ? c.pz : o.lz;
          speed = RUN * (1 + 0.25 * o.drunk) * (this.world.isOnRoad(of.x, of.z) ? 1 : 0.85) * (of.puffed ? 0.75 : 1);
          if (!seenNow && Math.hypot(of.tx - of.x, of.tz - of.z) < 3) {
            speed = 0;
            of.atLkp = true; // (policeintel) nobody here: sweep next frame
          }
          if (o.talk) {
            // they just want a word: stroll over, stop at arm's length, have a chat
            speed = dp > 2 ? (dp > 12 ? 4 : 2.6) : 0;
            if (canGrab && dp < 2.1 && !this.talking) {
              this.talking = true;
              c.say(this.rng.pick(TALK_HI), of.x, of.y + of.h + 0.3, of.z, false, "Poliisi");
              this.onTalk?.();
            }
            of.shoutT -= dt;
            if (of.shoutT <= 0 && dp < 40 && dp > 4) {
              of.shoutT = this.rng.range(3.5, 6);
              c.say(this.rng.pick(TALK_CALL), of.x, of.y + of.h + 0.3, of.z, true, "Poliisi");
            }
            break;
          }
          // grab: stay in touch range for a moment, or the player is lying in the snow. Only with a clear
          // line to the player (never through a wall) and never mid-"shortcut"; the arrest itself waits
          // for the grab to hold (above).
          if (canGrab && dp < GRAB_R) of.touchT += dt;
          else of.touchT = Math.max(0, of.touchT - dt * 0.5);
          if (
            canGrab &&
            this.caughtCd <= 0 &&
            (of.touchT > TOUCH_T || (o.playerDown && dp < 2.3)) &&
            (of.ghostT ?? 0) <= 0 &&
            !this.grabbing() &&
            this.nav.clear(of.x, of.z, c.px, c.pz, 0.15)
          ) {
            of.touchT = 0;
            of.grabT = 0;
            c.say(this.rng.pick(GRAB), of.x, of.y + of.h + 0.3, of.z, false, "Poliisi");
            this.onGrab?.();
          }
          of.shoutT -= dt;
          if (of.shoutT <= 0 && dp < 45) {
            of.shoutT = this.rng.range(2.5, 4.5);
            c.say(this.rng.pick(SHOUTS), of.x, of.y + of.h + 0.3, of.z, true, "Poliisi");
          }
          // the ice in Sirkka is legendary
          if (speed > 4 && dp > 3 && this.rng.chance(0.045 * dt * (this.world.isOnRoad(of.x, of.z) ? 1.6 : 0.8))) {
            of.slipT = 1.5;
            of.spd = speed;
            c.say(this.rng.pick(SLIP), of.x, of.y + of.h + 0.3, of.z, true, "Poliisi");
          }
          break;
        }
        case "search": {
          // (policeintel) fan out over the search plan (orders.pts: LKP, ahead along the way you went, nearby doors,
          // parked cars, a ring round the LKP), one spot per officer, a look round at each, then the next
          of.wanderT -= dt;
          const pts = o.pts;
          const np = pts ? pts.length / 4 : 0;
          if (this.planGen !== (o.gen ?? 0)) {
            this.planGen = o.gen ?? 0;
            this.searchNext = 0;
          }
          const fresh = of.sGen !== this.planGen;
          if (Math.hypot(of.tx - of.x, of.tz - of.z) < 1.5) of.wanderT = Math.min(of.wanderT, 1.5);
          if (fresh || of.wanderT <= 0) {
            of.sGen = this.planGen;
            of.wanderT = this.rng.range(7, 11);
            if (np > 0 && pts) {
              const k = this.searchNext++ % np;
              const kind = pts[k * 4 + 2],
                sub = pts[k * 4 + 3];
              // a step off the exact spot (two officers never stand on each other)
              of.tx = pts[k * 4] + this.rng.range(-2, 2);
              of.tz = pts[k * 4 + 1] + this.rng.range(-2, 2);
              let line: string | null = null;
              if (kind === SP_DOOR) {
                const v = sub >= 0 ? this.world.features.venues[sub] : null;
                line = v ? (DOOR_BARK[v.kind] ?? null) : this.rng.pick(WENT_IN);
              } else if (kind === SP_AHEAD) line = this.rng.chance(0.6) ? this.rng.pick(AHEAD) : null;
              else if (kind === SP_CAR) line = this.rng.chance(0.6) ? this.rng.pick(CARS) : null;
              else if (kind === SP_LKP) line = this.rng.chance(0.5) ? this.rng.pick(AT_LKP) : null;
              else line = this.rng.chance(0.35) ? this.rng.pick(SEARCH) : null;
              if (line && Math.hypot(of.x - c.cam.x, of.z - c.cam.z) < 90) c.say(line, of.x, of.y + of.h + 0.3, of.z, true, "Poliisi");
            } else {
              const a = this.rng.next() * Math.PI * 2,
                r = this.rng.range(4, 26);
              of.tx = o.lx + Math.cos(a) * r;
              of.tz = o.lz + Math.sin(a) * r;
              if (this.rng.chance(0.4)) c.say(this.rng.pick(SEARCH), of.x, of.y + of.h + 0.3, of.z, true, "Poliisi");
            }
          }
          const ds = Math.hypot(of.tx - of.x, of.tz - of.z);
          speed = ds > 1.5 ? (ds > 25 ? 3.6 : 2.6) : 0;
          break;
        }
        case "wait": {
          const door = o.door!;
          of.tx = door.x + of.side * 2.2;
          of.tz = door.z + 2.5;
          speed = Math.hypot(of.tx - of.x, of.tz - of.z) > 1 ? 3.2 : 0;
          of.shoutT -= dt;
          if (of.shoutT <= 0) {
            of.shoutT = this.rng.range(7, 12);
            if (Math.hypot(of.x - c.cam.x, of.z - c.cam.z) < 80) c.say(this.rng.pick(WAIT), of.x, of.y + of.h + 0.3, of.z, true, "Poliisi");
          }
          break;
        }
        case "return": {
          // (police) back to the van's side door on our side, then step in (board)
          const v = of.van.v;
          of.boardSide ??= this.sideOf(of.van, of.x, of.z);
          [of.tx, of.tz] = this.door(of.van, of.boardSide);
          const d = Math.hypot(of.tx - of.x, of.tz - of.z);
          if (d < 0.35) {
            of.mode = "board";
            return;
          }
          // far away and nobody watching: they've made it back already
          if (d > 50 && Math.hypot(of.x - c.cam.x, of.z - c.cam.z) > 45 && unseen(c, of.x, of.y, of.z) && unseen(c, v.x, v.y, v.z)) {
            of.mode = "ride";
            return;
          }
          speed = d > 30 ? 3.4 : 2.6;
          break;
        }
        default:
          break;
      }
      of.spd += clamp(speed - of.spd, -10 * dt, 6 * dt);
      speed = of.spd;
    }
    // around buildings: steer for the next A* waypoint when the straight line is blocked (src/npc/nav.ts)
    const [sx, sz] = this.steer(of, dt);
    const mx = sx - of.x,
      mz = sz - of.z;
    const ml = Math.hypot(mx, mz);
    const x0 = of.x,
      z0 = of.z;
    let step = 0;
    if (ml > 0.3 && speed > 0.05) {
      step = Math.min(ml, speed * dt);
      of.x += (mx / ml) * step;
      of.z += (mz / ml) * step;
      if (of.slipT <= 0) of.yaw += angDiff(of.yaw, Math.atan2(-mx, -mz)) * Math.min(1, dt * 10);
    } else if (mode === "chase" || mode === "wait") of.yaw += angDiff(of.yaw, Math.atan2(-dx, -dz)) * Math.min(1, dt * 5);
    // last resort (no path at all, e.g. boxed in by the van and a wall): a brief "shortcut through the yard"
    const dTarget = Math.hypot(of.tx - of.x, of.tz - of.z);
    if (of.bestD !== undefined) of.bestD += dt * 1.5; // the target moves; don't hold on to an old best forever
    if (step > 0 && dTarget < (of.bestD ?? 1e9) - 0.5) {
      of.bestD = dTarget;
      of.stuckT = 0;
    } else if (step > 0) of.stuckT = (of.stuckT ?? 0) + dt;
    // (never right next to the player: no officer pops out of a wall to grab you)
    // (navcol) ...and never in view either: an officer walking through a wall on screen was the visible bug
    if ((of.stuckT ?? 0) > 5 && dp > 20 && unseen(c, of.x, of.y, of.z)) {
      of.ghostT = 1.2;
      of.stuckT = 0;
      of.bestD = dTarget;
      of.navT = 0;
    }
    if ((of.ghostT ?? 0) > 0) of.ghostT! -= dt;
    this.probe.set(of.x, 0, of.z);
    if ((of.ghostT ?? 0) <= 0 && this.world.collide(this.probe, of.r)) {
      of.x = this.probe.x;
      of.z = this.probe.z;
      if (step > 0 && Math.hypot(of.x - x0, of.z - z0) < step * 0.35) of.navT = Math.min(of.navT ?? 0, 0.2); // blocked: replan soon
    }
    of.y = this.world.heightAt(of.x, of.z);
    // can they actually get to the player? Not closing in for UNREACH_T s (walls, a fence of buildings,
    // simply outrun) = they stop counting as a lookout (canSee) and the pursuit fades to a search / gives up.
    if (mode === "chase") {
      const d = Math.hypot(c.px - of.x, c.pz - of.z);
      if (of.closeD === undefined || d < of.closeD - 0.5) {
        of.closeD = d;
        of.blockT = 0;
      } else {
        of.blockT = (of.blockT ?? 0) + dt;
        of.closeD += dt * 0.3;
      }
    }
    of.phase += stridePhase(dt * speed, speed); // distance-driven walk cycle (src/npc/anim.ts)
    c.bodies.push(of);
    c.obstacles.push(of.x, of.z);
  }

  /**
   * (police) The booking (orders.bust): one officer (bustGrab) holds the player from behind the right shoulder
   * and follows every step of the escort walk; the partner walks at the player's left and does the talking.
   */
  private bustStep(c: Ctx, of: Officer, b: NonNullable<PoliceOrders["bust"]>): void {
    const dt = c.dt;
    const g0 = this.bustGrab;
    if (!g0 || g0.mode === "ride" || g0.mode === "board" || g0.fight) {
      // (friendly chat gone wrong / the holder got flattened) the nearest officer on foot takes hold
      let best: Officer | null = null,
        bd = Infinity;
      for (const v of this.vans)
        for (const q of v.officers) {
          if (q.mode === "ride" || q.mode === "exit" || q.mode === "board" || q.fight) continue;
          const d = Math.hypot(q.x - c.px, q.z - c.pz);
          if (d < bd) {
            bd = d;
            best = q;
          }
        }
      this.bustGrab = best;
    }
    const grab = of === this.bustGrab;
    of.mode = "bust";
    of.grabT = undefined;
    of.slipT = 0;
    of.windT = 0;
    const fx = -Math.sin(c.pyaw),
      fz = -Math.cos(c.pyaw),
      rx = Math.cos(c.pyaw),
      rz = -Math.sin(c.pyaw);
    let tx: number, tz: number;
    if (grab) {
      tx = c.px - fx * 0.5 + rx * 0.32;
      tz = c.pz - fz * 0.5 + rz * 0.32;
      const gunT = b.stage === "talk" && b.gun && b.t > BUST_TALK_S * 0.4 && b.t < BUST_TALK_S * 0.62;
      of.hold = gunT ? "reach" : b.stage === "release" && b.t > 0.3 ? null : "hold";
    } else {
      tx = c.px - rx * 1.35 + fx * 0.45;
      tz = c.pz - rz * 1.35 + fz * 0.45;
      of.hold = null;
    }
    const dx = tx - of.x,
      dz = tz - of.z,
      d = Math.hypot(dx, dz);
    const sp = grab && d < 1.5 ? 6 : d > 4 ? RUN : 2.6;
    const st = Math.min(d, sp * dt);
    if (d > 1e-3) {
      of.x += (dx / d) * st;
      of.z += (dz / d) * st;
    }
    if (!grab) {
      this.probe.set(of.x, 0, of.z);
      if (this.world.collide(this.probe, of.r)) {
        of.x = this.probe.x;
        of.z = this.probe.z;
      }
    } else if (wallsOf(this.world).pushOut(of.x, of.z, 0.25)) {
      // (navcol) the holder walks behind the player: with the player's back to a wall he used to stand in it
      of.x = WALL.x;
      of.z = WALL.z;
    }
    of.y = this.world.heightAt(of.x, of.z);
    const face = grab && d < 0.6 ? c.pyaw : st > 0.6 * dt ? Math.atan2(-dx, -dz) : Math.atan2(-(c.px - of.x), -(c.pz - of.z));
    of.yaw += angDiff(of.yaw, face) * Math.min(1, dt * 8);
    of.spd = dt > 0 ? st / dt : 0;
    of.phase += stridePhase(st, of.spd);
    if (grab) {
      // the lines: once each, from whoever fits
      let partner: Officer = of;
      for (const v of this.vans) for (const q of v.officers) if (q !== of && q.mode === "bust") partner = q;
      const say = (bit: number, who: Officer, text: string) => {
        if (this.bustSaid & bit) return;
        this.bustSaid |= bit;
        c.say(text, who.x, who.y + who.h + 0.3, who.z, false, "Poliisi"); // (subtitles) who
      };
      if (b.stage === "cuff" && b.t > 0.15) say(1, of, this.rng.pick(CUFF));
      else if (b.stage === "walk" && b.t > 0.3) say(2, partner, this.rng.pick(ESCORT));
      else if (b.stage === "talk") {
        if (b.t > 0.3) say(4, partner, this.rng.pick(BOOK_HI));
        if (b.t > 1.6) say(8, partner, `${b.fine} € sakkoa. Maksa eräpäivään mennessä.`);
        if (b.gun && b.t > BUST_TALK_S * 0.45) say(16, of, "Ja tämä ase otetaan talteen. Kiitos.");
        if (b.t > BUST_TALK_S * 0.72) say(32, partner, b.drunk ? "Ja sitten vettä ja nukkumaan." : this.rng.pick(ADVICE));
      } else if (b.stage === "release" && b.t > 0.2) say(64, partner, this.rng.pick(BYE));
      return; // (the holder overlaps the player on purpose: not a body that shoves them along)
    }
    c.bodies.push(of);
    c.obstacles.push(of.x, of.z);
  }

  /** (police) a bare stand-in van following the sim's drive-pursuit van, for the roadside-stop officer */
  private standInVan(x: number, z: number, yaw: number): Van {
    if (!this.stopVan) {
      const v = { x, y: this.world.heightAt(x, z), z, yaw, v: 0 } as unknown as VanV;
      this.stopVan = { v, state: "parked", t: 0, stuckT: 0, lastD: 0, officers: [], sirenT: 0, path: [], wp: 0, routeT: 0, gx: x, gz: z };
    }
    const v = this.stopVan.v;
    v.x = x;
    v.z = z;
    v.yaw = yaw;
    v.y = this.world.heightAt(x, z);
    return this.stopVan;
  }

  /**
   * (police) Roadside stop (orders.stop / orders.dvan from sim/vehicle.ts): an officer steps out of the van's
   * driver door, walks to your window in time for the talk, talks, walks back and gets in before it drives off.
   */
  private updateStop(c: Ctx): void {
    const o = this.orders,
      st = o.stop,
      dv = o.dvan;
    const dt = c.dt;
    if (dv) this.standInVan(dv.x, dv.z, dv.yaw);
    let cop = this.stopCop;
    if (!cop) {
      if (!st || !dv || dv.phase !== "stop" || st.stage !== "walk" || st.t > st.walk * 0.5) return;
      const van = this.stopVan!;
      cop = {
        x: dv.x,
        y: van.v.y,
        z: dv.z,
        yaw: dv.yaw + Math.PI / 2,
        r: 0.36,
        h: 1.8,
        role: "police",
        kind: "patrol",
        drunk: 0,
        fight: null,
        look: officerLook(this.rng),
        pose: newPose(),
        van,
        mode: "exit",
        phase: 0,
        spd: 0,
        tx: dv.x,
        tz: dv.z,
        wanderT: 0,
        touchT: 0,
        shoutT: 0,
        slipT: 0,
        hit: false,
        side: -1,
        seed: this.rng.next() * 7,
        delay: 0.3,
      };
      [cop.ex, cop.ez] = this.door(van, -1);
      this.stopCop = cop;
      this.stopSaid = 0;
    }
    if (cop.mode === "ride") {
      this.stopCop = null;
      return;
    }
    if (cop.fight) {
      c.bodies.push(cop);
      return;
    }
    if (this.doorStep(c, cop)) {
      if ((cop.mode as OfficerMode) === "ride") this.stopCop = null;
      return;
    }
    cop.mode = "stop";
    const say = (bit: number, text: string) => {
      if (this.stopSaid & bit) return;
      this.stopSaid |= bit;
      c.say(text, cop!.x, cop!.y + cop!.h + 0.3, cop!.z, false, "Poliisi"); // (subtitles) who
    };
    let speed: number;
    let face: number | null = null;
    if (st && dv && dv.phase === "stop" && st.stage !== "back") {
      // to the driver's (left) window, a step ahead of the B-pillar
      const fx = -Math.sin(st.cyaw),
        fz = -Math.cos(st.cyaw),
        rx = Math.cos(st.cyaw),
        rz = -Math.sin(st.cyaw);
      // (impounded: steps back to let you out)
      const back = st.impound && st.stage === "talk" && st.t > 1.6 ? 1.3 : 0;
      cop.tx = st.cx - rx * (1.6 + back) + fx * (0.5 + back);
      cop.tz = st.cz - rz * (1.6 + back) + fz * (0.5 + back);
      const d = Math.hypot(cop.tx - cop.x, cop.tz - cop.z);
      speed = st.stage === "walk" ? clamp(d / Math.max(0.4, st.walk - st.t - 0.3), 1.3, 3.6) : d > 0.4 ? 1.4 : 0;
      if (d < 1) face = Math.atan2(-(st.cx - cop.x), -(st.cz - cop.z));
      if (st.stage === "talk") {
        if (st.t > 0.2) say(1, this.rng.pick(STOP_HI));
        if (st.t > 2.0) say(2, st.impound ? "Ulos autosta, kiitos. Auto jää tähän." : "Kiitos. Hyvää matkaa!");
      }
    } else {
      // back to the van's driver door (it may already be rolling: run for it)
      const van = this.stopVan!;
      [cop.tx, cop.tz] = this.door(van, -1);
      const d = Math.hypot(cop.tx - cop.x, cop.tz - cop.z);
      if (d < 0.35 || (dv && dv.phase !== "stop" && d < 1.3)) {
        cop.mode = "board";
        return;
      }
      if (!dv && unseen(c, cop.x, cop.y, cop.z)) {
        this.stopCop = null;
        return;
      }
      if (dv && dv.phase === "chase") {
        speed = RUN;
        say(8, "Hei! ODOTA! Mä en oo vielä kyydissä!");
      } else speed = st ? clamp(d / Math.max(0.4, st.walk - st.t), 1.3, 3.6) : 2.6;
      if (st && st.stage === "back") say(4, this.rng.pick(BYE));
    }
    cop.spd += clamp(speed - cop.spd, -10 * dt, 6 * dt);
    const [sx, sz] = this.steer(cop, dt);
    const mx = sx - cop.x,
      mz = sz - cop.z,
      ml = Math.hypot(mx, mz);
    let step = 0;
    if (ml > 0.05 && cop.spd > 0.05) {
      step = Math.min(ml, cop.spd * dt);
      cop.x += (mx / ml) * step;
      cop.z += (mz / ml) * step;
      cop.yaw += angDiff(cop.yaw, Math.atan2(-mx, -mz)) * Math.min(1, dt * 10);
    } else if (face !== null) cop.yaw += angDiff(cop.yaw, face) * Math.min(1, dt * 6);
    this.probe.set(cop.x, 0, cop.z);
    if (this.world.collide(this.probe, cop.r)) {
      cop.x = this.probe.x;
      cop.z = this.probe.z;
    }
    cop.y = this.world.heightAt(cop.x, cop.z);
    cop.phase += stridePhase(step, cop.spd);
    c.bodies.push(cop);
    c.obstacles.push(cop.x, cop.z);
  }

  private grabbing(): boolean {
    for (const v of this.vans) for (const q of v.officers) if (q.grabT !== undefined) return true;
    return false;
  }

  /** Distance from (x, z) to the nearest officer on foot (Infinity if none). */
  nearestOfficer(x: number, z: number): number {
    let best = Infinity;
    for (const v of this.vans) for (const q of v.officers) if (q.mode !== "ride") best = Math.min(best, Math.hypot(q.x - x, q.z - z));
    return best;
  }

  /** Where to walk this frame: straight at the target if the line is clear, else along an A* path. */
  private steer(of: Officer, dt: number): [number, number] {
    const tx = of.tx,
      tz = of.tz;
    if (Math.hypot(tx - of.x, tz - of.z) < 1.5) {
      of.nav = null;
      return [tx, tz];
    }
    of.navT = (of.navT ?? 0) - dt;
    if (of.navT <= 0) {
      of.navT = of.nav ? 1.2 : 0.4;
      if (this.nav.clear(of.x, of.z, tx, tz, of.r * 0.8)) of.nav = null;
      else if (!of.nav || Math.hypot(tx - (of.navGX ?? 1e9), tz - (of.navGZ ?? 1e9)) > 4 || of.navT === 1.2) {
        const path = this.nav.path(of.x, of.z, tx, tz, this.frameNo);
        if (path) {
          of.nav = path;
          of.navI = 0;
          of.navGX = tx;
          of.navGZ = tz;
          of.navT = 1.2;
        } else of.navT = 0.15; // over budget this frame: try again shortly
      }
    }
    const w = of.nav;
    if (!w) return [tx, tz];
    let i = of.navI ?? 0;
    while (i < w.length / 2 && Math.hypot(w[i * 2] - of.x, w[i * 2 + 1] - of.z) < 0.9) i++;
    // string pulling: skip a waypoint when the next one is in plain view
    if (i + 1 < w.length / 2 && this.nav.clear(of.x, of.z, w[i * 2 + 2], w[i * 2 + 3], of.r * 0.8)) i++;
    of.navI = i;
    if (i >= w.length / 2) {
      of.nav = null;
      return [tx, tz];
    }
    return [w[i * 2], w[i * 2 + 1]];
  }

  render(c: Ctx): void {
    const all: Officer[] = [];
    for (const van of this.vans) for (const of of van.officers) all.push(of);
    if (this.stopCop) all.push(this.stopCop);
    {
      for (const of of all) {
        if (of.mode === "ride") continue;
        const lod = lodFor(c, of.x, of.y, of.z);
        if (lod < 0) continue;
        const p = of.pose;
        if (of.fight && this.brawl.pose(of, p, c.time)) {
          // brawl pose
        } else if (of.hold) {
          // (police) booking: a hand on each shoulder (walking along), or reaching for the gun
          if (of.spd > 0.3) walkPose(p, of.phase, of.spd);
          else idlePose(p, c.time, 3, of.seed);
          p.shL = 1.1;
          p.elbowL = 0.45;
          p.shR = of.hold === "reach" ? 1.45 : 1.1;
          p.elbowR = of.hold === "reach" ? 0.05 : 0.45;
          p.torsoPitch = 0.12;
          p.expr = 0;
        } else if (of.mode === "winded" || (of.windT ?? 0) > 0) {
          // (police) hands on knees, puffing
          idlePose(p, c.time, 3, of.seed);
          p.crouch = 0.12;
          p.kneeL = p.kneeR = 0.45;
          p.hipL = p.hipR = 0.5;
          p.torsoPitch = 0.65 + 0.06 * Math.sin(c.time * 7);
          p.shL = p.shR = 0.55;
          p.elbowL = p.elbowR = 0.2;
          p.expr = 1;
        } else if (of.grabT !== undefined) {
          // both hands on the player's arm
          idlePose(p, c.time, 3, of.seed);
          p.shL = p.shR = 1.35;
          p.elbowL = p.elbowR = 0.35;
          p.torsoPitch = 0.2;
          p.expr = 1;
        } else if (of.slipT > 0) {
          crashPose(p, 1, c.time, of.slipT > 0.6 ? 1 : 0.3);
        } else if (of.spd > 0.3) {
          walkPose(p, of.phase, of.spd);
          if (of.mode === "chase" && of.spd > 4) {
            // one arm pointing at the player: "SEIS!"
            p.shR = 1.5;
            p.elbowR = 0.1;
            p.expr = 1;
          }
        } else idlePose(p, c.time, of.mode === "wait" ? 2 : 3, of.seed);
        P.set(of.x, of.y, of.z);
        c.batch.add(P.x, P.y, P.z, of.yaw, p, of.look, lod);
      }
    }
  }
}
