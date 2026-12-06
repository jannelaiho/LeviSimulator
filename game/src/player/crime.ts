/**
 * Render / input side of petty crime and odd jobs (sim side: src/sim/crime.ts):
 *  - improvised weapons: picking them up (E), swinging (LMB through BrawlGlue's StrikeHooks), throwing
 *    snowballs / bottles, durability, PvP weapon hits;
 *  - blood (src/fx/blood.ts) on hits, knockdowns and car hits;
 *  - robbery: knocked-down NPCs (E: Rob), pickpocketing from behind, knocked-down players (server-relayed),
 *    holding up the shop till (checkout menu, weapon in hand);
 *  - jobs: shovelling marked driveways, busking, bartending shifts (bar menu), pantti empties (shop menu),
 *    selling stolen skis to the guy behind the shop;
 *  - the poliisi walking up for a chat (dialog card through the venue menu UI).
 * E / Q go through the context-action registry (src/player/actions.ts): rob / pick up / pickpocket / busk /
 * fence / scoop a snowball on E, put the weapon down on Q. main.ts calls extendMenu / onPick (menus) and update.
 */
import { SOCIAL_ENABLED } from "../flags";
import { bribeAmounts, nearestOfficerSeed } from "../social/bribe"; // (social)
import * as THREE from "three";
import {
  THROW_RELEASE,
  THROW_TOTAL,
  WEAPONS,
  attackMod,
  carryPose,
  weaponAt,
  weaponFromBits,
  weaponIndex,
  weaponToBits,
  type AttackMod,
  type WeaponId,
} from "../combat/weapons";
import { BloodFx } from "../fx/blood";
import type { Body, NpcSystem } from "../npc";
import { idlePose } from "../npc/anim";
import { makeLook } from "../npc/look";
import { newPose } from "../npc/rig";
import { Rng } from "../npc/rng";
import { lodFor, type Ctx } from "../npc/common";
import { audio } from "../audio";
import type { Command, SimState, ToastKind } from "../sim";
import { bannedAt, type SwingKind } from "../sim/brawl";
import { spawnTaken, type CrimeCommand, type PoliceChoice } from "../sim/crime";
import type { MenuEntry } from "../sim/items";
import { wantedOf } from "../sim/wanted";
import type { World } from "../types";
import type { Net } from "../net";
import type { InteriorSystem } from "../interiors";
import { F } from "../net/protocol";
import { propsRegistry } from "../world/props";
import { ThrowArc } from "./throwArc";
import { propPhysicsRegistry } from "../world/propPhysics";
import type { Avatar } from "./avatar";
import type { StrikeHooks, StrikeInfo } from "./brawl";
import { crimeSpots, type CrimeSpots, type Spot, type WeaponSpot } from "./crimeSpots";
import { MoneyPopups, WeaponView, restAt, weaponModel } from "./weaponView";
import { placeThrown } from "./throwProps"; // (throw) thrown weapons lie as they settled
import { TOUCH } from "../ui/device"; // (touch2)
import { escapeHtml } from "../ui/hud";
import type { Choice, ChoiceWheel } from "../ui/choiceWheel";
import { PRIORITY, registerAction } from "./actions";
import { GunGlue } from "./guns"; // (guns)
import { isGun } from "../combat/weapons";
import { isLootWeapon } from "../loot/defs"; // (loot)

export interface CrimeHooks {
  /** the police chat and the bartending shift */
  choice: ChoiceWheel;
  closeMenu(): void;
  /** any menu or wheel is open */
  menuOpen(): boolean;
  toast(text: string, kind?: ToastKind): void;
}

export interface CrimeOptions {
  scene: THREE.Scene;
  world: World;
  npcs: NpcSystem;
  avatar: Avatar;
  commands: Command[];
  getState: () => SimState;
  hudRoot: HTMLElement;
  hooks: CrimeHooks;
}

type Target =
  | { k: "robNpc"; b: Body; label: string }
  | { k: "robPlayer"; id: number; nick: string }
  | { k: "pick"; spot: WeaponSpot }
  | { k: "ground"; id: number; w: WeaponId }
  | { k: "sign"; id: number }
  | { k: "can"; spot: Spot }
  | { k: "fence" }
  | { k: "pickpocket"; b: Body; label: string }
  | { k: "busk"; spot: Spot };

const LABEL: Record<string, string> = {
  local: "local",
  tourist: "tourist",
  drunk: "very happy tourist",
  instructor: "ski instructor",
  skier: "skier",
  boarder: "snowboarder",
  kid: "kid",
  liftop: "lift attendant",
  partier: "party animal",
  patrol: "ski patrol",
  police: "poliisi officer",
  bouncer: "bouncer",
};
const WALLET_BITS = [
  "a reindeer sticker",
  "a hotel key card",
  "a Moomin plaster",
  "three salmiakki",
  "a lift pass from 2009",
  "a photo of a husky",
  "a sauna token",
  "a receipt for 14 lonkeros",
  "a tiny pencil",
  "a lucky rune stone",
  "a frequent-flyer card",
  "half a korvapuusti",
];
const VARAS = ["VARAS! (Thief!)", "Hey! My wallet!", "Varas! Poliisi!", "Did you just…?! VARAS!"];
const BYSTANDER = ["Varas!", "He's robbing them!", "Poliisi! POLIISI!", "Not cool, tourist!"];
const FENCE_LINES = [
  "Psst. Got skis? Hot skis? I buy skis.",
  "Skis from the racks, yes? Bring them here. Cash.",
  "I am not here. You are not here.",
  "Nice jacket. Is it… available?",
];
const COIN_LINES = ["*clink*", "Kiitos!", "Encore!", "Bravo!", "*clink clink*", "Hyvä!"];
const COIN_BAD = ["Please stop.", "*coin* …for you to stop.", "Lopeta! (Stop!)"];

interface BarOrder {
  n: string;
  calls: string[];
}
const BAR_DRINKS: BarOrder[] = [
  { n: "Beer", calls: ["Yks iso olut!", "Kalja, kiitos!", "One big beer, please!"] },
  { n: "Lonkero", calls: ["Lonkero!", "Yks lonkku!", "The grapefruit gin thing!"] },
  { n: "Kossu shot", calls: ["Kossu!", "Yks paukku kossua!", "The clear Finnish shot!"] },
  { n: "Salmari shot", calls: ["Salmari!", "The black salty one!", "Salmiakkiviinaa, kiitos!"] },
  { n: "Hot glögi", calls: ["Glögiä!", "Something hot with raisins!", "Lämmin glögi!"] },
  { n: "Pear cider", calls: ["Päärynäsiideri!", "Siideri, kiitos!", "The pear one!"] },
  { n: "Glass of water", calls: ["Vettä…", "Just water. Please. Please.", "Lasi vettä."] },
];
const CUSTOMERS = [
  "A sunburnt tourist",
  "A local in a reindeer sweater",
  "A snowboarder",
  "A hen party (all of them)",
  "Teemu",
  "A ski instructor",
  "A man in a full moose costume",
];

const V = new THREE.Vector3();
const V2 = new THREE.Vector3();
const VIEW_R = 150;

export class CrimeGlue implements StrikeHooks {
  readonly blood: BloodFx;
  readonly view: WeaponView;
  /** aim preview for throwables (src/player/throwArc.ts) */
  readonly arc: ThrowArc;
  private shiftDown = false;
  readonly spots: CrimeSpots;
  /** (guns) rifle / shotgun / flare pistol: aiming, firing, the hunting counter (src/player/guns.ts) */
  readonly guns: GunGlue;
  private group = new THREE.Group();
  private spawnObjs = new Map<string, THREE.Object3D>();
  private groundObjs = new Map<number, THREE.Object3D>();
  private groundKey = "";
  private litterObjs = new Map<string, THREE.Object3D>();
  private driveObjs = new Map<string, { root: THREE.Group; pile: THREE.Mesh }>();
  private buskObjs = new Map<string, THREE.Object3D>();
  /** driveway key -> 0..1 cleared */
  private progress = new Map<string, number>();
  private robbed = new WeakSet<Body>();
  private pops: MoneyPopups;
  private seen = { pop: -1, hit: -1, brk: -1, thr: -1 };
  private stateRef: SimState | null = null;
  private syncT = 0;
  private buskT = 0;
  private throwCd = 0;
  /** a throw in progress: wind-up until THROW_RELEASE, then the projectile leaves the hand */
  private throwing: { w: WeaponId; at: number; fired: boolean } | null = null;
  /** other players' throws already released (ghost projectile spawned) */
  private otherFired = new Set<number>();
  /** knocked-over signs carried off (hidden until their spot respawns) */
  private signsTaken = new Set<number>();
  private rng = new Rng(31337);
  private fence: (Body & { pose: ReturnType<typeof newPose>; look: ReturnType<typeof makeLook>; t: number }) | null = null;
  /** police chat dialog */
  private talkOpen = false;
  private talkPending = false;
  private talkChosen = false;
  /** bartending shift */
  private shift: { left: number; tips: number; name: string; id: string; order: BarOrder; t0: number; good: number } | null = null;
  private net: Net | null = null;
  /** (snowball) src/snowball flies thrown snowballs (true = handled); busy = no throw now (scooping / out) */
  snowballThrow: ((s: SimState, from: THREE.Vector3, yaw: number) => boolean) | null = null;
  snowballBusy: (() => boolean) | null = null;
  /** (snowball) false: other players' snowballs come from src/snowball's relay, no guessed ghost throw here */
  ghostSnowballs = true;
  /** (snowball) true: src/snowball draws the snowball aim preview (with wind), not this.arc */
  snowballArc = false;
  /** (loot) src/loot: a swing with a found ranged thing (the slingshot) is handled there (true = handled) */
  lootSwing: ((kind: SwingKind) => boolean) | null = null;

