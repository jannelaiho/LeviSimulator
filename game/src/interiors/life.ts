import { BENCH_BUILDER } from "./knots";
import { wx } from "../weather/state";
import * as THREE from "three";
import { CharacterBatch, HIP_H, newPose, NUMERIC_POSE_KEYS, type BlendPose, type Look, type Pose } from "../npc/rig";
import { FARM, SHOULDER_Y, TORSO_Y, UARM } from "../npc/skeleton";
import { mixPose } from "../npc/mixPose";
import { STEP_KEYS } from "../player/poseKeys";
import { benchLegs, SEAT_FRONT, SEAT_HIP } from "../player/sit";
import { SEAT_H_MAX } from "../world/seats";
import { clearHeld } from "../hands/pose";
import type { Settle } from "../player/settle";
import { bandPose, DRUM_BACK, DRUM_SEAT, djPose, djStep, Guitar, singPose, stageLook } from "./band";
import { type Station, staffAside, staffLook, staffPose, stationOf } from "./staff";
import { roomBusy } from "../hands/timing";
import { CROSSED, setArms } from "../npc/arms";
import { angleTo, lookAside, speak, takePart } from "../npc/converse";
import { drunkOverlay, idlePose, seatedPose, walkPose, crashPose, stridePhase, type Sway } from "../npc/anim";
import { bareLook, makeLook, playerLook } from "../npc/look";
import { shirtLook } from "../npc/shirt";
import { clapPose, dancePose, danceSway, OWN_DANCES, SILENT_BPM } from "./dance";
import { Rng } from "../npc/rng";
import { lateHour } from "./arrival";
import { soupQueue } from "../peasoup/rules";
import { eveBustle } from "../season/christmasEve";
import { quality } from "../render/quality";
import type { Collider, InteriorKind, InteriorLayout, Rect, Seat, Spot, SpotAct } from "./layout";
import { BAND_ROLES, gigOn } from "../../../places/levi/content/interiors/band";
import { FEAT } from "../npc/rig";
import type { ClubConcept } from "../sim/clubs";
import { smooth01 } from "../math.ts";
import { alongWay, type Way, wayBack, WaysOut } from "./wayOut";
import { comeBack, GUEST_M, PASS_M, Passers, sidewaysSteps, stepAside, walkRound } from "./stepAside";

function clubOccupancy(c: ClubConcept, hour: number, o: number): number {
  const h = ((hour % 24) + 24) % 24;
  if (c === "lodge") return h >= 15 && h < 19 ? 1 : h >= 19 && h < 22 ? 0.6 : o;
  if (c === "techno") return h >= 23 || h < 3.5 ? 1 : h >= 22 ? 0.6 : Math.min(o, 0.15);
  return o;
}

/** How busy a place is (0..1) by kind and game hour. Après 15-18, night 22-03. */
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
      return h >= 16.5 && h < 20.5 ? 0.9 : h >= 20.5 && h < 23 ? 0.6 : h >= 14 && h < 16.5 ? 0.45 : h >= 11 && h < 14 ? 0.25 : h >= 23 || h < 1.5 ? 0.3 : 0.1;
    case "shop":
    case "rental":
      return h >= 9 && h < 18 ? 0.7 : 0.2;
    case "cabin":
      return 1;
  }
}

export const bustle = (kind: InteriorKind, hour: number): number => occupancy(kind, hour) * (wx.season.christmasEve ? eveBustle(hour * 60) : 1);

const C = (h: string) => new THREE.Color(h);
const STAFF_SHIRT = [C("#111111"), C("#f2f2f2"), C("#2a2a2a"), C("#7a1f2a")];
function lookFor(r: Rng, outfit: Spot["outfit"]): Look {
  const base = makeLook(r, outfit === "ski" ? "ski" : outfit === "local" ? "local" : "street");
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
    return bareLook(look);
  } else if (outfit === "haalari" || outfit === "black" || outfit === "glam" || outfit === "retro") {
    return clubLook(r, outfit, look);
  }
  return look;
}

const HAALARI = ["#e8412c", "#ff7a1a", "#ffd23a", "#2fb3e8", "#1d5fd6", "#3ac46a", "#c42a7a", "#7a3ad6", "#f2f2f2", "#16a6a0", "#ff4f8b", "#1a1a1a"].map(C);
const TEES = ["#f2f2f2", "#111111", "#2a2a2a", "#f2f2f2"].map(C);
const RETRO = ["#ff2fae", "#2fe6ff", "#ffd23a", "#7a3aff", "#36ff7a", "#ff6a2a"].map(C);
const GLAM = ["#111111", "#1a1a1a", "#c9a456", "#6e2430", "#1d2433", "#4a0a24"].map(C);
function clubLook(r: Rng, outfit: "haalari" | "black" | "glam" | "retro", base: Look): Look {
  const look: Look = { ...shirtLook(base) };
  if (outfit === "haalari") {
    look.pants = r.pick(HAALARI);
    look.jacket = r.chance(0.3) ? look.pants : r.pick(TEES);
    look.accent = look.pants;
    look.scarf = look.jacket;
    look.feat = ((look.feat ?? 0) | FEAT.STICKERS) & ~FEAT.TWO_TONE;
    look.bulk = 0.95;
  } else if (outfit === "black") {
    const k = C("#0c0c0e");
    look.jacket = r.chance(0.2) ? C("#1c1c20") : k;
    look.pants = k;
    look.scarf = k;
    look.accent = k;
    look.boot = C("#111111");
    look.feat = (look.feat ?? 0) & ~(FEAT.TWO_TONE | FEAT.STICKERS | FEAT.STRIPE);
    look.bulk = 0.9;
  } else if (outfit === "glam") {
    look.jacket = r.pick(GLAM);
    look.pants = C("#0e0e10");
    look.scarf = r.chance(0.5) ? C("#c9a456") : look.jacket;
    look.accent = C("#c9a456");
    look.bulk = 0.9;
  } else {
    look.jacket = r.pick(RETRO);
    look.accent = C("#f2f2f2");
    look.pants = r.chance(0.5) ? r.pick(RETRO) : C("#1a1a2a");
    look.scarf = look.jacket;
    look.feat = (look.feat ?? 0) | FEAT.TWO_TONE | FEAT.STRIPE;
    look.bulk = 0.98;
  }
  return look;
}

function builderLook(): Look {
  const base = makeLook(new Rng(1952), "local", "pensioner");
  return bareLook({
    ...base,
    skin: C("#f4dccc"),
    hair: C("#d6d4d0"),
    feat: FEAT.HAIR | FEAT.BEARD | FEAT.MUSTACHE,
    mouth: FEAT.FLAT,
    scale: 0.98,
    stoop: 0.15,
  });
}

function guestLook(lay: InteriorLayout, spot: Spot, i: number, r: Rng): Look {
  const look = lookFor(r, spot.outfit);
  if (BAND_ROLES.has(spot.role) || spot.act === "dj") return stageLook(look);
  if (spot.act === "staff" && spot.outfit !== "local") return staffLook(look, spot.role);
  if (spot.role === BENCH_BUILDER) return builderLook();
  return lay.kind === "sauna" && spot.outfit !== "staff" ? bareLook(look) : coatOff(lay, spot, i, look);
}

function coatOff(lay: InteriorLayout, spot: Spot, i: number, look: Look): Look {
  if (lay.kind !== "club" || (spot.outfit !== "street" && spot.outfit !== "ski")) return look;
  return (Math.imul(i + 7, 2654435761) >>> 0) % 100 < 55 ? shirtLook(look) : look;
}

const mix = (a: number, b: number, k: number): number => a + (b - a) * k;

const WRIST_OVER_THIGH = 0.12;

