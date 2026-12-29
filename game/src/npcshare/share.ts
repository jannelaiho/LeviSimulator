import * as THREE from "three";
import type { Body } from "../npc/common";
import type { NpcSystem } from "../npc";
import type { Ped } from "../npc/pedestrians";
import { AKJA_BACK, FALL_UP, isInstructorLook, victimLook, victimPose, type SharedSkier } from "../npc/skiers";
import { ANIMAL_KINDS, animalPosture, type SharedAnimal } from "../npc/forestLife";
import { THROW_BIT, weaponToBits } from "../combat/weapons";
import { BEAR_STATES, type Bear } from "../npc/bear";
import { MOOSE_STATES, mooseEngaged, type Moose } from "../npc/moose";
import { CharacterBatch, newPose, type Look } from "../npc/rig";
import { sameSeat } from "../npc/riders";
import { behindGround, unseen, type Sight } from "../npc/sight";
import { keepOut, OUT as WALL } from "../npc/walls";
import type { Net } from "../net";
import { numbersNear } from "../net/heard";
import {
  F,
  FX_ANIMALS,
  FX_HUNTERS,
  FX_BEARS,
  FX_CROWD,
  FX_NPCS,
  FX_SKIERS,
  FX_TALK,
  KNOWS_LIFT,
  KNOWS_SLOT,
  MODES,
  NPC_ENTRIES,
  NPC_ENTRIES_MAX,
  NPC_HEAD_LEN,
  NPC_KIND,
  NPC_FAR_RANGE_CM,
  NPC_RELAY_CM,
  SKI_AKJA,
  SKI_CARRIED,
  SKI_LIFT,
  SKI_PATROL,
  SKI_PUPIL,
  wireToYaw,
  yawToWire,
  type WireLook,
  type WireState,
} from "../net/protocol";
import { RemotePlayer, sampleFrom } from "../net/remotes";
import type { SimState } from "../sim";
import type { World } from "../types";
import { SEND_S, SendTurn } from "./sendTurn";
import { fightFlags, lookFromWire, lookToWire } from "./wire";
import { angleDiff } from "../math.ts";

/** seconds between "I share" heartbeats when there is nothing to send */
const BEAT_S = 4;
/** a sharer not heard from for this long no longer keeps any area */
const HEARD_MS = 12_000;
const FIGHT_R = 30;
const POLICE_R = 60;
const MOOSE_R = 140;
const CEDE_R = 90;
/** metres: vans I send; the keeper's crowd area; walkers are sent only this near a player who cedes to me */
const VAN_R = 140;
const CROWD_R = 70;
const CROWD_SEE = 90;
/** metres: skiers go fast and spawn far off, so their area is wider; the same kind of keeper and taker as the crowd */
const SKI_R = 120;
const SKI_SEE = 200;
/** metres: a skier this near me is sent before they come into my area when they are this near a player who may see them, so nobody watches them appear */
const SKI_AHEAD_R = 300;
/** metres: none new farther than this from every player while I send so many ahead of them from outside my area */
const SKI_AHEAD_NEAR = 220;
const SKI_AHEAD_MAX = 8;
/** metres from me: one farther off is not sent for the first time; less than KEEP_R, or they would soon be dropped again */
const SKI_START_R = 370;
/** metres: a friend this far from me may be near the end of my reach, where a skier would come before their eyes */
const FRIEND_AWAY_M = 100;
/** seconds I go on sending a skier farther than SKI_AHEAD_NEAR from everybody who is no longer ahead of a player: they may only have looked away */
const SKI_AHEAD_KEEP_S = 10;
/** metres above a friend's feet from which they look: their camera is behind them, so higher up the slope */
const FRIEND_EYE_M = 5;
const SEEN_ROUND_M = 40;
/** Somebody put so little outside my area skis into it at once. */
const SOON_NEAR_M = 30;
const SEEN_COS = Math.cos(1.3);
/** at most this many skiers who came off a lift are sent, those nearest a taker; one already sent stays until another is so many metres nearer */
const LIFT_SKIERS_MAX = 16;
const LIFT_KEEP_M = 30;
/** metres: a friend's skier with the seat of one who got off here is that rider, unless further off than this: another lift has a seat with the same number */
const SAME_SEAT_R = 150;
const KNOWS_AGAIN_S = 1;
const KNOWS_WAIT_S = 1;
/** metres from me at which I stop sending a skier that left my area, a hunter or a forest walker: the room's limit, less what its last pose of me may lag */
const KEEP_R = NPC_FAR_RANGE_CM / 100 - 10;
/** metres: a player this near me is a taker; stays under the room's relay range (NPC_RELAY_CM), past which nothing arrives */
const TAKER_R = 450;
/** the room passes villagers on this far (NPC_RELAY_CM), and a little more for how late a player far away is drawn */
const HEAR_R = NPC_RELAY_CM / 100 + 100;
/** seconds between poses of somebody who stands at the end of a piste, sent as standing already; less than STALE_S */
const STAND_DUE_S = 0.75;
/** those on foot come after everybody else when the messages are full: they walk on by themselves on the friends' screens, a skier would vanish */
const ON_FOOT_COST = 9000;
/** seconds after somebody's last pose at which their owner has to be heard without them */
const LEFT_OUT_S = 0.6;
/** seconds without a pose, and metres from a door, that say a skier on foot went in */
const INSIDE_S = 1;
const INSIDE_M = 2.5;
const INSIDE_COS = 0.8;
/** metres from the end of a piste within which people stand who came down it */
const PISTE_END_M = 30;
/** seconds a skier copy may go without a pose: skiers move too fast to leave standing */
const SKI_STALE_S = 5;
/** seconds a skier copy coasts on along its last heading and speed (slowing) when its poses stop, before it holds still */
const SKI_COAST_S = 3;
/** metres: a ski class is taken over together with its instructor; a pose, or another player's copy, this near a skier I took over is that same skier */
const CLASS_R = 45;
const SAME_R = 30;
/** metres: the children I teach are sent to every player this near them */
const PUPIL_SEE = 280;
/** seconds after its last pose from which a child walking home may go while I watch it from beyond POP_R */
const STROLL_S = 60;
const STROLL_MPS = 1.3;
/** metres: a child walking home whose teacher has it farther than this from where I see it does not go there while I look */
const STROLL_JUMP_M = 2.5;
/** metres past its teacher's version that the child heads for: more than STROLL_JUMP_M, so it never turns round to a place behind it */
const STROLL_AIM_M = 4;
/** seconds: a teacher's pose older than this no longer steers the child */
const STEER_S = 0.7;
/** metres a second at which a child in a fight closes in on where its owner has it */
const SHIFT_MPS = 0.8;
/** the same for a grown-up I had walk off: back in the fight within this many seconds, at a run at most, or not at all from further away */
const REJOIN_S = 3;
const REJOIN_MPS = 4.5;
const REJOIN_M = 20;
const TAB_GAP_MS = 1000;
/** messages in a row without a child that say its teacher no longer runs it: a pose goes out with every second or third */
const PUPIL_MISSED = 4;
/** milliseconds without any message from a skier's owner after which its area is no longer theirs: more than a heartbeat (BEAT_S), less than SKI_STALE_S */
const OWNER_QUIET_MS = 4500;
/** seconds a sender counts as able to send skiers after one of its messages carried one */
const SKI_SENDER_S = 120;
/** metres: my forest animals are sent within ANIMAL_R of me, to a player within ANIMAL_SEE beyond that; the animals of a lower-id sharer within ANIMAL_R are theirs */
const ANIMAL_R = 90;
const ANIMAL_SEE = 120;
/** seconds a sender counts as able to send animals after a message of its carried one */
const ANIMAL_SENDER_S = 20;
/** the species code of the entry that only says "I share animals" */
const ANIMAL_MARK = 15;
/** metres: my hunting parties are sent to every player within HUNT_SEE of them */
const HUNT_SEE = 220;
/** a hunting party's dog is an animal entry that does not make its sender an animal keeper */
const DOG_CODE = ANIMAL_KINDS.indexOf("dog");
/** seconds between poses of one walker (they walk steadily, so half the rate of a fight lets twice as many through) */
const CROWD_S = 0.4;
/** seconds since its last pose from which one of them is due: every second message, sent together so the messages between can be left out while one message holds them all */
const CROWD_DUE_S = CROWD_S - 0.05;
/** milliseconds between poses of one of SLOW_KINDS at the slowest: CROWD_S is rounded up to whole messages, and one may be late */
const SLOW_GAP_MS = 640;
const SLOW_KINDS: ReadonlySet<number> = new Set([NPC_KIND.walker, NPC_KIND.hunter, NPC_KIND.skier]);
/** seconds I keep sending an NPC after it stops qualifying, so the copies see it walk off instead of freezing */
const LINGER_S = 8;
/** seconds between resending a look; looks per message (an "l" must stay under MAX_MSG_BYTES, or NPC_MSG_MAX) */
const LOOK_EVERY_S = 3;
const LOOKS_PER_MSG = 2;
const LOOKS_PER_CROWD_MSG = 6;
/** seconds without a pose before an unseen copy goes, before a copy in view goes, and before an owned slot is forgotten */
const STALE_S = 1.5;
const VIEW_S = 5;
const GONE_S = 30;
/** seconds a van copy may stay in view without news; seconds I ignore an owner's walker after taking it */
const VAN_VIEW_S = 300;
/** a van copy without news for this many seconds is not drawn once its owner drives a police van from within so many metres of it */
const VAN_STOLEN_S = 0.5;
const VAN_STOLEN_R = 8;
const TAKEN_S = 3;
const FRESH_S = 2;
const HAND_S = 0.8;
const MEET_R = 3.4;
const MEET_FACING = 0.1;
/** seconds a walker I handed over, or took, cannot be walked up to and taken (two players beside it would trade it) */
const MEET_COOL_S = 15;
/** metres: a take entry names a walker at most this far from where its owner has it */
const TAKE_R = 6;
const ANIMAL_TAKE_R = 15;
/** a take entry whose newSlot is this names a whole hunting party (every hunter of that owner within PARTY_R of the entry) */
const PARTY_TAKE = 256;
const PARTY_R = 25;
const PARTY_MAX = 4;
/** seconds after a party changed hands that its new owner's hunters may appear in view, and that it cannot be taken back */
const PARTY_FRESH_S = 4;
/** seconds without a pose before a hunter copy in view is taken as mine: its owner's party is gone */
const HUNT_STALE_S = 3;
/** a hunter's flag bit that says its owner joined the party; such a party cannot be taken (taken off before the copy is drawn: on a player with a rifle the bit means aiming) */
const HUNT_JOINED = THROW_BIT;
const RIFLE_BITS = weaponToBits("rifle", false);
/** metres: how near a hunter of another player's party stands in the crowd, as one of mine does */
const HUNTER_BODY_R = 30;
/** metres from the camera beyond which a new walker copy may appear in view */
const POP_R = 60;
/** copies of people drawn at once */
const MIRROR_CAP = 64;
/** of those, how many are left for others than skiers far from me */
const MIRROR_NEAR = 16;
const VICTIM_CAP = 8;
/** remote-player ids of copies start here, far above any room's player ids */
const MIRROR_ID0 = 1_000_000;
const WALK = MODES.indexOf("walk");
const SKI = MODES.indexOf("ski");
const PLACEHOLDER: WireLook = [0x888888, 0x333333, 0x888888, 0x888888, 0x888888, 0, 0];
const VAN_WHITE = new THREE.Color("#f4f6f8");

interface Owned {
  slot: number;
  /** seconds since the look was last sent (Infinity: never) */
  lookT: number;
  x: number;
  z: number;
  /** seconds since the last pose went out */
  t: number;
  seen: boolean;
  /** seconds since it last qualified on its own (fighting, chasing, near) */
  idle: number;
  kind: number;
  look: Look | null;
  /** seconds since a skier outside my area was last near or ahead of a player */
  lost: number;
  /** the last pose said that they stand at the end of a piste */
  stood: boolean;
  /** a walker I took over from another player: sent while it is near me (seconds since, or -1) */
  held: number;
}

interface Pick {
  b: Body;
  look: Look | null;
  kind: number;
  d: number;
  /** van state, officer still riding: what the entry's flags need besides the body */
  code: number;
  /** a forest animal's pose: what the entry's species, height and scale come from */
  animal: SharedAnimal | null;
}

interface FromLift {
  sk: SharedSkier;
  /** metres to the nearest player who is sent it */
  d: number;
}

interface Ahead {
  sk: SharedSkier;
  /** the skier, or the instructor of their class */
  at: Body;
  d: number;
}