  constructor(private o: CrimeOptions) {
    this.blood = new BloodFx(o.scene, o.world);
    this.view = new WeaponView(o.scene, o.world, o.avatar);
    this.arc = new ThrowArc(o.scene, o.world);
    addEventListener("keydown", (e) => {
      if (e.key === "Shift") this.shiftDown = true;
    });
    addEventListener("keyup", (e) => {
      if (e.key === "Shift") this.shiftDown = false;
    });
    addEventListener("blur", () => (this.shiftDown = false));
    this.spots = crimeSpots(o.world);
    this.group.name = "crime-props";
    o.scene.add(this.group);
    this.pops = new MoneyPopups(o.hudRoot);
    this.guns = new GunGlue({
      scene: o.scene,
      world: o.world,
      npcs: o.npcs,
      avatar: o.avatar,
      commands: o.commands,
      getState: o.getState,
      hudRoot: o.hudRoot,
      view: this.view,
      blood: this.blood,
      toast: o.hooks.toast,
      follow: (b) => this.follow(b),
    });
    // car / skier hits: a big splat where they land
    o.npcs.onLaunched = (b, speed) => {
      if (speed < 4) return;
      const amt = Math.min(3, speed / 6);
      this.blood.burst(b.x, b.y + 1.2, b.z, 0, 0, amt);
      this.blood.bleed(this.follow(b), 14);
    };
    o.npcs.police.onTalk = () => {
      this.talkPending = true;
    };
    // the shady guy behind the shop
    const f = this.spots.fence;
    if (f) {
      const r = new Rng(4711);
      const look = makeLook(r, "street");
      look.jacket = new THREE.Color("#3b2a6e");
      look.pants = new THREE.Color("#2a2a33");
      look.hat = new THREE.Color("#111111");
      look.hatType = 0;
      this.fence = {
        x: f.x,
        y: o.world.heightAt(f.x, f.z),
        z: f.z,
        yaw: f.yaw,
        r: 0.36,
        h: 1.75,
        role: "local",
        kind: "person",
        fight: null,
        drunk: 0,
        pose: newPose(),
        look,
        t: 0,
      };
    }
    o.npcs.extras.push((c) => this.drawFence(c));
    this.registerActions();
  }

  /** E / Q context actions (src/player/actions.ts). */
  private registerActions(): void {
    const plain = (h: string) => h.replace(/^<b>E<\/b>: /, "");
    // rob / pick up / fence / pickpocket / busk: whatever target() finds (one action per priority band)
    const band = (id: string, priority: number, kinds: Target["k"][], minor = false) =>
      registerAction({
        id,
        priority,
        minor, // (touch2)
        label: (s) => {
          const t = this.target(s);
          return t && kinds.includes(t.k) ? plain(this.prompt(s)) : null;
        },
        at: (s) => {
          // (prompt2) competing targets: the person / spot (a door you walk into wins)
          const t = this.target(s);
          if (!t || !kinds.includes(t.k)) return null;
          return "b" in t ? { x: t.b.x, z: t.b.z } : "spot" in t ? { x: t.spot.x, z: t.spot.z } : null;
        },
        run: (s) => {
          const t = this.target(s);
          if (!t || !kinds.includes(t.k)) return false;
          return this.interact(s);
        },
      });
    band("crime:rob", PRIORITY.pickUp - 10, ["robNpc", "robPlayer"]);
    band("crime:pick", PRIORITY.pickUp - 20, ["pick", "ground", "sign", "can"], true); // (touch2) minor: gives way to doors / cars on touch
    band("crime:fence", PRIORITY.quest - 10, ["fence"]);
    band("crime:pickpocket", PRIORITY.talk + 20, ["pickpocket"]);
    band("crime:busk", PRIORITY.talk + 10, ["busk"]);
    registerAction({
      id: "crime:buskStop",
      priority: PRIORITY.interior - 10,
      label: (s) => (s.crime?.busk ? "Stop busking" : null),
      run: () => this.cmd({ a: "busk", on: false }),
    });
    registerAction({
      id: "crime:snowball",
      priority: 120,
      minor: true, // (touch2)
      // (touch2) touch: silent (the E button would show it whenever you stand on snow); the HANDS fan offers it instead
      label: (s) => (this.canScoop(s) ? (TOUCH ? "" : "Scoop up a snowball") : null),
      run: (s) => this.lowInteract(s),
    });
    // shovelling hint (no key: you swing the shovel); lowest, never runs
    registerAction({
      id: "crime:shovelHint",
      priority: 40,
      minor: true, // (touch2) an info line, never hides a real target
      raw: true,
      label: (s) => this.jobHint(s) || null,
      run: () => false,
    });
    // Q: put the weapon down (a drink / cigarette in the other hand keeps Q first)
    registerAction({
      id: "crime:dropWeapon",
      key: "Q",
      priority: PRIORITY.hands - 10,
      where: "both",
      label: (s) => {
        const w = s.crime?.weapon;
        if (!w || s.player.mode === "drive" || s.player.mode === "lift") return null;
        if (isGun(w.id)) return `Sling the ${WEAPONS[w.id].name.toLowerCase()}`; // (guns) kept, not dropped
        return `Put ${WEAPONS[w.id].a} down`;
      },
      run: (_s, c) => void c.push({ type: "crime", cmd: { a: "drop" } }),
    });
  }

  /** Weapons in hands inside interiors (their own scene): the local player's and other players' in the same room. */
  connectInteriors(interiors: InteriorSystem): void {
    interiors.scene.add(this.view.indoor);
    interiors.playerHold = (p) => {
      if (this.o.getState().crime?.weapon && !this.o.getState().carry?.hand) carryPose(p);
    };
    const seen = new Set<number>();
    interiors.afterDraw = (figs) => {
      seen.clear();
      for (const f of figs) {
        // no swinging / throwing indoors (sim/brawl.ts, sim/crime.ts): just carried
        const id = f.id < 0 ? (this.o.getState().crime?.weapon?.id ?? null) : weaponFromBits(f.flags).id;
        if (!id) continue;
        this.view.updateIndoor(f.id, id, f.x, f.y, f.z, f.yaw, f.pose, f.look);
        seen.add(f.id);
      }
      this.view.pruneIndoor(seen);
    };
  }

  /** Multiplayer: weapon bursts over remote victims, robbing / being robbed. */
  connectNet(net: Net): void {
    this.net = net;
    this.guns.connectNet(net); // (guns)
    // the weapon in hand (or mid-throw) rides in the state flags; other players' are drawn after they're posed
    net.weaponBits = () => {
      const s = this.o.getState();
      return this.throwing ? weaponToBits(this.throwing.w, true) : weaponToBits(s.crime?.weapon?.id ?? null, false);
    };
    net.remotes.onDrawn = () => this.drawOthers();
    net.weaponBurst = (wi) => {
      const id = weaponAt(wi);
      return id ? WEAPONS[id].hit[Math.floor(Math.random() * WEAPONS[id].hit.length)] : null;
    };
    net.onRobbed = (robber, nick) => {
      const s = this.o.getState();
      const down = (s.brawl?.downT ?? 0) > 0 || s.player.mode === "crashed";
      if (!down || s.player.mode === "inside") return net.sendLoot(robber, 0);
      const euros = Math.max(0, Math.min(50, Math.floor(s.stats.money * 0.25)));
      net.sendLoot(robber, euros);
      if (euros > 0)
        this.cmd({
          a: "pay",
          amount: euros,
          text: `${nick} went through your pockets while you were seeing stars. −€${euros}. (They left the reindeer sticker.)`,
        });
    };
    net.onLoot = (_victim, nick, euros) => {
      if (euros > 0)
        this.cmd({
          a: "gain",
          amount: euros,
          crime: true,
          heat: 8,
          reason: `robbing ${nick}`,
          text: `You go through ${nick}'s pockets: €${euros} and a crumpled lift ticket. Classy.`,
        });
      else this.o.hooks.toast(`${nick} is already back on their feet — or broke. Either way: nothing.`, "info");
    };
  }

