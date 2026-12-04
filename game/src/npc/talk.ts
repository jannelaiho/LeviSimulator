/** NPC dialogue lines and the DOM speech bubbles that show them. */
import * as THREE from "three";
import type { Rng } from "./rng";

export type Role =
  | "local"
  | "tourist"
  | "drunk"
  | "instructor"
  | "skier"
  | "boarder"
  | "kid"
  | "driver"
  | "liftop"
  | "partier"
  | "reindeer"
  | "patrol"
  | "bouncer"
  | "bartender"
  | "police"
  | "bear"; // (bear) src/npc/bear.ts

export const ROLE_LABEL: Record<Role, string> = {
  local: "local",
  tourist: "tourist",
  drunk: "very happy tourist",
  instructor: "ski instructor",
  skier: "skier",
  boarder: "snowboarder",
  kid: "kid",
  driver: "driver",
  liftop: "lift attendant",
  partier: "après-ski crowd",
  reindeer: "reindeer",
  patrol: "ski patrol",
  bouncer: "bouncer",
  bartender: "bartender",
  police: "poliisi",
  bear: "brown bear", // (bear)
};

const LINES: Record<Role, string[]> = {
  // (bear) talking calmly to a bear is actually the advice (src/npc/bear.ts onTalk)
  bear: ["*huff*", "The bear listens. It does not reply. Bears don't do small talk.", "*a long, unimpressed sniff*", "The bear blinks slowly. You are being assessed."],
  reindeer: [],
  patrol: [],
  bouncer: [],
  bartender: [],
  police: [
    "Moi. Everything okay here? Good. Keep it that way.",
    "Poliisi. Just checking. Nice hat.",
    "Have you been drinking? …Everybody has been drinking. Carry on.",
    "We have one rule here: don't make us run. It's −22.",
    "Kittilä has the best putka in Lapland. Don't try it.",
  ],
  local: [
    "Moi!",
    "Moi moi. Cold today? No. This is normal.",
    "−22? Nice weather. Shorts weather nearly.",
    "Ei se mitään. It's nothing.",
    "You walk like a tourist. That's okay. We all were once. No we weren't.",
    "Sauna first, then talk.",
    "The sun? It comes back in January. Probably.",
    "Joo.",
    "Mm. (This was a long conversation by Finnish standards.)",
    "Reindeer on the road again. They own this place, we just rent.",
    "Perkele, my car doesn't start. Again.",
    "If you see the northern lights, don't whistle. Old people say they take you.",
    "Kiitos, bye.",
    "Stand a bit further away please. Personal space is two metres here.",
  ],
  tourist: [
    "Excuse me, which way to the gondola? I've been walking for an hour.",
    "Is it always dark? Like, ALWAYS?",
    "My eyelashes froze. Is that normal?",
    "I tried to say 'kiitos' and the waiter laughed at me.",
    "We came for the aurora. So far we've seen a lot of dark.",
    "How do you pronounce 'Hullu Porsas'? Hooloo Porsche? Holy Pastas?",
    "My phone died at −20. So did my will to live.",
    "Have you tried the reindeer stew? I feel bad. It was delicious.",
    "Wunderbar! Aber so kalt!",
    "Selfie? Just one more. Okay, eleven more.",
  ],
  drunk: [
    "Kippis! KIPPIS! …what does kippis mean?",
    "I love you, man. I love Finland. I love this snowbank.",
    "Where's my hotel? It was right here. With the… the walls.",
    "Have you seen Mikko? He went for kebab in 2019.",
    "One more lonkero and I'm going home. Said that four lonkeros ago.",
    "I did the Black slope today! On my back, mostly!",
    "Shhh… the reindeer are listening.",
    "Jägerhirvi is basically medicine. In Finland. Probably.",
    "Perkele! I learned that today. Perkele! PERKELE!",
    "Is this the club? This is a bus stop. Same thing tonight.",
  ],
  instructor: [
    "Bend ze knees! Always ze knees!",
    "Pizza! PIZZA! Not french fries! PIZZA!",
    "Lesson? 90 euros. Dignity not included.",
    "Weight on the downhill ski. No, the OTHER downhill.",
    "Look where you want to go, not at the tree. NOT at the tree!",
    "Moi! Group lesson at ten, don't be late, don't be drunk.",
  ],
  skier: [
    "Fresh corduroy on the Front Slope this morning. Chef's kiss.",
    "Did you see that guy eat it on the black? Legendary.",
    "My legs are done. My liver is just getting started.",
    "Best snow in Europe. Worst sun in Europe.",
    "Last run! (This is my fifth last run.)",
    "Lift queue's short at the North chair. Don't tell anyone.",
  ],
  boarder: [
    "Duuude. Sick conditions, bro.",
    "I'm not sitting down, I'm resting strategically.",
    "Skiers. *sigh*",
    "Fun Park, then après. That's the whole plan.",
  ],
  kid: [
    "MOI!",
    "I'm faster than you!",
    "My dad fell over three times. I counted.",
    "Is Santa real? He lives near here, you know.",
    "I'm doing PIZZA!",
    "Pulkkamäki! Sledging hill! Come!",
  ],
  driver: ["Taksi? Twenty euros to anywhere. Forty to back here.", "Poro on the road. Again. We wait."],
  liftop: [
    "Lift pass, please. Thank you. Kiitos. Next!",
    "Bar down, please. Yes, it's mandatory. Yes, even for you.",
    "Skis together, sit down, smile.",
  ],
  partier: [
    "Kippis!",
    "Après-ski! Dancing in ski boots is a sport here.",
    "Lonkero for everybody! You pay.",
    "Come inside, the DJ plays Darude every hour.",
    "Have you tried kossu? You'll remember it. Or not.",
    "Hullu Porsas tonight! Crazy Pig! You understand? CRAZY!",
    "I'm not drunk, it's just very cold and I can't feel my face.",
  ],
};

