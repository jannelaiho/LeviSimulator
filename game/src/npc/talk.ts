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


// ---------------------------------------------------------------- (content) more chatter
// Finnish-flavoured humour; parody brands only.
const MORE: Partial<Record<Role, string[]>> = {
  local: [
    "In Finland we have two seasons. Winter, and the green winter.",
    "Small talk? We had some in 1987. It was enough.",
    "My neighbour said 'hello' to me in the shop. I had to move house.",
    "Sisu is when your car doesn't start and you walk to Kittilä. Twice.",
    "Tourists ask where the city is. This is the city. The reindeer is the mayor.",
    "Kaamos is not 'dark'. It is 'cosy'. Very, very cosy. For two months.",
    "My cousin opened a sauna inside his sauna. Business is good.",
    "Ten degrees warmer tomorrow. So, −14. Barbecue weather.",
    "You want Finnish happiness? Silence, coffee, and nobody visiting.",
  ],
  tourist: [
    "I bought the Kaamos Cola. It tastes like a forest at night. I love it?",
    "The hotel brochure said 'cosy'. The room is 9 square metres. It IS cosy.",
    "We booked the Husky Feelings™ tour. The huskies did not have feelings for me.",
    "Ich habe gefragt: 'Where is the centre?' He pointed at a kiosk.",
    "Why does everyone stand two metres apart at the bus stop? Is it a dance?",
    "I said 'Moi' to a Finn and now I think we're married.",
    "My GPS says 'continue straight for 140 km'. I have a ski pass for 3 days.",
  ],
  drunk: [
    "I invented a new drink. Lonkero plus glögi. I call it 'the Tuesday'.",
    "Who put a mountain here?! I was going to walk home!",
    "I am going to pet a reindeer. I am going to be FRIENDS with a reindeer.",
    "Salmiakki Supreme shot! Tastes like a tyre that loves you.",
    "My ski boots are on the wrong feet. Or I am. Hard to say.",
    "The DJ played Sandstorm and I felt the sand. In Lapland. Magic.",
  ],
  instructor: [
    "Lean forward! The mountain is not going to hug you!",
    "Snowplough is not a lifestyle. It is a phase.",
    "I've seen kids of three ski better. They were Finnish, so, fair.",
  ],
  skier: [
    "I did eleven runs. Or one run eleven times. Same view.",
    "Front Slope is for warming up. The terrace is for warming down.",
    "Pörriäinen energy drink at the top, regret at the bottom.",
    "Somebody yard-saled at the Fun Park. Poles went further than the person.",
  ],
  boarder: [
    "I landed a 540. Sideways. It still counts, bro.",
    "Bindings? Frozen. Hands? Frozen. Vibe? Immaculate.",
  ],
  kid: [
    "I licked a lamp post once. Now I'm smarter.",
    "My grandpa skis to the shop. Uphill both ways. He says.",
    "Did you see the northern lights? I saw them. They said hi.",
  ],
  liftop: [
    "Smile, it's −25 and you're paying for this.",
    "If you drop a pole, it's the mountain's pole now.",
  ],
  partier: [
    "Ski boots on the dance floor! It's not dancing, it's clomping with passion!",
    "Hullu Porsas closes at 4. Then we go to Hullu Porsas again in my head.",
    "Next round is on Mikko. Mikko is in the snowbank. Mikko agreed.",
  ],
  police: [
    "Snowmobile on the main road? Hmm. Show me your sisu. And your licence.",
    "Please stop asking if we have reindeer patrol. We don't. Yet.",
  ],
  bartender: [
    "Kaamos Cola or Pörriäinen mixer? Both taste like poor choices. Popular.",
    "Happy hour 15 to 18. After that, regular hour. Sadder, same price.",
  ],
};
for (const k of Object.keys(MORE) as Role[]) LINES[k].push(...MORE[k]!);