  private cmd(c: CrimeCommand): void {
    this.o.commands.push({ type: "crime", cmd: c });
  }

  private follow(b: Body): () => THREE.Vector3 | null {
    const p = new THREE.Vector3();
    return () => {
      const down = b.fight && (b.fight.mode === "down" || b.fight.mode === "air");
      return p.set(b.x, b.y + (down ? 0.3 : b.h - 0.12), b.z);
    };
  }

  // ------------------------------------------------------------------ StrikeHooks (src/player/brawl.ts)

  swing(kind: SwingKind): boolean {
    const s = this.o.getState();
    if ((s.brawl?.downT ?? 0) > 0 || s.brawl?.swing) return false;
    if (s.interior) {
      // (barfight) indoors: melee only (guns stay slung, nothing is thrown); an empty glass still becomes a bottle
      if (!s.crime?.weapon && kind !== "shove" && s.carry?.hand && s.carry.hand.sips <= 0) this.cmd({ a: "take", w: "bottle", fromHand: true });
      return false;
    }
    if (this.lootSwing?.(kind)) return true; // (loot) a found slingshot fires a pebble (src/loot)
    if (this.guns.swing(kind)) return true; // (guns) LMB / F fires, RMB / G aims
    let w = s.crime?.weapon?.id ?? null;
    if (!w && kind !== "shove" && s.carry?.hand && s.carry.hand.sips <= 0) {
      // the empty glass in your hand is now a weapon
      this.cmd({ a: "take", w: "bottle", fromHand: true });
      w = "bottle";
    }
    if (!w || kind === "shove") return false;
    const def = WEAPONS[w];
    if (def.throwable && (def.throwOnly || kind === "haymaker")) {
      if (w === "snowball" && this.snowballBusy?.()) return true; // (snowball)
      if (this.throwCd <= 0 && !this.throwing) {
        this.throwing = { w, at: 0, fired: false };
        this.throwCd = THROW_TOTAL;
      }
      return true;
    }
    return false;
  }

  weapon(kind: SwingKind): { mod: AttackMod | null; wi: number; reach: number } {
    const w = this.o.getState().crime?.weapon?.id;
    if (!w || kind === "shove") return { mod: null, wi: 0, reach: 0 };
    const mod = attackMod(w, kind);
    return { mod, wi: weaponIndex(w), reach: mod?.range ?? 0 };
  }

  struck(i: StrikeInfo): void {
    const s = this.o.getState();
    const w = s.crime?.weapon?.id ?? null;
    const def = w ? WEAPONS[w] : null;
    if (i.hit && def && i.kind !== "shove") {
      this.cmd({ a: "used" });
      if (def.heat > 0 && !i.pvp) this.cmd({ a: "heat", amount: def.heat, reason: `hitting people with ${def.a}` });
      audio.play(def.snd, { x: i.x, y: i.y, z: i.z }, { gain: 0.8, pitch: def.pitch });
    }
    // blood (cartoon): weapons and haymakers draw more; snowballs / rubber chickens none
    // ((barfight) not indoors: the blood particles live in the outdoor scene)
    if (i.hit && i.kind !== "shove" && i.victim?.kind !== "deer" && i.victim?.kind !== "bear" && i.victim?.kind !== "moose" /* (moose) */ && !s.interior) {
      let amt = def ? def.blood * (i.kind === "haymaker" ? 1.5 : 1.1) : i.kind === "haymaker" ? 1.1 : 0.5;
      if (i.knockedDown) amt *= 1.4;
      if (amt > 0) {
        this.blood.burst(i.x, i.y, i.z, i.fx, i.fz, amt);
        if (i.victim && (i.knockedDown || i.kind === "haymaker" || (def && def.blood >= 1))) this.blood.bleed(this.follow(i.victim), 18);
      }
    }
    // shovelling: every swing in a marked driveway clears a bit of it
    if (w === "shovel") this.shovel(s, i.kind === "haymaker" ? 2 : 1);
  }

  playerHit(strength: number, dx: number, dz: number): void {
    const s = this.o.getState();
    const p = s.player;
    if (p.mode === "inside") return;
    this.blood.burst(p.x, p.y + 1.55, p.z, dx, dz, strength * 0.55);
    if (strength >= 2) {
      const av = this.o.avatar.root;
      const q = new THREE.Vector3();
      this.blood.bleed(() => {
        const st = this.o.getState();
        if (!av.visible || st.player.mode === "inside") return null;
        const down = (st.brawl?.downT ?? 0) > 0;
        return q.set(av.position.x, av.position.y + (down ? 0.3 : 1.52), av.position.z);
      }, 15);
    }
  }

  // ------------------------------------------------------------------ throwing

  private throwNow(w: WeaponId, s: SimState): void {
    const p = s.player;
    this.cmd({ a: "throw" });
    const from = this.view.handPos(new THREE.Vector3(), p.yaw);
    from.y = Math.max(from.y, p.y + 1.5);
    if (w === "snowball" && this.snowballThrow?.(s, from, p.yaw)) return; // (snowball)
    const best = this.aimAssist(p.x, p.z, p.yaw, null);
    this.view.throwFrom(w, from, p.yaw, best);
    audio.play("whoosh", null, { gain: 0.5, pitch: w === "snowball" ? 1.3 : 1 });
  }

  /**
   * Aim assist: the nearest person / player in a narrow cone ahead of (x, z, yaw). Used for our throws and,
   * from the thrower's position, for other players' ghost throws (`self` = the local player counts as a
   * target for them), so the arc remote players see matches the thrower's in most cases.
   */
  private aimAssist(x: number, z: number, yaw: number, self: SimState["player"] | null): THREE.Vector3 | null {
    const fx = -Math.sin(yaw),
      fz = -Math.cos(yaw);
    let best: THREE.Vector3 | null = null,
      bd = 30;
    const consider = (tx: number, ty: number, tz: number) => {
      const dx = tx - x,
        dz = tz - z;
      const d = Math.hypot(dx, dz);
      if (d < 1 || d > bd || (dx * fx + dz * fz) / d < 0.93) return;
      bd = d;
      best = (best ?? new THREE.Vector3()).set(tx, ty, tz);
    };
    for (const b of this.o.npcs.bodies) if (b.role && b.role !== "driver" && !(b.fight && b.fight.mode === "down")) consider(b.x, b.y + b.h * 0.75, b.z);
    if (this.net) for (const [, r] of this.net.remotes.map) if (r.visible && r.cur && !r.cur.interior) consider(r.cur.x, r.cur.y + 1.3, r.cur.z);
    if (self && (self.mode === "walk" || self.mode === "ski")) consider(self.x, self.y + 1.3, self.z);
    return best;
  }

  private projectileHit(h: { w: WeaponId; x: number; y: number; z: number; fx: number; fz: number }): boolean {
    const def = WEAPONS[h.w];
    for (const b of this.o.npcs.bodies) {
      if (!b.role || b.role === "driver") continue;
      if (Math.hypot(b.x - h.x, b.z - h.z) > b.r + 0.3 || h.y < b.y - 0.1 || h.y > b.y + b.h + 0.25) continue;
      const mod: AttackMod = { range: 0, dmg: def.dmg, push: def.push, burst: def.hit[Math.floor(Math.random() * def.hit.length)] };
      const r = this.o.npcs.hitBody(b, h.fx, h.fz, mod);
      if (!r.hit) return false;
      audio.play(def.snd, { x: h.x, y: h.y, z: h.z }, { gain: 0.8, pitch: def.pitch });
      if (h.w === "bottle") {
        audio.play("glass", { x: h.x, y: h.y, z: h.z }, { gain: 0.9 });
        this.blood.burst(h.x, h.y, h.z, h.fx, h.fz, def.blood);
        this.blood.bleed(this.follow(b), 14);
        this.cmd({ a: "heat", amount: def.heat, reason: "throwing bottles at people" });
      } else if (this.rng.chance(0.5))
        this.o.npcs.say(this.rng.pick(["Hey!", "Lumisota! (Snowball fight!)", "Not in the face!", "Perkele!"]), b.x, b.y + b.h + 0.3, b.z);
      if (isLootWeapon(h.w) && def.heat > 0) this.cmd({ a: "heat", amount: def.heat, reason: `throwing ${def.a} at people` }); // (loot) found throwables / pebbles
      return true;
    }
    if (this.net) {
      for (const [id, r] of this.net.remotes.map) {
        const c = r.cur;
        if (!r.visible || !c || c.interior || (c.mode !== "walk" && c.mode !== "ski" && c.mode !== "crashed")) continue;
        if (Math.hypot(c.x - h.x, c.z - h.z) > 0.65 || h.y < c.y - 0.1 || h.y > c.y + 2.1) continue;
        this.net.throwHit(id, weaponIndex(h.w));
        this.o.npcs.pow(def.hit[0], c.x, r.head.y, c.z, false);
        audio.play(def.snd, { x: h.x, y: h.y, z: h.z }, { gain: 0.8, pitch: def.pitch });
        if (h.w === "bottle") {
          audio.play("glass", { x: h.x, y: h.y, z: h.z }, { gain: 0.9 });
          this.blood.burst(h.x, h.y, h.z, h.fx, h.fz, def.blood);
        }
        return true;
      }
    }
    return false;
  }

