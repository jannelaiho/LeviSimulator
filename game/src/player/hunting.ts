/**
 * (hunt) Hunting, the Finnish way (as gameplay, with jokes): src/npc/forestLife.ts animals, src/npc/bear.ts,
 * src/npc/moose.ts and src/npc/reindeer.ts as targets, src/player/guns.ts as the guns (HuntHook).
 *
 *  - Licence: a metsästyskortti (hunting card, once) + a day permit at Erä-Pöllö (back counter of the Ski Rental),
 *    and a moose-hunt permit share (only with the card; good for today, with a hunting party).
 *  - Game (legal with a licence): hare, willow ptarmigan, capercaillie, fox. A shotgun suits birds and hares, a rifle
 *    the fox and bigger game. A moose: permit + a hunting party. A bear: no permit to be had, so it is poaching
 *    (self-defence only counts if you didn't start it). Protected: wolverine (very), owls, the Siberian jay,
 *    squirrels, ravens. Reindeer all belong to someone. Wrong = heat (src/sim/crime.ts "heat"), scaled by severity.
 *  - Every shot scares the woods (~150 m); shooting next to a road is its own offence (the village / people side
 *    is guns.ts's existing heat).
 *  - Hunters (forestLife "hunters" scene): talk to one (E) to join the hunt with a licence: the line forms on you, the
 *    spitz finds game and bays, quiet instructions, cheers and a share of the meat; with a moose permit the party
 *    drives a bull moose across.
 *  - E on your kill takes it: game meat (kg, kept between sessions), sold to restaurant kitchens or grilled at a laavu
 *    when the campers grill makkara. Frostagram selfies with a kill get trophy lines.
 *  - Online: your kills are relayed (net quest channel, HUNT_QID); other players near it see the animal drop.
 * Debug: window.__levi.hunt (licence, give, state).
 */
import type { NpcSystem } from "../npc";
import type { AnimalKind, ForestEvent, ForestKill } from "../npc/forestLife";
import { ANIMAL_KINDS } from "../npc/forestLife";
import type { Body } from "../npc/common";
import type { Bear, BearEvent } from "../npc/bear";
import type { Moose, MooseEvent } from "../npc/moose";
import type { GunGlue } from "./guns";
import type { GunId } from "../combat/weapons";
import type { BloodFx } from "../fx/blood";
import type { Command, SimState, ToastKind } from "../sim";
import type { MenuEntry } from "../sim/items";
import type { World } from "../types";
import type { Net } from "../net";
import { HUNT_QID } from "../net/protocol";
import { audio } from "../audio";
import { fmtKg, GAME_KG, type WeightKind } from "../npc/gameWeight"; // (scores) every animal has a weight
import { reportScore } from "../scores/report"; // (scores) legal kills go to the leaderboards
import { SCORES_ENABLED } from "../flags";

/** game species (legal with a licence) and protected ones (heat on a kill, by severity) */
const GAME = new Set<AnimalKind>(["hare", "ptarmigan", "capercaillie", "fox"]);
const PROTECTED_HEAT: Partial<Record<AnimalKind, number>> = { wolverine: 92, owl: 40, jay: 35, squirrel: 30, raven: 30 };
/** kg of meat a carcass gives (the fox: a pelt, no meat) */
const MEAT: Partial<Record<AnimalKind, number>> = { hare: 2.2, ptarmigan: 0.4, capercaillie: 2.6 };
const NAME: Record<AnimalKind, string> = {
  hare: "mountain hare",
  fox: "red fox",
  ptarmigan: "willow ptarmigan",
  capercaillie: "capercaillie",
  jay: "Siberian jay",
  squirrel: "red squirrel",
  owl: "owl",
  wolverine: "wolverine",
  raven: "raven",
  dog: "hunting dog",
};
const CARD_PRICE = 25;
const PERMIT_PRICE = 15;
const MOOSE_PRICE = 60;
/** €/kg the restaurant kitchens pay for game meat */
const MEAT_EURO = 12;