interface Spot {
  x: number;
  z: number;
  yaw: number;
}

interface Copy {
  r: RemotePlayer;
  /** seconds since its last pose */
  age: number;
  kind: number;
  owner: number;
  slot: number;
  /** a walker copy stands in the crowd as this body, so my punches, snowballs and car find it */
  proxy: Body | null;
  locked: boolean;
  /** the owner's hunters carry rifle bits: a client that can hand a party over (older ones ignore a take of one) */
  swaps: boolean;
  /** a skier copy's last pose (x, y, z, yaw, speed), for coasting on when the poses stop */
  last: number[] | null;
  /** server time (ms) of that pose, and seconds since a coast sample was pushed */
  lastMs: number;
  coastT: number;
  victim: Look | null;
  flags: number;
  /** no run was found near it, so it is not tried again every frame */
  tried: boolean;
  /** messages from its owner since its last pose */
  missed: number;
  /** a child walking home moves here step by step, steered by its teacher's poses (`steer`), never put on them */
  walk: Spot | null;
  steer: Spot | null;
  /** I walk it on by myself until I look away, whatever its owner sends */
  stray: boolean;
  /** a grown-up whose owner went quiet in the middle of a fight, so it walks off here */
  grown: boolean;
  /** a child I walked home, or a grown-up I had walk off, that got into a fight: how far from its owner's version it still is here, and its poses' delay */
  shift: Shift | null;
}

interface Shift {
  x: number;
  z: number;
  mps: number;
  startMs: number;
  lateMs: number;
}

interface VanCopy {
  x: number;
  y: number;
  z: number;
  yaw: number;
  /** last pose: position, heading, speed (m/s) and server time (ms) */
  sx: number;
  sz: number;
  syaw: number;
  sv: number;
  st: number;
  age: number;
  fresh: boolean;
  stolen: boolean;
}

/** the ski class I teach (src/jobs), and the class that waits on my screen for a teacher */
export interface ClassSource {
  shareable(fn: (b: SharedSkier) => void): void;
  /** a child of mine looks like this: another player's version of it is not drawn beside it */
  teaches(look: Look, same: (a: Look, b: Look) => boolean): boolean;
  /** another player's class is at (x, z): the one that waits there on my screen goes */
  giveWay(x: number, z: number): void;
}

export interface ShareDeps {
  npcs: NpcSystem;
  net: Net;
  world: World;
  scene: THREE.Scene;
  camera: THREE.Camera;
  getState: () => SimState;
  send: (m: unknown[]) => boolean;
  openText: (code: number) => string | null;
}

export class NpcShare {
  classes: ClassSource | null = null;
  /** I talk to the hunters another player walks with */
  onFriendHunter: ((owner: number, x: number, z: number) => void) | null = null;
  private owned = new Map<Body, Owned>();
  private says: { b: Body; code: number; t: number }[] = [];
  private nextSlot = 0;
  private readonly turn = new SendTurn();
  private crowdTurn = false;
  private crowdLeft = false;
  private crowdWaiting = 0;
  private beatT = 0;
  private markT = 0;
  private picks: Pick[] = [];
  private fromLifts: FromLift[] = [];
  private aheads: Ahead[] = [];
  /** of each skier ahead who is sent from outside my area and is not near a player, `Ahead.at` */
  private sentAhead: Body[] = [];
  /** looks of the skiers held back so far from a friend's view: catching up with that friend must not let them all go at once */
  private heldBack = new WeakSet<Look>();
  private heard = new Map<number, number>();
  /** when each sender last sent a skier: an older client keeps an area but sends none, so it must not be ceded to */
  private skiSenders = new Map<number, number>();
  private animalSenders = new Map<number, number>();
  /** the players in the room who have said they know lift skiers, each as the room has them now, since a number is given out again; one who never does has their own, would show mine beside them and lose those I leave out */
  private liftKnowers = new Map<number, object>();
  private liftStranger = false;
  private knowT = 0;
  /** the room drops what I say before it has my position or knows that I am outdoors again, so the first one after such a moment is said twice */
  private knowTwice = false;
  private wasInside = false;
  private animalKeepers: number[] = [];
  private audience: number[] = [];
  private audienceYaws: number[] = [];
  /** a hunting party that changed hands: new owner's id -> where and when */
  private parties = new Map<number, { x: number; z: number; t: number }>();
  /** x, z of each lower-id sharer heard lately and outdoors, refreshed every SEND_S (ceded() runs every frame) */
  private keepers: number[] = [];
  /** the keepers that also send skiers */
  private skiKeepers: number[] = [];
  /** x, z of each higher-id sharer heard lately and outdoors near me: the players I show my crowd to */
  private takers: number[] = [];
  private keepT = 0;
  private self = 0;
  private wasOn = false;
  private wasPlaying = false;
  private frameAt = 0;
  private playedAt = 0;
  private mooseN = 0;
  private copies = new Map<number, Copy>();
  private vans = new Map<number, VanCopy>();
  /** owner-slot keys of walkers I took over, and when: the owner's last poses of them are still on the way */
  private taken = new Map<number, number>();
  /** taker -> the players its villagers came from, also through others: one of theirs may still walk off here */
  private tookFrom = new Map<number, Set<number>>();
  /** take entries for the next message */
  private takes: number[][] = [];
  private toAdopt: Copy[] = [];
  private toStray: Copy[] = [];
  private strays = 0;
  /** skiers of other players that I ski on, by the copy key they had: their owner's late poses are of the same skier */
  private skiAdopted = new Map<number, { b: Body; look: Look }>();
  /** walkers I hand over shortly, and when */
  private handing = new Map<Body, number>();
  /** copy keys of walkers that changed hands lately, and when: walking up to them does not take them */
  private cool = new Map<number, number>();
  private batch = new CharacterBatch(MIRROR_CAP + VICTIM_CAP, "npc-copies");
  private ownDrawn = false;
  private readonly victimPose = newPose();
  private root = new THREE.Group();
  private sight: Sight = { cam: new THREE.Vector3(), frustum: new THREE.Frustum() };
  private pm = new THREE.Matrix4();
  private time = 0;
  private sayAt = new THREE.Vector3();
  /** I am inside: copies are not drawn, and none stands in the crowd */
  private hidden = false;
  /** the player whose message is being read */
  private lastFrom = 0;
  /** what was sent and drawn, for tests */
  readonly stats = { sent: 0, entries: 0, heard: 0, copies: 0, moose: 0, walkers: 0, vans: 0, took: 0, given: 0, adopted: 0 };

  constructor(private d: ShareDeps) {
    this.root.name = "npc-copies";
    this.batch.groundAt = (x, z) => d.world.heightAt(x, z);
    this.root.add(this.batch.group);
    d.scene.add(this.root);
    d.npcs.moose.suppress = (x, z) => this.ceded(x, z);
    d.npcs.walkers.suppress = (x, z) => this.crowdCeded(x, z);
    d.npcs.pisteSkiers.suppress = (x, z) => this.skiCeded(x, z);
    d.npcs.pisteSkiers.shown = (sk) => this.audience.length > 0 && skierSent(this.owned.get(sk), (sk as SharedSkier).look);
    d.npcs.pisteSkiers.friendSees = (x, z) => this.skierSeen(x, z);
    d.npcs.pisteSkiers.friendsSkiers = (x, z, far) => this.skierCopiesNear(x, z, far);
    d.npcs.forest.suppress = (x, z) => this.animalCeded(x, z);
    d.npcs.forest.onAdopt = (key, x, y, z, yaw) => this.animalAdopted(key, x, y, z, yaw);
    d.npcs.extras.push(this.pushProxies);
  }

  /** the server and this client both relay NPC poses */
  get on(): boolean {
    const n = this.d.net;
    return n.client.isOnline && !n.client.watch && (n.serverFx & FX_NPCS) !== 0;
  }

  /** the server also takes the crowd, the vans and the bigger messages */
  get crowdOn(): boolean {
    return this.on && (this.d.net.serverFx & FX_CROWD) !== 0;
  }

  get talkOn(): boolean {
    return this.crowdOn && (this.d.net.serverFx & FX_TALK) !== 0;
  }

  /** the server also takes bears */
  get bearsOn(): boolean {
    return this.on && (this.d.net.serverFx & FX_BEARS) !== 0;
  }

  /** a lower-id sharer is within CEDE_R of (x, z), so it keeps the animals there */
  ceded(x: number, z: number): boolean {
    return near(this.keepers, x, z, CEDE_R);
  }

  /** the server also takes forest animals */
  get animalsOn(): boolean {
    return this.crowdOn && (this.d.net.serverFx & FX_ANIMALS) !== 0;
  }

  /** the server also takes hunters */
  get huntersOn(): boolean {
    return this.crowdOn && (this.d.net.serverFx & FX_HUNTERS) !== 0;
  }

  /** a lower-id sharer that sends animals is within ANIMAL_R of (x, z), so the animals there are theirs */
  animalCeded(x: number, z: number): boolean {
    return this.animalsOn && near(this.animalKeepers, x, z, ANIMAL_R);
  }

  /** the server also takes skiers */
  get skiersOn(): boolean {
    return this.crowdOn && (this.d.net.serverFx & FX_SKIERS) !== 0;
  }

  /** a lower-id sharer is within SKI_R of (x, z), so the piste skiers there are theirs */
  skiCeded(x: number, z: number): boolean {
    return this.skiersOn && near(this.skiKeepers, x, z, SKI_R);
  }

  /** a lower-id sharer is within CROWD_R of (x, z), so the walkers there are theirs */
  crowdCeded(x: number, z: number): boolean {
    return this.crowdOn && near(this.keepers, x, z, CROWD_R);
  }

  private findKeepers(): void {
    this.keepers.length = 0;
    this.skiKeepers.length = 0;
    this.animalKeepers.length = 0;
    this.audience.length = this.audienceYaws.length = 0;
    this.takers.length = 0;
    this.liftStranger = false;
    if (!this.on) return;
    const self = this.d.net.selfId;
    const now = performance.now();
    const me = this.d.getState().player;
    const all = this.d.net.remotes.map;
    for (const [id, r] of this.liftKnowers) if (all.get(id) !== r) this.liftKnowers.delete(id);
    // the server passes my skiers on by these numbers alone, also to a player indoors, behind a map or in a hidden tab, who says nothing meanwhile
    for (const [id, r] of all) if (this.liftKnowers.get(id) !== r && numbersNear(r, me.x, me.z, TAKER_R)) this.liftStranger = true;
    for (const [id, t] of this.heard) {
      if (now - t > HEARD_MS) continue;
      const s = this.d.net.remotes.map.get(id)?.cur;
      if (!s || s.interior) continue;
      if (Math.hypot(s.x - me.x, s.z - me.z) < TAKER_R) {
        this.audience.push(s.x, s.z);
        this.audienceYaws.push(s.yaw);
      }
      if (id > self) {
        if (Math.hypot(s.x - me.x, s.z - me.z) < TAKER_R) this.takers.push(s.x, s.z);
        continue;
      }
      // a keeper on a lift, in a car seat or inside spawns no moose, so it keeps no area then
      if (id < self && keeps(s.mode)) {
        this.keepers.push(s.x, s.z);
        const sends = now - (this.skiSenders.get(id) ?? -Infinity) < SKI_SENDER_S * 1000;
        if (sends && Math.hypot(s.x - me.x, s.z - me.z) < TAKER_R) this.skiKeepers.push(s.x, s.z);
        if (now - (this.animalSenders.get(id) ?? -Infinity) < ANIMAL_SENDER_S * 1000) this.animalKeepers.push(s.x, s.z);
      }
    }
  }

  /** a new connection (another room, a reconnect): what this one heard and sent means nothing there */
  private reset(): void {
    this.heard.clear();
    this.skiSenders.clear();
    this.animalSenders.clear();
    this.liftKnowers.clear();
    this.knowsSoon();
    this.animalKeepers.length = 0;
    this.owned.clear();
    this.taken.clear();
    this.tookFrom.clear();
    this.skiAdopted.clear();
    this.takes.length = 0;
    this.says.length = 0;
    this.handing.clear();
    this.cool.clear();
    this.keepers.length = 0;
    this.takers.length = 0;
    this.clear();
  }