  // ------------------------------------------------------------------ E: what's in reach

  private target(s: SimState): Target | null {
    const p = s.player;
    if ((p.mode !== "walk" && p.mode !== "ski") || s.interior || (s.brawl?.downT ?? 0) > 0) return null;
    const npcs = this.o.npcs;
    // 1. a knocked-down person: rob them
    let best: Body | null = null,
      bd = 2.2;
    for (const b of npcs.bodies) {
      if (
        !b.role ||
        b.role === "driver" ||
        b.role === "reindeer" ||
        b.kind === "deer" ||
        b.kind === "bear" ||
        b.kind === "moose" /* (moose) */ ||
        this.robbed.has(b)
      )
        continue;
      if (!b.fight || b.fight.mode !== "down") continue;
      const d = Math.hypot(b.x - p.x, b.z - p.z);
      if (d < bd) {
        bd = d;
        best = b;
      }
    }
    if (best) return { k: "robNpc", b: best, label: this.label(best) };
    // 2. a knocked-down player
    if (this.net) {
      for (const [id, r] of this.net.remotes.map) {
        const c = r.cur;
        if (!r.visible || !c || c.interior || !(c.flags & F.down)) continue;
        if (Math.hypot(c.x - p.x, c.z - p.z) < 2.8) return { k: "robPlayer", id, nick: r.nick };
      }
    }
    // 3. the fence
    const fe = this.fence;
    if (fe && !fe.fight && Math.hypot(fe.x - p.x, fe.z - p.z) < 2.6) return { k: "fence" };
    // 4. weapons lying around
    const handsFree = !(s.carry?.hand && s.carry.hand.sips > 0);
    if (handsFree) {
      let w: WeaponSpot | null = null,
        wd = 1.9;
      for (const sp of this.spots.weapons) {
        const d = Math.hypot(sp.x - p.x, sp.z - p.z);
        if (d < wd && !spawnTaken(s, sp.key)) {
          wd = d;
          w = sp;
        }
      }
      let g: { id: number; w: WeaponId } | null = null;
      for (const q of s.crime?.ground ?? []) {
        if (q.interior) continue; // (throw) on an interior floor (src/player/throwables.ts)
        const d = Math.hypot(q.x - p.x, q.z - p.z);
        if (d < wd) {
          wd = d;
          g = q;
          w = null;
        }
      }
      if (g) return { k: "ground", id: g.id, w: g.w };
      if (w) return { k: "pick", spot: w };
      const props = propsRegistry.current;
      if (props) {
        for (const k of props.knockables()) {
          if (k.kind !== "sign" || Math.abs(k.x - p.x) > 3 || Math.abs(k.z - p.z) > 3) continue;
          if (!props.knockedDown(k.id) || spawnTaken(s, `w:sign:${k.id}`)) continue;
          if (Math.hypot(k.x - p.x, k.z - p.z) < 2.6) return { k: "sign", id: k.id };
        }
      }
    }
    // 5. empties for the pantti
    for (const sp of this.spots.litter)
      if (Math.abs(sp.x - p.x) < 1.6 && Math.abs(sp.z - p.z) < 1.6 && Math.hypot(sp.x - p.x, sp.z - p.z) < 1.5 && !spawnTaken(s, sp.key))
        return { k: "can", spot: sp };
    // 6. pickpocketing: someone standing with their back to you
    const fx = -Math.sin(p.yaw),
      fz = -Math.cos(p.yaw);
    // only on foot, sneaking up slowly, right behind them (not while skiing past or walking by)
    let pb: Body | null = null,
      pd = p.mode === "walk" && Math.hypot(p.vx, p.vz) < 2.2 ? 1.8 : 0; // (sweepfix) 1.3 → 1.8 m
    for (const b of npcs.bodies) {
      if (Math.abs(b.y - p.y) > 1.2 || !npcs.drawnNear(b.x, b.z, 0.8)) continue; // someone you can actually see
      if (
        !b.role ||
        b.fight ||
        b.kind === "deer" ||
        b.kind === "bear" ||
        b.kind === "moose" /* (moose) */ ||
        b.kind === "kid" ||
        b.kind === "bouncer" ||
        b.kind === "patrol" ||
        b.role === "driver" ||
        b.role === "reindeer" ||
        b.role === "police"
      )
        continue;
      if (this.robbed.has(b) || b === this.fence) continue;
      const dx = b.x - p.x,
        dz = b.z - p.z;
      const d = Math.hypot(dx, dz);
      if (d > pd || d < 0.2) continue;
      const bfx = -Math.sin(b.yaw),
        bfz = -Math.cos(b.yaw);
      // they face away from you (behind or beside them, never in front of their face), and you roughly face them
      if ((bfx * dx + bfz * dz) / d < 0.05 || (fx * dx + fz * dz) / d < 0.3) continue; // (sweepfix) was 0.35 / 0.5 (≈ 70° / 60°), now ≈ 87° / 72°
      pd = d;
      pb = b;
    }
    if (pb) return { k: "pickpocket", b: pb, label: this.label(pb) };
    // 7. a busking spot
    if (p.mode === "walk") for (const sp of this.spots.busk) if (Math.hypot(sp.x - p.x, sp.z - p.z) < 3) return { k: "busk", spot: sp };
    return null;
  }

  private label(b: Body): string {
    if (b.kind === "bouncer") return "bouncer";
    return LABEL[b.role ?? "local"] ?? "local";
  }

  /** E prompt (high priority: before talking to NPCs / doors). "" = nothing here. */
  prompt(s: SimState): string {
    const t = this.target(s);
    if (s.crime?.busk) return "Busking… 🎶 (walk away to stop)";
    if (!t) return this.jobHint(s);
    switch (t.k) {
      case "robNpc":
        return `<b>E</b>: Rob the ${escapeHtml(t.label)}`;
      case "robPlayer":
        return `<b>E</b>: Go through ${escapeHtml(t.nick)}'s pockets`;
      case "fence":
        return s.drive?.skis && s.stats.hasSkis
          ? `<b>E</b>: Sell the ${escapeHtml(s.drive.skis.label)} to the guy in the tracksuit`
          : "<b>E</b>: Talk to the guy in the tracksuit";
      case "pick":
        return t.spot.price
          ? `<b>E</b>: Buy ${WEAPONS[t.spot.w].a} from ${escapeHtml(t.spot.where ?? "the bin")} (€${t.spot.price})`
          : `<b>E</b>: Pick up ${WEAPONS[t.spot.w].a}`;
      case "ground":
        return `<b>E</b>: Pick up ${WEAPONS[t.w].a}`;
      case "sign":
        return "<b>E</b>: Rip the knocked-over sign off its pole";
      case "can":
        return `<b>E</b>: Pick up the empty ${t.spot.name} (pantti)`;
      case "pickpocket":
        return `<b>E</b>: Pickpocket the ${escapeHtml(t.label)}`;
      case "busk":
        return "<b>E</b>: Busk here (sing for coins)";
    }
  }

  /** Shovelling hint (no key: you swing the shovel). */
  private jobHint(s: SimState): string {
    const p = s.player;
    if (p.mode !== "walk" || s.interior) return "";
    for (const d of this.spots.driveways) {
      if (Math.hypot(d.x - p.x, d.z - p.z) > 2.8 || spawnTaken(s, d.key)) continue;
      if (s.crime?.weapon?.id === "shovel") return `<b>LMB</b>: Shovel the snow (${Math.round((this.progress.get(d.key) ?? 0) * 100)}% clear)`;
      return "Odd job: this driveway needs shovelling — grab a snow shovel (they lean by the doors)";
    }
    return "";
  }

