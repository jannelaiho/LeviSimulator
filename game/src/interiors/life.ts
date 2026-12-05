/**
 * Interior life: NPCs placed on the layout's spots (bartenders, patrons on stools, dancers, the DJ,
 * the toilet queue...), more of them at peak hours, plus the player's own indoor character. Uses the
 * shared character rig (CharacterBatch) read-only; poses are built here from the Pose fields.
 */
import * as THREE from "three";
import { CharacterBatch, HIP_H, newPose, type Look, type Pose } from "../npc/rig";
import { drunkOverlay, idlePose, seatedPose, walkPose, crashPose } from "../npc/anim";
import { bareLook, makeLook, playerLook } from "../npc/look";
import { Rng } from "../npc/rng";
import type { InteriorKind, InteriorLayout, Spot } from "./layout";
import { BAND_ROLES, gigOn } from "./band";

/** How busy a place is (0..1) by kind and game hour. Après 15-18, night 22-03. */
/** (venues) eating: left hand holds the plate / bun, right hand brings bites up three times, head dips to meet them */
export function eatOverlay(p: Pose, at: number): void {
  const k = Math.min(1, at * 3) * Math.min(1, Math.max(0, (3 - at) * 3));
  const bite = Math.min(1, 1.4 * Math.max(0, Math.sin(at * Math.PI * 1.1))) * k;
  p.shL = 0.55 * k + p.shL * (1 - k);
  p.elbowL = 1.3 * k + p.elbowL * (1 - k);
  p.shR = (0.6 + bite * 1.0) * k + p.shR * (1 - k);
  p.elbowR = (1.4 + bite * 0.95) * k + p.elbowR * (1 - k);
  p.armOutR = 0.12 * k + p.armOutR * (1 - k);
  p.headPitch = p.headPitch + bite * 0.25;
  p.cup = false;
}

/** (venues) pizza / grill / kiosk: lunch, dinner, and packed after the bars close */
function lateNight(hour: number): number {
  const h = ((hour % 24) + 24) % 24;
  return h >= 1 && h < 4.5 ? 1 : h >= 22 || h < 1 ? 0.75 : h >= 17 && h < 21 ? 0.6 : h >= 11 && h < 14.5 ? 0.6 : h >= 4.5 && h < 9 ? 0.1 : 0.3;
}

export function occupancy(kind: InteriorKind, hour: number): number {
  const h = ((hour % 24) + 24) % 24;
  const night = h >= 22 || h < 3.5;
  const apres = h >= 15 && h < 18.5;
  switch (kind) {
    case "bar":
      return apres ? 1 : night ? 0.95 : h >= 18.5 ? 0.65 : h >= 11 ? 0.35 : h < 5 ? 0.15 : 0.08;
    case "club":
      return night ? 1 : apres ? 0.55 : h >= 18.5 ? 0.35 : 0.04;
    case "restaurant":
      return h >= 17 && h < 21.5 ? 1 : h >= 11 && h < 14.5 ? 0.75 : apres ? 0.5 : night ? 0.25 : 0.1;
    case "cafe":
      return h >= 9 && h < 17 ? 0.75 : h >= 17 && h < 20 ? 0.4 : 0.08;
    case "hotel":
      return h >= 7 && h < 10 ? 0.7 : apres ? 0.6 : 0.3;
    case "sauna":
      return h >= 16 && h < 23 ? 0.9 : 0.35;
    case "shop":
    case "rental":
      return h >= 9 && h < 18 ? 0.7 : 0.2;
    case "cabin":
      return 1;
  }
}

const C = (h: string) => new THREE.Color(h);
const STAFF_SHIRT = [C("#111111"), C("#f2f2f2"), C("#2a2a2a"), C("#7a1f2a")];
function lookFor(r: Rng, outfit: Spot["outfit"]): Look {
  const base = makeLook(r, outfit === "ski" ? "ski" : outfit === "local" ? "local" : "street");
  // indoors: hats mostly off-ish (beanies), helmets definitely off
  const look: Look = { ...base, hatType: base.hatType === 1 ? 0 : base.hatType };
  if (outfit === "staff") {
    look.jacket = r.pick(STAFF_SHIRT);
    look.pants = C("#1a1a1a");
    look.scarf = look.jacket;
    look.hatType = 0;
    look.hat = C("#2a2a2a");
    look.bulk = 0.92;
  } else if (outfit === "dark") {
    look.jacket = C("#0e0e10");
    look.pants = C("#151518");
    look.scarf = C("#0e0e10");
    look.hat = C("#0e0e10");
    look.bulk = 1.12;
    look.scale = 1.08;
  } else if (outfit === "towel") {
    return bareLook(look); // bare skin, towel round the hips, felt sauna hat
  }
  return look;
}

