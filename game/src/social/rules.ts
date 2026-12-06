/**
 * (social) Pure rules for doing more with NPCs: who comes along when invited, what they say, small talk, directions.
 * No DOM, no three.js: everything here is a plain function of its inputs (Node-testable, see tests/e2e/tests/social.mjs).
 */

export type InviteKind = "drink" | "slopes" | "sauna";
/** the NPC roles this module knows about (a subset of src/npc/talk.ts Role; others count as "no") */
export type SocialRole = string;

/** max NPCs tagging along at once */
export const MAX_FOLLOWERS = 3;
/** seconds an outdoor follower walks with you before making an excuse */
export const FOLLOW_MIN_S = 120;
export const FOLLOW_MAX_S = 240;
/** after coming out of a venue with you: this much longer */
export const AFTER_VENUE_S = 75;

/** Never come along (and never get a drink from you): kids, officers, door / bar / lift staff, animals. */
const NEVER = new Set(["kid", "police", "bouncer", "bartender", "liftop", "driver", "reindeer", "bear", "moose", "dog", "game", "lost"]);
/** At work: they say no politely (the invite is offered, the answer is no). */
const ON_DUTY = new Set(["police", "bouncer", "bartender", "liftop"]);
/** Base willingness by role. */
const BASE: Record<string, number> = {
  tourist: 0.3,
  local: 0.2,
  drunk: 0.45,
  partier: 0.42,
  skier: 0.3,
  boarder: 0.32,
  instructor: 0.1,
  patrol: 0.08,
  guide: 0.1,
  snowshoer: 0.3,
  photographer: 0.2,
  camper: 0.3,
  hunter: 0.12,
  herder: 0.1,
};

/** Is this a person you can chat / give things to at all (not an animal, not your kill)? */
export function isPerson(role: string | null | undefined): boolean {
  return !!role && !["reindeer", "bear", "moose", "dog", "game", "driver"].includes(role);
}
/** Which invites the menu offers this role (kids none; staff only the drink, to say no). */
export function invitesFor(role: string, hour: number): InviteKind[] {
  if (role === "kid" || !isPerson(role) || role === "lost") return [];
  if (ON_DUTY.has(role)) return ["drink"];
  const h = ((hour % 24) + 24) % 24;
  const out: InviteKind[] = ["drink"];
  if (h >= 8.5 && h < 16) out.push("slopes");
  out.push("sauna");
  return out;
}

export interface InviteCtx {
  role: string;
  kind: InviteKind;
  hour: number;
  /** the player's state */
  intox: number;
  dignity: number;
  stars: number;
  /** 0..1 per NPC (talks, gifts) */
  rapport: number;
  /** this NPC said no to you a minute ago */
  refusedRecently: boolean;
}

/** Chance (0..1) that the NPC says yes. 0 = never (kids, officers, staff, animals). */
export function inviteChance(c: InviteCtx): number {
  if (NEVER.has(c.role) || !(c.role in BASE)) return 0;
  const h = ((c.hour % 24) + 24) % 24;
  let p = BASE[c.role];
  if (c.kind === "drink") {
    p *= h >= 15 || h < 3 ? 1.4 : h >= 11 ? 0.8 : 0.4;
    if (c.role === "drunk" || c.role === "partier") p *= 1.2;
  } else if (c.kind === "slopes") {
    p *= h >= 9 && h < 15.5 ? 1.3 : 0.15; // lifts close at 16
    if (c.role === "skier" || c.role === "boarder" || c.role === "instructor") p *= 1.5;
    if (c.role === "drunk") p *= 0.4;
  } else {
    if (c.role === "local") p *= 1.5; // a Finn never says no to a sauna
    if (h >= 16 && h < 23) p *= 1.2;
  }
  if (c.intox > 75) p *= c.role === "drunk" ? 1.1 : 0.5;
  else if (c.intox > 25 && c.intox <= 60) p *= 1.1;
  if (c.dignity < 40) p *= 0.6;
  if (c.stars >= 2) p *= 0.15;
  else if (c.stars >= 1) p *= 0.5;
  p += Math.max(0, Math.min(1, c.rapport)) * 0.4;
  if (c.refusedRecently) p *= 0.2;
  return Math.max(0.02, Math.min(0.92, p));
}