  /** E pressed outdoors: true if handled. */
  interact(s: SimState): boolean {
    if (s.crime?.busk) {
      this.cmd({ a: "busk", on: false });
      return true;
    }
    const t = this.target(s);
    if (!t) return false;
    const p = s.player;
    switch (t.k) {
      case "robNpc":
        this.robNpc(s, t.b, t.label);
        return true;
      case "robPlayer":
        if (this.net?.rob(t.id)) this.o.hooks.toast(`You rummage through ${t.nick}'s pockets…`, "drunk");
        return true;
      case "fence": {
        if (s.drive?.skis && s.stats.hasSkis) {
          this.cmd({ a: "fence" });
          audio.play("cash", null, { gain: 0.6 });
        } else if (this.fence) this.o.npcs.say(this.rng.pick(FENCE_LINES), this.fence.x, this.fence.y + this.fence.h + 0.3, this.fence.z);
        return true;
      }
      case "pick":
        this.cmd({ a: "take", w: t.spot.w, key: t.spot.key, respawn: t.spot.respawn, price: t.spot.price, text: this.pickText(t.spot) });
        audio.play(t.spot.price ? "cash" : "clack", null, { gain: 0.6 });
        if (t.spot.w === "chair") {
          // the bouncer has opinions about his terrace furniture
          let bb: Body | null = null,
            bd = 30;
          for (const b of this.o.npcs.bodies)
            if (b.kind === "bouncer" && !b.fight && Math.hypot(b.x - p.x, b.z - p.z) < bd) {
              bd = Math.hypot(b.x - p.x, b.z - p.z);
              bb = b;
            }
          if (bb)
            this.o.npcs.say(
              this.rng.pick(["Put. The chair. Down.", "That chair is NOT to go.", "Hei! Tuoli takaisin! (Chair back!)"]),
              bb.x,
              bb.y + bb.h + 0.3,
              bb.z,
            );
        }
        return true;
      case "ground":
        this.cmd({ a: "take", w: t.w, ground: t.id });
        audio.play("clack", null, { gain: 0.6 });
        return true;
      case "sign":
        this.cmd({
          a: "take",
          w: "sign",
          key: `w:sign:${t.id}`,
          respawn: 600,
          text: 'You wrench the bent sign off its broken pole. It now says "ST". LMB: swing it.',
        });
        if (propPhysicsRegistry.current?.takeAway(t.id)) this.signsTaken.add(t.id);
        audio.play("clunk", null, { gain: 0.7 });
        return true;
      case "can":
        this.cmd({ a: "empties", n: 1, key: t.spot.key, respawn: 150 });
        audio.play("clack", null, { gain: 0.5, pitch: 1.6 });
        return true;
      case "pickpocket":
        this.pickpocket(s, t.b, t.label);
        return true;
      case "busk":
        if (p.speed > 0.6) {
          this.o.hooks.toast("Stand still first. Busking at a jog is just shouting.", "info");
          return true;
        }
        this.cmd({ a: "busk", on: true });
        this.buskT = 1.5;
        return true;
    }
  }

  private pickText(sp: WeaponSpot): string {
    const def = WEAPONS[sp.w];
    const how = def.throwOnly ? "LMB: throw." : def.throwable ? "LMB: swing · Shift+LMB: throw." : "LMB: swing it.";
    switch (sp.w) {
      case "shovel":
        return `You borrow a snow shovel from beside the door. Driveways around the village pay for shovelling (orange stakes). ${how}`;
      case "chair":
        return `You pick up a terrace chair. The bouncer narrows his eyes. ${how}`;
      case "fish":
        return `You pinch a frozen fish from the ice fisherman's bucket. He doesn't look up. He has seen worse. ${how}`;
      case "chicken":
        return `€4 for a rubber chicken. Best money you've spent all trip. ${how}`;
      case "baguette":
        return `A day-old baguette from the crate by the door. Frozen solid. ${how}`;
      case "pole":
        return `Someone's ski pole, stuck in the snowbank. Now it's your ski pole. ${how}`;
      case "ski":
        return `A lost ski. Its partner is somewhere on the fell, grieving. ${how}`;
      default:
        return `You pick up ${def.a}. ${how}`;
    }
  }

  /** Lowest-priority prompt (nothing else to do here): scoop a snowball. */
  lowPrompt(s: SimState): string {
    return this.canScoop(s) ? "<b>E</b>: Scoop up a snowball" : "";
  }
  lowInteract(s: SimState): boolean {
    if (!this.canScoop(s)) return false;
    this.cmd({ a: "take", w: "snowball", text: "You scoop up a handful of Lapland and pack it tight. LMB: throw it." });
    audio.play("step", null, { gain: 0.6, pitch: 0.7 });
    return true;
  }
  private canScoop(s: SimState): boolean {
    const p = s.player;
    return p.mode === "walk" && !s.interior && p.speed < 0.4 && !p.onRoad && !s.crime?.weapon && !s.carry?.hand && (s.brawl?.downT ?? 0) <= 0;
  }

  // ------------------------------------------------------------------ robbery

  private robNpc(s: SimState, b: Body, label: string): void {
    this.robbed.add(b);
    const r = this.rng;
    const kid = b.kind === "kid";
    const rich = b.role === "tourist" || b.role === "partier" || b.role === "drunk" || (b.drunk ?? 0) > 0.4;
    const amt = kid ? r.range(1, 4) : rich ? r.range(15, 60) : r.range(5, 35);
    const euros = Math.round(amt);
    const bits = r.pick(WALLET_BITS) + (r.chance(0.6) ? ` and ${r.pick(WALLET_BITS)}` : "");
    const text = kid
      ? `You rob a child. €${euros}, a sticker of a reindeer and a half-eaten candy. Somewhere, your mother feels a disturbance.`
      : `You go through the ${label}'s pockets: a wallet with €${euros}, ${bits}.`;
    this.cmd({ a: "gain", amount: euros, crime: true, text, heat: kid ? 22 : 10, reason: `robbing a knocked-out ${label}` });
    audio.play("steal", null, { gain: 0.7 });
    this.o.npcs.panic(b.x, b.z, 14, BYSTANDER, b);
  }

  private pickpocket(s: SimState, b: Body, label: string): void {
    this.robbed.add(b);
    const r = this.rng;
    const st = s.stats;
    const chance = Math.max(0.15, Math.min(0.7, 0.62 - st.intox * 0.004 - (s.crime?.weapon ? 0.12 : 0) - (s.player.speed > 2 ? 0.15 : 0)));
    if (r.next() < chance) {
      const euros = Math.round(r.range(3, b.role === "tourist" || b.role === "partier" ? 40 : 25));
      this.cmd({
        a: "gain",
        amount: euros,
        crime: true,
        heat: 3,
        reason: "pickpocketing",
        text: `Smooth. You lift a wallet from the ${label}'s back pocket: €${euros} and ${r.pick(WALLET_BITS)}. They didn't notice a thing.`,
      });
      audio.play("steal", null, { gain: 0.5 });
      return;
    }
    this.o.npcs.provoke(b, r.pick(VARAS), 0.55);
    this.o.npcs.panic(b.x, b.z, 10, BYSTANDER, b);
    this.cmd({ a: "heat", amount: 9, reason: "pickpocketing" });
    this.o.hooks.toast(`Your mitten gets stuck in the ${label}'s pocket. They turn around. "${r.pick(VARAS)}"`, "bad");
  }

  // ------------------------------------------------------------------ jobs

  private shovel(s: SimState, n: number): void {
    const p = s.player;
    for (const d of this.spots.driveways) {
      if (Math.hypot(d.x - p.x, d.z - p.z) > 2.8 || spawnTaken(s, d.key)) continue;
      const v = Math.min(1, (this.progress.get(d.key) ?? 0) + n / 7);
      this.progress.set(d.key, v);
      audio.play("scrape", null, { gain: 0.6, pitch: 1.2 });
      this.o.npcs.say("*shff*", d.x, p.y + 0.6, d.z);
      if (v >= 1) {
        this.progress.delete(d.key);
        const pay = Math.round(8 + this.rng.next() * 8 + (s.stats.intox > 50 ? -3 : 0));
        this.cmd({
          a: "gain",
          amount: pay,
          key: d.key,
          respawn: 360,
          text: `Driveway at ${d.name} cleared! The owner hands you €${pay} and says "Kiitos." That's a lot of words for a Finn.`,
        });
        audio.play("cash", null, { gain: 0.6 });
      }
      return;
    }
  }