/** Puts one wrist on the thigh, `reach` metres from the hip. */
function handOnThigh(p: Pose, stoop: number, left: boolean, reach: number): void {
  const lean = p.torsoPitch + stoop;
  const hip = left ? p.hipL : p.hipR;
  const ahead = reach * Math.sin(hip) - SHOULDER_Y * Math.sin(lean);
  const down = TORSO_Y + SHOULDER_Y * Math.cos(lean) + reach * Math.cos(hip) - WRIST_OVER_THIGH;
  const d = Math.min(UARM + FARM - 0.005, Math.hypot(ahead, down));
  const bend = Math.PI - Math.acos((UARM * UARM + FARM * FARM - d * d) / (2 * UARM * FARM));
  const sh = Math.atan2(ahead, down) - Math.acos((UARM * UARM + d * d - FARM * FARM) / (2 * UARM * d)) + lean;
  if (left) {
    p.shL = sh;
    p.elbowL = bend;
  } else {
    p.shR = sh;
    p.elbowR = bend;
  }
}

const BENT = 0;
const PROPPED = 2;

function saunaPose(p: Pose, t: number, seed: number, stoop: number, way: number): void {
  const breath = Math.sin(t * 0.9 + seed) * 0.02;
  p.headYaw *= 0.5;
  if (way === BENT) {
    p.torsoPitch = 0.75 - stoop + breath;
    const kneesLower = (SEAT_HIP - p.hipL) / 3;
    p.shL = 1.12 + breath - kneesLower;
    p.shR = 1.16 + breath - kneesLower;
    p.elbowL = 0.6;
    p.elbowR = 0.7;
    p.armOutL = p.armOutR = 0;
    p.twistL = p.twistR = 0.35;
    p.headPitch = -0.25 + Math.sin(t * 0.3 + seed) * 0.12;
    return;
  }
  p.torsoPitch = way === PROPPED ? -0.18 + breath : 0.12 + breath;
  p.headPitch = (way === PROPPED ? -0.12 : 0.18) + Math.sin(t * 0.3 + seed) * 0.1;
  handOnThigh(p, stoop, true, 0.3);
  handOnThigh(p, stoop, false, 0.25);
  if (way !== PROPPED) return;
  p.shR = p.torsoPitch + stoop - 0.5;
  p.elbowR = 0.08;
  p.armOutR = 0.3;
}

export type PlayerHand = (p: Pose, yaw: number, turn: boolean, sway: Readonly<Sway> | null) => void;

function throwLoyly(p: Pose, at: number, lean: number): void {
  p.shR = 1.0 + Math.sin(Math.min(Math.PI, at * 4)) * 0.8;
  p.elbowR = 0.4;
  p.cup = false;
  if (lean) p.torsoPitch = lean * Math.min(1, at * 2);
}

/** Sits somebody on a seat of a room; draw them `seat.feet` over the floor and `sitForward` in front of it. */
export function sitOn(p: Pose, t: number, seed: number, seat: Seat | null | undefined, drink: boolean, look: Look): Pose {
  const h = (seat?.y ?? 0.46) - (seat?.feet ?? 0);
  sitPose(p, t, seed, h, drink);
  const forward = sitForward(seat);
  const room = (seat?.legroom ?? Infinity) - forward;
  const swayL = 0.5 + 0.5 * Math.sin(t * 0.9 + seed);
  const swayR = 0.5 + 0.5 * Math.sin(t * 0.9 + seed + 1.3);
  if (h <= SEAT_H_MAX) benchLegs(p, h, look.scale, swayL, swayR, room, SEAT_FRONT - forward);
  else p.kneeL = p.kneeR = 1.71 + (look.scale - 1) * (look.scale > 1 ? 1.4 : 0.5);
  const stoop = look.stoop ?? 0;
  if (seat?.lauteet !== undefined && !drink) saunaPose(p, t, seed, stoop, seat.lauteet);
  else {
    handOnThigh(p, stoop, true, 0.3);
    if (!drink) sitWay(p, t, stoop, seed, h <= SEAT_H_MAX ? room : 0);
  }
  return p;
}

const ELBOW_ON_KNEE_M = 0.9;

/** What the hands of somebody sitting without a drink do: on the thighs, together in the lap, folded, or elbows on the knees. */
function sitWay(p: Pose, t: number, stoop: number, seed: number, room: number): void {
  const way = Math.floor(Math.abs(seed) * 13.7) % 5;
  if (way === 1) {
    handOnThigh(p, stoop, true, 0.2);
    handOnThigh(p, stoop, false, 0.24);
    p.twistL = p.twistR = 0.75;
    p.armOutL = p.armOutR = 0.02;
  } else if (way === 2) {
    p.torsoPitch -= 0.05;
    setArms(p, CROSSED, 1);
  } else if (way === 3 && room > ELBOW_ON_KNEE_M) saunaPose(p, t, seed, stoop, BENT);
  else handOnThigh(p, stoop, false, 0.26);
}

/** Metres in front of the middle of the seat: a chair has a back, and a padded jacket needs room before it. */
export const sitForward = (seat: Pick<Seat, "type" | "ahead"> | null | undefined): number =>
  seat?.ahead ?? (seat?.type === "chair" || seat?.type === "armchair" ? 0.05 : -0.08);