/** Dancing: bounce, arm pumps, hip sway. style 0 fist pump, 1 wave, 2 ski-boot robot. */
export function dancePose(p: Pose, t: number, seed: number, style: number, beat: number): Pose {
  idlePose(p, t, 0, seed);
  const ph = t * Math.PI * 2 * (126 / 60) * 0.5 + seed;
  const b = Math.abs(Math.sin(ph));
  p.crouch = 0.04 + b * 0.08 + beat * 0.03;
  p.kneeL = 0.15 + b * 0.35;
  p.kneeR = 0.15 + (1 - b) * 0.3;
  p.hipL = 0.1 + b * 0.2;
  p.hipR = 0.1 + (1 - b) * 0.2;
  p.torsoRoll = Math.sin(ph) * 0.12;
  p.pelvisYaw = Math.sin(ph * 0.5) * 0.3;
  p.torsoYaw = -Math.sin(ph * 0.5) * 0.2;
  p.headPitch = -0.1 + b * 0.2;
  p.headYaw = Math.sin(ph * 0.25) * 0.3;
  if (style === 0) {
    p.shR = 2.4 + b * 0.6;
    p.elbowR = 0.6 - b * 0.4;
    p.armOutR = 0.3;
    p.shL = 0.6;
    p.elbowL = 1.6;
  } else if (style === 1) {
    p.shL = 2.6;
    p.shR = 2.6;
    p.armOutL = 0.5 + Math.sin(ph) * 0.4;
    p.armOutR = 0.5 - Math.sin(ph) * 0.4;
    p.elbowL = p.elbowR = 0.3;
  } else {
    const k = Math.floor(t * 2 + seed) % 2;
    p.shL = k ? 1.5 : 0.2;
    p.shR = k ? 0.2 : 1.5;
    p.elbowL = k ? 1.57 : 0.2;
    p.elbowR = k ? 0.2 : 1.57;
    p.torsoYaw = (k ? 0.3 : -0.3);
    p.crouch = 0.05 + (Math.floor(t * 4) % 2) * 0.05;
  }
  return p;
}

/** Live band poses: singer with the mic, guitar / bass strumming, drummer, keys. Between songs: chatting, waving. */
export function bandPose(p: Pose, act: string, t: number, seed: number, beat: number, playing: boolean): Pose {
  if (act === "drums") {
    sitPose(p, t, seed, 0.5, false);
    if (playing) {
      const hit = Math.abs(Math.sin(t * Math.PI * 2.3 + seed));
      p.shR = 0.7 + hit * 0.6;
      p.elbowR = 1.2 - hit * 0.5;
      p.shL = 0.7 + (1 - hit) * 0.6;
      p.elbowL = 1.2 - (1 - hit) * 0.5;
      p.armOutL = p.armOutR = 0.35;
      p.headPitch = 0.1 + beat * 0.25;
      p.kneeR += beat * 0.2;
    } else {
      p.shR = 1.9 + Math.sin(t * 3) * 0.3; // twirling a stick
      p.elbowR = 0.6;
    }
    return p;
  }
  idlePose(p, t, 0, seed);
  if (!playing) {
    // between songs: waving, sipping, the singer talks with big gestures
    if (act === "mic") {
      p.shR = 1.4;
      p.elbowR = 2.0;
      p.shL = 1.3 + Math.sin(t * 2.2) * 0.6;
      p.armOutL = 0.8;
      p.elbowL = 0.4;
    } else {
      p.shL = 2.7;
      p.armOutL = 0.4 + Math.sin(t * 4 + seed) * 0.3;
      p.elbowL = 0.3;
    }
    return p;
  }
  const bob = Math.abs(Math.sin(t * Math.PI * 1.15 + seed));
  p.crouch = 0.03 + bob * 0.07 + beat * 0.03;
  p.kneeL = p.kneeR = 0.15 + bob * 0.25;
  p.headPitch = 0.1 + beat * 0.3;
  if (act === "mic") {
    p.shR = 1.35;
    p.elbowR = 2.15;
    p.shL = 1.0 + Math.sin(t * 1.6) * 0.9;
    p.armOutL = 0.9;
    p.elbowL = 0.3;
    p.headPitch = -0.2 + Math.sin(t * 0.9) * 0.15;
    p.torsoRoll = Math.sin(t * 1.7) * 0.12;
  } else if (act === "guitar" || act === "bass") {
    p.shL = 0.9;
    p.elbowL = 1.3;
    p.armOutL = -0.1;
    p.shR = 0.5 + Math.sin(t * (act === "bass" ? 9 : 14)) * 0.15;
    p.elbowR = 1.3;
    p.armOutR = 0.25;
    p.torsoPitch = 0.12;
    if (Math.sin(t * 0.37 + seed) > 0.85) {
      p.torsoPitch = -0.25; // guitar hero lean-back
      p.headPitch = -0.4;
    }
  } else {
    p.shL = p.shR = 0.8;
    p.elbowL = 1.0 + Math.sin(t * 11) * 0.2;
    p.elbowR = 1.0 + Math.sin(t * 13 + 1) * 0.2;
    p.armOutL = p.armOutR = 0.2;
    p.torsoPitch = 0.2;
  }
  return p;
}