  private tickBusk(s: SimState, dt: number): void {
    if (!s.crime?.busk) return;
    this.buskT -= dt;
    if (this.buskT > 0) return;
    this.buskT = 1.3;
    const p = s.player;
    const near: Body[] = [];
    for (const b of this.o.npcs.bodies)
      if (
        b.role &&
        !b.fight &&
        b.kind !== "deer" &&
        b.kind !== "bear" &&
        b.kind !== "moose" /* (moose) */ &&
        b.role !== "driver" &&
        b.role !== "reindeer" &&
        Math.hypot(b.x - p.x, b.z - p.z) < 16
      )
        near.push(b);
    if (this.rng.next() > Math.min(0.8, 0.25 + near.length * 0.1) || !near.length) return;
    const b = this.rng.pick(near);
    const gen = b.role === "tourist" || b.role === "partier" || b.role === "drunk" ? 1.5 : b.kind === "kid" ? 0.4 : 0.9;
    this.cmd({ a: "coin", generous: gen });
    const bad = s.stats.intox > 78;
    this.o.npcs.say(bad && this.rng.chance(0.5) ? this.rng.pick(COIN_BAD) : this.rng.pick(COIN_LINES), b.x, b.y + b.h + 0.3, b.z);
    audio.play("cash", { x: b.x, y: b.y + 1, z: b.z }, { gain: 0.35, pitch: 1.6 });
  }

  // ------------------------------------------------------------------ indoor menus (checkout / bar)

  private venueId(s: SimState): string | null {
    return s.interior?.id.split(":")[0] ?? s.player.venueId ?? null;
  }

  /** Add crime / job entries to a counter menu (main.ts passes every menu through here). */
  extendMenu(sub: string, entries: MenuEntry[]): MenuEntry[] {
    const s = this.o.getState();
    const extra: MenuEntry[] = [];
    const c = s.crime;
    if (sub === "checkout" || sub === "shop") {
      if (c && c.empties > 0)
        extra.push({
          kind: "action",
          id: "crime:pantti",
          label: `Return ${c.empties} empt${c.empties === 1 ? "y" : "ies"} (pantti machine)`,
          short: "Return empties",
          note: `${c.empties}`,
        });
      if (c?.weapon) extra.push({ kind: "action", id: "crime:till", label: `Hold up the till with ${WEAPONS[c.weapon.id].a}`, short: "Hold up the till" });
    }
    if (sub === "rental counter" || sub === "rental") extra.push(...this.guns.menuEntries(s)); // (guns) the Erä-Pöllö hunting counter
    // (guns) more places to get one: the supermarket's hunting shelf, and a local at the bar who "knows a guy"
    const tail: MenuEntry[] = [];
    if (sub === "checkout" || sub === "shop") tail.push(...this.guns.menuEntries(s, ["pistol", "rifle", "shotgun", "flaregun"], "Hunting shelf", "shelf"));
    if (sub === "at the bar" || sub === "bar") tail.push(...this.guns.menuEntries(s, ["pistol", "shotgun", "flaregun"], "A local who knows a guy", "local"));
    if (sub === "at the bar" || sub === "bar" || sub === "club")
      extra.push({ kind: "action", id: "crime:shift", label: "Work a bartending shift (€15 + tips)", short: "Bartending shift", note: "€15 + tips" });
    // first, so they stay on the 1–9 keys
    return extra.length || tail.length ? [...extra, ...entries, ...tail] : entries;
  }

  /** A menu pick: true if it was one of ours. */
  onPick(e: MenuEntry, title = ""): boolean {
    if (!e.id.startsWith("crime:")) return false;
    if (this.guns.onPick(e)) return true; // (guns)
    const s = this.o.getState();
    const id = this.venueId(s) ?? title;
    title = this.o.world.features.venues.find((v) => v.id === id)?.name || title || "the shop";
    if (e.id === "crime:pantti") {
      this.cmd({ a: "pantti" });
      audio.play("cash", null, { gain: 0.5 });
    } else if (e.id === "crime:till") {
      this.cmd({ a: "till", venueId: id, name: title });
      for (let i = 0; i < 4; i++) audio.play("beep", null, { gain: 0.6, delay: 0.3 + i * 0.35, pitch: 1.4 });
      audio.play("cash", null, { gain: 0.8 });
      this.o.hooks.closeMenu();
    } else if (e.id === "crime:shift") {
      if (bannedAt(s, id)) this.o.hooks.toast('The manager remembers your last visit. "You? Behind MY bar? Ei."', "bad");
      else if (spawnTaken(s, `bar:${id}`)) this.o.hooks.toast('"Shift\'s covered, thanks. Come back later."', "info");
      else {
        this.shift = { left: 5, tips: 0, name: title, id, order: BAR_DRINKS[0], t0: 0, good: 0 };
        if (!this.o.hooks.choice.isOpen) this.o.hooks.closeMenu(); // started from the old counter panel
        this.nextOrder();
      }
    } else if (e.id.startsWith("crime:bt:")) this.serve(Number(e.id.slice(9)));
    return true;
  }

  private nextOrder(): void {
    const sh = this.shift;
    if (!sh) return;
    const r = this.rng;
    sh.order = r.pick(BAR_DRINKS);
    const opts = [sh.order];
    while (opts.length < 4) {
      const d = r.pick(BAR_DRINKS);
      if (!opts.includes(d)) opts.push(d);
    }
    for (let i = opts.length - 1; i > 0; i--) {
      const j = Math.floor(r.next() * (i + 1));
      [opts[i], opts[j]] = [opts[j], opts[i]];
    }
    // four slots at the four keys' natural spots; the order is timed from the moment it is on screen, and the wheel
    // answers on key down, so a quick hand gets the tip
    const choices: Choice[] = opts.map((d) => ({ id: `crime:bt:${BAR_DRINKS.indexOf(d)}`, label: d.n, full: `Serve: ${d.n}` }));
    this.o.hooks.choice.open({
      title: sh.name,
      key: "crime:shift",
      idle: `Order ${6 - sh.left}/5 · €${sh.tips} tips`,
      line: `${r.pick(CUSTOMERS)}: "${r.pick(sh.order.calls)}"`,
      choices,
      onPick: (c) => this.serve(Number(c.id.slice(9))),
      onLeave: () => this.walkOut(),
    });
    sh.t0 = performance.now();
  }

  private walkOut(): void {
    if (!this.shift) return;
    this.o.hooks.toast("You walk out mid-shift. The manager pays you nothing and tells the whole bar.", "bad");
    this.shift = null;
  }

  private serve(i: number): void {
    const sh = this.shift;
    if (!sh) return;
    const d = BAR_DRINKS[i];
    const fast = (performance.now() - sh.t0) / 1000 < 3.5;
    if (d === sh.order) {
      const tip = Math.round(1 + this.rng.next() * 4 + (fast ? 2 : 0));
      sh.tips += tip;
      sh.good++;
      audio.play("gulp", null, { gain: 0.5 });
      this.o.hooks.toast(fast ? `Lightning service! +€${tip} tip.` : `Correct. +€${tip} tip. A Finnish nod.`, "good");
    } else {
      audio.play("glass", null, { gain: 0.5 });
      this.o.hooks.toast(`You serve a ${d.n}. They wanted a ${sh.order.n}. They drink it anyway, staring at you in Finnish.`, "bad");
    }
    sh.left--;
    if (sh.left > 0) return this.nextOrder();
    const pay = 15 + sh.tips + (sh.good === 5 ? 5 : 0);
    this.shift = null;
    this.o.hooks.choice.close();
    this.cmd({
      a: "gain",
      amount: pay,
      key: `bar:${sh.id}`,
      respawn: 120,
      text: `Shift over at ${sh.name}: ${sh.good}/5 orders right. €15 wage + €${sh.tips} tips${sh.good === 5 ? ' + €5 "employee of the hour" bonus' : ""}. The manager offers you a job. You decline. You're on holiday.`,
    });
  }

  // ------------------------------------------------------------------ the poliisi want a word

  private openTalk(s: SimState): void {
    const wq = wantedOf(s);
    const why = (wq.reason || "a disturbance").toLowerCase();
    const line = this.rng.pick([
      `"Iltaa. We had a call about ${why}. Anything to say?"`,
      `"Moi. Someone mentioned ${why}. Was that you?" The other officer sips coffee from a thermos lid.`,
      `"Noniin. ${why[0].toUpperCase()}${why.slice(1)}. In Lapland. At this hour?" He looks more tired than angry.`,
    ]);
    this.talkOpen = true;
    this.talkChosen = false;
    this.talkWheel(s, line);
    audio.play("beep", null, { gain: 0.3, pitch: 0.8 });
  }