const CHEERS = ["Hyvä! Clean shot.", "Nice. The dog says thank you.", "That's dinner. Well done.", "Kippis later. Good shot.", "Hyvä laukaus! (Good shot!)"];
const FOUND = [
  "Dog's got something. Quiet now.",
  "Slowly. Let the dog hold it.",
  "There, past the spruce. Yours if you want it.",
  "Safe angle first. Then shoot.",
  "Breathe out. Then squeeze.",
];
const QUIET = [
  "Keep the line. Eight metres.",
  "Never swing through the line.",
  "Orange on? Good.",
  "If you're not sure what it is, it's a no.",
  "Backstop. Always the backstop.",
  "Walk quieter. You sound like a snowmobile.",
];
const ANGRY = [
  "HEY! That's protected! Put the gun DOWN.",
  "Perkele! Do you know what that costs?!",
  "We'll be calling that in. Sorry. Not sorry.",
  "That's not hunting. That's a crime with snow on it.",
];
const SELFIE_KILL = [
  "Frostagram: you, proudly, with your %s. The comments are 50% 'respect', 50% 'murderer', 100% Finnish uncles saying 'pieni'.",
  "Frostagram: trophy shot with the %s. Someone's grandad comments 'Hyvä poika'. It's not your grandad.",
  "Frostagram: you and the %s. A vegan cousin has unfollowed you. The hunting club has followed you.",
];

interface Saved {
  card: boolean;
  /** game day (s.time / 1440) the day permit / moose permit is for (-1 = none) */
  permitDay: number;
  mooseDay: number;
  meat: number;
  pelts: number;
  kills: Record<string, number>;
}

export class HuntGlue {
  private d: Saved = { card: false, permitDay: -1, mooseDay: -1, meat: 0, pelts: 0, kills: {} };
  private lastFire = { gun: null as GunId | null, t: -99 };
  private roadWarnT = -99;
  private toldScare = false;
  private lastKill: { kind: string; x: number; z: number; t: number } | null = null;
  private lastShot: string | null = null;
  private deerDmg = new Map<Body, number>();
  private hud: HTMLDivElement;
  private hudKey = "";
  /** a bear that charged you before you shot (self-defence) */
  private bearCharged = new Set<Bear>();
  private toastT = -99;
  /** tests / debug: the last verdicts */
  readonly log: string[] = [];

  constructor(
    private o: {
      npcs: NpcSystem;
      guns: GunGlue;
      world: World;
      blood: BloodFx;
      commands: Command[];
      getState: () => SimState;
      toast: (text: string, kind: ToastKind) => void;
      hudRoot: HTMLElement;
      lastShot?: () => string | null;
    },
  ) {
    try {
      const raw = localStorage.getItem("levisim.hunt");
      if (raw) Object.assign(this.d, JSON.parse(raw));
    } catch {
      /* private mode */
    }
    const f = o.npcs.forest;
    o.guns.hunt = {
      shot: (x, z, gun, remote) => this.shot(x, z, gun, remote),
      deer: (b, k, gun, fx, fz) => this.deer(b, k, gun, fx, fz),
      quiet: (hits) => this.spoke || hits.some((h) => h.startsWith("wild:") || h === "bear" || h === "moose"),
    };
    f.onKill = (k) => this.kill(k);
    f.onTake = (k) => this.take(k);
    // chain the forest / bear / moose events (their glues set them first: construct after ForestGlue)
    const prevF = f.onEvent;
    f.onEvent = (e, x, z) => {
      prevF?.(e, x, z);
      this.forestEvent(e, x, z);
    };
    const prevB = o.npcs.bears.onEvent;
    o.npcs.bears.onEvent = (e, b) => {
      prevB?.(e, b);
      this.bearEvent(e, b);
    };
    const prevM = o.npcs.moose.onEvent;
    o.npcs.moose.onEvent = (e, m) => {
      prevM?.(e, m);
      this.mooseEvent(e, m);
    };
    // the licence plate (only when it matters: a gun out in the woods / a hunt / meat in the pack)
    const st = document.createElement("style");
    st.textContent = `.hunt-lic{position:fixed;right:16px;bottom:300px;padding:5px 9px 3px;background:var(--plate);font:700 13px/1.1 var(--f-display);letter-spacing:.05em;text-transform:uppercase;color:var(--paper);pointer-events:none;z-index:30;display:none}
.hunt-lic b{color:#ff8a3a;font-weight:700}`;
    document.head.append(st);
    this.hud = document.createElement("div");
    this.hud.className = "hunt-lic";
    o.hudRoot.append(this.hud);
  }

  /** this shot already got a word from us (road / scared the woods) */
  private spoke = false;

  // ------------------------------------------------------------------ licence

