import { pickAt } from "../math.ts";

export type InviteKind = "drink" | "slopes" | "sauna";
export type SocialRole = string;

export const MAX_FOLLOWERS = 3;
export const FOLLOW_MIN_S = 120;
export const FOLLOW_MAX_S = 240;
export const AFTER_VENUE_S = 75;

const NEVER = new Set(["kid", "police", "bouncer", "bartender", "liftop", "driver", "reindeer", "bear", "moose", "dog", "game", "lost"]);
const ON_DUTY = new Set(["police", "bouncer", "bartender", "liftop"]);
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

export function isPerson(role: string | null | undefined): boolean {
  return !!role && !["reindeer", "bear", "moose", "dog", "game", "driver"].includes(role);
}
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
  intox: number;
  dignity: number;
  stars: number;
  rapport: number;
  refusedRecently: boolean;
}

export function inviteChance(c: InviteCtx): number {
  if (NEVER.has(c.role) || !(c.role in BASE)) return 0;
  const h = ((c.hour % 24) + 24) % 24;
  let p = BASE[c.role];
  if (c.kind === "drink") {
    p *= h >= 15 || h < 3 ? 1.4 : h >= 11 ? 0.8 : 0.4;
    if (c.role === "drunk" || c.role === "partier") p *= 1.2;
  } else if (c.kind === "slopes") {
    p *= h >= 9 && h < 15.5 ? 1.3 : 0.15;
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

export function rapportAfter(r: number, what: "talk" | "drink" | "cig" | "drinkTogether"): number {
  if (what === "talk") return r >= 0.3 ? r : Math.min(0.3, r + 0.06);
  return Math.min(1, r + (what === "drink" ? 0.35 : what === "cig" ? 0.2 : 0.1));
}

export const ACCEPT: Record<InviteKind, string[]> = {
  drink: ["One drink. Okay, two. Lead the way!", "You're buying? Then I'm coming.", "Kippis to new friends! Where to?", "My group went to bed at nine."],
  slopes: ["Sure! I'll try to keep up. I won't.", "Let's go. If I fall, you saw nothing.", "Okay! Which way is up again?"],
  sauna: ["Yes. Löyly fixes everything.", "I'll bring the beer."],
};
export const REFUSE: Record<InviteKind, string[]> = {
  drink: ["Thanks, but I'm pacing myself. Since 2019.", "My partner is waiting at the hotel. Angrily.", "Maybe later. Probably not."],
  slopes: ["My legs filed a complaint this morning.", "Maybe tomorrow. Tomorrow-me is very sporty.", "Ski? I came here for the buffet."],
  sauna: ["With a stranger? In that towel?", "Sauna? Twice today. I'm soup.", "No thanks, I'm still recovering from the last one."],
};
export const ON_DUTY_NO: Record<string, string> = {
  police: '"Kiitos, but I\'m on duty. We both know."',
  bouncer: '"I\'m working. Also: no."',
  bartender: '"I\'m literally at a bar. Working."',
  liftop: "\"Can't. Someone has to say 'next chair, please' all day.\"",
};
export const WITH_FRIENDS = ["Can't, I'm with my lot.", "My friends would kill me. Another time!", "We're on our way somewhere. Moi moi!"];
export const CROWDED = "Nobody likes a fourth wheel.";
export const EXCUSES = [
  "My sauna is getting cold. Moi moi!",
  "My group is texting me in capitals.",
  "I need to go and lie down in the snow now.",
  "I'm going to find my hotel. It's one of these.",
  "My reindeer-watching tour starts. Somewhere.",
];
export const CONGA = ["CONGA! Obviously.", "Wait for me! Da-da-da-da-da-HEY!"];
export const CHEER = ["Woo! You're amazing!", "ENCORE!", "That's my friend up there!", "Louder! Louder!"];
export const BACK_UP = ["Hey! Leave my friend alone!", "Two of us now. Think about it.", "Come on then! …Actually, please don't."];
export const FLEE = ["Nope. I don't do fights. Moi!", "I'll, um, call someone. Bye!", "This was nice until now. Bye!"];
export const KIPPIS = ["Kippis!", "To us!", "One more and I'm telling you my life story.", "This is the best holiday friendship I've had today."];
export const LEAD_START = ["Come, I'll show you.", "Follow me! I know a shortcut. Probably."];
export const LEAD_DONE = ["Here we are. Have fun!", "Tell them I sent you. They won't care.", "There you go."];

export const GIVE_DRINK = {
  police: '"Not on duty. Not in front of the van."',
  staff: "\"Not while I'm working. But that's kind.\"",
  ok: ["Oh! For me? You're a saint.", "Kiitos! A drink from a stranger.", "Okay, you're my best friend now.", "Cheers! I'll remember you. Until tomorrow."],
};
export const GIVE_CIG = {
  police: '"No thank you. And smoke over there, not here."',
  quit: ["I quit. Third time this winter.", "I only smoke when I'm sad. I'm on holiday!"],
  ok: ["Ah, kiitos. I left mine in the other jacket.", "Got a light? …Never mind, I have one.", "I owe you one. I won't pay it back."],
};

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
  "Kemi. We have a snow castle too",
];
const KID_TALK = [
  "I'm not supposed to talk to strangers. What's your name?",
  "I have nine teeth that wobble. Want to see?",
  "My sister ate snow. Don't ask which colour.",
  "When I grow up I'm going to drive the piste machine. At night. With sweets.",
];
export interface TalkCtx {
  role: string;
  hour: number;
  tempC: number | null;
  wxName: string | null;
  next: string | null;
  roll: number;
  roll2: number;
}

export function smallTalk(c: TalkCtx): string | null {
  if (!isPerson(c.role) || c.role === "police" || c.role === "lost") return null;
  if (c.role === "kid") return pickAt(KID_TALK, c.roll);
  const h = ((c.hour % 24) + 24) % 24;
  const opts: (() => string)[] = [];
  if (c.tempC !== null) {
    const t = c.tempC;
    opts.push(() =>
      t <= -25
        ? `${t} degrees. My eyelashes are frozen together.`
        : t <= -15
          ? `${t} °C. The locals call this "fresh".`
          : t <= 0
            ? `Only ${t}. Practically a heatwave.`
            : `${t} degrees. The snow is crying.`,
    );
  }
  if (c.wxName) opts.push(() => `${c.wxName}. I'm staying near the bars, just in case.`);
  opts.push(() =>
    h < 5
      ? "Why are we both outside?"
      : h < 10
        ? "Morning! Too early for anything except coffee and regret."
        : h < 15
          ? "Lunch first, then the slopes. Or a nap."
          : h < 19
            ? "The most honest hours of the day."
            : "The night is young. I am not.",
  );
  if (c.role !== "local" && c.role !== "instructor" && c.role !== "patrol" && c.role !== "bouncer" && c.role !== "bartender" && c.role !== "liftop")
    opts.push(() => `I'm from ${pickAt(FROM, c.roll2)}. I'm here until the money runs out.`);
  else opts.push(() => "Seen a lot of tourists. You're one of the better ones.");
  if (c.next) opts.push(() => `Are you going? ${c.next}. Two people are talking about it.`);
  return pickAt(opts, c.roll)();
}

const COMPASS = ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"];
export function direction(x: number, z: number, tx: number, tz: number): { text: string; d: number } {
  const dx = tx - x,
    dz = tz - z;
  const d = Math.hypot(dx, dz);
  const ang = Math.atan2(dx, -dz);
  const i = ((Math.round(ang / (Math.PI / 4)) % 8) + 8) % 8;
  const m =
    d < 60 ? "right here, a stone's throw" : d < 1000 ? `about ${Math.round(d / 50) * 50} m ${COMPASS[i]}` : `${(d / 1000).toFixed(1)} km ${COMPASS[i]}`;
  return { text: m, d };
}
export function wayLine(name: string, dir: { text: string; d: number }, role: string, r: number): string {
  if (dir.d < 60) return `${name}? Behind you. No, the other behind.`;
  if (role === "local" || role === "police")
    return pickAt([`${name}: ${dir.text}. You can't miss it. People miss it.`, `${name}? ${dir.text}. Past the statue. There is no statue.`], r);
  if (role === "drunk") return `${name}! I love ${name}. It's… ${dir.text}? Or I was there yesterday.`;
  return pickAt([`I think ${name} is ${dir.text}. My phone froze to death.`, `${name}? ${dir.text}, I'm fairly sure. Fairly.`], r);
}
export function leadChance(role: string, d: number): number {
  if (d > 220 || d < 40 || NEVER.has(role)) return 0;
  return role === "local" ? 0.55 : role === "drunk" ? 0.4 : role === "tourist" ? 0.15 : 0.25;
}

export { pickAt as pickR };