  private talkWheel(s: SimState, line: string): void {
    const choices: Choice[] = [
      { id: "pt:apologise", label: "Apologise", full: 'Apologise ("Anteeksi!")' },
      { id: "pt:pulla", label: "Offer a pulla", full: "Offer them a pulla", sub: "€3", price: 3, disabled: s.stats.money < 3 },
      { id: "pt:argue", label: "Argue" },
      ...(SOCIAL_ENABLED && s.stats.money >= 10 ? [{ id: "pt:bribe", label: "A voluntary fee…", full: 'Offer a "voluntary administrative fee"…' }] : []),
      { id: "pt:run", label: "Run!" },
    ];
    this.o.hooks.choice.open({
      title: "Poliisi",
      key: "poliisi",
      idle: "A friendly chat (probably)",
      line,
      choices,
      onPick: (c) => {
        if (!this.talkOpen) return;
        if (c.id === "pt:bribe") return this.openBribe(s, line); // pick an amount (the chat stays open)
        this.talkChosen = true;
        this.talkOpen = false;
        const choice = c.id.slice(3) as PoliceChoice;
        this.cmd({ a: "police", choice });
        if (choice === "pulla") audio.play("gulp", null, { gain: 0.5 });
      },
      onLeave: () => this.saySilent(),
    });
  }

  /** the chat went away without an answer (E, Esc, ×): you just stand there and say nothing */
  private saySilent(): void {
    if (!this.talkOpen) return;
    this.talkOpen = false;
    if (!this.talkChosen) this.cmd({ a: "police", choice: "silent" });
  }

  // (social) the amounts (src/social/bribe.ts); picking one sends { a: "police", choice: "bribe" }, Esc = say nothing
  private openBribe(s: SimState, line: string): void {
    const wq = wantedOf(s);
    const amounts = bribeAmounts(Math.max(wq.level, 2)).filter((a) => a <= s.stats.money);
    const officer = nearestOfficerSeed(this.o.npcs.police, s.player.x, s.player.z);
    const choices: Choice[] = amounts.map((a, i) => ({ id: `pt:fee:${a}`, label: `€${a}`, sub: i === 0 ? '"for the coffee fund"' : undefined, price: a }));
    this.o.hooks.choice.open({
      title: "Poliisi",
      key: "poliisi:fee",
      idle: "A voluntary administrative fee",
      line,
      choices,
      wallet: true,
      onPick: (c) => {
        if (!this.talkOpen) return;
        this.talkChosen = true;
        this.talkOpen = false;
        this.cmd({ a: "police", choice: "bribe", amount: Number(c.id.slice(7)) || 0, officer });
      },
      onBack: () => this.talkWheel(s, line),
      onLeave: () => this.saySilent(),
    });
  }

  /** Weapons in other players' hands (after RemotePlayers posed them), plus their throws' projectiles. */
  private drawOthers(): void {
    const net = this.net;
    if (!net) return;
    const seen = new Set<number>();
    for (const [pid, r] of net.remotes.map) {
      const h = r.held;
      if (!r.visible || !r.group.visible || !h.id || h.far) {
        this.otherFired.delete(pid);
        continue;
      }
      const released = h.at >= THROW_RELEASE;
      // after the release the thing is in the air, not in the hand
      if (this.view.updateOther(pid, released ? null : h.id, h.x, h.y, h.z, h.yaw, r.drawnPose, r.look, V2)) seen.add(pid);
      if (h.at < 0) this.otherFired.delete(pid);
      else if (released && !this.otherFired.has(pid) && !(h.id === "snowball" && !this.ghostSnowballs)) {
        // (snowball)
        this.otherFired.add(pid);
        this.view.updateOther(pid, h.id, h.x, h.y, h.z, h.yaw, r.drawnPose, r.look, V2);
        this.view.updateOther(pid, null, 0, 0, 0, 0, r.drawnPose, r.look);
        V2.y = Math.max(V2.y, h.y + 1.5);
        this.view.throwFrom(h.id, V2, h.yaw, this.aimAssist(h.x, h.z, h.yaw, this.o.getState().player), true);
        audio.play("whoosh", { x: V2.x, y: V2.y, z: V2.z }, { gain: 0.4, pitch: h.id === "snowball" ? 1.3 : 1 });
      }
    }
    this.view.pruneOthers(seen);
  }

  // ------------------------------------------------------------------ per frame

  update(dt: number, paused: boolean): void {
    const s = this.o.getState();
    const p = s.player;
    const c = s.crime;
    if (s !== this.stateRef) {
      this.stateRef = s;
      this.seen.pop = c?.pop.seq ?? 0;
      this.seen.hit = c?.hitSeq ?? 0;
      this.seen.brk = c?.breakSeq ?? 0;
      this.seen.thr = c?.throwSeq ?? 0;
      this.groundKey = "";
      this.blood.clear();
      // a loaded save may hold signs that were ripped off their poles (maybe the one in your hands):
      // keep those poles empty until the spot respawns, like in the session that saved it
      // (the per-frame loop below puts back any sign the new state no longer counts as taken)
      for (const key of Object.keys(c?.taken ?? {})) {
        const m = /^w:sign:(\d+)$/.exec(key);
        if (!m || !spawnTaken(s, key)) continue;
        const id = +m[1];
        if (!this.signsTaken.has(id) && propPhysicsRegistry.current?.takeAwaySilently(id)) this.signsTaken.add(id);
      }
    }
    const step = paused ? 0 : dt;
    this.throwCd -= step;
    // throw preview: throw-only things (snowballs) always, throwable weapons while Shift (= throw) is held
    {
      const hw = c?.weapon?.id ?? null;
      const hd = hw ? WEAPONS[hw] : null;
      if (
        hw &&
        hd?.throwable &&
        (hd.throwOnly || this.shiftDown) &&
        !(hw === "snowball" && this.snowballArc) /* (snowball) */ &&
        !paused &&
        !this.throwing &&
        !s.interior &&
        (p.mode === "walk" || p.mode === "ski")
      ) {
        const from = this.view.handPos(new THREE.Vector3(), p.yaw);
        from.y = Math.max(from.y, p.y + 1.5);
        this.arc.show(hw, from, p.yaw, this.aimAssist(p.x, p.z, p.yaw, null), performance.now() / 1000);
      } else this.arc.hide();
    }
    // weapon in hand + poses
    const wid = c?.weapon?.id ?? null;
    const outdoors = !s.interior && (p.mode === "walk" || p.mode === "ski" || p.mode === "lift");
    const th = this.throwing;
    if (th) {
      th.at += step;
      // knocked down / dropped it / went inside during the wind-up: no throw
      if (!th.fired && (wid !== th.w || !outdoors || (s.brawl?.downT ?? 0) > 0)) this.throwing = null;
      else if (!th.fired && th.at >= THROW_RELEASE) {
        th.fired = true;
        this.throwNow(th.w, s);
      } else if (th.at >= THROW_TOTAL) this.throwing = null;
    }
    this.o.avatar.hold.throwAt = this.throwing ? this.throwing.at : -1;
    // carried-off signs go back up on their poles when the spot respawns
    for (const id of this.signsTaken) {
      if (spawnTaken(s, `w:sign:${id}`)) continue;
      propPhysicsRegistry.current?.giveBack(id);
      this.signsTaken.delete(id);
    }
    this.view.updateHeld(wid, outdoors, p.yaw);
    this.o.avatar.hold.weapon = !!wid && outdoors;
    this.o.avatar.hold.busk = c?.busk ? 1 : 0;
    // sounds / popups from sim counters
    if (c) {
      if (c.pop.seq !== this.seen.pop) {
        this.seen.pop = c.pop.seq;
        this.pops.show(c.pop.amount);
      }
      if (c.breakSeq !== this.seen.brk) {
        this.seen.brk = c.breakSeq;
        const hp = this.view.handPos(V, p.yaw);
        audio.play(c.weapon ? "clatter" : "glass", { x: hp.x, y: hp.y, z: hp.z }, { gain: 0.9 });
        this.o.npcs.pow("KLIRR!", hp.x, hp.y + 0.3, hp.z, false);
      }
      this.seen.hit = c.hitSeq;
      this.seen.thr = c.throwSeq;
    }
    // projectiles
    const impacts = this.view.updateProjectiles(step, (h) => this.projectileHit(h));
    for (const h of impacts) {
      // body hits made their own sounds in projectileHit; here: walls, props, ground
      if (h.surface === "body") continue;
      if (h.w === "bottle") {
        if (h.broke) audio.play("glass", { x: h.x, y: h.y, z: h.z }, { gain: 0.8 });
        else audio.play("thump", { x: h.x, y: h.y, z: h.z }, { gain: 0.3, pitch: 1.3 });
      } else audio.play("thump", { x: h.x, y: h.y, z: h.z }, { gain: h.surface === "hard" ? 0.45 : 0.3, pitch: 1.7 });
    }
    this.blood.update(step);
    this.guns.update(dt, paused); // (guns)
    if (!paused) this.tickBusk(s, dt);
    // a pending chat with the poliisi (wait for other menus to close)
    if (this.talkPending && !this.o.hooks.menuOpen() && !paused) {
      this.talkPending = false;
      const wq = (s as SimState & { wanted?: { talk?: boolean; phase: string } }).wanted;
      // only with an officer actually standing next to you (a chat queued behind another menu may be stale)
      if (wq?.talk && (wq.phase === "chase" || wq.phase === "search") && p.mode !== "inside" && this.o.npcs.police.nearestOfficer(p.x, p.z) < 4)
        this.openTalk(s);
    }
    // a wheel replaced by something else's without passing through onLeave
    if (this.talkOpen && !this.o.hooks.choice.isOpen) this.saySilent();
    if (this.shift && !this.o.hooks.choice.isOpen) this.walkOut();
    this.syncT -= dt;
    if (this.syncT <= 0) {
      this.syncT = 0.25;
      this.syncWorld(s);
    }
  }