  private day(s = this.o.getState()): number {
    return Math.floor(s.time / 1440);
  }
  get licensed(): boolean {
    return this.d.card && this.d.permitDay === this.day();
  }
  get moosePermit(): boolean {
    return this.licensed && this.d.mooseDay === this.day();
  }
  private save(): void {
    try {
      localStorage.setItem("levisim.hunt", JSON.stringify(this.d));
    } catch {
      /* private mode */
    }
  }

  // ------------------------------------------------------------------ verdicts

  /** heat on the wanted meter's own scale (0..100: 25 = ★, 90 = ★★★; src/sim/wanted.ts scales "heat" amounts by 0.3) */
  private heat(final: number, reason: string): void {
    this.o.commands.push({ type: "crime", cmd: { a: "heat", amount: Math.round(final / 0.3), reason } });
    this.log.push(`heat ${final}: ${reason}`);
  }
  private say(text: string, kind: ToastKind = "info", force = false): void {
    const now = performance.now() / 1000;
    if (!force && now - this.toastT < 3) return;
    this.toastT = now;
    this.o.toast(text, kind);
  }
  private hunters(text: string, x: number, z: number): boolean {
    return this.o.npcs.forest.hunterSay(text, x, z);
  }
  private pick<T>(a: readonly T[]): T {
    return a[Math.floor(Math.random() * a.length)];
  }

  /** guns.ts: every shot. Scare the woods; next to a road is its own offence. */
  private shot(x: number, z: number, gun: GunId, remote: boolean): void {
    const f = this.o.npcs.forest;
    f.noise(x, z, gun === "flaregun" ? 60 : 150);
    if (gun !== "flaregun") this.o.npcs.moose.noise(x, z, 110);
    if (remote) return;
    this.lastFire = { gun, t: performance.now() / 1000 };
    this.spoke = false;
    const w = this.o.world;
    const s = this.o.getState();
    if (s.interior || gun === "flaregun" || w.venueNear(x, z, 170)) return; // the village: guns.ts escalates already
    let road = w.isOnRoad(x, z);
    for (let k = 0; k < 8 && !road; k++) road = w.isOnRoad(x + Math.cos(k * 0.785) * 18, z + Math.sin(k * 0.785) * 18);
    if (road) {
      this.spoke = true;
      this.heat(12, "firing a gun next to a road");
      const now = performance.now() / 1000;
      if (now - this.roadWarnT > 30) {
        this.roadWarnT = now;
        this.say("Shooting next to a road is illegal in Finland (and in common sense). 150 m from roads and houses, please.", "bad", true);
      }
    } else if (!this.toldScare && !f.joinedHunt()) {
      this.toldScare = true;
      this.spoke = true;
      this.say("BANG. For a hundred and fifty metres around, every animal just remembered an appointment elsewhere.", "info");
    }
  }

  /** guns.ts: a reindeer took a hit. A solid rifle hit (or a lot of shot) and it stays down. */
  private deer(b: Body, k: number, gun: GunId, fx: number, fz: number): void {
    const dmg = (this.deerDmg.get(b) ?? 0) + k * (gun === "rifle" ? 1.4 : gun === "pistol" ? 0.5 : gun === "shotgun" ? 0.15 : 0);
    this.deerDmg.set(b, dmg);
    if (dmg < 0.9 || !this.o.npcs.deerKill(b, fx, fz)) return;
    this.deerDmg.delete(b);
    this.o.blood.splat(b.x + fx * 0.4, b.z + fz * 0.4, 0.35);
    this.heat(55, "killing someone's reindeer");
    this.lastKill = { kind: "reindeer", x: b.x, z: b.z, t: performance.now() / 1000 };
    this.log.push("kill reindeer");
    this.say(
      "You shot a reindeer. Every reindeer in Lapland belongs to someone, and that someone has a snowmobile, a cousin in the poliisi and a very long memory.",
      "bad",
      true,
    );
    this.hunters(this.pick(ANGRY), b.x, b.z);
  }

  /** (scores) carcasses of my own legal kills (ForestKill.ref): only those are weighed in for the leaderboards */
  private legal = new WeakSet<object>();