  /** `hidden`: I am inside, so the outdoor copies are not drawn */
  frame(dt: number, playing: boolean, hidden: boolean): void {
    this.time += dt;
    const wall = performance.now();
    // a hidden tab draws no frames
    if (wall - this.frameAt > TAB_GAP_MS) this.wasPlaying = false;
    this.frameAt = wall;
    const cam = this.d.camera;
    cam.getWorldPosition(this.sight.cam);
    this.pm.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    this.sight.frustum.setFromProjectionMatrix(this.pm);
    // a new connection (another room, a reconnect) usually gets the same low id back: reset on the way down too
    if (this.self !== this.d.net.selfId || this.wasOn !== this.on) {
      this.self = this.d.net.selfId;
      this.wasOn = this.on;
      this.reset();
    }
    if (!this.on) {
      if (this.copies.size || this.mooseN || this.vans.size) this.clear();
      this.d.npcs.forest.clearMirrors();
      this.keepers.length = 0;
      this.takers.length = 0;
      return;
    }
    this.keepT += dt;
    if (this.keepT >= SEND_S) {
      this.keepT = 0;
      this.findKeepers();
      for (const [k, t] of this.cool) if (this.time - t > MEET_COOL_S) this.cool.delete(k);
      for (const [k, a] of this.skiAdopted) if (!isActive(a.b, a.look)) this.skiAdopted.delete(k);
      for (const [k, t] of this.taken) if (this.time - t > TAKEN_S) this.taken.delete(k);
    }
    this.turn.add(dt);
    this.beatT += dt;
    this.markT += dt;
    this.knowT += dt;
    for (const o of this.owned.values()) {
      o.t += dt;
      o.lookT += dt;
      o.idle += dt;
      o.lost += dt;
      if (o.held >= 0) o.held += dt;
    }
    if (playing && !this.wasPlaying) this.comeBack((wall - this.playedAt) / 1000);
    if (playing) this.playedAt = wall;
    this.wasPlaying = playing;
    for (const [b, t] of this.handing) {
      if (this.time - t < HAND_S) continue;
      this.handing.delete(b);
      if ((b as Ped).active && !b.fight && !(b as Ped).soc) this.d.npcs.walkers.handOff(b as Ped);
    }
    const { holdsState, stateSoon } = this.d.net.client;
    if (playing && this.turn.take(holdsState, stateSoon)) {
      if (this.hasListener()) this.sendOwned();
      else this.unheard();
    }
    this.hidden = hidden;
    this.drawCopies(dt, hidden);
    this.drawVans(dt, hidden);
  }

  /** the room passes nothing on to a player who has not sent a position yet, or is too far away */
  private hasListener(): boolean {
    const { interior, player } = this.d.getState();
    for (const { cur } of this.d.net.remotes.map.values())
      if (cur && (interior || cur.interior || Math.hypot(cur.x - player.x, cur.z - player.z) < HEAR_R)) return true;
    return false;
  }

  /** nobody else is in the room: the first message after someone comes goes out at once */
  private unheard(): void {
    this.beatT = this.markT = BEAT_S;
    this.knowsSoon();
    this.says.length = this.takes.length = 0;
  }

  /** the others may have left me out by now, and wait for the children I teach: the next message says I am here and carries them */
  private comeBack(away: number): void {
    this.beatT = BEAT_S;
    this.knowsSoon();
    this.turn.hurry();
    this.crowdLeft = true;
    for (const o of this.owned.values()) {
      o.t = Math.max(o.t, CROWD_S);
      // `t` stands still in a pause, but the friends' copies are gone: see skierSent
      if (away > SKI_STALE_S && o.kind === NPC_KIND.skier) o.look = null;
    }
  }

  private knowsSoon(): void {
    this.knowT = BEAT_S;
    this.knowTwice = true;
  }

  private pick(b: Body, look: Look | null, kind: number, d: number, linger = false, code = 0, animal: SharedAnimal | null = null): void {
    if (this.handing.has(b)) return;
    for (const p of this.picks) if (p.b === b) return;
    this.picks.push({ b, look, kind, d, code, animal });
    const o = this.owned.get(b);
    if (o && !linger) {
      o.idle = 0;
      if (o.look !== look) o.lookT = Infinity;
      o.look = look;
    }
  }

  said(b: Body, code: number): void {
    if (this.talkOn) this.says.push({ b, code, t: this.time });
  }

  private addSays(msg: unknown[], max: number): number {
    let w = 0,
      added = 0;
    for (const q of this.says) {
      const o = this.owned.get(q.b);
      if (o?.seen && msg.length - 1 < max) {
        msg.push([o.slot, NPC_KIND.say, cm(q.b.x), cm(q.b.y), cm(q.b.z), yawToWire(q.b.yaw), 0, q.code]);
        added++;
      } else if (this.time - q.t < TAKEN_S) this.says[w++] = q;
    }
    this.says.length = w;
    return added;
  }

  private sendOwned(): void {
    const s = this.d.getState();
    const px = s.player.x,
      pz = s.player.z;
    const crowd = this.crowdOn;
    if (this.markT >= BEAT_S && this.animalsOn && keeps(s.player.mode) && !this.animalCeded(px, pz)) {
      this.markT = 0;
      this.d.send(["l", [255, NPC_KIND.animal, cm(px), cm(s.player.y), cm(pz), 0, 0, ANIMAL_MARK]]);
    }
    if (this.wasInside && !s.interior) this.knowsSoon();
    this.wasInside = !!s.interior;
    this.picks.length = 0;
    this.crowdTurn = !this.crowdTurn;
    this.crowdWaiting = 0;
    if (!s.interior) {
      for (const b of this.d.npcs.collisionBodies) {
        if (!b.fight || b.react) continue;
        const look = (b as { look?: Look }).look;
        if (!look || (b.kind && b.kind !== "person" && b.kind !== "kid" && b.kind !== "bouncer" && b.kind !== "patrol")) continue;
        const d = Math.hypot(b.x - px, b.z - pz);
        if (d < FIGHT_R) this.pick(b, look, NPC_KIND.person, d);
      }
      this.d.npcs.police.shared(
        (v, state) => {
          const d = Math.hypot(v.x - px, v.z - pz);
          if (crowd && d < VAN_R) this.pick(v, null, NPC_KIND.van, 100 + d, false, state);
        },
        (b, look, busy) => {
          const d = Math.hypot(b.x - px, b.z - pz);
          // without the vans, an officer walking to or from one would only puzzle the others
          if (d < POLICE_R && (busy || crowd)) this.pick(b, look, NPC_KIND.officer, busy ? d : 500 + d);
        },
      );
      for (const m of this.d.npcs.moose.list) {
        if (!m.active) continue;
        const d = Math.hypot(m.x - px, m.z - pz);
        // a moose busy with me jumps the queue; an idle one only when I keep its area, unless it is everybody's (roadmoose)
        if (d < MOOSE_R && (mooseEngaged(m) || m.crowd || !this.ceded(m.x, m.z))) this.pick(m, null, NPC_KIND.moose, mooseEngaged(m) ? d * 0.2 : d + 1000);
      }
      // a bear is spawned near the one player it meets, so whoever has it streams it
      if (this.bearsOn) {
        for (const b of this.d.npcs.bears.list) {
          if (!b.active) continue;
          const d = Math.hypot(b.x - px, b.z - pz);
          if (d < MOOSE_R) this.pick(b, null, NPC_KIND.bear, d * 0.5);
        }
      }
      // walkers I took over stay mine while near me: a person at first (its copy replaces the owner's in view)
      for (const [b, o] of this.owned) {
        if (o.held < 0 || b.fight) continue;
        const d = Math.hypot(b.x - px, b.z - pz);
        if ((b as Ped).active && d < POLICE_R) this.pick(b, o.look, o.held < FRESH_S ? NPC_KIND.person : NPC_KIND.walker, 1500 + d, true);
        else o.held = -1;
      }
      if (crowd && keeps(s.player.mode)) {
        if (this.takers.length) this.pickWalkers(px, pz);
        if (this.skiersOn && this.audience.length) this.pickSkiers(px, pz);
      }
      if (this.animalsOn && this.takers.length && keeps(s.player.mode)) this.pickAnimals(px, pz);
      if (this.huntersOn && this.audience.length) this.pickHunters(px, pz);
      if (this.skiersOn && this.audience.length) this.pickClass(px, pz);
      // ones that stopped qualifying a moment ago go on a while, after everything that qualifies now
      for (const [b, o] of this.owned) {
        // a pooled villager that left was handed to someone else: never send it under the old slot
        if (
          o.idle > LINGER_S ||
          o.kind === NPC_KIND.moose ||
          o.kind === NPC_KIND.bear ||
          o.kind === NPC_KIND.animal ||
          o.kind === NPC_KIND.van ||
          (b as { active?: boolean }).active === false
        )
          continue;
        // a walker that left my crowd area becomes the receiver's own when I stop sending it
        if (o.kind === NPC_KIND.walker || o.kind === NPC_KIND.skier || o.kind === NPC_KIND.hunter) continue;
        // an officer back in the van rides along with it: not a walker to draw
        const mode = (b as { mode?: unknown }).mode;
        if (o.kind === NPC_KIND.officer && (mode === "ride" || mode === "board")) continue;
        const d = Math.hypot(b.x - px, b.z - pz);
        if (d < POLICE_R) this.pick(b, o.look, o.kind, d + 2000, true);
      }
    }
    const max = crowd ? NPC_ENTRIES_MAX : NPC_ENTRIES;
    // takes go first; more than fit wait for the next message
    const took = Math.min(max, this.takes.length);
    const knows = this.knowT >= BEAT_S && this.talkOn && !s.interior && took < max;
    // it waits a while for a message with room and for one that goes out anyway, before it takes a villager's place or a message of its own
    const cap = max - took - (knows && this.knowT >= BEAT_S + KNOWS_WAIT_S ? 1 : 0);
    if (this.picks.length > cap) this.picks.sort((a, b) => a.d - b.d);
    const n = Math.min(cap, this.picks.length);
    this.crowdLeft = this.picks.length + this.crowdWaiting > cap;
    for (const [b, o] of this.owned) {
      o.seen = false;
      if (o.t > GONE_S) this.owned.delete(b);
    }
    const msg: unknown[] = ["l"];
    for (let i = 0; i < took; i++) msg.push(this.takes[i]);
    this.takes.splice(0, took);
    if (this.takes.length) this.turn.hurry();
    let looks = 0;
    const maxLooks = crowd ? LOOKS_PER_CROWD_MSG : LOOKS_PER_MSG;
    for (let i = 0; i < n; i++) {
      const p = this.picks[i];
      let o = this.owned.get(p.b);
      if (!o) {
        o = {
          slot: this.freeSlot(),
          lookT: Infinity,
          x: p.b.x,
          z: p.b.z,
          t: 0,
          seen: false,
          idle: 0,
          kind: p.kind,
          look: p.look,
          lost: 0,
          stood: false,
          held: -1,
        };
        this.owned.set(p.b, o);
      }
      o.kind = p.kind;
      const e = this.entry(p, o);
      if (p.look && o.lookT >= LOOK_EVERY_S && looks < maxLooks) {
        lookToWire(p.look, e);
        o.lookT = 0;
        looks++;
      }
      o.x = p.b.x;
      o.z = p.b.z;
      o.t = 0;
      o.stood = p.kind === NPC_KIND.skier && this.d.npcs.pisteSkiers.waits(p.b);
      o.seen = true;
      msg.push(e);
      if (p.kind === NPC_KIND.walker) this.stats.walkers++;
    }
    for (const o of this.owned.values()) if (!o.seen && (!SLOW_KINDS.has(o.kind) || o.t > CROWD_S * 2)) o.lookT = Infinity;
    const said = this.says.length ? this.addSays(msg, max) : 0;
    const alone = n + took + said === 0;
    if (knows && msg.length - 1 < max && (!alone || this.beatT >= BEAT_S || this.knowT >= BEAT_S + KNOWS_WAIT_S)) {
      const e = [KNOWS_SLOT, NPC_KIND.say, cm(px), cm(s.player.y), cm(pz), 0, 0, KNOWS_LIFT];
      // alone it goes in a message of its own: the room passes an empty one on to everybody, and one with only this in it to nobody older than say entries
      if (alone) this.d.send(["l", e]);
      else msg.push(e);
      this.knowT = this.knowTwice ? BEAT_S - KNOWS_AGAIN_S : 0;
      this.knowTwice = false;
    }
    if (alone && this.beatT < BEAT_S) return;
    this.beatT = 0;
    if (this.d.send(msg)) {
      this.stats.sent++;
      this.stats.entries += n + took + said;
    }
  }

  private due(o: Owned | undefined): boolean {
    if ((this.crowdTurn || this.crowdLeft) && !(o && o.t < CROWD_DUE_S)) return true;
    this.crowdWaiting++;
    return false;
  }