LINES.patrol = [
  "Ski patrol. Helmet on, speed down, brain on. In that order.",
  "Slow zone! That sign is not a suggestion.",
  "I've pulled four tourists out of the trees today. Don't be number five.",
  "Akja ride? It's free. You just have to break something first.",
];
LINES.bouncer = [
  "ID.",
  "Not tonight, reindeer.",
  "Queue is over there. All the way over there.",
  "Ski boots are fine. Ski poles are not.",
  "I've seen you. I remember faces. Especially that one.",
];
LINES.bartender = [
  "Lonkero, beer or glögi? Those are your choices. Choose wisely.",
  "Après-ski special: two beers for the price of two beers.",
  "Kippis! That'll be nine euros.",
  "Warm glögi! Warms the hands, ruins the morning.",
];
LINES.reindeer = [
  "*chews lichen, judging you silently*",
  "The reindeer stares at you like you owe it money.",
  "*snort* (Translation from Reindeer: 'tourists'.)",
  "It's not moving. You're the one who has to move. That's the deal.",
  "The reindeer has right of way. The reindeer ALWAYS has right of way.",
];

/** Short random ambient chatter (no interaction needed). */
const AMBIENT = ["Moi!", "Kippis!", "Haha!", "Brrr…", "Joo joo.", "Perkele…", "Hei!", "No niin.", "Ihana!", "Kylmä!", "Okei."];

export function lineFor(role: Role, rng: Rng): string {
  return rng.pick(LINES[role]);
}
export function ambientLine(rng: Rng): string {
  return rng.pick(AMBIENT);
}

interface Bubble {
  el: HTMLDivElement;
  pos: THREE.Vector3;
  /** follow this getter while alive (NPC may move) */
  follow: (() => THREE.Vector3 | null) | null;
  ttl: number;
  life: number;
}

const v = new THREE.Vector3();

export class Bubbles {
  readonly root: HTMLDivElement;
  private list: Bubble[] = [];