export function sitPose(p: Pose, t: number, seed: number, seatY: number, drink: boolean): Pose {
  seatedPose(p, t, seed, false);
  p.crouch = HIP_H - seatY - 0.1;
  p.footPitch = 0;
  if (seatY > 0.65) {
    // bar stool: feet on the rail
    p.kneeL = p.kneeR = 1.7;
  }
  if (drink) {
    const sip = Math.pow(Math.max(0, Math.sin(t * 0.45 + seed * 2)), 12);
    p.cup = true;
    p.shR = 0.5 + sip * 0.8;
    p.elbowR = 1.5 + sip * 0.7;
    p.headPitch = -sip * 0.3;
  }
  return p;
}

interface Npc {
  spot: Spot;
  look: Look;
  seed: number;
  pose: Pose;
  style: number;
  /** small wander offset for dancers */
  ox: number;
  oz: number;
}

const ROLE_LINES: Record<string, string[]> = {
  bartender: ["\"Another one? I'm not judging. I'm counting.\"", "\"We have three beers: cold, colder and Lapin Kultsi.\"", "\"Tip? In Finland the tip is silence.\""],
  regular: ["\"I've been on this stool since 1987. The stool is now part of me.\"", "\"Skiing? No. I come here for the après. Every year. Twenty years.\"", "\"Don't sit there. That's Pekka's spot. Pekka is in Thailand.\""],
  skier: ["\"Did you see my run? No? Nobody did. It was incredible.\"", "\"My legs are made of lingonberry jam now.\"", "\"Black run tomorrow. Probably. Maybe. We'll see.\""],
  dancer: ["\"WOOO! I CAN'T HEAR YOU! THIS IS MY SONG!\"", "\"Dance in ski boots, they said. It'll be fun, they said.\"", "\"I lost my friends three songs ago. Who are you? You're my friend now.\""],
  local: ["*silent Finnish nod*", "\"It's only −25. Spring is coming.\"", "\"Tourists. Cute. They wear six layers.\""],
  patron: ["\"The reindeer stew is incredible. Sorry, Rudolph.\"", "\"Is it night? It's always night. I've lost track of days.\"", "\"Mm.\" (Finnish for a long conversation.)"],
  singer: ["\"♪ It's the final countdooown ♪\"", "\"Next song: a Finnish tango. Nobody will survive.\""],
  clubber: ["\"WHAT?\"", "\"Have you seen my glove? It's the left one. And the right one.\"", "\"The DJ is my cousin's ex-boyfriend's dentist.\""],
  DJ: ["\"Requests? Sure. *continues playing the same beat*\"", "\"This next one goes out to the people still wearing ski boots.\""],
  bouncer: ["\"VIP only. You are a VIP: a Very Intoxicated Person. Still no.\"", "\"Move along, snowflake.\""],
  VIP: ["\"We're VIPs. Very Important Pensioners. Retired dentists from Espoo.\""],
  "toilet queue": ["\"Don't even think about cutting the line.\"", "\"Someone's been in there for 40 minutes. We think he's living there now.\"", "\"*crosses legs harder*\""],
  chef: ["\"YES CHEF! (I am the chef.)\"", "\"The secret ingredient is butter. And more butter.\""],
  waiter: ["\"Table for one? Or for one and your hangover?\""],
  barista: ["\"Oat milk? This is Lapland. We have reindeer milk. Kidding. Probably.\""],
  "hungry skier": ["\"I would fight a bear for a burger right now.\""],
  receptionist: ["\"Checkout is at 11. Your dignity checked out yesterday.\""],
  "hotel guest": ["\"The sauna on our floor is broken. I'm suing Finland.\"", "\"Have you seen the northern lights? I've seen a postcard.\""],
  "sauna-goer": ["\"More löyly. MORE.\"", "\"In Finland we discuss nothing in the sauna. It is perfect.\"", "\"Are you going in the avanto? Coward.\""],
  "steaming Finn": ["\"Water is +1 °C. Practically a jacuzzi.\"", "\"Ahhhh. Now I can feel my soul again.\""],
  "rental clerk": ["\"Boot size? Doesn't matter, we only have 38 and 47.\""],
  cashier: ["\"Bag? Five cents. Salmiakki? That's on the house. Nobody else buys it.\""],
  shopper: ["\"Where's the normal candy? This is all salty liquorice!\"", "\"Lonkero, rye bread, sausage. Dinner of champions.\""],
  "band singer": ["\"Thank you, thank you! Autographs are €5, selfies €10, hugs free.\"", "\"I wrote 'Levi Levi Levi' on a chairlift. It took the whole ride.\""],
  guitarist: ["*plays a solo at you personally*", "\"Three chords and the truth. Mostly three chords.\""],
  bassist: ["\"Nobody notices the bass player. Thanks for noticing.\"", "*nods to the beat. Says nothing. A true Finnish bassist.*"],
  drummer: ["\"WHAT? I CAN'T HEAR YOU! I'M THE DRUMMER!\"", "*twirls a stick, drops it, pretends that was the plan*"],
  keyboardist: ["\"This keyboard has a 'humppa' button. I'm not allowed to press it. Yet.\""],
  // (bargames) interiors/darts.ts, armwrestle.ts
  "arm wrestler": ["\"Arm wrestle? Sit. Or don't. I'll be here. I've been here since 1994.\"", "*cracks knuckles one at a time. It takes a while. He has big knuckles.*"],
  "darts local": ["\"301, straight out. Loser buys the next round and tells nobody.\"", "\"I aim at the 20. Sometimes the 20 moves.\""],
  friend: ["\"You found it! Most people get lost at the third reindeer.\"", "\"Sauna in ten minutes. Then the snow. Then regret.\"", "\"Teemu is 30! Teemu, say something! ...Teemu is asleep.\"", "\"Have a sausage. Have two. It's a mökki law.\""],
  // (venues) new roles + per-style lines ("<style>:<role>" wins over the plain role)
  "coat check": ["\"€3. Number 666. Don't lose it. Nobody finds anything here after 2 a.m.\"", "\"Is that a jacket or a sleeping bag? Either way, €3.\""],
  "lobby bartender": ["\"A lakka by the fire? It's what the Finnish grandparents drink. They live to 100.\"", "\"The fireplace is real. The bear by the lift is also real. Was.\""],
  "apres:bartender": ["\"Beer, lonkero or a shot ski? Wrong, the answer is all three.\"", "\"Boots stay on. Dignity comes off.\"", "\"Happy hour till six. Then it's just 'hour'.\""],
  "apres:regular": ["\"I skied once. In 2004. I've been at this table since.\"", "\"When the band plays 'Levi Levi Levi', everybody stands on the benches. Rules.\""],
  "pub:bartender": ["\"Eight taps. Seven are local. One is for tourists. Guess which.\"", "\"Darts are in the back. Kalevi has been winning since 1998.\"", "\"The stout pairs well with silence. We have plenty of that.\""],
  "pub:local": ["*raises his stout one centimetre. That's a full Finnish welcome.*", "\"Pub quiz on Thursday. The answer is always 'Kekkonen'.\""],
  "pub:regular": ["\"This booth has my shape in it. Find your own booth.\"", "\"Try the Kaamos IPA. It tastes like the dark. In a good way.\""],
  "karaoke:bartender": ["\"I've heard 'My Heart Will Go On' 14 times tonight. My heart will not.\"", "\"Liquid courage at the bar, song book on the sofa table.\""],
  "karaoke:singer": ["\"♪ Levi, Levi, oi Levi, the snow is in my shoes ♪\" (It's an original.)", "\"I'm warming up. This IS the warm-up.\""],
  "karaoke:patron": ["\"Who keeps choosing tango? Show yourself.\"", "\"Sing something! The bar gives a free shot for 90 points. Nobody has ever got 90 points.\""],
  "club:bartender": ["\"WHAT? VODKA-PATTERI? OK!\"", "\"THE GREEN LASERS ARE NEW! THE CEILING IS NOT!\""],
  "lappish:waiter": ["\"Salmon soup, sautéed reindeer or the char. All three is also a correct answer.\"", "\"Leipäjuusto squeaks. If it doesn't squeak, send it back.\""],
  "lappish:chef": ["\"Butter, reindeer, lingonberry. Repeat until spring.\"", "\"The char was caught through the ice this morning. By my uncle. With a stick.\""],
  "lappish:patron": ["\"The reindeer is incredible. Sorry, Rudolph.\"", "\"Cloudberry jam on cheese. My doctor says no. My heart says MORE.\""],
  "seafood:waiter": ["\"The crab is priced by the leg. You are priced by the bib.\"", "\"Muikku: you eat the heads. That's where the courage is.\""],
  "seafood:chef": ["\"Salmon on a plank, plank by the fire, fire by me. Simple.\""],
  "asian:waiter": ["\"Ramen with reindeer. Fusion! The reindeer did not consent to the fusion.\"", "\"Chopsticks are on the table. Forks are on request. Shame is free.\""],
  "asian:chef": ["\"The secret of the broth: 14 hours and one very patient reindeer.\""],
  "fastfood:chef": ["\"Makkaraperunat, kebab or pizza? It's past midnight: the answer is yes.\"", "\"Garlic sauce? Of course garlic sauce.\""],
  "fastfood:waiter": ["\"Number 47! ...47? Anyone? It's a pizza with reindeer, it won't wait.\"", "\"Sit anywhere. The booth with the ski pole stuck in it is taken.\""],
  "fastfood:hungry skier": ["\"I've skied six runs and drunk six beers. I need a kebab the size of a snowmobile.\"", "\"Is it breakfast or dinner? Yes.\""],
  "kiosk:chef": ["\"Atomi is two sausages inside a meat pie. Science.\"", "\"Coffee's been on since Tuesday. It's character-building.\""],
  "kiosk:waiter": ["\"Pump number? No? Just the slot machine then. Every night.\"", "\"We sell ice scrapers, motor oil and salmiakki. A complete Lapland breakfast.\""],
  "kiosk:local": ["\"This machine owes me €4,000. I'm just collecting.\"", "*stares at the slot machine like it insulted his mother*"],
  "cafe:barista": ["\"The korvapuusti came out of the oven twelve minutes ago. You can tell by the queue.\"", "\"Refills are free. We'll judge silently from the fourth.\""],
};