  /** my walkers inside my crowd area, nearest a player who cedes it to me first, each at most every CROWD_S */
  private pickWalkers(px: number, pz: number): void {
    const t = this.takers;
    this.d.npcs.walkers.shareable((p) => {
      if (Math.hypot(p.x - px, p.z - pz) > CROWD_R || this.crowdCeded(p.x, p.z)) return;
      let d = Infinity;
      for (let i = 0; i < t.length; i += 2) d = Math.min(d, Math.hypot(t[i] - p.x, t[i + 1] - p.z));
      if (d > CROWD_SEE) return;
      const o = this.owned.get(p);
      if (!this.due(o)) {
        if (o) o.idle = 0;
        return;
      }
      // one following the player is theirs: shown, never taken over
      this.pick(p, p.look, p.soc ? NPC_KIND.person : NPC_KIND.walker, 3000 + d);
    });
  }

  /**
   * my piste skiers inside my area, those that skied out of it while being sent, and those ahead of the players, nearest a player
   * who cedes it to me first, each at most every CROWD_S. When the last such player has left, those already sent still ski on before
   * the others, and nobody new is sent.
   */
  private pickSkiers(px: number, pz: number): void {
    this.sentAhead.length = 0;
    const ceding = this.takers.length > 0;
    this.d.npcs.pisteSkiers.shareable((sk) => {
      const o = this.owned.get(sk);
      const at = sk.leader ?? sk;
      const far = Math.hypot(at.x - px, at.z - pz);
      const ceded = this.skiCeded(at.x, at.z);
      const outside = far > SKI_R || ceded;
      if (outside && far > KEEP_R) return;
      const seen = outside && this.seenAhead(at.x, at.z);
      if ((outside || !ceding) && !skierSent(o, sk.look)) {
        const starts = ceding && seen && !ceded && far < SKI_START_R && !(sk.offLift && this.liftStranger);
        if (starts && !this.startles(px, pz, at)) this.aheads.push({ sk, at, d: this.audienceDist(at.x, at.z) });
        return;
      }
      // every taker is shown the whole area it cedes to me, however far off it is; the nearest only orders the entries
      const d = ceding ? this.takerDist(sk.x, sk.z) : this.audienceDist(sk.x, sk.z);
      const near = this.audienceDist(at.x, at.z);
      if (o && (seen || !outside)) o.lost = 0;
      if ((outside || !ceding) && near > ((o?.lost ?? 0) > SKI_AHEAD_KEEP_S ? SKI_AHEAD_NEAR : SKI_R + SKI_SEE)) return;
      if (seen && near > SKI_R) this.sentAhead.push(at);
      if (sk.offLift && this.liftStranger) return;
      if (this.ofLift(sk)) this.fromLifts.push({ sk, d });
      else this.pickSkier(sk, (!outside ? 2500 : near < SKI_R ? 3000 : 5000) + d);
    });
    this.pickAhead();
    this.pickFromLifts();
  }

  /** at the end of a piste they are like everybody else there, or they would take the lift crowd's places from those who still ski */
  private ofLift(sk: SharedSkier): boolean {
    return !!sk.offLift && !this.d.npcs.pisteSkiers.ended(sk);
  }

  private pickAhead(): void {
    const all = this.aheads;
    all.sort((a, b) => a.d - b.d);
    for (let i = 0; i < all.length; i++) {
      const { sk, at, d } = all[i];
      const full = d > SKI_AHEAD_NEAR && this.sentAhead.length >= SKI_AHEAD_MAX;
      // a ski class comes whole
      if (full && !this.sentAhead.includes(at)) continue;
      if (d > SKI_R) this.sentAhead.push(at);
      if (this.ofLift(sk)) this.fromLifts.push({ sk, d });
      else this.pickSkier(sk, (d < SKI_R ? 3000 : 5000) + d);
    }
    all.length = 0;
  }

  /** a place is near a player, or ahead of them: whoever comes from behind has to be there before they pass */
  private seenAhead(x: number, z: number): boolean {
    const t = this.audience;
    for (let i = 0; i < t.length; i += 2) {
      const dx = x - t[i],
        dz = z - t[i + 1];
      const d = Math.hypot(dx, dz);
      if (d < SKI_R || (d < SKI_AHEAD_R && faces(this.audienceYaws[i / 2], dx, dz, d))) return true;
    }
    return false;
  }

  /** somebody sent only now would appear close before a friend who is far from me: they wait until nobody can see them, or they are in my area */
  private startles(px: number, pz: number, { x, z, look }: SharedSkier): boolean {
    const held = this.heldBack.has(look);
    const t = this.audience;
    const { world } = this.d;
    for (let i = 0; i < t.length; i += 2) {
      const fx = t[i],
        fz = t[i + 1];
      const d = Math.hypot(x - fx, z - fz);
      if (d > SKI_AHEAD_NEAR || (!held && Math.hypot(fx - px, fz - pz) < FRIEND_AWAY_M) || !faces(this.audienceYaws[i / 2], x - fx, z - fz, d)) continue;
      if (!behindGround(world, fx, world.heightAt(fx, fz) + FRIEND_EYE_M, fz, x, world.heightAt(x, z), z)) {
        this.heldBack.add(look);
        return true;
      }
    }
    this.heldBack.delete(look);
    return false;
  }

  private pickSkier(sk: SharedSkier, d: number): void {
    const o = this.owned.get(sk);
    const { pisteSkiers } = this.d.npcs;
    const rests = !!o && o.stood && o.look === sk.look && o.t < STAND_DUE_S && pisteSkiers.waits(sk);
    if (!rests && this.due(o)) this.pick(sk, sk.look, NPC_KIND.skier, pisteSkiers.carries(sk) ? ON_FOOT_COST + d : d);
    // back from a fight, or they would go on being sent as a villager on foot
    else if (o) (o.idle = 0), (o.kind = NPC_KIND.skier);
  }

  /** a busy lift lets off more people than the messages have room for, so everybody else goes first */
  private pickFromLifts(): void {
    const all = this.fromLifts;
    const cost = (e: FromLift): number => e.d - ((this.owned.get(e.sk)?.t ?? Infinity) < CROWD_S * 2 ? LIFT_KEEP_M : 0);
    if (all.length > LIFT_SKIERS_MAX) all.sort((a, b) => cost(a) - cost(b));
    for (let i = 0; i < Math.min(all.length, LIFT_SKIERS_MAX); i++) this.pickSkier(all[i].sk, 5000 + cost(all[i]));
    all.length = 0;
  }

  /**
   * another player is near a place, or it lies before them: their camera is not known, so half the view and more either side of where
   * they face. Farther off the fell itself may hide it from them.
   */
  private skierSeen(x: number, z: number): boolean {
    const me = this.d.getState().player;
    const far = Math.hypot(x - me.x, z - me.z);
    // farther from me than this a skier is not sent until they ski nearer
    if (this.audience.length === 0 || far > SKI_START_R + SOON_NEAR_M) return false;
    const { world } = this.d;
    for (const r of this.d.net.remotes.map.values()) {
      const s = r.cur;
      if (!s || s.interior) continue;
      const dx = x - s.x,
        dz = z - s.z;
      const d = Math.hypot(dx, dz);
      if (d > SKI_R + SKI_SEE) continue;
      if (d < SEEN_ROUND_M) return true;
      if (!faces(s.yaw, dx, dz, d)) continue;
      if (far <= SKI_R + SOON_NEAR_M || !behindGround(world, s.x, s.y + FRIEND_EYE_M, s.z, x, world.heightAt(x, z), z)) return true;
    }
    return false;
  }

  private skierCopiesNear(x: number, z: number, far: number): number {
    let n = 0;
    for (const c of this.copies.values()) if (c.kind === NPC_KIND.skier && !onFoot(c) && c.r.cur && Math.hypot(c.r.cur.x - x, c.r.cur.z - z) < far) n++;
    return n;
  }

  /** another player is near enough to be sent the child at (x, z) */
  watched(x: number, z: number): boolean {
    return this.skiersOn && near(this.audience, x, z, PUPIL_SEE);
  }

  private pickClass(px: number, pz: number): void {
    this.classes?.shareable((b) => {
      if (Math.hypot(b.x - px, b.z - pz) > KEEP_R || !this.watched(b.x, b.z)) return;
      const o = this.owned.get(b);
      if (!this.due(o)) {
        if (o) (o.idle = 0), (o.kind = NPC_KIND.skier);
        return;
      }
      this.pick(b, b.look, NPC_KIND.skier, FIGHT_R);
    });
  }

  private takerDist(x: number, z: number): number {
    return nearest(this.takers, x, z);
  }

  private audienceDist(x: number, z: number): number {
    return nearest(this.audience, x, z);
  }

  /** my forest animals inside my area that a player who cedes it to me could see, each at most every CROWD_S */
  private pickAnimals(px: number, pz: number): void {
    const t = this.takers;
    this.d.npcs.forest.shareable((a, b) => {
      if (Math.hypot(a.x - px, a.z - pz) > ANIMAL_R || this.animalCeded(a.x, a.z)) return;
      let d = Infinity;
      for (let i = 0; i < t.length; i += 2) d = Math.min(d, Math.hypot(t[i] - a.x, t[i + 1] - a.z));
      if (d > ANIMAL_R + ANIMAL_SEE) return;
      const o = this.owned.get(b);
      if (!this.due(o)) {
        if (o) o.idle = 0;
        return;
      }
      this.pick(b, null, NPC_KIND.animal, 3500 + d, false, 0, a);
    });
  }

  /** the people and the dog of my hunting parties, to every sharer within HUNT_SEE of one of them, each at most every CROWD_S */
  private pickHunters(px: number, pz: number): void {
    const t = this.audience;
    // what the dog found is already picked with my other animals where I keep them
    const picked = (a: SharedAnimal): boolean => a.kind !== "dog" && this.takers.length > 0 && !this.animalCeded(a.x, a.z);
    const reach = (b: Body): boolean => Math.hypot(b.x - px, b.z - pz) < KEEP_R;
    const dist = (x: number, z: number): number => {
      let d = Infinity;
      for (let i = 0; i < t.length; i += 2) d = Math.min(d, Math.hypot(t[i] - x, t[i + 1] - z));
      return d;
    };
    const fresh = (b: Body): boolean => {
      const o = this.owned.get(b);
      if (!this.due(o)) {
        if (o) o.idle = 0;
        return false;
      }
      return true;
    };
    this.d.npcs.forest.shareableHunters(
      (b, look) => {
        const d = dist(b.x, b.z);
        if (d < HUNT_SEE && reach(b) && fresh(b)) this.pick(b, look, NPC_KIND.hunter, 2800 + d);
      },
      (a, b) => {
        const d = dist(a.x, a.z);
        if (this.animalsOn && d < HUNT_SEE && !picked(a) && reach(b) && fresh(b)) this.pick(b, null, NPC_KIND.animal, 2800 + d, false, 0, a);
      },
    );
    this.d.npcs.forest.shareableScenes((b, look) => {
      const d = dist(b.x, b.z);
      if (d < HUNT_SEE && reach(b) && fresh(b)) this.pick(b, look, NPC_KIND.hunter, 2900 + d);
    });
  }

  private freeSlot(): number {
    for (let k = 0; k < 255; k++) {
      const s = (this.nextSlot + k) % 255;
      let used = false;
      for (const o of this.owned.values()) if (o.slot === s) used = true;
      if (!used) {
        this.nextSlot = (s + 1) % 255;
        return s;
      }
    }
    return this.nextSlot;
  }