  private syncWorld(s: SimState): void {
    const p = s.player;
    const w = this.o.world;
    const near = (x: number, z: number) => Math.abs(x - p.x) < VIEW_R && Math.abs(z - p.z) < VIEW_R;
    // weapon spawns
    for (const sp of this.spots.weapons) {
      let o = this.spawnObjs.get(sp.key);
      const show = near(sp.x, sp.z) && !spawnTaken(s, sp.key);
      if (!o && show) {
        o = restAt(weaponModel(sp.w), w, sp.x, sp.z, sp.yaw);
        if (sp.price) {
          // a little bargain bin under the chickens
          const bin = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.45, 0.45), new THREE.MeshLambertMaterial({ color: "#c0392b" }));
          bin.position.y = 0.22;
          o.add(bin);
          o.children[0].position.y += 0.47;
        }
        this.spawnObjs.set(sp.key, o);
        this.group.add(o);
      }
      if (o) o.visible = show;
    }
    // weapons put down
    const list = (s.crime?.ground ?? []).filter((g) => !g.interior); // (throw) indoor ones: src/player/throwables.ts
    const key = list.map((g) => g.id).join(",");
    if (key !== this.groundKey) {
      this.groundKey = key;
      const keep = new Set(list.map((g) => g.id));
      for (const [id, o] of this.groundObjs)
        if (!keep.has(id)) {
          this.group.remove(o);
          this.groundObjs.delete(id);
        }
      for (const g of list)
        if (!this.groundObjs.has(g.id)) {
          const m = weaponModel(g.w);
          if (m.rest === "lean") m.rest = "flat";
          const o = g.q && g.y !== undefined ? placeThrown(g.w, g.x, g.y, g.z, g.q) : restAt(m, w, g.x, g.z, g.yaw); // (throw)
          this.groundObjs.set(g.id, o);
          this.group.add(o);
        }
    }
    // empties
    for (const sp of this.spots.litter) {
      let o = this.litterObjs.get(sp.key);
      const show = near(sp.x, sp.z) && !spawnTaken(s, sp.key);
      if (!o && show) {
        o =
          sp.name === "can"
            ? new THREE.Mesh(
                new THREE.CylinderGeometry(0.033, 0.033, 0.12, 8).rotateZ(Math.PI / 2),
                new THREE.MeshLambertMaterial({ color: sp.key.length % 2 ? "#3a7bd5" : "#c9c9c9" }),
              )
            : new THREE.Mesh(
                new THREE.CylinderGeometry(0.032, 0.032, 0.24, 8).rotateZ(Math.PI / 2),
                new THREE.MeshLambertMaterial({ color: "#5a3a1a", transparent: true, opacity: 0.85 }),
              );
        o.position.set(sp.x, w.heightAt(sp.x, sp.z) + 0.035, sp.z);
        o.rotation.y = sp.yaw;
        o.scale.setScalar(1.4);
        this.litterObjs.set(sp.key, o);
        this.group.add(o);
      }
      if (o) o.visible = show;
    }
    // driveways: four orange stakes and a pile of snow that shrinks as you shovel
    for (const d of this.spots.driveways) {
      let o = this.driveObjs.get(d.key);
      const show = near(d.x, d.z) && !spawnTaken(s, d.key);
      if (!o && show) {
        const root = new THREE.Group();
        root.position.set(d.x, w.heightAt(d.x, d.z), d.z);
        root.rotation.y = d.yaw;
        const stake = new THREE.CylinderGeometry(0.025, 0.025, 1.1, 5);
        const sm = new THREE.MeshLambertMaterial({ color: "#ff6a00", emissive: "#5a2000" });
        for (const [x, z] of [
          [-1.8, -1.8],
          [1.8, -1.8],
          [-1.8, 1.8],
          [1.8, 1.8],
        ]) {
          const st = new THREE.Mesh(stake, sm);
          st.position.set(x, 0.55, z);
          root.add(st);
        }
        const pile = new THREE.Mesh(new THREE.SphereGeometry(1, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshLambertMaterial({ color: "#f2f6fb" }));
        pile.scale.set(1.7, 0.5, 1.7);
        root.add(pile);
        o = { root, pile };
        this.driveObjs.set(d.key, o);
        this.group.add(root);
      }
      if (o) {
        o.root.visible = show;
        const left = 1 - (this.progress.get(d.key) ?? 0);
        o.pile.scale.set(1.7 * (0.5 + 0.5 * left), 0.5 * left + 0.02, 1.7 * (0.5 + 0.5 * left));
      }
    }
    // busking spots: an open guitar case with a few coins
    for (const b of this.spots.busk) {
      if (this.buskObjs.has(b.key) || !near(b.x, b.z)) continue;
      const g = new THREE.Group();
      const box = new THREE.Mesh(new THREE.BoxGeometry(1, 0.1, 0.38), new THREE.MeshLambertMaterial({ color: "#3a2414" }));
      box.position.y = 0.05;
      const felt = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.02, 0.3), new THREE.MeshLambertMaterial({ color: "#8a1020" }));
      felt.position.y = 0.105;
      g.add(box, felt);
      for (let i = 0; i < 5; i++) {
        const coin = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.005, 8), new THREE.MeshLambertMaterial({ color: "#e0b030", emissive: "#3a2a00" }));
        coin.position.set(-0.3 + i * 0.14, 0.12, (i % 2) * 0.08 - 0.04);
        g.add(coin);
      }
      g.position.set(b.x, w.heightAt(b.x, b.z), b.z);
      g.rotation.y = b.yaw;
      this.buskObjs.set(b.key, g);
      this.group.add(g);
    }
  }

  /** The fence, drawn through the NPC batch (NpcSystem.extras). */
  private drawFence(c: Ctx): void {
    const f = this.fence;
    if (!f) return;
    const d = Math.hypot(f.x - c.px, f.z - c.pz);
    if (d > 120) return;
    if (!f.fight) {
      f.t += c.dt; // he looks at his phone, mostly
      if (d < 8 && f.t > 9) {
        f.t = 0;
        c.say(this.rng.pick(FENCE_LINES), f.x, f.y + f.h + 0.3, f.z, true);
      }
    }
    c.bodies.push(f);
    const lod = lodFor(c, f.x, f.y, f.z);
    if (lod < 0) return;
    if (!(f.fight && this.o.npcs.brawl.pose(f, f.pose, c.time))) {
      idlePose(f.pose, c.time, 3, 0.4);
      f.pose.phone = true;
      f.pose.shR = 1.0;
      f.pose.elbowR = 1.6;
      f.pose.headPitch = 0.35;
    }
    c.batch.add(f.x, c.world.heightAt(f.x, f.z), f.z, f.yaw, f.pose, f.look, lod);
  }

  /** debug / tests */
  debug(): Record<string, unknown> {
    const s = this.o.getState();
    return {
      weapon: s.crime?.weapon ?? null,
      spots: {
        weapons: this.spots.weapons.length,
        litter: this.spots.litter.length,
        driveways: this.spots.driveways.length,
        busk: this.spots.busk.length,
        fence: !!this.spots.fence,
      },
      guns: this.guns.debug(),
      blood: this.blood.stats(),
      flying: this.view.flying,
      talkOpen: this.talkOpen,
      shift: !!this.shift,
    };
  }
}
