import * as THREE from "three";
import type { Rng } from "./rng";
import { Boxes, clearSpot, type Spot } from "../ui/clearSpot";
import { TOUCH } from "../ui/device";
import { PlateBoxes } from "../ui/plateBoxes";
import { soupServed } from "../peasoup/rules";
import { EVE_PEACE_H } from "../season/christmasEve";
import { lightNight } from "../season/evening";
import { speechLayer, subtitles, type Sub } from "../ui/subtitles";
import { wx } from "../weather/state";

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
  | "bear"
  | "moose"
  | "hunter"
  | "herder"
  | "guide"
  | "snowshoer"
  | "photographer"
  | "camper"
  | "lost"
  | "dog"
  | "game";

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
  bear: "brown bear",
  moose: "moose",

  hunter: "hunter",
  herder: "reindeer herder",
  guide: "snowshoe guide",
  snowshoer: "snowshoe tourist",
  photographer: "aurora photographer",
  camper: "laavu regular",
  lost: "lost tourist",
  dog: "hunting dog",
  game: "your kill",
};

const LINES: Record<Role, string[]> = {
  hunter: [
    "Hare's been laughing at us since October.",
    "Orange vest. Not fashion. It's so Pekka doesn't think you're a moose.",
    "We are hunting hare. The hare is hunting peace and quiet. The hare is winning.",
    "Quiet, please. The dog is working. We are mostly standing.",
    "Coffee is the real reason for hunting. The rifle is so the coffee has something to do.",
    "Ptarmigan? Saw one. It saw us first. It's always like that.",
    "Stand at your passi, they said. Twenty years I stood at my passi. Very good passi.",
  ],
  herder: [
    "These ones? Mine. That one? Also mine. He just doesn't know it yet.",
    "Reindeer are like tourists. They go where it's easy and they eat everything.",
    "Moving them to the winter pasture. They have opinions about the route.",
    "No, you can't ride one. Everybody asks. Nobody listens.",
    "Snowmobile goes brrr, reindeer go… wherever they like, actually.",
  ],
  guide: [
    "Snowshoes: like walking on two tennis rackets, but with more swearing.",
    "Keep together! If you see a track, don't follow it. That one is mine from yesterday.",
    "That? Fox track. Very straight. Foxes don't drink.",
    "We stop for coffee in two kilometres. Or one. Depends on the complaining.",
    "Lapland rule number one: never trust a frozen puddle or a quiet Finn.",
  ],
  snowshoer: [
    "My guide says it's 'just over the hill'. It's been three hills.",
    "I can't feel my face. Is that normal? He said it's normal.",
    "I paid 89 euros to walk slowly in the dark. Best day of my life, honestly.",
    "Have you seen a reindeer? We were promised a reindeer.",
  ],
  photographer: [
    "Kp index says 5. The cloud says no.",
    "I have been standing here since eight. The aurora is shy. My toes are gone.",
    "Don't use the flash! …Oh. It's not a flash. That's your face. Sorry.",
    "Twenty-second exposure. Please stop moving. Actually, please stop existing in my frame.",
    "The forecast app is very confident. So was I, four hours ago.",
    "Cloud, cloud, cloud. I could have photographed cloud in Manchester.",
  ],
  camper: [
    "Makkara? Grill it yourself or don't, it's black on the outside either way.",
    "This laavu has the best view in Lapland. Of the fire.",
    "The kuukkeli will steal your sausage. Accept it. It's tradition.",
    "Coffee from the fire. Strong enough to grow a beard. On anyone.",
    "Sit. Warm your hands. Nobody talks for twenty minutes. That's the Finnish party.",
  ],
  lost: [
    "Is this the way to the village? Everything is a tree. All of them.",
    "My phone says I am in a 'forest'. Very helpful, thank you, phone.",
    "I followed a snowshoe trail. It turned out to be a hare's.",
    "Please. Village. Lights. Glögi. Which way?",
  ],
  dog: [
    "*Woof! WOOF! Woof!*",
    "*sniffs your pockets for makkara*",
    "*a curly tail wags at you, then the dog remembers it's working*",
    "The spitz barks at a spruce. There is a bird in it. Probably.",
  ],
  game: [
    "(It is very still. You thank it, quietly, the way the hunters do.)",
    "(Still warm. The snow is very quiet.)",
    "(You crouch next to it. The forest waits.)",
  ],
  moose: [
    "*chews a birch twig, slowly, at you*",
    "The moose looks at you the way a Finn looks at small talk.",
    "*a low huff*",
    "The moose regards you from a great height and goes back to its willow.",
    "Hirvi says nothing. It has said nothing for nine thousand years.",
  ],
  bear: [
    "*huff*",
    "The bear listens. It does not reply. Bears don't do small talk.",
    "*a long, unimpressed sniff*",
    "The bear blinks slowly. You are being assessed.",
  ],
  reindeer: [],
  patrol: [],
  bouncer: [],
  bartender: [],
  police: [
    "Moi. Everything okay here? Good. Keep it that way.",
    "Poliisi. Just checking. Nice hat.",
    "Have you been drinking? …Everybody has been drinking. Carry on.",
    "We have one rule here: don't make us run. Not in these boots.",
    "Kittilä has the best putka in Lapland. Don't try it.",
  ],
  local: [
    "Moi!",
    "Moi moi. Cold today? No. This is normal.",
    "You call this cold? Shorts weather, nearly.",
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
    "My phone died in the cold. So did my will to live.",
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
    "Kelkkamäki! The sled hill! Come!",
  ],
  driver: ["Taksi? Twenty euros to anywhere. Forty to back here.", "Poro on the road. Again. We wait."],
  liftop: ["Lift pass, please. Thank you. Kiitos. Next!", "Bar down, please. Yes, it's mandatory. Yes, even for you.", "Skis together, sit down, smile."],
  partier: [
    "Kippis!",
    "Après-ski! Dancing in ski boots is a sport here.",
    "Lonkero for everybody! You pay.",
    "Come inside, the DJ plays the same techno song every hour.",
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

const AMBIENT = ["Moi!", "Kippis!", "Haha!", "Brrr…", "Joo joo.", "Perkele…", "Hei!", "No niin.", "Ihana!", "Kylmä!", "Okei."];

const MORE: Partial<Record<Role, string[]>> = {
  local: [
    "In Finland we have two seasons. Winter, and the green winter.",
    "Small talk? We had some in 1987. It was enough.",
    "My neighbour said 'hello' to me in the shop. I had to move house.",
    "Sisu is when your car doesn't start and you walk to Kittilä. Twice.",
    "Tourists ask where the city is. This is the city. The reindeer is the mayor.",
    "Kaamos is not 'dark'. It is 'cosy'. Very, very cosy. For two months.",
    "My cousin opened a sauna inside his sauna. Business is good.",
    "Ten degrees warmer tomorrow. Barbecue weather.",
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
    "The DJ played a song about a beach and I felt the sand. In Lapland. Magic.",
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
  boarder: ["I landed a 540. Sideways. It still counts, bro.", "Bindings? Frozen. Hands? Frozen. Vibe? Immaculate."],
  kid: [
    "I licked a lamp post once. Now I'm smarter.",
    "My grandpa skis to the shop. Uphill both ways. He says.",
    "Did you see the northern lights? I saw them. They said hi.",
  ],
  liftop: ["Smile, you're paying to sit in this wind.", "If you drop a pole, it's the mountain's pole now."],
  partier: [
    "Ski boots on the dance floor! It's not dancing, it's clomping with passion!",
    "Hullu Porsas closes at half past three. Then we go to Hullu Porsas again in my head.",
    "Next round is on Mikko. Mikko is in the snowbank. Mikko agreed.",
  ],
  police: ["Snowmobile on the main road? Hmm. Show me your sisu. And your licence.", "Please stop asking if we have reindeer patrol. We don't. Yet."],
  bartender: ["Kaamos Cola or Pörriäinen mixer? Both taste like poor choices. Popular.", "Happy hour 15 to 18. After that, regular hour. Sadder, same price."],
};
for (const k of Object.keys(MORE) as Role[]) LINES[k].push(...MORE[k]!);

const NIGHT: Partial<Record<Role, string[]>> = {
  local: [
    "Look up. No, UP. Revontulet. Don't whistle.",
    "Grandma said the fox sweeps its tail on the fells and makes the lights. Grandma also said I was a fox.",
    "A cold night. Perfect for drying socks outside. They become planks.",
  ],
  tourist: [
    "Is that green thing the aurora or a hotel sign?",
    "We stood outside for four hours. We saw a satellite. Ten out of ten.",
    "My camera says 'battery cold'. Me too, camera.",
  ],
  drunk: [
    "The sky is GREEN. Is that me or the sky? …Both?",
    "Last kebab or first breakfast? Philosophy!",
    "I whistled at the lights. Now they follow me. Help.",
  ],
  partier: ["After-party at someone's mökki! Which someone? Find out!"],
  skier: ["Night skiing under the floodlights. Like a fridge, but faster."],
  kid: ["I'm not tired. I'm just resting my eyes for the aurora."],
};

/** Said while half the day's length is at most `half` hours. */
const POLAR_NIGHT: Partial<Record<Role, { half: number; line: string }>> = {
  partier: { half: 2, line: "The night is young! The night is also 20 hours long here." },
  skier: { half: 0, line: "Who needs sleep when the sun doesn't come up anyway?" },
};

const AMBIENT_MORE = ["Kippis kippis!", "Ihan sama.", "Noh.", "Jaaha.", "Voi ei!", "Kaamos!", "Sisu!", "Hyvä hyvä."];

const SOUP_DAY: Partial<Record<Role, string[]>> = {
  local: ["Thursday. Soup at eleven, mustard argument at five past.", "I don't agree to anything on a Thursday after lunch."],
  tourist: ["They asked me where I put the mustard. I think I failed.", "The pancake comes AFTER the pea soup. We checked with three people."],
  instructor: ["The class skis slower after lunch. It's physics. Mostly peas."],
  skier: ["Don't stand right behind me in the lift queue. It's Thursday."],
  kid: ["I had two pancakes and one pea."],
  liftop: ["On Thursdays I keep the window of the hut open. All winter."],
  driver: ["I take calls after the soup. Everybody knows that."],
  patrol: ["We had soup. Fall somewhere easy, please."],
};

const EVE_DAY: Partial<Record<Role, string[]>> = {
  local: ["They read the Christmas peace on television at noon. Nobody has honked since.", "First the sauna, then the ham. Other orders have been tried."],
  tourist: ["Everything shuts at three today. We have a cabin, a ham and no oven instructions."],
  driver: ["One more drive and then home. The ham has been in the oven since last night."],
  skier: ["Last runs before the sauna. After the sauna there is a ham."],
  kid: ["He comes TONIGHT. I am not asleep, I am on guard."],
};

/** Picks a line that was not among the last few picked; the oldest of them when all were. */
export class FreshPick {
  private readonly last: string[] = [];
  constructor(private readonly keep: number) {}
  pick(rng: Rng, lines: readonly string[]): string {
    const from = Math.floor(rng.next() * lines.length);
    let line = lines[from],
      age = Number.POSITIVE_INFINITY;
    for (let i = 0; i < lines.length; i++) {
      const l = lines[(from + i) % lines.length];
      const at = this.last.indexOf(l);
      if (at < 0) {
        line = l;
        break;
      }
      if (at < age) {
        age = at;
        line = l;
      }
    }
    const at = this.last.indexOf(line);
    if (at >= 0) this.last.splice(at, 1);
    this.last.push(line);
    if (this.last.length > this.keep) this.last.shift();
    return line;
  }
}
const spoken = new FreshPick(60);
const muttered = new FreshPick(12);

export function lineFor(role: Role, rng: Rng, hour?: number): string {
  const { season } = wx;
  const evening = hour !== undefined && season.christmasEve && hour >= EVE_PEACE_H ? EVE_DAY[role] : undefined;
  if (evening && rng.next() < 0.4) return spoken.pick(rng, evening);
  const night = NIGHT[role];
  if (night && hour !== undefined && (hour >= 21 || hour < 4) && !lightNight(season.sun) && rng.next() < 0.4) {
    const polar = POLAR_NIGHT[role];
    return polar && season.sun.half <= polar.half && rng.next() < 0.5 ? polar.line : spoken.pick(rng, night);
  }
  const soup = soupServed(season, hour) ? SOUP_DAY[role] : undefined;
  if (soup && rng.next() < 0.3) return spoken.pick(rng, soup);
  return spoken.pick(rng, LINES[role]);
}
export function roleName(role: Role | null | undefined): string | undefined {
  if (!role) return undefined;
  const l = role === "partier" ? "après-skier" : role === "drunk" ? "happy tourist" : ROLE_LABEL[role];
  return l.charAt(0).toUpperCase() + l.slice(1);
}
export function ambientLine(rng: Rng): string {
  return muttered.pick(rng, rng.next() < 0.25 ? AMBIENT_MORE : AMBIENT);
}

interface Bubble {
  el: HTMLDivElement;
  width: number;
  height: number;
  world: boolean;
  measure: boolean;
  sub: Sub | null;
  subLive: boolean;
  ttl: number;
  life: number;
  key: string;
  speaker: object | number | string | null;
  pos: THREE.Vector3;
  follow: (() => THREE.Vector3 | null) | null;
  spot: Spot | null;
}

export interface SayOpts {
  who?: string;
  seconds?: number;
  small?: boolean;
  cls?: string;
  follow?: () => THREE.Vector3 | null;
  speaker?: object | number | string;
  ambient?: boolean;
  prio?: number;
  range?: number;
  worldBubble?: boolean;
  /** false: the words are written elsewhere on the screen already */
  caption?: boolean;
}

const v = new THREE.Vector3();
const NAMED = /^([A-ZÅÄÖ][\p{L}.'-]*(?: [A-ZÅÄÖ][\p{L}.'-]*)?): (.+)$/u;

export class Bubbles {
  readonly root: HTMLDivElement;
  listener: { x: number; y: number; z: number } | null = null;
  private list: Bubble[] = [];
  private cam = new THREE.Vector3();
  private hasCam = false;
  private insetL = 0;
  private insetR = 0;
  private orientation = -1;
  private viewportW = 0;
  private viewportH = 0;
  private mutedUntil = 0;
  private plates = new PlateBoxes();
  private taken = new Boxes();
  private spot: Spot = { x: 0, y: 0 };

  constructor(parent: HTMLElement = speechLayer()) {
    this.root = document.createElement("div");
    this.root.className = "npc-bubbles";
    Object.assign(this.root.style, { position: "fixed", inset: "0", pointerEvents: "none", overflow: "hidden", zIndex: "5" });
    parent.append(this.root);
  }

  say(text: string, pos: THREE.Vector3, opts: SayOpts = {}): void {
    if (performance.now() < this.mutedUntil) return;
    if (opts.cls === "pow" || opts.cls === "stars") return;
    text = text.trim();
    if (!text) return;
    let who = opts.who;
    if (!who) {
      const m = NAMED.exec(text);
      if (m) {
        who = m[1];
        text = m[2];
      }
    }
    const letters = text.replace(/[^\p{L}]/gu, "");
    const shout = letters.length >= 4 && letters === letters.toUpperCase();
    const range = opts.range ?? (shout ? 35 : who ? 26 : 18);
    const l = this.listener ?? (this.hasCam ? this.cam : null);
    if (l) {
      const dx = pos.x - l.x,
        dy = pos.y - l.y,
        dz = pos.z - l.z;
      if (dx * dx + dy * dy * 0.25 + dz * dz > range * range) return;
    }
    const prio = opts.prio ?? (opts.ambient ? 0 : who || !opts.small ? 2 : 1);
    const sub = opts.caption === false ? null : subtitles.offer(text, who, prio, opts.seconds ?? 0);
    const worldBubble = opts.worldBubble ?? !!opts.follow;
    if (!sub && !worldBubble) return;
    const color = sub?.color ?? subtitles.colorFor(who ?? "");
    const bubbleLife = sub?.life ?? Math.min(8, Math.max(opts.seconds ?? 0, Math.min(7, 2 + text.length * 0.06)));
    const key = `${who ?? ""}|${text}`;
    if (!sub && worldBubble && opts.speaker !== undefined)
      for (const b of this.list)
        if (b.world && b.speaker === opts.speaker && b.key === key) {
          if (b.follow && !b.follow()) continue;
          b.follow = opts.follow ?? b.follow;
          b.pos.copy(pos);
          b.ttl = Math.max(b.ttl, bubbleLife);
          b.life = Math.max(b.life, bubbleLife);
          return;
        }
    for (const b of this.list)
      if (b.speaker !== null && opts.speaker !== undefined ? b.speaker === opts.speaker : b.pos.distanceToSquared(pos) < 1) {
        if (b.world) b.ttl = Math.min(b.ttl, 0.25);
        else if (b.sub) b.sub.ttl = Math.min(b.sub.ttl, 0.25);
      }
    const el = document.createElement("div");
    el.className = worldBubble ? "chat-bubble" : "sub-cue";
    if (worldBubble && who) {
      const name = document.createElement("b");
      name.style.color = color;
      name.textContent = `${who}:`;
      el.append(name);
    } else el.style.color = color;
    el.append(document.createTextNode(worldBubble ? text : "…"));
    this.root.append(el);
    this.list.push({
      el,
      width: worldBubble ? el.offsetWidth : 0,
      height: worldBubble ? el.offsetHeight : 0,
      world: worldBubble,
      measure: false,
      sub,
      subLive: !!sub,
      ttl: bubbleLife,
      life: bubbleLife,
      key,
      speaker: opts.speaker ?? null,
      pos: pos.clone(),
      follow: opts.follow ?? null,
      spot: null,
    });
  }

  clear(): void {
    for (const b of this.list) {
      b.el.remove();
      if (b.subLive && b.sub) subtitles.drop(b.sub);
    }
    this.list.length = 0;
    this.mutedUntil = performance.now() + 300;
  }

  private readInsets(): void {
    const probe = document.createElement("div");
    probe.style.cssText =
      "position:fixed;visibility:hidden;pointer-events:none;padding-left:env(safe-area-inset-left);padding-right:env(safe-area-inset-right)";
    document.body.appendChild(probe);
    const cs = getComputedStyle(probe);
    this.insetL = parseFloat(cs.paddingLeft) || 0;
    this.insetR = parseFloat(cs.paddingRight) || 0;
    probe.remove();
  }

  update(dt: number, camera: THREE.Camera, w: number, h: number): void {
    this.cam.setFromMatrixPosition(camera.matrixWorld);
    this.hasCam = true;
    subtitles.tick();
    const angle = screen.orientation?.angle ?? 0;
    if (w !== this.viewportW || h !== this.viewportH || angle !== this.orientation) {
      this.orientation = angle;
      this.viewportW = w;
      this.viewportH = h;
      this.readInsets();
      for (const b of this.list) b.measure = b.world;
    }
    const boxes = TOUCH ? this.taken : this.plates.boxes;
    if (TOUCH) boxes.clear();
    else if (this.list.length) this.plates.update(this.root);
    const plates = boxes.n;
    for (let i = this.list.length - 1; i >= 0; i--) {
      const b = this.list[i];
      const s = b.sub;
      if (s) s.ttl -= dt;
      if (b.world) b.ttl -= dt;
      if (b.subLive && s && s.ttl <= 0) {
        subtitles.drop(s);
        b.subLive = false;
      }
      if ((b.world ? b.ttl : (s?.ttl ?? 0)) <= 0) {
        b.el.remove();
        if (b.subLive && s) subtitles.drop(s);
        this.list.splice(i, 1);
        continue;
      }
      if (b.follow) {
        const p = b.follow();
        if (p) b.pos.copy(p);
        else if (b.world) {
          b.el.remove();
          if (b.subLive && s) subtitles.drop(s);
          this.list.splice(i, 1);
          continue;
        } else {
          b.el.style.display = "none";
          continue;
        }
      }
      if (b.measure) {
        b.el.style.display = "";
        const width = b.el.offsetWidth;
        if (width > 0) {
          b.width = width;
          b.height = b.el.offsetHeight;
          b.measure = false;
        }
      }
      const ttl = b.world ? b.ttl : (s?.ttl ?? 0);
      const life = b.world ? b.life : (s?.life ?? 0);
      const a = Math.min(1, ttl * 2.5, (life - ttl) * 8);
      if (b.subLive && s) s.el.style.opacity = String(a * (s.el.classList.contains("old") ? 0.8 : 1));
      v.copy(b.pos).project(camera);
      const dist = this.cam.distanceTo(b.pos);
      if (v.z > 1 || v.z < -1 || dist > 60 || (!b.world && (!s || s.dying || s.el.offsetParent === null))) {
        b.el.style.display = "none";
        continue;
      }
      b.el.style.display = "";
      let x = (v.x * 0.5 + 0.5) * w;
      let y = (-v.y * 0.5 + 0.5) * h;
      const k = Math.max(0.6, Math.min(1, 14 / Math.max(1, dist)));
      if (b.width) {
        const half = (b.width * k) / 2;
        const height = b.height * k;
        x = Math.max(this.insetL + 8 + half, Math.min(w - this.insetR - 8 - half, x));
        y = Math.max(8 + height, Math.min(h - 8, y));
        const spot = this.spot;
        spot.x = x - half;
        spot.y = y - height;
        clearSpot(spot, half * 2, height, boxes, w - 8 - half * 2, h - 8 - height, b.spot);
        x = spot.x + half;
        y = spot.y + height;
        b.spot ??= { x: 0, y: 0 };
        b.spot.x = spot.x;
        b.spot.y = spot.y;
        boxes.add(spot.x, spot.y, spot.x + half * 2, spot.y + height);
      }
      b.el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -100%) scale(${k.toFixed(2)})`;
      b.el.style.opacity = String(a);
    }
    boxes.n = plates;
  }
}