  /** forestLife: an animal died (ours: legality, a little blood on the snow; relayed ones: nothing to judge). */
  private kill(k: ForestKill): void {
    this.legal.delete(k.ref); // (scores) the pool slot is reused: whatever died here before is forgotten
    if (!k.local) return;
    const now = performance.now() / 1000;
    const gun = now - this.lastFire.t < 1.5 ? this.lastFire.gun : null;
    const s = this.o.getState();
    const p = s.player;
    // (solid) was `|| s.drive?.current`: current is -1 on foot / on skis, which is truthy, so a skier got the driving line
    if (!gun && (p.mode === "drive" || (s.drive?.current ?? -1) >= 0)) {
      // roadkill: sad, not poaching
      this.log.push(`roadkill ${k.kind}`);
      this.say(`You hit a ${NAME[k.kind]}. It's a small one, and it was fast, and now it isn't. Drive slower in the woods.`, "bad", true);
      return;
    }
    if (!gun && (p.mode === "ski" || p.mode === "crashed")) {
      // (solid) skied into it: an accident too, with its own line
      this.log.push(`skikill ${k.kind}`);
      this.say(`You skied straight into a ${NAME[k.kind]}. Neither of you saw that coming. Mind the wildlife off-piste.`, "bad", true);
      return;
    }
    if (k.kind === "dog") {
      this.heat(45, "shooting a hunting dog");
      this.o.npcs.forest.joinHunt(p.x, p.z, false);
      this.hunters("MY DOG?! You shot at MY DOG?! Get out of my forest!", k.x, k.z);
      this.say("You shot at the hunters' spitz. It's fine (it yelped and ran home). You are not fine: the hunting party is calling the poliisi.", "bad", true);
      this.log.push("dog");
      return;
    }
    this.o.blood.splat(k.x, k.z, k.kind === "wolverine" || k.kind === "fox" ? 0.22 : 0.14);
    this.lastKill = { kind: k.kind, x: k.x, z: k.z, t: now };
    this.d.kills[k.kind] = (this.d.kills[k.kind] ?? 0) + 1;
    this.save();
    // online: the others near it see it drop
    const net = this.net;
    if (net?.client.isOnline) net.sendQuest("mark", HUNT_QID, [Math.round(k.x * 100), Math.round(k.z * 100), ANIMAL_KINDS.indexOf(k.kind)]);
    const name = NAME[k.kind];
    const how = gun ? "" : " With a thrown object. Nobody will believe this, which is probably for the best.";
    const prot = PROTECTED_HEAT[k.kind];
    if (prot) {
      this.heat(prot, `killing a protected ${name}`);
      this.log.push(`protected ${k.kind}`);
      if (!this.hunters(this.pick(ANGRY), k.x, k.z))
        audio.play("dogHowl", { x: p.x + 300, y: p.y, z: p.z - 200 }, { gain: 0.4, ref: 80, delay: 1, reverb: 0.5 });
      if (k.kind === "wolverine")
        this.say(
          "You killed a wolverine. There are maybe 300 in all of Finland and now there are 299. This is a very serious crime. The poliisi are coming, and so is the newspaper.",
          "bad",
          true,
        );
      else if (k.kind === "jay")
        this.say("You killed a kuukkeli. The Siberian jay is protected, beloved, and was only ever after your makkara. Shame. Also: heat.", "bad", true);
      else this.say(`The ${name} is protected in Finland. That was not hunting, that was a crime. (+heat)` + how, "bad", true);
      return;
    }
    if (!GAME.has(k.kind)) return;
    if (!this.licensed) {
      this.heat(26, "hunting without a licence");
      this.log.push(`nolicence ${k.kind}`);
      this.hunters("Where's your card? No card, no hunting. That's how it works here.", k.x, k.z);
      this.say(
        `A ${name}, shot without a hunting licence. That's poaching. Erä-Pöllö (Ski Rental, back counter) sells the metsästyskortti, for next time. (+heat)`,
        "bad",
        true,
      );
      return;
    }
    if (gun === "pistol") {
      this.heat(15, "hunting with a handgun");
      this.log.push(`pistol ${k.kind}`);
      this.say("Handguns aren't legal hunting weapons in Finland. The hare doesn't care any more. The poliisi might. (+heat)", "bad", true);
      return;
    }
    const overkill = gun === "rifle" && k.kind !== "fox";
    this.log.push(`legal ${k.kind}${overkill ? " overkill" : ""}`);
    this.legal.add(k.ref); // (scores)
    if (k.hunt) {
      this.hunters(this.pick(CHEERS), k.x, k.z);
      audio.play("cheer", null, { gain: 0.35 });
    }
    this.say(
      overkill
        ? `A ${name}, with a hunting rifle. Legal. There's not a lot left to cook, mind. E to take it.`
        : `A clean shot: one ${name}, legally, with a licence. E on it to take it.${k.hunt ? " The hunters nod. From Finns, that's a standing ovation." : ""}` +
            how,
      "good",
      true,
    );
    if (overkill) this.overkill.add(k.kind);
  }
  private overkill = new Set<string>();