export class InteriorLife {
  readonly batch = new CharacterBatch(72, "interior-npcs");
  readonly playerBatch = new CharacterBatch(1, "interior-player");
  private lay: InteriorLayout | null = null;
  private npcs: Npc[] = [];
  private active: Npc[] = [];
  private occ = -1;
  pLook: Look = playerLook();
  /** (sauna) draw the player undressed: bareLook(pLook) */
  pBare = false;
  /** (sauna) centre of the avanto ice hole the "plunge" animation jumps into (null = sink in place) */
  pPlungeAt: { x: number; z: number } | null = null;
  /** extra layer on the player's pose when standing / walking (emotes: src/player/wheels.ts) */
  pOverlay: ((p: Pose) => void) | null = null;
  /** held-weapon arm pose when standing / walking (src/player/crime.ts), applied under the emote layer */
  pHold: ((p: Pose) => void) | null = null;
  /** (bargames) minigame layer on the player's pose + drawn position (last word, darts / arm wrestling) */
  pGame: ((p: Pose, d: { x: number; y: number; z: number; yaw: number }) => void) | null = null;
  /** (bargames) minigame layer on an NPC's pose + drawn position (by spot role) */
  npcGame: ((role: string, p: Pose, d: { x: number; y: number; z: number; yaw: number }) => void) | null = null;
  /** (barfight) last word on an NPC's pose + drawn position (fights: interiors/fight.ts) */
  npcFight: ((spot: Spot, p: Pose, d: { x: number; y: number; z: number; yaw: number }, t: number, look: Look) => void) | null = null;
  /** (barfight) last layer on the player's pose (swings, knockdowns, carried out); true = show as is (no smoothing) */
  pFight: ((p: Pose, d: { x: number; y: number; z: number; yaw: number }, t: number, look: Look) => boolean) | null = null;
  private gd = { x: 0, y: 0, z: 0, yaw: 0 };
  private pPose = newPose();
  /** where / how the player figure was drawn this frame (hand-held props: src/player/weaponView.ts) */
  readonly pDrawn = { x: 0, y: 0, z: 0, yaw: 0 };
  get playerPose(): Pose {
    return this.pPose;
  }
  private tmp = newPose();
  readonly seatsTaken = new Set<number>();
  /** set each frame by the interior system: the arena band is mid-song (else: between songs / no gig) */
  bandPlaying = false;