  private entry(p: Pick, o: Owned): number[] {
    const b = p.b;
    const yaw = yawToWire(b.yaw);
    if (p.kind === NPC_KIND.moose) {
      const m = b as Moose;
      const code = Math.max(0, MOOSE_STATES.indexOf(m.state));
      const flags = code | (m.calf ? 16 : 0) | ((m.antlers & 3) << 5) | (Math.round(Math.max(0.5, Math.min(1.5, m.scale)) * 100) << 8);
      return [o.slot, p.kind, cm(b.x), cm(b.y), cm(b.z), yaw, cm(Math.max(0, m.v)), flags];
    }
    if (p.kind === NPC_KIND.bear) {
      const r = b as Bear;
      const code = Math.max(0, BEAR_STATES.indexOf(r.state));
      const size = Math.round(Math.max(0.6, Math.min(1.8, r.scale)) * 100);
      return [o.slot, p.kind, cm(b.x), cm(b.y), cm(b.z), yaw, cm(Math.max(0, r.v)), code | (size << 8)];
    }
    if (p.kind === NPC_KIND.van) {
      const v = (b as { v?: number }).v ?? 0;
      return [o.slot, p.kind, cm(b.x), cm(b.y), cm(b.z), yaw, Math.min(3000, cm(Math.max(0, v))), p.code];
    }
    if (p.kind === NPC_KIND.animal) {
      const a = p.animal;
      if (!a) return [o.slot, p.kind, cm(b.x), cm(b.y), cm(b.z), yaw, 0, ANIMAL_MARK];
      const code = Math.max(0, ANIMAL_KINDS.indexOf(a.kind));
      const flags = code | (animalPosture(a) << 4) | (Math.min(255, Math.round(a.scale * 100)) << 8) | (Math.min(255, Math.round(a.alt * 10)) << 16);
      return [o.slot, p.kind, cm(a.x), cm(a.y), cm(a.z), yaw, Math.min(3000, cm(Math.max(0, a.v))), flags];
    }
    if (p.kind === NPC_KIND.skier) {
      const k = b as SharedSkier;
      const carries = this.d.npcs.pisteSkiers.carries(k);
      const flags =
        F.grounded |
        (carries ? SKI_CARRIED : k.onFoot ? 0 : F.hasSkis) |
        (k.board ? F.board : 0) |
        (k.plough && !carries ? F.plough : 0) |
        (k.fallT > 0 ? F.down : 0) |
        (k.fallT > 0 && k.fallT < FALL_UP ? F.gettingUp : 0) |
        (k.patrol ? SKI_PATROL : 0) |
        (k.akja ? SKI_AKJA : 0) |
        (k.pupil ? SKI_PUPIL : 0) |
        (k.offLift ? SKI_LIFT : 0);
      return [o.slot, p.kind, cm(b.x), cm(b.y), cm(b.z), yaw, Math.min(3000, cm(Math.max(0, k.v))), flags];
    }
    const sp = o.t > 0 && o.t < 1 ? Math.hypot(b.x - o.x, b.z - o.z) / o.t : 0;
    let flags = fightFlags(b.fight) | F.grounded;
    if (p.kind === NPC_KIND.hunter) {
      if (this.d.npcs.forest.isSceneBody(b)) flags |= HUNT_JOINED;
      else flags |= weaponToBits("rifle", false) | (this.d.npcs.forest.isJoinedHunter(b) ? HUNT_JOINED : 0);
    }
    return [o.slot, p.kind, cm(b.x), cm(b.y), cm(b.z), yaw, Math.min(3000, cm(sp)), flags];
  }

  /** an "L" message: ["L", ownerId, serverMs, entry, …] */
  onWire(m: unknown[]): void {
    if (!this.on) return;
    const id = m[1],
      ms = m[2];
    if (typeof id !== "number" || typeof ms !== "number" || id === this.d.net.selfId) return;
    // somebody new within hearing learns at once what I know, before they are near enough to hold my lift skiers back
    if (performance.now() - (this.heard.get(id) ?? -Infinity) > HEARD_MS) this.knowsSoon();
    this.heard.set(id, performance.now());
    for (const c of this.copies.values()) if (c.owner === id) c.missed++;
    this.stats.heard++;
    for (let i = 3; i < m.length; i++) {
      const e = m[i];
      if (!Array.isArray(e) || e.length < NPC_HEAD_LEN || !e.every((v) => typeof v === "number" && Number.isFinite(v))) continue;
      const key = id * 256 + (e[0] & 255);
      const kind = e[1];
      if (kind === NPC_KIND.moose) {
        const f = e[7];
        this.d.npcs.moose.mirror(
          key,
          e[2] / 100,
          e[3] / 100,
          e[4] / 100,
          wireToYaw(e[5]),
          e[6] / 100,
          f & 15,
          ((f >> 8) & 255) / 100,
          (f & 16) !== 0,
          (f >> 5) & 3,
        );
        continue;
      }
      if (kind === NPC_KIND.bear) {
        const f = e[7];
        this.d.npcs.bears.mirror(key, e[2] / 100, e[3] / 100, e[4] / 100, wireToYaw(e[5]), e[6] / 100, f & 15, ((f >> 8) & 255) / 100);
        continue;
      }
      if (kind === NPC_KIND.animal) {
        if ((e[7] & 15) !== DOG_CODE) this.animalSenders.set(id, performance.now());
        const tk = this.taken.get(key);
        if (tk !== undefined) {
          if (this.time - tk < TAKEN_S) continue;
          this.taken.delete(key);
        }
        const f = e[7],
          sp = ANIMAL_KINDS[f & 15];
        if (!sp) continue;
        const x = e[2] / 100,
          y = e[3] / 100,
          z = e[4] / 100;
        const appear =
          (f & 15) === DOG_CODE && this.freshParty(id, x, z)
            ? true
            : unseen(this.sight, x, y, z) || Math.hypot(x - this.sight.cam.x, z - this.sight.cam.z) >= POP_R;
        this.d.npcs.forest.mirror(key, sp, x, y, z, wireToYaw(e[5]), e[6] / 100, ((f >> 16) & 255) / 10, ((f >> 8) & 255) / 100, (f >> 4) & 3, appear);
        continue;
      }
      if (kind === NPC_KIND.say) {
        if ((e[0] & 255) === KNOWS_SLOT) {
          const r = this.d.net.remotes.map.get(id);
          if (r && e[7] & KNOWS_LIFT) this.liftKnowers.set(id, r);
          continue;
        }
        const text = !this.hidden && this.copies.has(key) ? this.d.openText(e[7]) : null;
        if (text) this.d.npcs.bubbles.say(text, this.sayAt.set(e[2] / 100, e[3] / 100 + 1.9, e[4] / 100), {});
        continue;
      }
      if (kind === NPC_KIND.van) {
        this.vanPose(key, e, ms);
        continue;
      }
      if (kind === NPC_KIND.take) {
        this.lastFrom = id;
        this.onTake(e);
        continue;
      }
      const tk = this.taken.get(key);
      if (tk !== undefined) {
        if (this.time - tk < TAKEN_S) continue;
        this.taken.delete(key);
      }
      const look = lookFromWire(e, NPC_HEAD_LEN);
      const pupil = kind === NPC_KIND.skier && (e[7] & SKI_PUPIL) !== 0;
      if (kind === NPC_KIND.skier) {
        this.skiSenders.set(id, performance.now());
        if (this.stillAdopted(key, look)) continue;
      }
      const lift = kind === NPC_KIND.skier && (e[7] & SKI_LIFT) !== 0;
      const carried = kind === NPC_KIND.skier && (e[7] & (F.hasSkis | SKI_CARRIED)) === SKI_CARRIED;
      const home = kind === NPC_KIND.skier && (e[7] & F.hasSkis) === 0 && !carried;
      if (home && (!pupil || this.steered(key, e, look))) continue;
      const villager = kind === NPC_KIND.person || kind === NPC_KIND.walker;
      let c = this.copies.get(key) ?? (look && villager ? this.rejoined(key, e, look) : undefined);
      if (c && lift && this.d.npcs.riders.glides(riderOf(c.r.look, e[2] / 100, e[4] / 100))) {
        this.dropCopy(key, c);
        continue;
      }
      if (c && pupil) this.classes?.giveWay(e[2] / 100, e[4] / 100);
      if (!c) {
        const spare = kind === NPC_KIND.skier && !pupil && !this.near(e[2] / 100, e[4] / 100, SKI_R) ? MIRROR_NEAR : 0;
        if (!look || this.copies.size >= MIRROR_CAP - spare) continue;
        if ((home || !pupil) && this.strayShown(id, look, kind)) continue;
        const twin = kind === NPC_KIND.skier ? this.twinOf(id, look, e[2] / 100, e[4] / 100, pupil, home, lift) : "none";
        if (twin === "held" || (kind === NPC_KIND.skier && !pupil && this.classes?.teaches(look, sameLook))) continue;
        if (pupil) this.classes?.giveWay(e[2] / 100, e[4] / 100);
        // a walker appears only where nobody is looking (a fight, an officer, a friend's ski class: they come with their reason)
        if (
          twin === "none" &&
          (!pupil || home) &&
          (kind === NPC_KIND.walker || kind === NPC_KIND.skier || (kind === NPC_KIND.hunter && !this.freshParty(id, e[2] / 100, e[4] / 100))) &&
          !unseen(this.sight, e[2] / 100, e[3] / 100, e[4] / 100) &&
          Math.hypot(e[2] / 100 - this.sight.cam.x, e[4] / 100 - this.sight.cam.z) < POP_R
        )
          continue;
        const r = new RemotePlayer(MIRROR_ID0 + key, "", PLACEHOLDER);
        r.noTag = true;
        this.root.add(r.group);
        c = {
          r,
          age: 0,
          kind,
          owner: id,
          slot: e[0] & 255,
          proxy: null,
          locked: false,
          swaps: false,
          last: null,
          lastMs: 0,
          coastT: 0,
          victim: null,
          flags: 0,
          tried: false,
          missed: 0,
          walk: null,
          steer: null,
          stray: false,
          grown: false,
          shift: null,
        };
        this.copies.set(key, c);
      }
      if (look) c.r.look = look;
      c.last = null;
      if (kind === NPC_KIND.skier) {
        c.lastMs = ms;
        c.coastT = 0;
        c.last = (e[7] & F.down) !== 0 ? null : [e[2] / 100, e[3] / 100, e[4] / 100, wireToYaw(e[5]), e[6] / 100];
        c.r.badge = (e[7] & SKI_PATROL) !== 0;
        c.r.akja = c.r.badge && (e[7] & SKI_AKJA) !== 0;
        if (!c.r.akja) c.victim = null;
        else if (look || !c.victim) c.victim = victimLook(c.r.look);
      }
      c.age = 0;
      c.flags = e[7];
      c.tried = false;
      c.missed = 0;
      if (kind !== NPC_KIND.person) c.shift = null;
      else if (c.walk) c.shift = this.shiftOf(c, e, ms);
      c.walk = home ? spotOf(e) : null;
      c.steer = home ? spotOf(e) : null;
      c.kind = kind;
      if (SLOW_KINDS.has(kind) && !home) c.r.setPace(CROWD_S * 1000, SLOW_GAP_MS);
      else c.r.setPace();
      c.locked = kind === NPC_KIND.hunter && (e[7] & HUNT_JOINED) !== 0;
      c.swaps = kind === NPC_KIND.hunter && (e[7] & RIFLE_BITS) !== 0;
      const flags =
        kind === NPC_KIND.skier
          ? (e[7] & ~(SKI_PATROL | SKI_AKJA | SKI_PUPIL | SKI_LIFT | SKI_CARRIED)) | (carried ? F.hasSkis : 0)
          : kind === NPC_KIND.hunter
            ? e[7] & ~HUNT_JOINED
            : e[7];
      const ws: WireState = [e[2], e[3], e[4], e[5], kind === NPC_KIND.skier && e[7] & F.hasSkis ? SKI : WALK, e[6], 0, flags, 0, 0, 0, ""];
      if (c.shift) this.pushShifted(c.r, c.shift, ms, ws);
      else c.r.push(sampleFrom(ms, ws), this.d.net.remotes.serverNow());
    }
  }

  private shiftOf(c: Copy, e: number[], ms: number): Shift | null {
    const s = c.r.cur;
    if (!s) return null;
    c.r.settle(SEND_S * 1000);
    const x = s.x - e[2] / 100,
      z = s.z - e[4] / 100;
    const mps = c.grown ? Math.max(SHIFT_MPS, Math.min(REJOIN_MPS, Math.hypot(x, z) / REJOIN_S)) : SHIFT_MPS;
    return { x, z, mps, startMs: ms, lateMs: this.d.net.remotes.serverNow() - ms };
  }

  /** The fight starts where the copy is shown here and slides over to where its owner has it. */
  private pushShifted(r: RemotePlayer, h: Shift, ms: number, ws: WireState): void {
    const off = Math.hypot(h.x, h.z);
    const k = Math.max(0, off - (h.mps * (ms - h.startMs)) / 1000) / Math.max(off, 0.01);
    const p = sampleFrom(ms + h.lateMs, ws);
    const y = this.d.world.heightAt(p.x, p.z);
    p.x += h.x * k;
    p.z += h.z * k;
    p.y += this.d.world.heightAt(p.x, p.z) - y;
    r.push(p, this.d.net.remotes.serverNow());
  }