  /** forestLife: E on a carcass. Game into the pack (meat kg / a pelt); protected: you don't touch the evidence. */
  private take(k: ForestKill): boolean {
    if (PROTECTED_HEAT[k.kind]) {
      this.say("You don't touch it. It's evidence now. (And it's protected. Which is why it's evidence.)", "bad", true);
      return false;
    }
    // (scores) weighed as you take it; only a legal kill of your own goes on the board
    const wk = k.kind as WeightKind;
    const weighed = k.kg > 0 && wk in GAME_KG;
    const fair = weighed && this.legal.has(k.ref);
    this.legal.delete(k.ref);
    const scale = weighed ? `, ${fmtKg(wk, k.kg)} on the pocket scale` : "";
    const off = weighed && !fair && SCORES_ENABLED ? " (Poached game stays off the Kunniataulu.)" : "";
    if (fair) reportScore(k.kind === "ptarmigan" || k.kind === "capercaillie" ? "hunt.bird" : "hunt.fur", k.kg, NAME[k.kind]);
    this.log.push(`take ${k.kind} ${k.kg}${fair ? " legal" : ""}`);
    if (k.kind === "fox") {
      this.d.pelts++;
      this.save();
      this.say(`You take the fox${scale}. A winter pelt: thick, red, gorgeous. You feel complicated about it.${off}`, "info", true);
      return true;
    }
    let kg = MEAT[k.kind] ?? 0.5;
    if (weighed) kg = Math.max(0.1, Math.round(((kg * k.kg * 2) / (GAME_KG[wk].lo + GAME_KG[wk].hi)) * 10) / 10); // (scores) a bigger one, more meat
    if (this.overkill.delete(k.kind)) kg *= 0.4;
    const share = this.o.npcs.forest.joinedHunt() ? 1 : 0;
    this.d.meat = Math.round((this.d.meat + kg) * 10) / 10;
    this.save();
    this.say(
      `You take the ${NAME[k.kind]}${scale}: ${kg.toFixed(1)} kg of game meat in your pack (${this.d.meat} kg).${off} Restaurant kitchens buy it; or grill some at a laavu fire.${share ? " The hunters show you how to dress it. You pretend you knew." : ""}`,
      "good",
      true,
    );
    return true;
  }

  private forestEvent(e: ForestEvent, x: number, z: number): void {
    const f = this.o.npcs.forest;
    const p = this.o.getState().player;
    if (e === "hunterTalk") {
      if (f.joinedHunt()) {
        this.hunters(this.pick(QUIET), x, z);
        return;
      }
      if (!this.licensed) {
        this.hunters("No card, no hunt. Erä-Pöllö sells the metsästyskortti. We'll wait. We're good at waiting.", x, z);
        this.say("To join the hunt you need a hunting licence: metsästyskortti + day permit at Erä-Pöllö (Ski Rental, back counter).", "info", true);
        return;
      }
      const moose = this.moosePermit;
      if (f.joinHunt(p.x, p.z, true, moose)) {
        this.log.push("joined");
        this.hunters(
          moose
            ? "Moose permit? Good. Walk with us. When the dog has him, you'll hear it."
            : "Licence? Good. Walk with us, eight metres apart. Shoot only what the dog finds.",
          x,
          z,
        );
        this.say(
          `You join the hunting party.${moose ? " A moose drive today: wait for a clean shot at the bull, with a safe backstop." : ""} Walk with the line, keep the orange on, shoot only what the dog finds, never towards a person.`,
          "good",
          true,
        );
      }
    } else if (e === "dogFound") {
      this.hunters(this.pick(FOUND), p.x, p.z);
    } else if (e === "huntMoose") {
      this.hunters("Hirvi! A bull, coming across. Wait for him. Safe backstop!", p.x, p.z);
      this.say("The dog has a moose moving! A bull is coming across ahead of the line. A rifle, a clean shot, a safe backstop.", "info", true);
    } else if (e === "huntLeft") {
      this.say("You wandered off from the hunting party. They carry on without you, the way Finns carry on without everyone.", "info", true);
    } else if (e === "makkara" && this.d.meat >= 0.4) {
      // grill your own game at the laavu too
      const kg = Math.min(1, this.d.meat);
      this.d.meat = Math.round((this.d.meat - kg) * 10) / 10;
      this.save();
      const st = this.o.getState().stats;
      st.warmth = Math.min(100, st.warmth + 15);
      st.fun += 10;
      this.say(
        `You grill ${kg.toFixed(1)} kg of your own game over the laavu fire. The campers go quiet with respect, then ask for some. (+warmth +fun)`,
        "good",
        true,
      );
    }
  }