export function sitPose(p: Pose, t: number, seed: number, seatY: number, drink: boolean): Pose {
  seatedPose(p, t, seed, false);
  p.crouch = HIP_H - seatY - 0.1;
  p.footPitch = 0;
  if (seatY > 0.65) {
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
  dx?: number;
  dy?: number;
  dz?: number;
  walk?: CrowdWalk;
  /** what a member of staff works at */
  station: Station | null;
  /** where and how they were drawn when they last sat down, got up, set off or arrived */
  was: BlendPose;
  wasX: number;
  wasY: number;
  wasZ: number;
  wasYaw: number;
  wasT: number;
  moving: Moving;
  mood: Mood;
  playing: boolean;
  guitar?: Guitar;
  drinks: boolean;
  dyaw: number;
  /** the guests they stand or sit with, themselves included, and their place among them */
  circle: Npc[] | null;
  place: number;
  readonly x: number;
  readonly z: number;
  /** metres they stepped out of somebody's way */
  asideX: number;
  asideZ: number;
  asideStep: number;
  /** until when they listen to the player who spoke to them */
  heedT: number;
}

interface CrowdWalk {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  way: Way;
  len: number;
  t0: number;
  out: boolean;
  done?: boolean;
}

const ROLE_LINES: Record<string, string[]> = {
  bartender: ["\"Another one? I'm not judging. I'm counting.\"", '"We have three beers: cold, colder and Lapin Kultsi."'],
  regular: [
    '"I\'ve been on this stool since 1987."',
    '"Skiing? No. I come here for the après. Twenty years."',
    "\"Don't sit there. That's Pekka's spot. Pekka is in Thailand.\"",
  ],
  skier: ['"Nobody saw my run. It was incredible."', '"My legs are made of lingonberry jam now."', '"Black run tomorrow. Probably."'],
  dancer: [
    '"WOOO! I CAN\'T HEAR YOU! THIS IS MY SONG!"',
    '"Dance in ski boots, they said. It\'ll be fun, they said."',
    '"I lost my friends three songs ago. You\'re my friend now."',
  ],
  local: ['"You call this winter? Spring is coming."', '"Tourists. They wear six layers."'],
  patron: ['"The reindeer stew is incredible. Sorry, Rudolph."', '"Is it night? It\'s always night."'],
  singer: ['"♪ It\'s the final countdooown ♪"', '"Next song: a Finnish tango. Nobody will survive."'],
  clubber: ['"WHAT?"', '"Have you seen my glove? It\'s the left one. And the right one."', "\"The DJ is my cousin's ex-boyfriend's dentist.\""],
  DJ: ['"Requests? Sure. *continues playing the same beat*"', '"This next one goes out to the people still wearing ski boots."'],
  bouncer: ['"You are a VIP: a Very Intoxicated Person. Still no."', '"Move along, snowflake."'],
  VIP: ['"Very Important Pensioners. Retired dentists from Espoo."'],
  "toilet queue": [
    '"Don\'t even think about jumping the queue."',
    '"He\'s been in there for 40 minutes. We think he lives there now."',
    '"*crosses legs harder*"',
  ],
  "soup queue": [
    '"The soup is the same every week. That is why I come."',
    '"I take a small one. Then I take another small one."',
    '"On Thursdays I book nothing indoors for the afternoon."',
    '"You go in the soup or on the edge? Think before you answer."',
  ],
  chef: ['"YES CHEF! (I am the chef.)"', '"The secret ingredient is butter. And more butter."'],
  waiter: ['"Table for one? Or for one and your hangover?"'],
  barista: ['"Oat milk? We have reindeer milk. Kidding. Probably."'],
  "hungry skier": ['"I would fight a bear for a burger right now."'],
  receptionist: ['"Checkout is at 11. Your dignity checked out yesterday."'],
  "hotel guest": ['"The sauna on our floor is broken. I want half my money back."', '"Have you seen the northern lights? I\'ve seen a postcard."'],
  "sauna-goer": ['"More löyly. MORE."', '"Are you going in the avanto? Coward."'],
  [BENCH_BUILDER]: [
    '"Thirty winters, and the benches are like new."',
    '"Alder stays cool. Pine burns you. Everybody learns it once."',
    '"People keep asking about knots. I don\'t follow."',
  ],
  "steaming Finn": ['"Water is +1 °C. Practically a jacuzzi."', '"Ahhhh. Now I can feel my soul again."'],
  "rental clerk": ['"Boot size? Doesn\'t matter, we only have 38 and 47."'],
  cashier: ['"Salmiakki? That\'s on the house. Nobody else buys it."'],
  shopper: ['"Where are the normal sweets? This is all salty liquorice!"', '"Lonkero, rye bread, sausage. Dinner of champions."'],
  "band singer": ['"Autographs are €5, selfies €10, hugs free."', "\"I wrote 'Levi Levi Levi' on a chairlift. It took the whole ride.\""],
  guitarist: ["*plays a solo at you personally*", '"Three chords and the truth. Mostly three chords."'],
  bassist: ['"Nobody notices the bass player. Thanks for noticing."', "*nods to the beat. Says nothing.*"],
  drummer: ["\"WHAT? I CAN'T HEAR YOU! I'M THE DRUMMER!\"", "*twirls a stick, drops it, pretends that was the plan*"],
  keyboardist: ["\"This keyboard has a 'humppa' button. I'm not allowed to press it. Yet.\""],
  "arm wrestler": ["\"Arm wrestle? Sit. Or don't. I've been here since 1994.\"", "*cracks knuckles one at a time. It takes a while.*"],
  "darts local": ['"301, straight out. Loser buys the next round and tells nobody."', '"I aim at the 20. Sometimes the 20 moves."'],
  friend: [
    '"You found it! Most people get lost at the third reindeer."',
    '"Sauna in ten minutes. Then regret."',
    '"Teemu is 30! ...Teemu is asleep."',
    '"Have a sausage. Have two. It\'s a mökki law."',
  ],
  "coat check": ['"€3. Number 666. Nobody finds anything here after 2 a.m."', '"Is that a jacket or a sleeping bag? Either way, €3."'],
  "lobby bartender": [
    '"A lakka by the fire? My grandmother has one every night. She is 100."',
    '"The fireplace is real. The bear by the lift is also real. Was."',
  ],
  "apres:bartender": [
    '"Beer, lonkero or a shot ski? Wrong, the answer is all three."',
    '"Boots stay on. Dignity comes off."',
    "\"Happy hour till six. Then it's just 'hour'.\"",
  ],
  "apres:regular": ['"I skied once. In 2004."', "\"When the band plays 'Levi Levi Levi', everybody stands on the benches.\""],
  "pub:bartender": [
    '"Eight taps. One is for tourists. Guess which."',
    '"Darts are in the back. Kalevi has been winning since 1998."',
    '"The stout pairs well with silence."',
  ],
  "pub:local": ["*raises his stout one centimetre.*", "\"Pub quiz on Thursday. The answer is always 'the same president'.\""],
  "pub:regular": ['"This booth has my shape in it."', '"Try the Kaamos IPA. It tastes like the dark."'],
  "karaoke:bartender": [
    '"I\'ve heard the song from the ship film 14 times tonight. My heart will not."',
    '"Liquid courage at the bar, song book on the sofa table."',
  ],
  "karaoke:singer": ['"♪ Levi, Levi, oi Levi, the snow is in my shoes ♪" (It\'s an original.)', '"I\'m warming up. This IS the warm-up."'],
  "karaoke:patron": ['"Who keeps choosing tango? Show yourself."', '"A free shot for 90 points. Nobody has ever got 90 points."'],
  "disco:clubber": [
    '"Our overalls are orange. Our sauna is orange. Our future is orange."',
    '"Seventeen badges on my haalarit. This one is for surviving Wappu."',
    '"Like in a film! Which film? ALL OF THEM!"',
  ],
  "disco:dancer": [
    '"POINT AT THE BALL! POINT AT THE BALL!"',
    '"Is this song from 1994 or did they write it yesterday?"',
    '"I lost the dance-off to a guy in a tracksuit. Twice."',
  ],
  "disco:bartender": ['"Student beer: four euros. Student dignity: free."', '"The floor is sticky on purpose. It\'s called grip."'],
  "disco:DJ": ['"Next up: the 1997 remix of the 1994 remix."', '"Requests? Sure. Is it eurodance? Then yes."'],
  "disco:singer": ['"♪ Porsas, Porsas, dance all niiight ♪"', '"This karaoke has no screen delay. I still miss every line."'],
  "techno:dancer": ["*nods. Has not stopped since 23:14.*", '"Shh. The drop is in four minutes."', "*eyes closed* \"I'm not dancing. I'm being danced.\""],
  "techno:clubber": ['"Phones away. The sticker on your camera is a lifestyle."', '"Who is the DJ? Nobody knows. That\'s the point."'],
  "techno:bartender": ["*points at the water tap* *points at you* *nods*", '"Mate-Pakkanen. Trust the process."'],
  "techno:DJ": ["*does not look up*", "*adjusts one knob by one millimetre. The crowd screams.*"],
  "techno:bouncer": ["\"Black is the dress code. Your jacket is 'tangerine'.\"", '"VIP is bottle service. €120. The rope has opinions."'],
  "techno:VIP": ['"A booth, a magnum, and we still can\'t hear each other."', '"In the mirror ceiling I can see my own bald spot dancing."'],
  "lodge:skier": [
    '"Boots on, bench under my feet. Perfect evening."',
    '"Somebody ring the bell! I\'m not rich, but somebody is!"',
    '"Have you been in the ice bar? My eyebrows are still frozen."',
  ],
  "lodge:dancer": ['"HUMPPA! HOUSE! HUMPPA-HOUSE!"', '"Dancing on the bench is allowed. Falling off it is tradition."'],
  "lodge:bartender": ["\"Bell's for rounds. Ring it by accident and you're still paying.\"", '"Tuolihissi: like a chairlift with a blanket."'],
  "lodge:DJ": ['"Best booth on the fell. It even sways when the bass hits."', '"Cabin number seven. Lifted me up in 1987, been here ever since."'],
  "lodge:ice bartender": ['"The glasses are ice, the bar is ice, I am mostly ice."', '"The luge shot: kossu down a slide of ice. Open wide."'],
  "club:bartender": ['"WHAT? VODKA-PATTERI? OK!"', '"THE GREEN LASERS ARE NEW! THE CEILING IS NOT!"'],
  "lappish:waiter": [
    '"Salmon soup, sautéed reindeer or the char. All three is also a correct answer."',
    '"Leipäjuusto squeaks. If it doesn\'t squeak, send it back."',
  ],
  "lappish:chef": ['"Butter, reindeer, lingonberry. Repeat until spring."', '"My uncle caught the char this morning. With a stick."'],
  "lappish:patron": ['"The reindeer is incredible. Sorry, Rudolph."', '"Cloudberry jam on cheese. My doctor says no."'],
  "seafood:waiter": ['"The crab is priced by the leg. You are priced by the bib."', '"Muikku: you eat the heads. That\'s where the courage is."'],
  "seafood:chef": ['"Salmon on a plank, plank by the fire, fire by me. Simple."'],
  "asian:waiter": ['"Ramen with reindeer. The reindeer did not consent to the fusion."', '"Forks are on request. Shame is free."'],
  "asian:chef": ['"The secret of the broth: 14 hours and one very patient reindeer."'],
  "fastfood:chef": ['"Makkaraperunat, kebab or pizza? It\'s past midnight: the answer is yes."', '"Garlic sauce? Of course garlic sauce."'],
  "fastfood:waiter": ["\"Number 47! Anyone? It's a pizza with reindeer, it won't wait.\"", '"Sit anywhere. The booth with the ski pole stuck in it is taken."'],
  "fastfood:hungry skier": ['"I need a kebab the size of a snowmobile."', '"Is it breakfast or dinner? Yes."'],
  "kiosk:chef": ['"Atomi is two sausages inside a meat pie. Science."', '"Coffee\'s been on since Tuesday."'],
  "kiosk:waiter": ['"Pump number? No? Just the slot machine then."', '"Motor oil and salmiakki. Breakfast, then."'],
  "kiosk:local": ['"This machine owes me €4,000. I\'m just collecting."', "*stares at the slot machine like it insulted his mother*"],
  "cafe:barista": ['"The korvapuusti is fresh. You can tell by the queue."', '"Refills are free. We\'ll judge silently from the fourth."'],
};

/** seconds between people leaving / arriving out of view, while seen (after CHURN_FORCE s), and the wait */
const CHURN_STEP = 0.35,
  CHURN_STEP_SEEN = 0.9,
  CHURN_FORCE = 40;
/** Metres within which people indoors get the body with all its detail. */
export const fullBodyRange = (): number => (quality.tier === "low" ? 5 : 14);
const WALK_V = 1.3,
  WAVE_T = 0.9,
  SETTLE_S = 0.5,
  /** seconds between two people in the doorway */
  DOOR_GAP_S = 0.9;
/** A code, a switch or a sum that belongs to its own pose: these do not blend. */
const UNBLENDED = new Set<string>(["held", "heldTilt", "expr", "cig", "cigPuff", "rest", "restArms", ...STEP_KEYS]);
const BLENDED = NUMERIC_POSE_KEYS.filter((k) => !UNBLENDED.has(k));
/** How much of the way to its new pose a player's body goes in a frame. */
export const POSE_EASE = 0.35;
type Mood = "dance" | "clap" | "wait";
type Moving = "still" | "waving" | "walking";
const movingNow = (w: CrowdWalk | undefined, t: number): Moving => (!w ? "still" : w.out && t - w.t0 < WAVE_T ? "waving" : "walking");

const doorTime = (w: CrowdWalk): number => (w.out ? w.t0 + WAVE_T + w.len / WALK_V : w.t0);

/** On a stage or balcony: nobody walks there from the door. */
const raised = (s: Spot): boolean => (s.y ?? 0) > 0.35;
const TURN_RPS = 7;
const BODY_LENS_M = 0.32;
/** How far down their way somebody walking looks, so that they round its corners. */
const AHEAD_M = 0.5;
const goneOf = (w: CrowdWalk, t: number): number => Math.min(w.len, Math.max(0, t - w.t0 - (w.out ? WAVE_T : 0)) * WALK_V);
function crowdWalk(way: Way, t0: number, out: boolean): CrowdWalk {
  const from = way[0],
    to = way[way.length - 1];
  return { x0: from.x, z0: from.z, x1: to.x, z1: to.z, way, len: to.at, t0, out };
}

const ROOM_TOUCH = 0.5;
export function roomGroups(rooms: readonly Rect[]): number[] {
  const g = rooms.map((_, i) => i);
  const root = (i: number): number => (g[i] === i ? i : (g[i] = root(g[i])));
  for (let i = 0; i < rooms.length; i++)
    for (let j = i + 1; j < rooms.length; j++) {
      const a = rooms[i],
        b = rooms[j];
      const gap = Math.max(a.x0 - b.x1, b.x0 - a.x1, a.z0 - b.z1, b.z0 - a.z1);
      if (gap <= ROOM_TOUCH) g[root(i)] = root(j);
    }
  return g.map((_, i) => root(i));
}

const TALKING = new Set<SpotAct>(["sit", "drink", "talk", "queue", "phone", "stand"]);
const MAKES_WAY = new Set<SpotAct>(["dance", "drink", "talk", "phone", "queue", "stand"]);
const COMPANY = new Set<SpotAct>(["sit", "drink", "talk"]);
const QUEUEING = [5, 2, 5, 4] as const;
const COMPANY_M = 1.8;
const COMPANY_MAX = 6;
const HEED_S = 5;
/** Beyond this far round from straight ahead (radians) somebody has their back to another. */
const TURNED_AWAY = 1.9;

const facing = (a: Npc, b: Npc): boolean => Math.abs(angleTo(b, a.x, a.z, a.spot.yaw)) < TURNED_AWAY;
const together = (a: Npc, b: Npc): boolean => Math.hypot(a.x - b.x, a.z - b.z) < COMPANY_M && facing(a, b) && facing(b, a);

/** Guests near each other who do not turn their backs talk together. */
function circlesOf(active: readonly Npc[]): Map<Npc, Npc[]> {
  const guests = active.filter((n) => !n.walk && COMPANY.has(n.spot.act));
  const circles = new Map<Npc, Npc[]>();
  for (const n of guests) {
    if (circles.has(n)) continue;
    const circle = [n];
    for (const o of guests) if (o !== n && !circles.has(o) && circle.length < COMPANY_MAX && circle.every((c) => together(c, o))) circle.push(o);
    if (circle.length > 1) for (const c of circle) circles.set(c, circle);
  }
  return circles;
}
const sameCircle = (a: Npc[] | null, b: Npc[] | null): boolean => a === b || (!!a && !!b && a.length === b.length && a.every((n, i) => n === b[i]));

export class InteriorLife {
  readonly batch = new CharacterBatch(72, "interior-npcs");
  readonly playerBatch = new CharacterBatch(1, "interior-player");
  private lay: InteriorLayout | null = null;
  private npcs: Npc[] = [];
  lookForRole(role: string): Look | null {
    return this.npcs.find((n) => n.spot.role === role)?.look ?? null;
  }
  private active: Npc[] = [];
  private occ = -1;
  private arrived = false;
  // looking at them (after CHURN_FORCE s it stops waiting), and never someone drawn away from their spot (a shot
  private viewOk = false;
  private readonly viewPos = new THREE.Vector3();
  private col: Collider | null = null;
  private ways: WaysOut | null = null;
  private readonly wayOf = new Map<Spot, Way | null>();
  private readonly passers = new Passers();
  /** the passers, the guests who walk and those who step aside */
  private readonly inMotion = new Passers();
  private readonly ahead = { x: 0, z: 0 };
  private readonly here = { x: 0, z: 0 };
  private roomGroup: number[] = [];
  private playerGroup = -1;
  private want: Set<Npc> | null = null;
  private churnT = 0;
  private churnWait = 0;
  private lastT = 0;
  private readonly frus = new THREE.Frustum();
  private readonly frusM = new THREE.Matrix4();
  private readonly frusS = new THREE.Sphere();
  pLook: Look = playerLook();
  pBare = false;
  pHidden = false;
  pPlungeAt: { x: number; z: number } | null = null;
  pOverlay: ((p: Pose) => void) | null = null;
  pHand: PlayerHand | null = null;
  pHold: ((p: Pose) => void) | null = null;
  pGame: ((p: Pose, d: { x: number; y: number; z: number; yaw: number }) => void) | null = null;
  npcGame: ((role: string, p: Pose, d: { x: number; y: number; z: number; yaw: number }) => void) | null = null;
  remoteGame: ((id: number, p: Pose) => void) | null = null;
  /** somebody standing here would hide the bar game from its camera */
  inTheWay: ((x: number, z: number) => boolean) | null = null;
  npcFight: ((spot: Spot, p: Pose, d: { x: number; y: number; z: number; yaw: number }, t: number, look: Look) => void) | null = null;
  pFight: ((p: Pose, d: { x: number; y: number; z: number; yaw: number }, t: number, look: Look) => boolean) | null = null;
  private gd = { x: 0, y: 0, z: 0, yaw: 0 };
  private pPose = newPose();
  private pAside = 0;
  readonly pDrawn = { x: 0, y: 0, z: 0, yaw: 0 };
  readonly pHead = new THREE.Vector3();
  get playerPose(): Pose {
    return this.pPose;
  }
  private tmp = newPose();
  readonly seatsTaken = new Set<number>();
  players = 1;
  readonly playerSeats = new Set<number>();
  private readonly evicted = new Set<Npc>();
  private readonly guitars: Guitar[] = [];
  bandPlaying = false;
  /** seconds since the band stopped between two songs, or -1 */
  breakS = -1;

  constructor() {
    this.batch.glow.value = 0.06;
    this.playerBatch.glow.value = 0.08;
  }

  setLayout(lay: InteriorLayout): void {
    this.lay = lay;
    const r = new Rng(lay.seed ^ 0x9e3779b9);
    this.npcs = lay.spots.map((spot, i) => ({
      spot,
      look: guestLook(lay, spot, i, r),
      seed: i * 1.37 + r.next() * 10,
      pose: newPose(),
      style: spot.dance ?? r.int(3),
      station: spot.act === "staff" ? stationOf(lay, spot) : null,
      was: newPose(),
      wasX: 0,
      wasY: 0,
      wasZ: 0,
      wasYaw: 0,
      wasT: -Infinity,
      moving: "still",
      mood: "dance",
      playing: false,
      drinks: spot.act === "dance" && i % 5 === 2 && spot.dance !== 3,
      dyaw: 0,
      circle: null,
      place: 0,
      x: spot.x,
      z: spot.z,
      asideX: 0,
      asideZ: 0,
      asideStep: 0,
      heedT: -Infinity,
    }));
    for (const g of this.guitars) g.dispose();
    this.guitars.length = 0;
    for (const n of this.npcs) {
      if (n.spot.act !== "guitar" && n.spot.act !== "bass") continue;
      n.guitar = new Guitar(n.spot.act);
      this.guitars.push(n.guitar);
      this.batch.group.add(n.guitar.group);
    }
    this.roomGroup = roomGroups(lay.rooms);
    this.playerGroup = -1;
    this.occ = -1;
    this.evicted.clear();
    this.want = null;
    this.viewOk = false;
    this.ways = null;
    this.wayOf.clear();
  }

  /** Whether a camera here would be in somebody's head or body. */
  inGuest(x: number, y: number, z: number): boolean {
    for (const n of this.active) {
      if (n.dx === undefined || n.dz === undefined) continue;
      const up = y - (n.dy ?? 0);
      if (up < 1.9 && up > 0 && Math.abs(n.dx - x) < BODY_LENS_M && Math.abs(n.dz - z) < BODY_LENS_M) return true;
    }
    return false;
  }

  /** Somebody on their feet here this frame: guests who stand in the way step aside. */
  passBy(x: number, z: number): void {
    this.passers.add(x, z, PASS_M);
  }

  setHour(hour: number): void {
    if (!this.lay) return;
    const lateFood = this.lay.style === "fastfood" || this.lay.style === "kiosk";
    const lay = this.lay;
    const occAt = (hr: number): number => {
      let q = lay.music === "arena" && gigOn(hr) ? 1 : Math.round((lateFood ? lateNight(hr) : occupancy(lay.kind, hr)) * 20) / 20;
      if (lay.concept) q = clubOccupancy(lay.concept, hr, q);
      if (q > 0 && wx.barFill !== 1) q = Math.min(1, Math.round(q * wx.barFill * 20) / 20);
      return q;
    };
    const o = occAt(hour);
    const first = this.occ < 0;
    this.occ = o;
    const h = ((hour % 24) + 24) % 24;
    const djOn = h >= 20 || h < 4 || (h >= 15 && h < 18.5);
    const want: Npc[] = this.npcs
      .filter((n) => {
        if (n.spot.role === "DJ") return djOn;
        if (n.spot.role === "singer") return o >= n.spot.p && (h >= 20 || h < 3);
        if (BAND_ROLES.has(n.spot.role)) return gigOn(h);
        if (n.spot.soup && !soupQueue(wx.season, h)) return false;
        if (n.spot.lowOff && n.spot.seat === undefined && quality.tier === "low") return false;
        return n.spot.p <= 0 || this.occAtLate(occAt, hour, n) >= n.spot.p;
      })
      .filter((n) => !this.evicted.has(n));
    this.reserveSeats(want);
    if (first) {
      this.active = want;
      this.want = null;
      this.takeSeats();
      return;
    }
    const same = want.length === this.active.length && want.every((n, i) => n === this.active[i]);
    if (same) this.want = null;
    else {
      if (!this.want) this.churnWait = 0;
      this.want = new Set(want);
    }
  }

  private occAtLate(occAt: (hour: number) => number, hour: number, n: Npc): number {
    return occAt(lateHour(this.lay!.seed, this.npcs.indexOf(n), hour));
  }

  see(cam: THREE.Camera, col?: Collider): void {
    this.col = col ?? null;
    cam.updateMatrixWorld();
    this.frus.setFromProjectionMatrix(this.frusM.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
    this.viewPos.setFromMatrixPosition(cam.matrixWorld);
    this.viewOk = true;
    this.batch.cam.copy(this.viewPos);
    this.batch.liteR2 = fullBodyRange() ** 2;
  }

  private takeSeats(): void {
    this.seatsTaken.clear();
    for (const n of this.active) if (n.spot.seat !== undefined && !n.walk?.out) this.seatsTaken.add(n.spot.seat);
    const circles = circlesOf(this.active);
    for (const n of this.npcs) {
      const circle = circles.get(n) ?? null;
      if (!sameCircle(n.circle, circle)) this.keepPose(n, this.lastT);
      n.circle = circle;
      n.place = circle?.indexOf(n) ?? 0;
    }
  }

  private reserveSeats(want: Npc[]): void {
    const lay = this.lay;
    if (!lay) return;
    const roomOf = (x: number, z: number) =>
      lay.rooms.findIndex((r) => !r.outdoor && x >= r.x0 - 0.05 && x <= r.x1 + 0.05 && z >= r.z0 - 0.05 && z <= r.z1 + 0.05);
    const total = new Map<number, number>();
    for (const st of lay.seats) if (st.type !== "bed") total.set(roomOf(st.x, st.z), (total.get(roomOf(st.x, st.z)) ?? 0) + 1);
    const used = new Map<number, number>();
    const drop = new Set<Npc>();
    const seated = want.filter((n) => n.spot.seat !== undefined && lay.seats[n.spot.seat]?.type !== "bed");
    for (const n of seated)
      if (n.spot.p <= 0) {
        const k = roomOf(n.spot.x, n.spot.z);
        used.set(k, (used.get(k) ?? 0) + 1);
      }
    const order = seated.filter((n) => n.spot.p > 0).sort((a, b) => a.spot.p - b.spot.p || this.npcs.indexOf(a) - this.npcs.indexOf(b));
    for (const n of order) {
      if (this.playerSeats.has(n.spot.seat!)) {
        drop.add(n);
        continue;
      }
      if (lay.kind !== "sauna") continue;
      const k = roomOf(n.spot.x, n.spot.z),
        tot = total.get(k) ?? 0;
      const reserve = tot <= 2 ? 1 : Math.min(tot, Math.max(2, tot <= 10 ? Math.ceil(tot / 3) : 0, this.players + 1));
      const u = used.get(k) ?? 0;
      if (u >= tot - reserve) drop.add(n);
      else used.set(k, u + 1);
    }
    if (drop.size) for (let i = want.length - 1; i >= 0; i--) if (drop.has(want[i])) want.splice(i, 1);
  }

  canMakeRoom(seat: number): boolean {
    const n = this.active.find((q) => q.spot.seat === seat && !q.walk);
    return !!n && n.spot.p > 0;
  }

  walkerNear(x: number, z: number, r: number): boolean {
    for (const n of this.active) if (n.walk && n.dx !== undefined && Math.hypot(n.dx - x, (n.dz ?? 0) - z) < r) return true;
    return false;
  }

  makeRoom(seat: number, t: number): { x: number; z: number; role: string } | null {
    const n = this.active.find((q) => q.spot.seat === seat && !q.walk);
    if (!n || n.spot.p <= 0 || !this.lay) return null;
    this.evicted.add(n);
    const s = n.spot;
    const way = this.wayOut(s);
    if (way) n.walk = crowdWalk(way, t, true);
    else this.active = this.active.filter((q) => q !== n);
    if (this.want) this.want.delete(n);
    this.takeSeats();
    return { x: s.x, z: s.z, role: s.role };
  }

  private churn(t: number): void {
    const dt = Math.max(0, Math.min(0.25, t - this.lastT));
    this.lastT = t;
    const want = this.want;
    if (!want) return;
    this.churnWait += dt;
    this.churnT -= dt;
    if (this.churnT > 0) return;
    const force = this.churnWait > CHURN_FORCE || !this.viewOk;
    const cam = this.viewOk;
    const on = new Set(this.active);
    let walking = 0;
    for (const n of this.active) if (n.walk) walking++;
    let pick: Npc | null = null,
      best = -Infinity,
      left = 0,
      searched = false,
      started = false;
    for (const n of this.npcs) {
      const isOn = on.has(n);
      if (n.walk) {
        if (n.walk.out && want.has(n)) {
          this.keepPose(n, t);
          n.walk = crowdWalk(wayBack(n.walk.way, goneOf(n.walk, t)), t, false);
        }
        continue;
      }
      if (isOn === want.has(n)) continue;
      left++;
      const s = n.spot;
      const x = isOn && n.dx !== undefined ? n.dx : s.x,
        y = isOn && n.dy !== undefined ? n.dy : (s.y ?? 0),
        z = isOn && n.dz !== undefined ? n.dz : s.z;
      if (isOn && Math.hypot(x - s.x, z - s.z) > 1.2) continue;
      const search = !raised(s) && !this.wayOf.has(s);
      if (started || (searched && search)) continue;
      searched ||= search;
      const way = this.wayOut(s);
      if (way) {
        const len = way[way.length - 1].at;
        if (!this.doorFree(t + (isOn ? WAVE_T + len / WALK_V : 0))) continue;
        if (isOn) n.walk = crowdWalk(way, t, true);
        else {
          n.walk = crowdWalk(wayBack(way, len), t, false);
          n.dx = n.dy = n.dz = undefined;
          on.add(n);
          this.active = this.npcs.filter((q) => on.has(q));
          this.takeSeats();
        }
        started = true;
        continue;
      }
      let seen = false,
        d = 0;
      if (cam) {
        this.frusS.center.set(x, y + 1, z);
        this.frusS.radius = 1.1;
        seen = this.frus.intersectsSphere(this.frusS);
        d = this.viewPos.distanceTo(this.frusS.center);
      }
      if (seen && !force) continue;
      const sc = (seen ? 0 : 1000) + d;
      if (sc > best) (best = sc), (pick = n);
    }
    if (!left && !walking) {
      this.want = null;
      return;
    }
    if (started) this.churnT = CHURN_STEP;
    if (!pick) return;
    if (on.has(pick)) on.delete(pick);
    else {
      on.add(pick);
      pick.dx = pick.dy = pick.dz = undefined;
    }
    this.active = this.npcs.filter((n) => on.has(n));
    this.takeSeats();
    this.churnT = force ? CHURN_STEP_SEEN : CHURN_STEP;
  }

  private doorFree(at: number): boolean {
    for (const n of this.active) if (n.walk && Math.abs(doorTime(n.walk) - at) < DOOR_GAP_S) return false;
    return true;
  }

  private wayOut(s: Spot): Way | null {
    if (!this.col || !this.lay || raised(s)) return null;
    let way = this.wayOf.get(s);
    if (way === undefined) {
      this.ways ??= new WaysOut(this.lay, this.col);
      way = this.ways.from(s.x, s.z);
      this.wayOf.set(s, way);
    }
    return way;
  }

  private walkAt(n: Npc, t: number, p: Pose): { x: number; z: number; yaw: number } | null {
    const w = n.walk!;
    const { ahead, here: at } = this;
    alongWay(w.way, AHEAD_M, ahead);
    if (w.out && t - w.t0 < WAVE_T) {
      const a = t - w.t0;
      const turn = Math.atan2(w.x0 - ahead.x, w.z0 - ahead.z) - n.spot.yaw;
      idlePose(p, t, 0, n.seed);
      p.shR = 2.7;
      p.elbowR = 0.5 + Math.sin(a * 14) * 0.35;
      p.armOutR = 0.35;
      p.expr = 1;
      return { x: w.x0, z: w.z0, yaw: n.spot.yaw + Math.atan2(Math.sin(turn), Math.cos(turn)) * (a / WAVE_T) * 0.5 };
    }
    const d = goneOf(w, t);
    if (d >= w.len) {
      if (w.out) w.done = true;
      else {
        n.walk = undefined;
        this.arrived = true;
      }
      return w.out ? { x: w.x1, z: w.z1, yaw: n.dyaw } : null;
    }
    walkPose(p, stridePhase(d, WALK_V) + n.seed, WALK_V);
    if (w.out && n.spot.act !== "staff") p.cup = false;
    alongWay(w.way, Math.min(w.len, d + AHEAD_M), ahead);
    alongWay(w.way, d - AHEAD_M / 2, at);
    const yaw = Math.atan2(at.x - ahead.x, at.z - ahead.z);
    alongWay(w.way, d, at);
    return { x: at.x, z: at.z, yaw };
  }

  get count(): number {
    return this.active.length;
  }

  lookAt(spot: Spot): Look | null {
    return this.active.find((n) => n.spot === spot)?.look ?? null;
  }

  get activeSpots(): Spot[] {
    return this.active.filter((n) => !n.walk).map((n) => n.spot);
  }

  nearest(x: number, z: number, yaw: number, max = 1.7): { label: string; line: (r: () => number) => string; x: number; z: number } | null {
    const fx = -Math.sin(yaw),
      fz = -Math.cos(yaw);
    let best: Npc | null = null,
      bd = Infinity;
    for (const n of this.active) {
      const dx = n.spot.x - x,
        dz = n.spot.z - z;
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
    const lines = ROLE_LINES[`${this.lay?.concept}:${role}`] ?? ROLE_LINES[`${this.lay?.style}:${role}`] ?? ROLE_LINES[role] ?? ROLE_LINES.patron;
    return { label: role, line: (r) => lines[Math.floor(r() * lines.length) % lines.length], x: best.spot.x, z: best.spot.z };
  }

  /** Between two songs of a concert people clap, then wait; false when there is something to dance to. */
  private restPose(p: Pose, t: number, n: Npc): boolean {
    const late = (n.seed * 7.3) % 1;
    const mood: Mood = this.breakS < late * 0.8 ? "dance" : this.breakS < 3.5 + late * 4 ? "clap" : "wait";
    if (mood !== n.mood) {
      this.keepPose(n, t);
      n.mood = mood;
    }
    if (mood === "dance") return false;
    if (mood === "clap" && !n.drinks) clapPose(p, t, n.seed);
    else idlePose(p, t, n.drinks ? 1 : 5, n.seed);
    return true;
  }

  update(t: number, beat: number, steps = (t * SILENT_BPM) / 60, up = 0): void {
    const dt = Math.max(0, Math.min(0.1, t - this.lastT));
    this.churn(t);
    this.lastT = t;
    this.seeMotion();
    const b = this.batch;
    b.begin();
    for (let i = 0; i < this.guitars.length; i++) this.guitars[i].group.visible = false;
    for (const n of this.active) {
      const s = n.spot;
      const p = n.pose,
        pose: BlendPose = p;
      let y = s.y ?? 0;
      let x = s.x,
        z = s.z,
        yaw = s.yaw;
      if (n.walk && movingNow(n.walk, t) !== n.moving) this.keepPose(n, t);
      if (t >= n.heedT && n.heedT > -Infinity) {
        this.keepPose(n, t);
        n.heedT = -Infinity;
      }
      const wk = n.walk ? this.walkAt(n, t, p) : null;
      const wasYaw = n.dx === undefined ? undefined : n.dyaw;
      if (!wk && n.moving !== "still") this.keepPose(n, t);
      n.moving = movingNow(n.walk, t);
      if (wk) {
        x = wk.x;
        z = wk.z;
        yaw = wk.yaw;
        y = this.col ? this.col.floorAt(x, z) : 0;
      } else
        switch (s.act) {
          case "sit":
          case "sauna": {
            const seat = s.seat !== undefined ? this.lay!.seats[s.seat] : undefined;
            sitOn(p, t, n.seed, seat, s.act === "sit" && n.style !== 2, n.look);
            y = seat?.feet ?? 0;
            const forward = sitForward(seat);
            x -= Math.sin(yaw) * forward;
            z -= Math.cos(yaw) * forward;
            break;
          }
          case "dance":
            if (this.restPose(p, t, n)) break;
            dancePose(p, steps, n.seed, n.style, up, n.drinks);
            x += Math.cos(yaw) * danceSway() * n.look.scale;
            z -= Math.sin(yaw) * danceSway() * n.look.scale;
            break;
          case "staff": {
            const st = n.station!;
            staffPose(p, t, n.seed, st, n.look.bulk);
            x += Math.cos(yaw) * staffAside() - Math.sin(yaw) * st.ahead;
            z -= Math.sin(yaw) * staffAside() + Math.cos(yaw) * st.ahead;
            break;
          }
          case "dj":
            djPose(p, steps, n.seed, up, s.deck, n.look.bulk);
            x -= Math.sin(yaw) * djStep(s.deck);
            z -= Math.cos(yaw) * djStep(s.deck);
            break;
          case "sing":
            singPose(p, steps, n.seed, 0, n.look.bulk);
            drunkOverlay(p, 0.5, t, n.seed);
            break;
          case "mic":
          case "guitar":
          case "bass":
          case "drums":
          case "keys":
            if (this.bandPlaying !== n.playing) {
              this.keepPose(n, t);
              n.playing = this.bandPlaying;
            }
            if (s.act === "drums") sitPose(p, t, n.seed, DRUM_SEAT, false);
            bandPose(p, s.act, t, steps, n.seed, up, this.bandPlaying, n.look.bulk);
            if (s.act === "drums") {
              x += Math.sin(yaw) * DRUM_BACK;
              z += Math.cos(yaw) * DRUM_BACK;
            }
            break;
          case "queue":
            idlePose(p, t, QUEUEING[Math.floor(n.seed * 7) % QUEUEING.length], n.seed);
            break;
          case "drink":
            idlePose(p, t, 1, n.seed);
            break;
          case "talk":
            idlePose(p, t, 5, n.seed);
            break;
          case "phone":
            idlePose(p, t, 4, n.seed);
            break;
          case "steam":
            idlePose(p, t, 3, n.seed);
            p.headPitch = -0.3;
            break;
          default:
            idlePose(p, t, n.spot.role === "bouncer" ? 2 : 5, n.seed);
        }
      if (!wk) this.converse(n, t);
      const u = (t - n.wasT) / SETTLE_S;
      if (u >= 0 && u < 1) {
        const k = smooth01(u);
        x = mix(n.wasX, x, k);
        y = mix(n.wasY, y, k);
        z = mix(n.wasZ, z, k);
        const turn = yaw - n.wasYaw;
        yaw = n.wasYaw + Math.atan2(Math.sin(turn), Math.cos(turn)) * k;
        for (const key of BLENDED) pose[key] = mix(n.was[key] ?? 0, pose[key] ?? 0, k);
      }
      if (wk && wasYaw !== undefined) {
        const turn = Math.atan2(Math.sin(wk.yaw - wasYaw), Math.cos(wk.yaw - wasYaw));
        yaw = wasYaw + Math.max(-TURN_RPS * dt, Math.min(TURN_RPS * dt, turn));
      }
      n.dyaw = yaw;
      if (!n.walk && MAKES_WAY.has(s.act) && !s.y) {
        stepAside(n, x, z, this.inMotion, this.col, dt);
        sidewaysSteps(p, n, t, n.seed);
      } else if (n.walk) walkRound(n, x, z, yaw, this.passers, this.col, dt);
      else comeBack(n, dt);
      x += n.asideX;
      z += n.asideZ;
      if (this.npcGame) {
        const d = this.gd;
        d.x = x;
        d.y = y;
        d.z = z;
        d.yaw = yaw;
        this.npcGame(s.role, p, d);
        x = d.x;
        y = d.y;
        z = d.z;
        yaw = d.yaw;
      }
      if (this.npcFight) {
        const d = this.gd;
        d.x = x;
        d.y = y;
        d.z = z;
        d.yaw = yaw;
        this.npcFight(s, p, d, t, n.look);
        x = d.x;
        y = d.y;
        z = d.z;
        yaw = d.yaw;
      }
      n.dx = x;
      n.dy = y;
      n.dz = z;
      if (this.playerGroup >= 0 && this.groupAt(x, z) !== this.playerGroup) continue;
      if (this.inTheWay?.(x, z)) continue;
      b.add(x, y, z, yaw, p, n.look, 0);
      n.guitar?.hang(x, y, z, yaw, p, n.look);
    }
    b.end();
    const gone = this.active.filter((n) => n.walk?.done);
    if (gone.length) {
      for (const n of gone) (n.walk = undefined), (n.dx = n.dy = n.dz = undefined);
      this.active = this.active.filter((n) => !gone.includes(n));
    }
    if (gone.length || this.arrived) this.takeSeats();
    this.arrived = false;
    this.passers.n = 0;
  }

  private seeMotion(): void {
    const { inMotion, passers } = this;
    inMotion.n = 0;
    for (let i = 0; i < passers.n; i++) inMotion.add(passers.at[i * 2], passers.at[i * 2 + 1], PASS_M);
    for (const n of this.active) {
      if (n.dx === undefined || n.dz === undefined) continue;
      if (n.walk) inMotion.add(n.dx, n.dz, PASS_M, n);
      else if (Math.abs(n.asideX) + Math.abs(n.asideZ) > 0.05) inMotion.add(n.dx, n.dz, GUEST_M, n);
    }
  }

  private converse(n: Npc, t: number): void {
    const { act } = n.spot;
    if (t < n.heedT) {
      if (!TALKING.has(act)) return;
      lookAside(n.pose, angleTo(this.pDrawn, n.x, n.z, n.spot.yaw));
      speak(n.pose, t, n.seed, act === "sit");
    } else if (n.circle) takePart(n.pose, t, n.circle[0].seed, n.circle, 0, n.circle.length, n.place, n.spot.yaw, n.seed, act === "sit");
  }

  /** The guest whose place this is looks at the player and answers. */
  heed(x: number, z: number): void {
    for (const n of this.active) {
      if (n.x !== x || n.z !== z || !TALKING.has(n.spot.act)) continue;
      if (n.heedT === -Infinity) this.keepPose(n, this.lastT);
      n.heedT = this.lastT + HEED_S;
    }
  }

  private keepPose(n: Npc, t: number): void {
    if (n.dx === undefined) return;
    Object.assign(n.was, n.pose);
    n.wasX = n.dx - n.asideX;
    n.wasY = n.dy ?? 0;
    n.wasZ = (n.dz ?? 0) - n.asideZ;
    n.wasYaw = n.dyaw;
    n.wasT = t;
  }

  private groupAt(x: number, z: number): number {
    const rooms = this.lay?.rooms;
    if (!rooms) return -1;
    for (let i = 0; i < rooms.length; i++) {
      const r = rooms[i];
      if (x >= r.x0 - 0.05 && x <= r.x1 + 0.05 && z >= r.z0 - 0.05 && z <= r.z1 + 0.05) return this.roomGroup[i];
    }
    return -1;
  }

  private plungePose(p: Pose, x: number, y: number, z: number, yaw: number, t: number, at: number): void {
    const o = this.gd;
    o.x = x;
    o.y = y;
    o.z = z;
    o.yaw = yaw;
    const H = this.pPlungeAt;
    const hx = H ? H.x : x,
      hz = H ? H.z : z;
    const dx = hx - x,
      dz = hz - z;
    if (Math.hypot(dx, dz) > 0.05) o.yaw = Math.atan2(-dx, -dz);
    const T0 = 0.3,
      T1 = 0.8,
      T2 = 1.05,
      T3 = 2.6,
      T4 = 3.4;
    const DEEP = 1.3;
    if (at < T0) {
      p.crouch = 0.18 * (at / T0);
      p.kneeL = p.kneeR = 0.6 * (at / T0);
      p.shL = p.shR = -0.5;
    } else if (at < T1) {
      const u = (at - T0) / (T1 - T0);
      o.x = x + dx * u;
      o.z = z + dz * u;
      o.y = y + Math.sin(u * Math.PI) * 0.7 - u * 0.35;
      p.kneeL = p.kneeR = 0.9 * Math.sin(u * Math.PI);
      p.hipL = p.hipR = 0.8 * Math.sin(u * Math.PI);
      p.shL = p.shR = 2.8;
    } else if (at < T3) {
      o.x = hx;
      o.z = hz;
      const u = Math.min(1, (at - T1) / (T2 - T1));
      o.y = y - 0.35 - (DEEP - 0.35) * u + (at > T2 ? Math.sin((at - T2) * 5) * 0.06 : 0);
      p.shL = p.shR = 2.6 + Math.sin(t * 14) * 0.4;
      p.armOutL = p.armOutR = 0.6;
      p.expr = 1;
    } else {
      const u = Math.min(1, (at - T3) / (T4 - T3));
      const k = Math.max(0, (u - 0.35) / 0.65);
      o.x = hx - dx * k;
      o.z = hz - dz * k;
      o.y = y - DEEP * Math.max(0, 1 - u / 0.6);
      if (Math.hypot(dx, dz) > 0.05) o.yaw = Math.atan2(dx, dz);
      p.shL = p.shR = 1.6;
      p.elbowL = p.elbowR = 0.6;
      p.torsoPitch = 0.4 * (1 - u);
    }
  }

  private blendPose(tgt: Pose, snap: boolean): void {
    const cur = this.pPose;
    const curPose = cur as BlendPose,
      targetPose = tgt as BlendPose;
    if (!snap) mixPose(cur, tgt, POSE_EASE);
    else
      for (const k of NUMERIC_POSE_KEYS) {
        const v = targetPose[k];
        if (v !== undefined) curPose[k] = v;
      }
    // which thing is in the hand (a code, not a quantity): never blended
    curPose.held = targetPose.held;
    cur.poles = tgt.poles;
    cur.board = tgt.board;
    cur.sled = tgt.sled;
    cur.cup = tgt.cup;
    cur.badge = tgt.badge;
    cur.akja = tgt.akja;
    cur.shovel = tgt.shovel;
    cur.phone = tgt.phone;
    cur.flag = tgt.flag;
    cur.counter = tgt.counter;
    cur.xc = tgt.xc;
    curPose.heldL = targetPose.heldL;
  }

  pSettle: Settle | null = null;
  pSettleSeat: Seat | null = null;
  private readonly satPose = newPose();

  updatePlayer(
    x: number,
    y: number,
    z: number,
    yaw: number,
    speed: number,
    walkPhase: number,
    seat: Seat | null,
    intox: number,
    t: number,
    beat: number,
    steps: number,
    anim: string,
    at: number,
    hasCup: boolean,
  ): void {
    this.playerGroup = this.groupAt(x, z);
    const p = this.tmp;
    let ry = y,
      rx = x,
      rz = z,
      ryaw = yaw,
      aside = 0;
    const drunk = intox / 100;
    if (anim === "dance") {
      dancePose(p, steps, 0.7, OWN_DANCES[Math.floor(at / 3) % 3]);
      aside = danceSway() * this.pLook.scale;
    } else if (anim === "sing") {
      singPose(p, steps, 1, 0, this.pLook.bulk);
    } else if (anim === "sleep" || seat?.type === "bed") {
      crashPose(p, 0, t, 0);
      p.armOutL = p.armOutR = 0.25;
      p.legOutL = p.legOutR = 0.05;
      p.hipL = p.hipR = 0;
      p.kneeL = p.kneeR = 0.1;
      p.headYaw = 0;
    } else if (anim === "surf") {
      crashPose(p, 0, t, 0.3);
      p.armOutL = p.armOutR = 1.2;
      p.shL = p.shR = 2.6 + Math.sin(t * 6) * 0.3;
      const k = Math.min(1, at * 2) * (at > 3.4 ? Math.max(0, 1 - (at - 3.4) * 3) : 1);
      ry = y + 1.75 * k + Math.sin(t * 7) * 0.08 * k;
      rx -= Math.sin(yaw) * at * 0.9 * k;
      rz -= Math.cos(yaw) * at * 0.9 * k;
    } else if (anim === "plunge") {
      idlePose(p, t, 2, 1);
      this.plungePose(p, x, y, z, yaw, t, at);
      rx = this.gd.x;
      ry = this.gd.y;
      rz = this.gd.z;
      ryaw = this.gd.yaw;
    } else if (this.pSettle && this.pSettleSeat) {
      const { k } = this.pSettle;
      const to = this.pSettleSeat;
      idlePose(p, t, hasCup ? 1 : 0, 1.3);
      this.pSettle.pose(p, sitOn(this.satPose, t, 0.3, to, hasCup, this.pLook));
      const forward = sitForward(to) * k;
      rx -= Math.sin(yaw) * forward;
      rz -= Math.cos(yaw) * forward;
      ry = y + ((to.feet ?? 0) - to.y) * k;
      if (anim === "loyly") throwLoyly(p, at, 0);
    } else if (seat) {
      sitOn(p, t, 0.3, seat, hasCup, this.pLook);
      const forward = sitForward(seat);
      rx -= Math.sin(yaw) * forward;
      rz -= Math.cos(yaw) * forward;
      ry = y - seat.y + (seat.feet ?? 0);
      if (anim === "loyly") throwLoyly(p, at, 0);
    } else if (anim === "loyly") {
      idlePose(p, t, 0, 1);
      throwLoyly(p, at, 0.2);
    } else if (speed > 0.25) {
      walkPose(p, walkPhase, speed);
      if (hasCup) {
        p.cup = true;
        p.shR = 0.35;
        p.elbowR = 1.5;
        p.armOutR = 0.22;
      }
    } else {
      idlePose(p, t, hasCup ? 1 : drunk > 0.4 ? 3 : 5, 1.3);
    }
    const sway = anim === "sleep" || seat?.type === "bed" ? null : drunkOverlay(p, Math.max(0, drunk - 0.2) * 1.2, t, 0.7);
    if (this.pHold && !seat && !anim) this.pHold(p);
    if (this.pOverlay && !seat && !anim) this.pOverlay(p);
    if (anim !== "sing") clearHeld(p);
    if (this.pHand && !roomBusy(anim)) this.pHand(p, ryaw, !seat && speed <= 0.25, sway);
    if (this.pGame) {
      const d = this.gd;
      d.x = rx;
      d.y = ry;
      d.z = rz;
      d.yaw = ryaw;
      this.pGame(p, d);
      rx = d.x;
      ry = d.y;
      rz = d.z;
      ryaw = d.yaw;
    }
    let snap = false;
    if (this.pFight) {
      const d = this.gd;
      d.x = rx;
      d.y = ry;
      d.z = rz;
      d.yaw = ryaw;
      snap = this.pFight(p, d, t, this.pLook);
      rx = d.x;
      ry = d.y;
      rz = d.z;
      ryaw = d.yaw;
    }
    this.blendPose(p, snap);
    this.pAside += (aside - this.pAside) * POSE_EASE;
    rx += Math.cos(ryaw) * this.pAside;
    rz -= Math.sin(ryaw) * this.pAside;
    this.pDrawn.x = rx;
    this.pDrawn.y = ry;
    this.pDrawn.z = rz;
    this.pDrawn.yaw = ryaw;
    this.playerBatch.begin();
    if (!this.pHidden) this.playerBatch.add(rx, ry, rz, ryaw, this.pPose, this.pBare ? bareLook(this.pLook) : this.pLook, 0, this.pHead);
    this.playerBatch.end();
  }
}