/** Rapport after a gift / a chat (0..1). Chatting alone tops out at 0.3. */
export function rapportAfter(r: number, what: "talk" | "drink" | "cig" | "drinkTogether"): number {
  if (what === "talk") return r >= 0.3 ? r : Math.min(0.3, r + 0.06);
  return Math.min(1, r + (what === "drink" ? 0.35 : what === "cig" ? 0.2 : 0.1));
}

// ------------------------------------------------------------------ lines

export const ACCEPT: Record<InviteKind, string[]> = {
  drink: [
    "One drink. Okay, two. Lead the way!",
    "You're buying? Then I'm coming.",
    "Kippis to new friends! Where to?",
    "Why not. My group went to bed at nine.",
  ],
  slopes: ["Sure! I'll try to keep up. I won't.", "Let's go. If I fall, you saw nothing.", "Okay! Which way is up again?"],
  sauna: ["Sauna? Now you're talking Finnish.", "Yes. Löyly fixes everything.", "I'll bring the beer. You bring the courage."],
};
export const REFUSE: Record<InviteKind, string[]> = {
  drink: [
    "Thanks, but I'm pacing myself. Since 2019.",
    "No, my partner is waiting at the hotel. Angrily.",
    "Maybe later. Probably not.",
    "I don't know you. That's very Finnish of me, I know.",
  ],
  slopes: ["No thanks. My legs filed a complaint this morning.", "Maybe tomorrow. Tomorrow-me is very sporty.", "Ski? I came here for the buffet."],
  sauna: [
    "With a stranger? Okay, I'm not Finnish enough yet.",
    "I already did sauna today. Twice. I'm soup.",
    "No thanks, I'm still recovering from the last one.",
  ],
};
export const ON_DUTY_NO: Record<string, string> = {
  police: "\"Kiitos, but I'm on duty. And you know I'm on duty. We both know.\"",
  bouncer: '"I\'m working. Also: no."',
  bartender: '"I\'m literally at a bar. Working. But nice try."',
  liftop: "\"Can't. Someone has to say 'next chair, please' all day.\"",
};
export const WITH_FRIENDS = ["Can't, I'm with my lot.", "My friends would kill me. Another time!", "We're on our way somewhere. Moi moi!"];
export const CROWDED = "You already have a whole entourage. Nobody likes a fourth wheel.";
export const EXCUSES = [
  "Oh, look at the time. My sauna is getting cold. Moi moi!",
  "I have to go, my group is texting me in capitals.",
  "This was fun! I need to go and lie down in the snow now.",
  "Okay, I'm going to find my hotel. It's one of these.",
  "Kiitos, friend! My reindeer-watching tour starts. Somewhere.",
];
export const CONGA = ["CONGA! Obviously.", "Wait for me! Da-da-da-da-da-HEY!"];
export const CHEER = ["Woo! You're amazing!", "ENCORE!", "That's my friend up there!", "Louder! Louder!"];
export const BACK_UP = ["Hey! Leave my friend alone!", "Two of us now. Think about it.", "Come on then! …Actually, please don't."];
export const FLEE = ["Nope. I don't do fights. Moi!", "I'll, um, call someone. Bye!", "This was nice until now. Bye!"];
export const KIPPIS = [
  "Kippis!",
  "To us! And to Lapland!",
  "One more and I'm telling you my life story.",
  "This is the best holiday friendship I've had today.",
];
export const LEAD_START = ["Come, I'll show you. It's just over here.", "Follow me! I know a shortcut. Probably."];
export const LEAD_DONE = ["Here we are. Have fun!", "Voilà. Tell them I sent you. They won't care.", "There you go. I'll leave you to it."];

export const GIVE_DRINK = {
  police: '"Kiitos, but no. Not on duty. Not in front of the van."',
  staff: "\"Not while I'm working. But that's kind.\"",
  ok: [
    "Oh! For me? You're a saint.",
    "Kiitos! A drink from a stranger. Very Lapland.",
    "Okay, you're my best friend now.",
    "Cheers! I'll remember you. Until tomorrow.",
  ],
};
export const GIVE_CIG = {
  police: '"No thank you. And smoke over there, not here."',
  quit: ["I quit. This is my third time this winter. Kiitos though.", "No thanks, I only smoke when I'm sad. I'm on holiday!"],
  ok: [
    "Ah, kiitos. I left mine in the other jacket.",
    "You're a lifesaver. Got a light? …Never mind, I have one.",
    "Thanks! I owe you one. I won't pay it back.",
  ],
};

// ------------------------------------------------------------------ small talk