  /** a take entry [ownerSlot, take, x, y, z, yaw, newSlot, ownerId]: a player took over that walker */
  private onTake(e: number[]): void {
    const owner = e[7],
      slot = e[0] & 255;
    if (owner === this.d.net.selfId) {
      if (e[6] === PARTY_TAKE) {
        this.partyTaken(slot, e[2] / 100, e[4] / 100);
        return;
      }
      for (const [b, o] of this.owned) {
        if (o.slot === slot && o.kind === NPC_KIND.animal) {
          if (Math.hypot(b.x - e[2] / 100, b.z - e[4] / 100) < ANIMAL_TAKE_R) this.d.npcs.forest.spook(b);
          return;
        }
        if (e[6] === 255) continue;
        if (o.slot !== slot || (o.kind !== NPC_KIND.walker && o.held < 0)) continue;
        if (b.fight || (b as Ped).soc || Math.hypot(b.x - e[2] / 100, b.z - e[4] / 100) > TAKE_R) return;
        this.owned.delete(b);
        this.handing.set(b, this.time);
        this.cool.set(this.lastFrom * 256 + (e[6] & 255), this.time);
        this.stats.given++;
        return;
      }
      return;
    }
    if (e[6] === PARTY_TAKE) {
      this.parties.set(this.lastFrom, { x: e[2] / 100, z: e[4] / 100, t: this.time });
      this.d.npcs.forest.dropDogMirrors(owner, e[2] / 100, e[4] / 100, PARTY_R);
      for (const [k, q] of this.copies) {
        const qs = q.r.cur;
        if (q.kind !== NPC_KIND.hunter || q.locked || q.owner !== owner || !qs || Math.hypot(qs.x - e[2] / 100, qs.z - e[4] / 100) > PARTY_R) continue;
        this.dropCopy(k, q);
        this.taken.set(k, this.time);
      }
      return;
    }
    // a third player: the taker's own pose of it arrives in the same message
    const key = owner * 256 + slot;
    const c = this.copies.get(key);
    if (c) this.dropCopy(key, c);
    this.d.npcs.forest.unmirror(key);
    this.taken.set(key, this.time);
    const from = this.tookFrom.get(this.lastFrom) ?? new Set();
    this.tookFrom.set(this.lastFrom, from.add(owner));
    for (const earlier of this.tookFrom.get(owner) ?? []) from.add(earlier);
  }

  private freshParty(id: number, x: number, z: number, within = PARTY_FRESH_S): boolean {
    const f = this.parties.get(id);
    return !!f && this.time - f.t < within && Math.hypot(f.x - x, f.z - z) < PARTY_R * 2;
  }

  private partyTaken(slot: number, x: number, z: number): void {
    for (const [b, o] of this.owned) {
      if (o.slot !== slot || o.kind !== NPC_KIND.hunter || Math.hypot(b.x - x, b.z - z) > PARTY_R) continue;
      this.parties.set(this.lastFrom, { x, z, t: this.time });
      const gone = this.d.npcs.forest.releaseHunt(b);
      if (!gone) return;
      for (const g of gone) this.owned.delete(g);
      this.stats.given++;
      return;
    }
  }

  /** I walked up to a copy of another player's hunting party (or its owner's stream stopped in my view): the party becomes mine, so its hunters can be talked to */
  private takeParty(c: Copy): Body | null {
    const s = c.r.cur;
    if (!s || !this.huntersOn || c.locked || !c.swaps) return null;
    const members: { x: number; z: number; yaw: number; look: Look }[] = [];
    const keys: number[] = [];
    const ds: number[] = [];
    for (const [k, q] of this.copies) {
      const qs = q.r.cur;
      if (q.kind !== NPC_KIND.hunter || q.owner !== c.owner || q.locked || !q.swaps || !qs) continue;
      const d = Math.hypot(qs.x - s.x, qs.z - s.z);
      if (d > PARTY_R) continue;
      let at = ds.findIndex((v) => v > d);
      if (at < 0) at = ds.length;
      ds.splice(at, 0, d);
      keys.splice(at, 0, k);
      members.splice(at, 0, { x: qs.x, z: qs.z, yaw: qs.yaw, look: q.r.look });
    }
    keys.length = members.length = Math.min(PARTY_MAX, keys.length);
    const b = this.d.npcs.forest.adoptHunt(members, s.x, s.z);
    if (!b) return null;
    this.takes.push([c.slot, NPC_KIND.take, cm(s.x), cm(s.y), cm(s.z), yawToWire(s.yaw), PARTY_TAKE, c.owner]);
    this.d.npcs.forest.dropDogMirrors(c.owner, s.x, s.z, PARTY_R);
    for (const k of keys) {
      const q = this.copies.get(k);
      if (q) this.dropCopy(k, q);
      this.taken.set(k, this.time);
    }
    this.turn.hurry();
    this.stats.took++;
    return b;
  }

  private animalAdopted(key: number, x: number, y: number, z: number, yaw: number): void {
    if (!this.animalsOn) return;
    this.takes.push([key & 255, NPC_KIND.take, cm(x), cm(y), cm(z), yawToWire(yaw), 255, Math.floor(key / 256)]);
    this.taken.set(key, this.time);
    this.turn.hurry();
  }

  private vanPose(key: number, e: number[], ms: number): void {
    let v = this.vans.get(key);
    const x = e[2] / 100,
      z = e[4] / 100,
      yaw = wireToYaw(e[5]);
    if (!v) {
      // like any vehicle, it turns up out of sight or far off
      if (!unseen(this.sight, x, e[3] / 100, z) && Math.hypot(x - this.sight.cam.x, z - this.sight.cam.z) < POP_R) return;
      v = { x, y: e[3] / 100, z, yaw, sx: x, sz: z, syaw: yaw, sv: 0, st: ms, age: 0, fresh: true, stolen: false };
      this.vans.set(key, v);
    }
    v.sx = x;
    v.sz = z;
    v.syaw = yaw;
    v.sv = e[6] / 100;
    v.st = ms;
    v.age = 0;
    v.stolen = false;
  }

  private drawVans(dt: number, hidden: boolean): void {
    const now = this.d.net.remotes.serverNow();
    const w = this.d.world;
    let n = 0;
    for (const [key, v] of this.vans) {
      v.age += dt;
      const car = this.d.net.remotes.map.get(Math.floor(key / 256))?.car;
      if (car?.kind === "police" && Math.hypot(car.x - v.x, car.z - v.z) < VAN_STOLEN_R) v.stolen = true;
      if (v.age > VAN_VIEW_S || (v.age > STALE_S && unseen(this.sight, v.x, v.y, v.z))) {
        this.vans.delete(key);
        continue;
      }
      // where the last pose says it is now (it drives on along its heading for a moment), eased into
      const ahead = Math.max(0, Math.min(1.5, (now - v.st) / 1000)) * v.sv;
      const tx = v.sx - Math.sin(v.syaw) * ahead,
        tz = v.sz - Math.cos(v.syaw) * ahead;
      const k = v.fresh ? 1 : Math.min(1, dt * 6);
      v.fresh = false;
      v.x += (tx - v.x) * k;
      v.z += (tz - v.z) * k;
      v.yaw += angleDiff(v.yaw, v.syaw) * k;
      const fx = -Math.sin(v.yaw) * 2.5,
        fz = -Math.cos(v.yaw) * 2.5;
      const fy = w.heightAt(v.x + fx, v.z + fz),
        by = w.heightAt(v.x - fx, v.z - fz);
      v.y = (fy + by) / 2;
      n++;
      if (!hidden && dt > 0 && !(v.stolen && v.age > VAN_STOLEN_S)) this.d.npcs.drawVan(v.x, v.y, v.z, v.yaw, Math.atan2(fy - by, 5), VAN_WHITE);
    }
    this.stats.vans = n;
  }

  /** an officer whose stream stopped beside a van got in */
  private byVan(x: number, z: number): boolean {
    for (const v of this.vans.values()) if (Math.hypot(v.x - x, v.z - z) < 4) return true;
    return false;
  }

  /** a skier on foot whose poses stopped as they came to a door, while their owner goes on sending others */
  private wentInside(c: Copy): boolean {
    const s = c.r.cur;
    if (!s || c.stray || !carriesSkis(c) || c.age < INSIDE_S || !c.last || c.last[4] < 0.5) return false;
    const quiet = (performance.now() - (this.heard.get(c.owner) ?? -Infinity)) / 1000;
    if (c.age - quiet < LEFT_OUT_S || !this.ownerKeeps(c.owner, s.x, s.z)) return false;
    const door = this.d.world.venueNear(c.last[0], c.last[2], INSIDE_M)?.door;
    if (!door) return false;
    const dx = door[0] - c.last[0],
      dz = door[1] - c.last[2];
    // a passer-by may be left out too, when the messages are full
    return -Math.sin(c.last[3]) * dx - Math.cos(c.last[3]) * dz > Math.hypot(dx, dz) * INSIDE_COS;
  }

  /** a skier whose poses stopped (its keeper left, it fell, it left the area) glides on and slows, then holds */
  private coast(c: Copy, now: number): void {
    const l = c.last as number[];
    const t = Math.min(c.age, SKI_COAST_S);
    const dist = l[4] * (t - (t * t) / (2 * SKI_COAST_S));
    const x = l[0] - Math.sin(l[3]) * dist,
      z = l[2] - Math.cos(l[3]) * dist;
    // in the sender's clock, where its next pose would have been: a real pose after the gap then lands after it
    this.pushMade(c, x, z, l[3], l[4] * (1 - t / SKI_COAST_S), c.lastMs + c.age * 1000, now);
  }

  /** the next steps of a child walking home: after its teacher's version while poses come, else straight on, turning at walls as walkAway in events/actors.ts does */
  private stroll(c: Copy, w: Spot, dt: number, now: number): void {
    const to = c.age < STEER_S ? c.steer : null;
    let v = STROLL_MPS;
    if (to) {
      const past = STROLL_AIM_M + STROLL_MPS * c.age;
      const dx = to.x - Math.sin(to.yaw) * past - w.x,
        dz = to.z - Math.cos(to.yaw) * past - w.z;
      v = Math.max(STROLL_MPS * 0.6, Math.min(STROLL_MPS * 1.4, STROLL_MPS + Math.hypot(dx, dz) - STROLL_AIM_M));
      w.yaw = Math.atan2(-dx, -dz);
    }
    w.x -= Math.sin(w.yaw) * v * dt;
    w.z -= Math.cos(w.yaw) * v * dt;
    if (keepOut(this.d.world, w.x, w.z)) {
      w.x = WALL.x;
      w.z = WALL.z;
      if (!to) w.yaw = Math.atan2(-WALL.nx, -WALL.nz) + ((c.r.look.seed ?? 0) < 0.5 ? 0.9 : -0.9);
    }
    this.pushMade(c, w.x, w.z, w.yaw, v, now, now);
  }

  /** someone whose owner went away in the middle of their fight walks off here instead of vanishing */
  private walkOn(c: Copy, at: Spot): void {
    c.r.settle();
    c.r.setPace();
    c.grown ||= !c.shift;
    c.kind = NPC_KIND.skier;
    c.flags = c.grown ? 0 : SKI_PUPIL;
    c.shift = null;
    c.walk = { x: at.x, z: at.z, yaw: at.yaw };
    c.coastT = 0;
  }

  /** a skier who carried their skis when their poses stopped walks on here */
  private walkOnCarrying(c: Copy): void {
    const s = c.r.cur;
    if (!s) return;
    c.r.settle();
    c.r.setPace();
    c.walk = { x: s.x, z: s.z, yaw: s.yaw };
    c.coastT = 0;
  }

  private pushMade(c: Copy, x: number, z: number, yaw: number, v: number, ms: number, now: number): void {
    const y = this.d.world.heightAt(x, z);
    const walks = !!c.walk || onFoot(c);
    const flags = F.grounded | (walks && !carriesSkis(c) ? 0 : F.hasSkis | (c.flags & F.board));
    const ws: WireState = [cm(x), cm(y), cm(z), yawToWire(yaw), walks ? WALK : SKI, cm(v), 0, flags, 0, 0, 0, ""];
    c.r.push(sampleFrom(ms, ws), now, !c.walk);
  }

  private inView(c: Copy): boolean {
    const s = c.r.cur;
    return !this.hidden && !!s && !unseen(this.sight, s.x, s.y, s.z);
  }

  /** the copy leaves its owner's slot, so the owner's later poses cannot move it */
  private makeStray(c: Copy): void {
    const key = c.owner * 256 + c.slot;
    if (c.stray || this.copies.get(key) !== c) return;
    this.copies.delete(key);
    this.copies.set(-++this.strays, c);
    c.stray = true;
    c.steer = null;
  }