  private bearEvent(e: BearEvent, b: Bear): void {
    // (scores) a charge only counts as the bear's idea if you hadn't hit it yet: a bear you shoot turns on you in the same
    // instant ("chase" fires from inside the hit), which used to look like a charge. See selfDefence below.
    if ((e === "chase" || e === "swipe") && b.wound <= 0) this.bearCharged.add(b);
    if (e === "wounded") {
      this.say("You wounded the bear. It is not running away. It is coming for you. Shoot straight or run like you mean it.", "bad", true);
      this.log.push("bear wounded");
    } else if (e === "killed") {
      const p = this.o.getState().player;
      this.lastKill = { kind: "bear", x: b.x, z: b.z, t: performance.now() / 1000 };
      this.o.blood.splat(b.x, b.z, 0.5);
      // (scores) was: `&& b.wound < 7`, which is never true here (a bear dies at wound >= BEAR_KILL = 13), so every bear
      // was poached and the "self-defence" verdict (and the bear leaderboard) could not be reached
      const selfDefence = this.bearCharged.has(b) && !this.bearShotFirst.has(b);
      this.bearCharged.delete(b); // the pool slot is reused for the next bear
      this.bearShotFirst.delete(b);
      this.log.push(selfDefence ? "bear selfdefence" : "bear poached");
      if (selfDefence) {
        this.heat(10, "shooting a bear (self-defence: reported)");
        reportScore("hunt.bear", b.kg, "it charged first"); // (scores) the only bear that counts
        this.say(
          `The bear is down: ${fmtKg("bear", b.kg)} of it. Self-defence: you'll have to report it, and the paperwork will take longer than the bear did.`,
          "info",
          true,
        );
      } else {
        this.heat(65, "poaching a bear");
        this.say(
          "You killed a bear without a permit. That is poaching, in a country that counts its bears one by one. The poliisi want a word. Several words.",
          "bad",
          true,
        );
        this.hunters(this.pick(ANGRY), p.x, p.z);
      }
    }
  }
  private bearShotFirst = new Set<Bear>();

  private mooseEvent(e: MooseEvent, m: Moose): void {
    if (e !== "killed") return;
    const f = this.o.npcs.forest;
    this.lastKill = { kind: "moose", x: m.x, z: m.z, t: performance.now() / 1000 };
    this.o.blood.splat(m.x, m.z, 0.5);
    if (this.moosePermit && f.joinedHunt()) {
      const kg = 25;
      this.d.meat = Math.round((this.d.meat + kg) * 10) / 10;
      this.d.kills.moose = (this.d.kills.moose ?? 0) + 1;
      this.save();
      const st = this.o.getState().stats;
      st.fun += 30;
      this.log.push("moose legal");
      reportScore("hunt.moose", m.kg, m.calf ? "a calf. Really?" : m.antlers ? "young bull" : ""); // (scores)
      this.hunters("HIRVI KAATUI! The moose is down! Peijaiset tonight!", m.x, m.z);
      audio.play("cheer", null, { gain: 0.5 });
      this.say(
        `The ${m.calf ? "calf" : "moose"} is down: ${fmtKg("mooseBull", m.kg)}, clean and legal. The party cheers (quietly, they're Finnish), gets the tractor, and your share is ${kg} kg of meat (${this.d.meat} kg in your pack). (+fun)`,
        "good",
        true,
      );
      return;
    }
    this.heat(this.moosePermit ? 40 : 60, this.moosePermit ? "shooting a moose outside the hunting party" : "poaching a moose");
    this.log.push(this.moosePermit ? "moose nogroup" : "moose poached");
    this.say(
      this.moosePermit
        ? "A moose permit is for the hunting party, not for you alone in a forest. This is poaching with paperwork. (+heat)"
        : `You killed a moose without a permit. That's ${Math.round(m.kg) || 450} kg of poaching. The whole village will know by supper. (+heat)`,
      "bad",
      true,
    );
  }