const FROM = [
  "Tampere",
  "Oulu",
  "Helsinki (sorry)",
  "Manchester",
  "Hamburg",
  "Osaka",
  "Lyon",
  "a village you've never heard of",
  "Rovaniemi, but don't tell",
  "Kemi. We have a snow castle too.",
];
export interface TalkCtx {
  role: string;
  hour: number;
  tempC: number | null;
  /** a weather event name ("Blizzard", "Powder day") or null */
  wxName: string | null;
  /** tonight's / the next happening: "Karaoke night at 21:00" */
  next: string | null;
  /** 0..1 */
  roll: number;
  /** second roll for picking within a category */
  roll2: number;
}
const pickR = <T>(a: T[], r: number): T => a[Math.min(a.length - 1, Math.floor(r * a.length))];

/** A context line (weather, time of day, where they're from, what's on), or null = use the role's usual line. */
export function smallTalk(c: TalkCtx): string | null {
  if (!isPerson(c.role) || c.role === "police" || c.role === "lost") return null;
  const h = ((c.hour % 24) + 24) % 24;
  const opts: (() => string)[] = [];
  if (c.tempC !== null) {
    const t = c.tempC;
    opts.push(() =>
      t <= -25
        ? `${t} degrees. My eyelashes are frozen together. Is this normal? Don't answer.`
        : t <= -15
          ? `${t} °C. The locals call this "fresh".`
          : t <= -5
            ? `Only ${t}. Practically a heatwave. Unbutton something.`
            : `${t} degrees. Slushy. The snow is crying.`,
    );
  }
  if (c.wxName) opts.push(() => `${c.wxName}, they said on the radio. I'm staying near the bars, just in case.`);
  opts.push(() =>
    h < 5
      ? "It's the middle of the night. Why are we both outside?"
      : h < 10
        ? "Morning! Too early for anything except coffee and regret."
        : h < 15
          ? "Lunch first, then the slopes. Or the other way. Or a nap."
          : h < 19
            ? "Après-ski time. The most honest hours of the day."
            : "The night is young. I am not. Let's go anyway.",
  );
  if (c.role !== "local" && c.role !== "instructor" && c.role !== "patrol" && c.role !== "bouncer" && c.role !== "bartender" && c.role !== "liftop")
    opts.push(() => `I'm from ${pickR(FROM, c.roll2)}. First time this far north. The sun is shy here.`);
  else opts.push(() => "Born in Kittilä. Lived here all my life. Seen a lot of tourists. You're one of the better ones.");
  if (c.next) opts.push(() => `Are you going? ${c.next}. Everyone's talking about it. Well, two people.`);
  return pickR(opts, c.roll)();
}

// ------------------------------------------------------------------ directions

const COMPASS = ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"];
/** "about 300 m north-east" from (x, z) to (tx, tz). World: x = east, z = south. */
export function direction(x: number, z: number, tx: number, tz: number): { text: string; d: number } {
  const dx = tx - x,
    dz = tz - z;
  const d = Math.hypot(dx, dz);
  const ang = Math.atan2(dx, -dz); // 0 = north, clockwise
  const i = ((Math.round(ang / (Math.PI / 4)) % 8) + 8) % 8;
  const m =
    d < 60 ? "right here, a stone's throw" : d < 1000 ? `about ${Math.round(d / 50) * 50} m ${COMPASS[i]}` : `${(d / 1000).toFixed(1)} km ${COMPASS[i]}`;
  return { text: m, d };
}
export function wayLine(name: string, dir: { text: string; d: number }, role: string, r: number): string {
  if (dir.d < 60) return `${name}? It's right there. Behind you. No, the other behind.`;
  if (role === "local" || role === "police")
    return pickR(
      [
        `${name}: ${dir.text}. Follow the street, you can't miss it. People miss it.`,
        `${name}? ${dir.text}. Past the reindeer statue. There is no statue. Just walk.`,
      ],
      r,
    );
  if (role === "drunk") return `${name}! I love ${name}. It's… ${dir.text}? Or I was there yesterday. Same thing.`;
  return pickR([`I think ${name} is ${dir.text}. I think. My phone died at -20.`, `${name}? ${dir.text}, I'm fairly sure. Fairly.`], r);
}
/** Will they walk you there (only near, mostly locals)? */
export function leadChance(role: string, d: number): number {
  if (d > 220 || d < 40 || NEVER.has(role)) return 0;
  return role === "local" ? 0.55 : role === "drunk" ? 0.4 : role === "tourist" ? 0.15 : 0.25;
}

export { pickR };