  constructor() {
    this.batch.glow.value = 0.06;
    this.playerBatch.glow.value = 0.08;
  }

  setLayout(lay: InteriorLayout): void {
    this.lay = lay;
    const r = new Rng(lay.seed ^ 0x9e3779b9);
    this.npcs = lay.spots.map((spot, i) => ({
      spot,
      // the public sauna: everyone but the staff undressed (towel, sauna hat)
      look: lay.kind === "sauna" && spot.outfit !== "staff" ? bareLook(lookFor(r, spot.outfit)) : lookFor(r, spot.outfit),
      seed: i * 1.37 + r.next() * 10,
      pose: newPose(),
      style: r.int(3),
      ox: 0,
      oz: 0,
    }));
    this.occ = -1;
  }

  /** Re-evaluate who is here (call when the hour changes noticeably). */
  setHour(hour: number): void {
    if (!this.lay) return;
    const lateFood = this.lay.style === "fastfood" || this.lay.style === "kiosk"; // (venues) grills fill up after the bars
    const o = this.lay.music === "arena" && gigOn(hour) ? 1 : Math.round((lateFood ? lateNight(hour) : occupancy(this.lay.kind, hour)) * 20) / 20; // gig night: packed
    if (o === this.occ) return;
    this.occ = o;
    const h = ((hour % 24) + 24) % 24;
    const djOn = h >= 20 || h < 4 || (h >= 15 && h < 18.5);
    this.active = this.npcs.filter((n) => {
      if (n.spot.role === "DJ") return djOn;
      if (n.spot.role === "singer") return o >= n.spot.p && (h >= 20 || h < 3);
      if (BAND_ROLES.has(n.spot.role)) return gigOn(h); // live band at the arena
      return n.spot.p <= 0 || o >= n.spot.p;
    });
    this.seatsTaken.clear();
    for (const n of this.active) if (n.spot.seat !== undefined) this.seatsTaken.add(n.spot.seat);
  }