/** (content) late-night / early-morning lines (21:00–04:00): aurora, cold, last kebab. */
const NIGHT: Partial<Record<Role, string[]>> = {
  local: ["Look up. No, UP. Revontulet. Don't whistle.", "Grandma said the fox sweeps its tail on the fells and makes the lights. Grandma also said I was a fox.", "Night, −28. Perfect for drying socks outside. They become planks."],
  tourist: ["Is that green thing the aurora or a hotel sign?", "We stood outside for four hours. We saw a satellite. Ten out of ten.", "My camera says 'battery cold'. Me too, camera."],
  drunk: ["The sky is GREEN. Is that me or the sky? …Both?", "Last kebab or first breakfast? Philosophy!", "I whistled at the lights. Now they follow me. Help."],
  partier: ["The night is young! The night is also 20 hours long here.", "Afterparty at someone's mökki! Which someone? Find out!"],
  skier: ["Night skiing under the floodlights. Like a fridge, but faster.", "Who needs sleep when the sun doesn't come up anyway?"],
  kid: ["I'm not tired. I'm just resting my eyes for the aurora."],
};

/** Short ambient chatter, extra (content) */
const AMBIENT_MORE = ["Kippis kippis!", "Ihan sama.", "Noh.", "Jaaha.", "Voi ei!", "Kaamos!", "Sisu!", "Hyvä hyvä."];

export function lineFor(role: Role, rng: Rng, hour?: number): string {
  const night = NIGHT[role];
  if (night && hour !== undefined && (hour >= 21 || hour < 4) && rng.next() < 0.4) return rng.pick(night);
  return rng.pick(LINES[role]);
}
export function ambientLine(rng: Rng): string {
  return rng.next() < 0.25 ? rng.pick(AMBIENT_MORE) : rng.pick(AMBIENT);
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
    // "Tunturi signage" theme (src/ui/style.css): a flat paper plate with a hairline edge and a small square
    // tail; ambient chatter is a quieter ink plate. No comic bursts: impacts are snow puffs (src/fx/snowPuff.ts).
    css.textContent = `
.npc-bubble{position:absolute;left:0;top:0;transform-origin:50% 100%;max-width:240px;padding:6px 10px 5px;border-radius:2px;
 background:var(--paper,#f4f1e8);color:var(--ink,#11161c);font:500 13px/1.3 var(--f-body,sans-serif);box-shadow:0 0 0 1px rgba(17,22,28,.28);
 white-space:normal;text-align:left;transition:opacity .25s;-webkit-font-smoothing:antialiased}
.npc-bubble::after{content:"";position:absolute;left:50%;bottom:-6px;margin-left:-6px;border:6px solid transparent;border-bottom:0;border-left-width:0;border-top-color:var(--paper,#f4f1e8)}
.npc-bubble.small{font-size:12px;padding:4px 8px 3px;background:var(--plate,rgba(17,22,28,.9));color:var(--paper,#f4f1e8);box-shadow:none}
.npc-bubble.small::after{border-top-color:var(--plate,rgba(17,22,28,.9))}
.npc-bubble.pow{background:none;box-shadow:none;color:var(--paper,#f4f1e8);font:700 18px/1 var(--f-display,sans-serif);letter-spacing:.06em;text-transform:uppercase;
 text-shadow:var(--outline,0 0 2px #000);padding:0}
.npc-bubble.pow::after,.npc-bubble.stars::after{display:none}
.npc-bubble.pow.small{font-size:14px}
.npc-bubble.stars{background:none;box-shadow:none;color:var(--muted,#9aa5b1);font:600 14px/1 var(--f-display,sans-serif);letter-spacing:.2em;text-shadow:var(--outline,0 0 2px #000)}
.npc-bubble .who{display:block;margin-bottom:2px;font:600 11px/1 var(--f-display,sans-serif);color:#5d6874;text-transform:uppercase;letter-spacing:.1em}
.npc-bubble.small .who{color:var(--muted,#9aa5b1)}`;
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