  /** a pose of a child walking home steers the one I have, which goes its own way when that is too far off; false: I have none */
  private steered(key: number, e: number[], look: Look | null): boolean {
    let c = this.copies.get(key);
    if (!c && look) {
      const owner = Math.floor(key / 256);
      for (const q of this.copies.values()) if (q.owner === owner && !q.stray && isPupil(q) && sameLook(q.r.look, look)) c = q;
    }
    const s = c?.r.cur;
    if (!c || !s) return false;
    const to = spotOf(e);
    if (!c.walk) {
      c.shift = null;
      c.r.settle();
      c.r.setPace();
      c.walk = { x: s.x, z: s.z, yaw: to.yaw };
      c.coastT = 0;
    }
    const far = Math.hypot(c.walk.x - to.x, c.walk.z - to.z) > STROLL_JUMP_M;
    const old = c.owner * 256 + c.slot;
    if (far && !this.inView(c)) {
      this.dropCopy(old, c);
      return false;
    }
    c.kind = NPC_KIND.skier;
    c.flags = e[7];
    c.last = null;
    if (far) {
      this.makeStray(c);
      return true;
    }
    if (old !== key) {
      this.copies.delete(old);
      c.slot = key & 255;
      this.copies.set(key, c);
    }
    if (look) c.r.look = look;
    c.steer = to;
    c.age = c.missed = 0;
    return true;
  }

  /** door people stand in every player's game: a copy of one that walked off would be a double */
  private standsHere(look: Look): boolean {
    for (const b of this.d.npcs.collisionBodies) {
      const own = b.react ? undefined : (b as { look?: Look }).look;
      if (own && sameLook(own, look)) return true;
    }
    return false;
  }

  private isStrayOf(q: Copy, id: number, look: Look): boolean {
    return (
      q.stray && sameLook(q.r.look, look) && (q.owner === id || !this.d.net.remotes.map.has(q.owner) || (q.grown && !!this.tookFrom.get(id)?.has(q.owner)))
    );
  }

  /** a grown-up I had walk off fights again near where I see it: the same copy goes back to its owner's slot */
  private rejoined(key: number, e: number[], look: Look): Copy | undefined {
    if (e[1] !== NPC_KIND.person) return undefined;
    const id = Math.floor(key / 256);
    for (const [k, q] of this.copies) {
      const s = q.r.cur;
      if (!q.grown || !this.isStrayOf(q, id, look) || !s || !this.inView(q) || Math.hypot(s.x - e[2] / 100, s.z - e[4] / 100) > REJOIN_M) continue;
      this.copies.delete(k);
      q.stray = false;
      q.owner = id;
      q.slot = key & 255;
      this.copies.set(key, q);
      return q;
    }
    return undefined;
  }

  /** I still watch this one walk off by itself (its owner may be back with a new id; another teacher's child may look the same); one out of my view, or a grown-up who fights far from there, makes room for its owner's */
  private strayShown(id: number, look: Look, kind: number): boolean {
    for (const [k, q] of this.copies) {
      if (!this.isStrayOf(q, id, look)) continue;
      if (this.inView(q) && !(q.grown && kind === NPC_KIND.person)) return true;
      this.dropCopy(k, q);
    }
    return false;
  }

  private drawCopies(dt: number, hidden: boolean): void {
    const now = this.d.net.remotes.serverNow();
    const shared = this.d.npcs.batch.resume();
    const batch = shared ? this.d.npcs.batch : this.batch;
    if (!shared) batch.begin();
    else if (this.ownDrawn) {
      this.batch.begin();
      this.batch.end();
    }
    this.ownDrawn = !shared;
    let victims = 0;
    for (const [key, c] of this.copies) {
      c.age += dt;
      const s = c.r.cur;
      if (
        c.kind === NPC_KIND.walker &&
        c.age > STALE_S &&
        this.crowdOn &&
        s &&
        !hidden &&
        !unseen(this.sight, s.x, s.y, s.z) &&
        this.near(s.x, s.z, POLICE_R)
      ) {
        // its owner stopped sending it, here in my view: it walks on as mine
        if (this.takeOver(c)) {
          this.stats.adopted++;
          continue;
        }
      }
      // walking up to another player's walker, facing it, makes it mine: talking, inviting and bumping then work on it
      if (c.kind === NPC_KIND.walker && s && !hidden && this.meets(s.x, s.z)) {
        const t = this.cool.get(key);
        if ((t === undefined || this.time - t > MEET_COOL_S) && this.takeOver(c)) continue;
      }
      if (c.kind === NPC_KIND.hunter && s && !hidden && !c.locked && this.crowdOn) {
        const t = this.cool.get(key);
        const stale = c.age > HUNT_STALE_S && !unseen(this.sight, s.x, s.y, s.z) && this.near(s.x, s.z, POLICE_R) && !this.ceded(s.x, s.z);
        if ((stale || this.meets(s.x, s.z)) && (t === undefined || this.time - t > MEET_COOL_S) && !this.freshParty(c.owner, s.x, s.z, MEET_COOL_S)) {
          this.cool.set(key, this.time);
          if (this.takeParty(c)) continue;
        }
      }
      const waits = this.waitsForTeacher(c);
      if (s && waits && c.age > STALE_S) {
        this.classes?.giveWay(s.x, s.z);
        c.age = STALE_S;
      }
      if (c.kind === NPC_KIND.person && c.age > VIEW_S && s && !hidden && (c.shift || !this.standsHere(c.r.look))) this.walkOn(c, s);
      if (onFoot(c) && !c.stray && c.age > (carriesSkis(c) ? SKI_STALE_S : STALE_S)) this.toStray.push(c);
      if (c.kind === NPC_KIND.skier && c.age > STALE_S && s && !waits && !onFoot(c) && !c.tried && !hidden && !unseen(this.sight, s.x, s.y, s.z))
        this.toAdopt.push(c);
      if (
        !waits &&
        ((onFoot(c) ? c.age > STROLL_S && (hidden || !s || this.farOff(s.x, s.z)) : c.age > (c.kind === NPC_KIND.skier ? SKI_STALE_S : VIEW_S)) ||
          (c.age > (ofClass(c) ? SKI_STALE_S : STALE_S) && (!s || unseen(this.sight, s.x, s.y, s.z))) ||
          (c.kind === NPC_KIND.officer && c.age > 0.5 && s && this.byVan(s.x, s.z)) ||
          this.wentInside(c))
      ) {
        this.dropCopy(key, c);
        continue;
      }
      if (c.walk || (c.last && !waits && c.age > 0.5 && c.age < SKI_STALE_S)) {
        c.coastT += dt;
        if (c.coastT >= 0.1) {
          if (c.walk) this.stroll(c, c.walk, c.coastT, now);
          else this.coast(c, now);
          c.coastT = 0;
        }
      }
      c.r.update(c.r.renderTime(now, dt), dt, this.time, this.d.world, this.sight.cam, batch, hidden, this.sight.frustum);
      if (c.victim && c.r.visible && !hidden && victims < VICTIM_CAP && this.drawVictim(batch, c.r, c.victim)) victims++;
    }
    // after all are drawn: mine are drawn from the next frame on
    for (const c of this.toAdopt) this.adoptSkiers(c);
    this.toAdopt.length = 0;
    for (const c of this.toStray) {
      if (carriesSkis(c)) this.walkOnCarrying(c);
      this.makeStray(c);
    }
    this.toStray.length = 0;
    batch.end();
    this.mooseN = 0;
    this.d.npcs.moose.eachMirror(this.ageMoose);
    this.d.npcs.bears.eachMirror(this.ageBear);
    this.d.npcs.forest.eachMirror(this.ageAnimal);
    this.stats.copies = this.copies.size;
    this.stats.moose = this.mooseN;
  }

  /** a child on skis stands still while its teacher reads the map, who sends nothing at all then; one that is heard without this child has lost it or ended the lesson */
  private waitsForTeacher(c: Copy): boolean {
    const s = c.r.cur;
    if (!s || onFoot(c) || !isPupil(c) || c.missed >= PUPIL_MISSED) return false;
    const t = this.d.net.remotes.map.get(c.owner)?.cur;
    return !!t && !t.interior && Math.hypot(t.x - s.x, t.z - s.z) < KEEP_R;
  }

  /** the owner still runs the skiers at (x, z), so one it stopped sending there has left the piste */
  private ownerKeeps(owner: number, x: number, z: number): boolean {
    const o = this.d.net.remotes.map.get(owner)?.cur;
    if (!o || o.interior || !keeps(o.mode) || performance.now() - (this.heard.get(owner) ?? -Infinity) > OWNER_QUIET_MS) return false;
    return Math.hypot(o.x - x, o.z - z) < SKI_R;
  }

  /** the poses of a skier copy stopped in my view (its owner boarded a lift, went inside or is too far off): it skis on as mine, a ski class as a whole */
  private adoptSkiers(c: Copy): void {
    const s = c.r.cur;
    if (!s || !this.skiersOn || this.copies.get(c.owner * 256 + c.slot) !== c || (!isPupil(c) && !offLift(c) && this.ownerKeeps(c.owner, s.x, s.z))) return;
    let lead = c;
    let leader: Body | null = null;
    if (!isInstructorLook(c.r.look) && inClass(c)) {
      for (const q of this.copies.values())
        if (isInstructorLook(q.r.look) && !onFoot(q) && this.sameClass(c, q)) {
          if (q.age >= SEND_S * 3) lead = q;
          else if (c.age < SKI_STALE_S - 0.5) return;
        }
      if (lead === c) leader = this.adoptedInstructor(c.owner, s.x, s.z);
    }
    c.tried = true;
    const b = this.adoptSkier(lead, leader);
    // no run goes their way: they take the skis off and walk
    if (!b && lead.last && lead.last[4] < 0.5 && !(lead.flags & SKI_PATROL) && this.d.npcs.pisteSkiers.endsNear(s.x, s.z, PISTE_END_M))
      lead.flags = (lead.flags & ~(F.hasSkis | F.plough)) | SKI_CARRIED;
    if (b && isInstructorLook(lead.r.look))
      for (const q of this.copies.values()) if (inClass(q) && q.age > SEND_S * 3 && this.sameClass(lead, q)) this.adoptSkier(q, b);
  }

  private adoptedInstructor(owner: number, x: number, z: number): Body | null {
    for (const [k, a] of this.skiAdopted)
      if (Math.floor(k / 256) === owner && isInstructorLook(a.look) && isActive(a.b, a.look) && Math.hypot(a.b.x - x, a.b.z - z) < CLASS_R) return a.b;
    return null;
  }

  private sameClass(a: Copy, b: Copy): boolean {
    const p = a.r.cur,
      q = b.r.cur;
    return !!p && !!q && b.kind === NPC_KIND.skier && a.owner === b.owner && Math.hypot(p.x - q.x, p.z - q.z) < CLASS_R;
  }

  private adoptSkier(c: Copy, leader: Body | null): Body | null {
    const s = c.r.cur;
    if (!s) return null;
    const f = c.flags;
    const look = c.r.look;
    const b = this.d.npcs.pisteSkiers.adopt(
      {
        x: s.x,
        z: s.z,
        yaw: s.yaw,
        v: c.last ? c.last[4] : 0,
        look,
        board: (f & F.board) !== 0,
        plough: (f & F.plough) !== 0,
        patrol: (f & SKI_PATROL) !== 0,
        akja: (f & SKI_PATROL) !== 0 && (f & SKI_AKJA) !== 0,
        down: (f & F.down) !== 0,
        offLift: offLift(c),
      },
      leader,
    );
    if (!b) return null;
    const key = c.owner * 256 + c.slot;
    this.skiAdopted.set(key, { b, look });
    this.dropCopy(key, c);
    this.stats.adopted++;
    return b;
  }

  /** its first owner sends a skier I took over again (a stall ended, it left the lift): mine skis on until nobody here would see it change place */
  private stillAdopted(key: number, look: Look | null): boolean {
    const a = this.skiAdopted.get(key);
    if (!a) return false;
    if (isActive(a.b, a.look) && (!look || sameLook(a.look, look)) && !this.giveUp(a.b)) return true;
    this.skiAdopted.delete(key);
    return false;
  }

  private giveUp(b: Body): boolean {
    if (b.fight || !this.d.npcs.pisteSkiers.classUnseen(b, this.sight)) return false;
    this.d.npcs.pisteSkiers.release(b);
    return true;
  }