  // ------------------------------------------------------------------ the Erä-Pöllö counter / restaurants

  /** main.ts passes counter / venue menus through here (after crime.extendMenu). */
  extendMenu(sub: string, entries: MenuEntry[]): MenuEntry[] {
    const s = this.o.getState();
    const extra: MenuEntry[] = [];
    if (sub === "rental counter" || sub === "rental") {
      if (!this.licensed)
        extra.push({
          kind: "action",
          id: "hunt:licence",
          label: this.d.card ? "Erä-Pöllö: day hunting permit (today)" : "Erä-Pöllö: metsästyskortti (hunting card) + day permit",
          short: this.d.card ? "Day hunting permit" : "Hunting card + permit",
          price: this.d.card ? PERMIT_PRICE : CARD_PRICE,
        });
      else if (!this.moosePermit)
        extra.push({
          kind: "action",
          id: "hunt:moose",
          label: "Erä-Pöllö: moose-hunt permit share (today, with a hunting party)",
          short: "Moose permit share",
          price: MOOSE_PRICE,
        });
    }
    if (this.d.meat > 0 && this.restaurant(s, sub))
      extra.push({
        kind: "action",
        id: "hunt:sell",
        label: `Sell your game meat to the kitchen (${this.d.meat} kg, €${MEAT_EURO}/kg)`,
        short: "Sell game meat",
        note: `${this.d.meat} kg`,
      });
    if (this.d.pelts > 0 && (sub === "rental counter" || sub === "rental"))
      extra.push({
        kind: "action",
        id: "hunt:pelt",
        label: `Erä-Pöllö: sell ${this.d.pelts} fox pelt${this.d.pelts > 1 ? "s" : ""} (€20 each)`,
        short: "Sell fox pelts",
        note: `${this.d.pelts} × €20`,
      });
    return extra.length ? [...extra, ...entries] : entries;
  }
  private restaurant(s: SimState, sub: string): boolean {
    const id = s.interior?.id.split(":")[0] ?? s.player.venueId ?? null;
    const v = id ? this.o.world.features.venues.find((q) => q.id === id) : null;
    return v?.kind === "restaurant" || sub === "restaurant";
  }

  /** A menu pick: true if it was ours. */
  onPick(e: MenuEntry): boolean {
    if (!e.id.startsWith("hunt:")) return false;
    const s = this.o.getState();
    const st = s.stats;
    const pay = (n: number): boolean => {
      if (st.money < n) {
        this.say(`That's €${n}. You have €${Math.floor(st.money)}. The Erä-Pöllö guy looks at you like you're a lost tourist.`, "bad", true);
        return false;
      }
      st.money -= n;
      audio.play("cash", null, { gain: 0.6 });
      return true;
    };
    if (e.id === "hunt:licence") {
      if (!pay(this.d.card ? PERMIT_PRICE : CARD_PRICE)) return true;
      const first = !this.d.card;
      this.d.card = true;
      this.d.permitDay = this.day(s);
      this.save();
      this.log.push("licence");
      this.say(
        first
          ? "Metsästyskortti + day permit, stamped. Game today: hare, ptarmigan, capercaillie, fox. Protected: wolverine, owls, jays, squirrels, ravens. Reindeer belong to someone. Bears: don't. Orange vest is free advice."
          : "Day permit, stamped. Same rules as yesterday. The hares have been told.",
        "good",
        true,
      );
    } else if (e.id === "hunt:moose") {
      if (!pay(MOOSE_PRICE)) return true;
      this.d.mooseDay = this.day(s);
      this.save();
      this.log.push("moose permit");
      this.say(
        "A share of the hunting club's moose permit, for today. Find the hunters in the woods (orange vests, a barking spitz) and join their line. A moose is shot by the party, never alone.",
        "good",
        true,
      );
    } else if (e.id === "hunt:sell") {
      const eur = Math.round(this.d.meat * MEAT_EURO);
      st.money += eur;
      this.say(`The chef weighs your ${this.d.meat} kg, sniffs it, nods. €${eur}. Tonight's special: "local game, very local".`, "good", true);
      this.d.meat = 0;
      this.save();
      audio.play("cash", null, { gain: 0.6 });
    } else if (e.id === "hunt:pelt") {
      st.money += this.d.pelts * 20;
      this.say(
        `Erä-Pöllö takes ${this.d.pelts} fox pelt${this.d.pelts > 1 ? "s" : ""}: €${this.d.pelts * 20}. "Nice winter coat," he says, about the fox.`,
        "good",
        true,
      );
      this.d.pelts = 0;
      this.save();
    }
    return true;
  }