  get count(): number {
    return this.active.length;
  }

  /** (barfight) the spots of the people in the room right now */
  get activeSpots(): Spot[] {
    return this.active.map((n) => n.spot);
  }

  /** Nearest talkable NPC in front of (x,z). */
  nearest(x: number, z: number, yaw: number, max = 1.7): { label: string; line: (r: () => number) => string; x: number; z: number } | null {
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    let best: Npc | null = null, bd = Infinity;
    for (const n of this.active) {
      const dx = n.spot.x + n.ox - x, dz = n.spot.z + n.oz - z;
      const d = Math.hypot(dx, dz);
      if (d > max) continue;
      const facing = d < 0.8 ? 1 : (dx * fx + dz * fz) / d;
      if (facing < 0.3) continue;
      if (d - facing < bd) {
        bd = d - facing;
        best = n;
      }
    }
    if (!best) return null;
    const role = best.spot.role;
    const lines = ROLE_LINES[`${this.lay?.style}:${role}`] ?? ROLE_LINES[role] ?? ROLE_LINES.patron; // (venues) style lines first
    return { label: role, line: (r) => lines[Math.floor(r() * lines.length) % lines.length], x: best.spot.x, z: best.spot.z };
  }

  update(t: number, beat: number): void {
    const b = this.batch;
    b.begin();
    for (const n of this.active) {
      const s = n.spot;
      const p = n.pose;
      let y = s.y ?? 0;
      let x = s.x, z = s.z, yaw = s.yaw;
      switch (s.act) {
        case "sit":
        case "sauna": {
          const seat = s.seat !== undefined ? this.lay!.seats[s.seat] : undefined;
          sitPose(p, t, n.seed, seat?.y ?? 0.46, s.act === "sit" && n.style !== 2);
          if (s.act === "sauna") {
            p.torsoPitch = 0.35;
            p.shL = p.shR = 0.7;
            p.elbowL = p.elbowR = 1.3;
            p.headPitch = 0.3 + Math.sin(t * 0.3 + n.seed) * 0.1;
          }
          y = 0;
          x -= Math.sin(yaw) * -0.08;
          z -= Math.cos(yaw) * -0.08;
          break;
        }
        case "dance":
          if (this.bandPlaying && n.style !== 1) {
            // gig crowd: everyone jumps on the beat
            y += Math.max(0, Math.sin(t * Math.PI * 2 * 1.15 + n.seed)) * 0.22;
          }
          n.ox = Math.sin(t * 0.3 + n.seed) * 0.3;
          n.oz = Math.cos(t * 0.23 + n.seed * 2) * 0.3;
          x += n.ox;
          z += n.oz;
          yaw += Math.sin(t * 0.4 + n.seed) * 0.8;
          dancePose(p, t, n.seed, n.style, beat);
          break;
        case "staff":
          idlePose(p, t, 0, n.seed);
          if (Math.sin(t * 0.3 + n.seed) > 0.2) {
            // wiping the counter / plating
            p.shR = 0.9;
            p.elbowR = 1.0;
            p.armOutR = 0.1;
            p.torsoYaw = Math.sin(t * 3 + n.seed) * 0.25;
            p.torsoPitch = 0.15;
            x += Math.sin(t * 0.21 + n.seed) * 0.6 * Math.cos(yaw);
          }
          break;
        case "dj":
          idlePose(p, t, 0, n.seed);
          p.shL = 2.5;
          p.elbowL = 2.4;
          p.armOutL = 0.6;
          p.shR = 0.9 + Math.sin(t * 6) * 0.1;
          p.elbowR = 0.7;
          p.headPitch = 0.15 + beat * 0.25;
          p.crouch = 0.03 + beat * 0.04;
          break;
        case "sing":
          idlePose(p, t, 0, n.seed);
          p.shR = 1.3;
          p.elbowR = 2.1;
          p.shL = 1.2 + Math.sin(t * 1.3) * 0.5;
          p.armOutL = 0.9;
          p.elbowL = 0.3;
          p.headPitch = -0.25;
          p.torsoRoll = Math.sin(t * 1.7) * 0.15;
          drunkOverlay(p, 0.5, t, n.seed);
          break;
        case "mic":
        case "guitar":
        case "bass":
        case "drums":
        case "keys":
          bandPose(p, s.act, t, n.seed, beat, this.bandPlaying);
          if (s.act === "drums") {
            x -= Math.sin(yaw) * -0.08;
            z -= Math.cos(yaw) * -0.08;
          }
          break;
        case "queue":
          idlePose(p, t, 2, n.seed);
          p.legOutL = p.legOutR = -0.1; // legs crossed: needs to go
          p.crouch += Math.abs(Math.sin(t * 5 + n.seed)) * 0.02;
          p.headYaw = Math.sin(t * 0.8 + n.seed) * 0.6;
          break;
        case "drink":
          idlePose(p, t, 1, n.seed);
          break;
        case "talk":
          idlePose(p, t, 0, n.seed);
          break;
        case "phone":
          idlePose(p, t, 4, n.seed);
          break;
        case "steam":
          idlePose(p, t, 3, n.seed);
          p.headPitch = -0.3;
          break;
        default:
          idlePose(p, t, n.spot.role === "bouncer" ? 2 : 3, n.seed);
      }
      if (this.npcGame) {
        // (bargames)
        const d = this.gd;
        d.x = x; d.y = y; d.z = z; d.yaw = yaw;
        this.npcGame(s.role, p, d);
        x = d.x; y = d.y; z = d.z; yaw = d.yaw;
      }
      if (this.npcFight) {
        // (barfight)
        const d = this.gd;
        d.x = x; d.y = y; d.z = z; d.yaw = yaw;
        this.npcFight(s, p, d, t, n.look);
        x = d.x; y = d.y; z = d.z; yaw = d.yaw;
      }
      b.add(x, y, z, yaw, p, n.look, 0);
    }
    b.end();
  }