  constructor(parent: HTMLElement) {
    this.root = document.createElement("div");
    this.root.className = "npc-bubbles";
    Object.assign(this.root.style, { position: "fixed", inset: "0", pointerEvents: "none", overflow: "hidden", zIndex: "5" });
    parent.append(this.root);
    const css = document.createElement("style");
    css.textContent = `
.npc-bubble{position:absolute;left:0;top:0;transform-origin:50% 100%;max-width:240px;padding:7px 11px;border-radius:12px;
 background:rgba(255,255,255,.94);color:#14181f;font:600 13px/1.3 system-ui,sans-serif;box-shadow:0 3px 10px rgba(0,0,0,.35);
 white-space:normal;text-align:center;transition:opacity .25s}
.npc-bubble::after{content:"";position:absolute;left:50%;bottom:-7px;margin-left:-7px;border:7px solid transparent;border-bottom:0;border-top-color:rgba(255,255,255,.94)}
.npc-bubble.small{font-size:11px;padding:4px 8px;opacity:.85}
.npc-bubble.pow{background:#ffd21a;color:#d0101a;font:900 26px/1 Impact,'Arial Black',system-ui,sans-serif;letter-spacing:.02em;
 padding:10px 16px;border-radius:4px;clip-path:polygon(50% 0,61% 22%,86% 8%,78% 34%,100% 40%,80% 58%,96% 82%,68% 74%,60% 100%,46% 78%,22% 96%,26% 68%,0 62%,20% 46%,4% 22%,32% 28%);
 box-shadow:none;-webkit-text-stroke:1px #600;animation:npcpow .5s ease-out}
.npc-bubble.pow::after,.npc-bubble.stars::after{display:none}
.npc-bubble.pow.small{font-size:18px;background:#fff3a0}
.npc-bubble.stars{background:none;box-shadow:none;color:#ffe14a;font:700 20px system-ui;text-shadow:0 0 6px #000;animation:npcspin 1s linear infinite}
@keyframes npcpow{0%{filter:brightness(2)}100%{filter:none}}
@keyframes npcspin{0%{letter-spacing:.1em}50%{letter-spacing:.5em}100%{letter-spacing:.1em}}
.npc-bubble .who{display:block;font:500 10px system-ui,sans-serif;color:#5a6270;text-transform:uppercase;letter-spacing:.06em}`;
    this.root.append(css);
  }

  say(text: string, pos: THREE.Vector3, opts: { who?: string; seconds?: number; small?: boolean; cls?: string; follow?: () => THREE.Vector3 | null } = {}): void {
    // only one bubble per speaker position: drop older bubbles very close by
    if (!opts.cls) for (const b of this.list) if (b.pos.distanceToSquared(pos) < 1 && !b.el.classList.contains("pow") && !b.el.classList.contains("stars")) b.ttl = Math.min(b.ttl, 0.01);
    const el = document.createElement("div");
    el.className = "npc-bubble" + (opts.small ? " small" : "") + (opts.cls ? " " + opts.cls : "");
    if (opts.who) {
      const w = document.createElement("span");
      w.className = "who";
      w.textContent = opts.who;
      el.append(w);
    }
    el.append(document.createTextNode(text));
    this.root.append(el);
    const ttl = opts.seconds ?? Math.min(7, 2.5 + text.length * 0.06);
    this.list.push({ el, pos: pos.clone(), follow: opts.follow ?? null, ttl, life: ttl });
  }

  clear(): void {
    for (const b of this.list) b.el.remove();
    this.list.length = 0;
  }

  update(dt: number, camera: THREE.Camera, w: number, h: number): void {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const b = this.list[i];
      b.ttl -= dt;
      if (b.follow) {
        const p = b.follow();
        if (p) b.pos.copy(p);
      }
      v.copy(b.pos).project(camera);
      const dist = camera.position.distanceTo(b.pos);
      if (b.ttl <= 0 || dist > 90) {
        b.el.remove();
        this.list.splice(i, 1);
        continue;
      }
      if (v.z > 1 || v.z < -1) {
        b.el.style.display = "none";
        continue;
      }
      b.el.style.display = "";
      const x = (v.x * 0.5 + 0.5) * w;
      const y = (-v.y * 0.5 + 0.5) * h;
      const s = Math.max(0.6, Math.min(1, 14 / Math.max(1, dist)));
      b.el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -100%) scale(${s.toFixed(2)})`;
      b.el.style.opacity = String(Math.min(1, b.ttl * 2, (b.life - b.ttl) * 6));
    }
  }
}