  // ------------------------------------------------------------------ online

  private net: Net | null = null;
  connectNet(net: Net): void {
    this.net = net;
    const prev = net.onQuest;
    net.onQuest = (id, nick, op, qid, data) => {
      prev?.(id, nick, op, qid, data);
      if (qid !== HUNT_QID || op !== "mark" || id === net.selfId) return;
      const x = Number(data[0]) / 100,
        z = Number(data[1]) / 100,
        k = ANIMAL_KINDS[Number(data[2])];
      const p = this.o.getState().player;
      if (!k || !Number.isFinite(x + z) || Math.hypot(x - p.x, z - p.z) > 250) return;
      this.o.npcs.forest.remoteKill(k, x, z);
    };
  }

  // ------------------------------------------------------------------ per frame (HUD, trophy selfies)

  update(): void {
    const s = this.o.getState();
    const f = this.o.npcs.forest;
    const gun = this.o.guns.drawn(s);
    // a bear you shot before it ever charged you: no self-defence later
    for (const b of this.o.npcs.bears.list) {
      if (b.active && b.wound > 0 && !this.bearCharged.has(b)) this.bearShotFirst.add(b);
      else if (!b.active) this.bearCharged.delete(b), this.bearShotFirst.delete(b); // (scores) gone: the next bear in this slot starts clean
    }
    const show = !s.interior && (!!gun || !!f.joinedHunt() || (this.d.meat > 0 && f.stats.inWoods));
    const lic = this.licensed ? `licence <b>✓</b>${this.moosePermit ? " · moose <b>✓</b>" : ""}` : gun ? "no hunting licence" : "";
    const key = show ? `${lic}|${this.d.meat}|${f.joinedHunt() ? 1 : 0}` : "";
    if (key !== this.hudKey) {
      this.hudKey = key;
      this.hud.style.display = show && (lic || this.d.meat > 0) ? "block" : "none";
      this.hud.innerHTML = [lic, f.joinedHunt() ? "hunting party" : "", this.d.meat > 0 ? `game ${this.d.meat} kg` : ""].filter(Boolean).join(" · ");
    }
    // Frostagram: a selfie with your kill
    const shot = this.o.lastShot?.() ?? null;
    if (shot && shot !== this.lastShot && this.lastKill) {
      const k = this.lastKill;
      const p = s.player;
      if (Math.hypot(k.x - p.x, k.z - p.z) < 12 && performance.now() / 1000 - k.t < 600) {
        const name =
          k.kind === "reindeer"
            ? "someone's reindeer"
            : k.kind === "bear"
              ? "bear (the poliisi will also enjoy this photo)"
              : k.kind === "moose"
                ? "moose"
                : (NAME[k.kind as AnimalKind] ?? k.kind);
        this.say(this.pick(SELFIE_KILL).replace("%s", name), "good", true);
      }
    }
    this.lastShot = shot;
  }

  // ------------------------------------------------------------------ debug (window.__levi.hunt)

  debug(): Record<string, unknown> {
    return { ...this.d, licensed: this.licensed, moosePermit: this.moosePermit, joined: !!this.o.npcs.forest.joinedHunt(), log: this.log.slice(-12) };
  }
  /** debug: licence (and moose permit) for today, for free */
  licence(moose = false): void {
    this.d.card = true;
    this.d.permitDay = this.day();
    if (moose) this.d.mooseDay = this.day();
    this.save();
  }
  /** debug: clear the licence / meat */
  reset(): void {
    this.d = { card: false, permitDay: -1, mooseDay: -1, meat: 0, pelts: 0, kills: {} };
    this.save();
  }
}