  /**
   * Player character. anim: current one-shot animation ("" = none) with elapsed time.
   */
  updatePlayer(x: number, y: number, z: number, yaw: number, speed: number, walkPhase: number, seatY: number | null, seatType: string | null, intox: number, t: number, beat: number, anim: string, at: number, hasCup: boolean): void {
    const p = this.tmp;
    let ry = y, rx = x, rz = z, ryaw = yaw;
    const drunk = intox / 100;
    if (anim === "dance") dancePose(p, t, 0.7, Math.floor(at / 3) % 3, beat);
    else if (anim === "sing") {
      idlePose(p, t, 0, 1);
      p.shR = 1.3;
      p.elbowR = 2.1;
      p.shL = 1.6 + Math.sin(t * 2) * 0.6;
      p.armOutL = 1.0;
      p.headPitch = -0.3;
      p.torsoRoll = Math.sin(t * 2.2) * 0.2;
    } else if (anim === "sleep" || (seatType === "bed" && seatY !== null)) {
      crashPose(p, 0, t, 0);
      p.armOutL = p.armOutR = 0.25;
      p.legOutL = p.legOutR = 0.05;
      p.hipL = p.hipR = 0;
      p.kneeL = p.kneeR = 0.1;
      p.headYaw = 0;
    } else if (anim === "surf") {
      // crowd-surfing: flat on your back, carried over the heads towards the stage (maybe dropped)
      crashPose(p, 0, t, 0.3);
      p.armOutL = p.armOutR = 1.2;
      p.shL = p.shR = 2.6 + Math.sin(t * 6) * 0.3;
      const k = Math.min(1, at * 2) * (at > 3.4 ? Math.max(0, 1 - (at - 3.4) * 3) : 1);
      ry = y + 1.75 * k + Math.sin(t * 7) * 0.08 * k;
      rx -= Math.sin(yaw) * at * 0.9 * k;
      rz -= Math.cos(yaw) * at * 0.9 * k;
    } else if (anim === "plunge") {
      // avanto: wind up, jump into the middle of the ice hole (pPlungeAt), bob in the water, climb back out
      idlePose(p, t, 2, 1);
      const H = this.pPlungeAt;
      const hx = H ? H.x : x, hz = H ? H.z : z;
      const dx = hx - x, dz = hz - z;
      if (Math.hypot(dx, dz) > 0.05) ryaw = Math.atan2(-dx, -dz); // forward = (-sin, -cos): face the hole
      const T0 = 0.3, T1 = 0.8, T2 = 1.05, T3 = 2.6, T4 = 3.4;
      const DEEP = 1.3;
      if (at < T0) {
        p.crouch = 0.18 * (at / T0);
        p.kneeL = p.kneeR = 0.6 * (at / T0);
        p.shL = p.shR = -0.5;
      } else if (at < T1) {
        const u = (at - T0) / (T1 - T0);
        rx = x + dx * u;
        rz = z + dz * u;
        ry = y + Math.sin(u * Math.PI) * 0.7 - u * 0.35;
        p.kneeL = p.kneeR = 0.9 * Math.sin(u * Math.PI);
        p.hipL = p.hipR = 0.8 * Math.sin(u * Math.PI);
        p.shL = p.shR = 2.8;
      } else if (at < T3) {
        rx = hx;
        rz = hz;
        const u = Math.min(1, (at - T1) / (T2 - T1));
        ry = y - 0.35 - (DEEP - 0.35) * u + (at > T2 ? Math.sin((at - T2) * 5) * 0.06 : 0);
        p.shL = p.shR = 2.6 + Math.sin(t * 14) * 0.4;
        p.armOutL = p.armOutR = 0.6;
        p.expr = 1; // the scream
      } else {
        // climb back out towards where we jumped from (the ladder side)
        // haul up inside the hole first, then step out onto the ice
        const u = Math.min(1, (at - T3) / (T4 - T3));
        const k = Math.max(0, (u - 0.35) / 0.65);
        rx = hx - dx * k;
        rz = hz - dz * k;
        ry = y - DEEP * Math.max(0, 1 - u / 0.6);
        if (Math.hypot(dx, dz) > 0.05) ryaw = Math.atan2(dx, dz);
        p.shL = p.shR = 1.6;
        p.elbowL = p.elbowR = 0.6;
        p.torsoPitch = 0.4 * (1 - u);
      }
    } else if (anim === "loyly") {
      idlePose(p, t, 0, 1);
      const k = Math.min(1, at * 2);
      p.shR = 1.0 + Math.sin(Math.min(Math.PI, at * 4)) * 0.8;
      p.elbowR = 0.4;
      p.torsoPitch = 0.2 * k;
    } else if (seatY !== null) {
      sitPose(p, t, 0.3, seatY, hasCup);
      rx -= Math.sin(yaw) * -0.08;
      rz -= Math.cos(yaw) * -0.08;
      ry = y - seatY; // y passed in = seat height; feet go to the floor
      if (seatType === "bench" && y > 0.8) ry = y - seatY;
    } else if (speed > 0.25) {
      walkPose(p, walkPhase, speed);
      if (hasCup) {
        // carrying a drink through the room
        p.cup = true;
        p.shR = 0.35;
        p.elbowR = 1.5;
        p.armOutR = 0.22;
      }
    } else {
      idlePose(p, t, hasCup ? 1 : drunk > 0.4 ? 3 : 0, 1.3);
      if (anim === "drink") {
        const s = Math.sin(Math.min(Math.PI, at * 1.6));
        p.cup = true;
        p.shR = 0.4 + s * 1.0;
        p.elbowR = 1.5 + s * 0.8;
        p.headPitch = -s * 0.4;
      }
    }
    if (anim === "eat" && speed <= 0.25) eatOverlay(p, at); // (venues)
    if (anim !== "sleep" && seatType !== "bed") drunkOverlay(p, Math.max(0, drunk - 0.2) * 1.2, t, 0.7);
    if (this.pHold && seatY === null && !anim) this.pHold(p);
    if (this.pOverlay && seatY === null && !anim) this.pOverlay(p);
    if (this.pGame) {
      // (bargames)
      const d = this.gd;
      d.x = rx; d.y = ry; d.z = rz; d.yaw = ryaw;
      this.pGame(p, d);
      rx = d.x; ry = d.y; rz = d.z; ryaw = d.yaw;
    }
    let snap = false;
    if (this.pFight) {
      // (barfight)
      const d = this.gd;
      d.x = rx; d.y = ry; d.z = rz; d.yaw = ryaw;
      snap = this.pFight(p, d, t, this.pLook);
      rx = d.x; ry = d.y; rz = d.z; ryaw = d.yaw;
    }
    // smooth
    const cur = this.pPose as unknown as Record<string, number | boolean>;
    const tgt = p as unknown as Record<string, number | boolean>;
    for (const k of Object.keys(tgt)) {
      const v = tgt[k];
      if (typeof v === "number") cur[k] = snap ? v : (cur[k] as number) + (v - (cur[k] as number)) * 0.35;
      else cur[k] = v;
    }
    this.pDrawn.x = rx;
    this.pDrawn.y = ry;
    this.pDrawn.z = rz;
    this.pDrawn.yaw = ryaw;
    this.playerBatch.begin();
    this.playerBatch.add(rx, ry, rz, ryaw, this.pPose, this.pBare ? bareLook(this.pLook) : this.pLook, 0);
    this.playerBatch.end();
  }
}