  /** a skier new to me may be one that another player, or I, already run after its owner went quiet: of two versions the lower id's stays. "held": the one I have stays for now. A pupil is its teacher's first, and two teachers may lead children who look the same. */
  private twinOf(id: number, look: Look, x: number, z: number, pupil: boolean, home: boolean, lift: boolean): "none" | "swapped" | "held" {
    const rider = lift ? riderOf(look, x, z) : null;
    for (const [k, q] of this.copies) {
      const s = q.r.cur;
      if (q.stray || q.kind !== NPC_KIND.skier) continue;
      if (rider ? !offLift(q) || !rider(q.r.look, s?.x ?? x, s?.z ?? z) : !sameLook(q.r.look, look)) continue;
      const near = !s || Math.hypot(s.x - x, s.z - z) < SAME_R;
      if (q.owner === id) {
        if (!pupil || !isPupil(q)) continue;
        this.dropCopy(k, q);
        return "swapped";
      }
      if (isPupil(q)) {
        if (!pupil) return "held";
        if (q.age < SEND_S * 3 || !near || this.waitsForTeacher(q)) continue;
      } else if (!pupil && q.age < SEND_S * 3 && q.owner < id) return "held";
      if (!near && !unseen(this.sight, s.x, s.y, s.z)) return "held";
      this.dropCopy(k, q);
      return near ? "swapped" : "none";
    }
    if (rider && this.d.npcs.riders.glides(rider)) return "held";
    const b = rider ? this.d.npcs.pisteSkiers.liftSkier(rider) : this.d.npcs.pisteSkiers.byLook(look, sameLook);
    if (!b) return "none";
    if ((!pupil && id > this.d.net.selfId) || b.fight) return "held";
    if (home || lift || Math.hypot(b.x - x, b.z - z) > SAME_R) return this.giveUp(b) ? "none" : "held";
    this.d.npcs.pisteSkiers.release(b);
    return "swapped";
  }

  private drawVictim(batch: CharacterBatch, r: RemotePlayer, look: Look): boolean {
    const h = r.held;
    const x = h.x + Math.sin(h.aimYaw) * AKJA_BACK,
      z = h.z + Math.cos(h.aimYaw) * AKJA_BACK;
    const cam = this.sight.cam;
    const d = Math.hypot(x - cam.x, z - cam.z);
    if (d > 760) return false;
    victimPose(this.victimPose, this.time);
    batch.add(x, h.y, z, h.aimYaw + Math.PI, this.victimPose, look, d < 70 ? 0 : d < 260 ? 1 : 2);
    return true;
  }

  private meets(x: number, z: number): boolean {
    const p = this.d.getState().player;
    if (p.mode !== "walk") return false;
    const dx = x - p.x,
      dz = z - p.z;
    const d = Math.hypot(dx, dz);
    return d < MEET_R && (d < 0.8 || (-Math.sin(p.yaw) * dx - Math.cos(p.yaw) * dz) / d > MEET_FACING);
  }

  private farOff(x: number, z: number): boolean {
    return Math.hypot(x - this.sight.cam.x, z - this.sight.cam.z) >= POP_R;
  }

  private near(x: number, z: number, r: number): boolean {
    const p = this.d.getState().player;
    return Math.hypot(x - p.x, z - p.z) < r;
  }

  private dropCopy(key: number, c: Copy): void {
    c.r.dispose();
    this.copies.delete(key);
  }

  /** Copies that are not in the crowd's list of bodies. */
  eachCopy(fn: (r: RemotePlayer) => void): void {
    for (const c of this.copies.values()) if (!this.inCrowd(c)) fn(c.r);
  }

  private inCrowd(c: Copy): boolean {
    if (c.kind === NPC_KIND.walker) return true;
    const s = c.r.cur;
    return joinedHunter(c) && !!s && this.near(s.x, s.z, HUNTER_BODY_R);
  }

  /** each walker copy, and each near hunter a friend walks with, stands in the crowd as a body (src/npc pushes these into its list every frame) */
  private readonly pushProxies = (ctx: { bodies: Body[] }): void => {
    if (!this.copies.size || this.hidden) return;
    for (const c of this.copies.values()) {
      const s = c.r.cur;
      const joined = joinedHunter(c);
      if (!s || !this.inCrowd(c)) continue;
      if (!c.proxy || (c.proxy.role === "hunter") !== joined) c.proxy = joined ? this.hunterProxy(c) : this.makeProxy(c);
      const p = c.proxy;
      p.x = s.x;
      p.y = s.y;
      p.z = s.z;
      p.yaw = s.yaw;
      p.h = 1.95 * (c.r.look.scale ?? 1);
      p.gait = c.r.walkGait;
      p.look = c.r.look;
      p.gaitUnit = 1;
      // nobody fights a copy here: a blow takes it over (react) instead
      p.fight = null;
      ctx.bodies.push(p);
    }
  };

  /** a friend's hunter: nobody here can knock them over, but they can be talked to */
  private hunterProxy(c: Copy): Body {
    return {
      x: 0,
      y: 0,
      z: 0,
      yaw: 0,
      r: 0.4,
      h: 1.75,
      role: "hunter",
      kind: "person",
      fight: null,
      react: { strike: () => {}, launch: () => false },
      onTalk: (x, z) => this.onFriendHunter?.(c.owner, x, z),
    };
  }

  /** The nearest hunter another player walks with says this. */
  hunterSay(owner: number, text: string, x: number, z: number, r = 90): boolean {
    let best: Copy["r"]["cur"] = null,
      bd = r;
    for (const c of this.copies.values()) {
      const s = c.r.cur;
      if (!s || c.owner !== owner || !joinedHunter(c)) continue;
      const d = Math.hypot(s.x - x, s.z - z);
      if (d < bd) (bd = d), (best = s);
    }
    if (!best || this.hidden) return false;
    this.d.npcs.bubbles.say(text, this.sayAt.set(best.x, best.y + 2, best.z), { who: "Hunter" });
    return true;
  }

  /** my moose or bear that the others see under this slot */
  shownAs(slot: number, kind: number): Body | null {
    for (const [b, o] of this.owned) if (o.slot === slot && o.kind === kind) return b;
    return null;
  }

  private makeProxy(c: Copy): Body {
    return {
      x: 0,
      y: 0,
      z: 0,
      yaw: 0,
      r: 0.35,
      h: 1.9,
      role: "tourist",
      kind: "person",
      fight: null,
      adopt: () => this.takeOver(c),
      react: {
        strike: (dmg, fx, fz, weapon) => {
          const p = this.takeOver(c);
          // a snowball (a tiny blow) only makes them stagger, as it would one of mine
          if (p && dmg < 0.2) this.d.npcs.bump(p, fx * 0.9, fz * 0.9);
          else if (p) this.d.npcs.hitBody(p, fx, fz, { range: 1, dmg, push: weapon ? 1.6 : 1 + dmg * 0.4, burst: "" });
        },
        launch: (vx, vy, vz) => {
          const p = this.takeOver(c);
          return !!p && this.d.npcs.launch(p, vx, vy, vz, 4);
        },
      },
    };
  }

  /** I hit, ran over or walked up to a copy of another player's walker (or its stream stopped in my view): it becomes my walker and I tell them */
  private takeOver(c: Copy): Body | null {
    const key = c.owner * 256 + c.slot;
    const s = c.r.cur;
    if (this.copies.get(key) !== c || !s || !this.crowdOn) return null;
    const p = this.d.npcs.walkers.adopt(s.x, s.z, s.yaw, c.r.look);
    if (!p) return null;
    const slot = this.freeSlot();
    this.owned.set(p, {
      slot,
      lookT: Infinity,
      x: p.x,
      z: p.z,
      t: 0,
      seen: false,
      idle: 0,
      kind: NPC_KIND.person,
      look: p.look,
      lost: 0,
      stood: false,
      held: 0,
    });
    this.takes.push([c.slot, NPC_KIND.take, cm(p.x), cm(p.y), cm(p.z), yawToWire(p.yaw), slot, c.owner]);
    this.dropCopy(key, c);
    this.taken.set(key, this.time);
    // the swap shows on the other screens with the next message: send it now
    this.turn.hurry();
    this.stats.took++;
    return p;
  }

  private readonly ageMoose = (key: number, m: Moose, age: number): void => {
    if (age > VIEW_S || (age > STALE_S && unseen(this.sight, m.x, m.y, m.z))) this.d.npcs.moose.unmirror(key);
    else this.mooseN++;
  };

  private readonly ageBear = (key: number, b: Bear, age: number): void => {
    if (age > VIEW_S || (age > STALE_S && unseen(this.sight, b.x, b.y, b.z))) this.d.npcs.bears.unmirror(key);
  };

  private readonly ageAnimal = (key: number, x: number, y: number, z: number, age: number): void => {
    if (age > VIEW_S || (age > STALE_S && unseen(this.sight, x, y, z))) this.d.npcs.forest.unmirror(key);
  };

  private clear(): void {
    this.d.npcs.forest.clearMirrors();
    for (const c of this.copies.values()) c.r.dispose();
    this.copies.clear();
    this.parties.clear();
    this.vans.clear();
    const keys: number[] = [];
    this.d.npcs.moose.eachMirror((key) => keys.push(key));
    for (const k of keys) this.d.npcs.moose.unmirror(k);
    keys.length = 0;
    this.d.npcs.bears.eachMirror((key) => keys.push(key));
    for (const k of keys) this.d.npcs.bears.unmirror(k);
    this.mooseN = this.stats.moose = this.stats.copies = this.stats.vans = 0;
  }
}

const joinedHunter = (c: Copy): boolean => c.locked && c.swaps;
const isPupil = (c: Copy): boolean => c.kind === NPC_KIND.skier && (c.flags & SKI_PUPIL) !== 0;
/** its owner leaves out some of a crowd that came off a lift, so one that is no longer sent has not left the piste */
const offLift = (c: Copy): boolean => c.kind === NPC_KIND.skier && (c.flags & SKI_LIFT) !== 0;
const onFoot = (c: Copy): boolean => c.kind === NPC_KIND.skier && (c.flags & F.hasSkis) === 0;
const carriesSkis = (c: Copy): boolean => onFoot(c) && (c.flags & SKI_CARRIED) !== 0;
const inClass = (c: Copy): boolean => !isPupil(c) && c.kind === NPC_KIND.skier && (c.flags & F.plough) !== 0 && (c.r.look.scale ?? 1) < 0.8;
/** a ski class stays together: its unseen members wait to be taken over with the ones in view */
const ofClass = (c: Copy): boolean => inClass(c) || (c.kind === NPC_KIND.skier && isInstructorLook(c.r.look));
const isActive = (b: Body, look: Look): boolean => !!(b as SharedSkier & { active?: boolean }).active && (b as SharedSkier).look === look;
const sameLook = (a: Look, b: Look): boolean =>
  Math.round((a.seed ?? 0) * 65535) === Math.round((b.seed ?? 0) * 65535) && a.jacket.getHex() === b.jacket.getHex() && a.pants.getHex() === b.pants.getHex();
/** says whether a rider here is the one who looks like this and is at (x, z) in a friend's game */
const riderOf =
  (look: Look, x: number, z: number) =>
  (l: Look, lx: number, lz: number): boolean =>
    sameSeat(l, look) && (sameLook(l, look) || Math.hypot(lx - x, lz - z) < SAME_SEAT_R);
const spotOf = (e: number[]): Spot => ({ x: e[2] / 100, z: e[4] / 100, yaw: wireToYaw(e[5]) });
const cm = (m: number): number => Math.round(m * 100);

/** modes in which a player spawns the crowd and the animals around them */
const keeps = (mode: string): boolean => mode === "walk" || mode === "ski" || mode === "drive" || mode === "crashed";

const faces = (yaw: number, dx: number, dz: number, d: number): boolean => -Math.sin(yaw) * dx - Math.cos(yaw) * dz > d * SEEN_COS;

/** the friends still draw it; the look tells it from a pooled one that has respawned elsewhere as someone new */
function skierSent(o: Owned | undefined, look: Look): boolean {
  return !!o && o.look === look && o.t < SKI_STALE_S;
}

function nearest(pts: readonly number[], x: number, z: number): number {
  let d = Infinity;
  for (let i = 0; i < pts.length; i += 2) d = Math.min(d, Math.hypot(pts[i] - x, pts[i + 1] - z));
  return d;
}

function near(pts: readonly number[], x: number, z: number, r: number): boolean {
  for (let i = 0; i < pts.length; i += 2) if (Math.hypot(pts[i] - x, pts[i + 1] - z) < r) return true;
  return false;
}
