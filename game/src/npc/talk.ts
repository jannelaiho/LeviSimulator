import * as THREE from "three";
import type { Rng } from "./rng";
import { clearSpot, type Spot } from "../ui/clearSpot";
import { PlateBoxes } from "../ui/plateBoxes";
import { mammiServed } from "../mammi/rules";
import { nakitServed } from "../newyearfood/rules";
import { soupServed } from "../peasoup/rules";
import { EVE_PEACE_H } from "../season/christmasEve";
import { lightNight } from "../season/evening";
import { mountSpeechStyle, speechLayer, subtitles, type Sub } from "../ui/subtitles";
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
    "The orange vest is so Pekka doesn't think you're a moose.",
    "We are hunting hare. The hare is winning.",
    "The dog is working. We are mostly standing.",
    "Coffee is the real reason for hunting.",
    "Ptarmigan? Saw one. It saw us first.",
    "Twenty years I stood at my passi. Very good passi.",
  ],
  herder: [
    "That one? Mine. He just doesn't know it yet.",
    "Reindeer are like tourists. They go where it's easy and they eat everything.",
    "They have opinions about the route.",
    "No, you can't ride one. Everybody asks. Nobody listens.",
    "Snowmobile goes brrr, reindeer go… wherever they like, actually.",
  ],
  guide: [
    "Snowshoes: two tennis rackets, but with more swearing.",
    "Don't follow that track. It is mine from yesterday.",
    "That? Fox track. Very straight. Foxes don't drink.",
    "We stop for coffee in two kilometres. Or one. Depends on the complaining.",
    "Never trust a frozen puddle.",
  ],
  snowshoer: [
    "My guide says it's 'just over the hill'. It's been three hills.",
    "I can't feel my face. The guide said it's normal.",
    "I paid 89 euros to walk slowly in the dark. Best day of my life.",
    "Have you seen a reindeer? We were promised a reindeer.",
  ],
  photographer: [
    "Kp index says 5. The cloud says no.",
    "I have been standing here since eight. My toes are gone.",
    "Don't use the flash! …Oh. That's your face. Sorry.",
    "Twenty-second exposure. Please stop existing in my frame.",
    "The forecast app is very confident. So was I, four hours ago.",
    "Cloud, cloud, cloud. I could have photographed cloud in Manchester.",
  ],
  camper: [
    "Makkara? It's black on the outside either way.",
    "Best view on the fell. Of the fire.",
    "The kuukkeli will steal your sausage. It's tradition.",
    "Coffee from the fire. Strong enough to grow a beard.",
    "Nobody has talked for twenty minutes. Good party.",
  ],
  lost: [
    "Is this the way to the village? Everything is a tree.",
    "My phone says I am in a 'forest'. Very helpful.",
    "I followed a snowshoe trail. It turned out to be a hare's.",
    "Please. Village. Lights. Glögi. Which way?",
  ],
  dog: [
    "*Woof! WOOF! Woof!*",
    "*sniffs your pockets for makkara*",
    "*wags at you, then remembers it's working*",
    "The spitz barks at a spruce. There is a bird in it. Probably.",
  ],
  game: ["(You thank it, quietly, the way the hunters do.)", "(Still warm. The snow is very quiet.)", "(You crouch next to it. The forest waits.)"],
  moose: [
    "*chews a birch twig, slowly, at you*",
    "*a low huff*",
    "The moose regards you from a great height and goes back to its willow.",
    "Hirvi says nothing. It has said nothing for nine thousand years.",
  ],
  bear: ["*huff*", "The bear listens. It does not reply.", "*a long, unimpressed sniff*", "The bear blinks slowly. You are being assessed."],
  reindeer: [],
  patrol: [],
  bouncer: [],
  bartender: [],
  police: [
    "Everything okay here? Good. Keep it that way.",
    "Poliisi. Just checking. Nice hat.",
    "Have you been drinking? …Everybody has. Carry on.",
    "One rule: don't make us run. Not in these boots.",
    "The putka in Kittilä has one blanket. Don't try it.",
  ],
  local: [
    "Moi!",
    "Moi moi. Cold today? No. This is normal.",
    "You call this cold? Shorts weather, nearly.",
    "Ei se mitään. It's nothing.",
    "You walk like a tourist. We all were once. No we weren't.",
    "Sauna first, then talk.",
    "Joo.",
    "Reindeer own this place, we just rent.",
    "Perkele, my car doesn't start. Again.",
    "Don't whistle at the northern lights. They take you.",
    "Kiitos, bye.",
  ],
  tourist: [
    "Which way to the gondola? I've been walking for an hour.",
    "My eyelashes froze. Is that normal?",
    "I tried to say 'kiitos' and the waiter laughed at me.",
    "We came for the aurora. So far we've seen a lot of dark.",
    "How do you pronounce 'Hullu Porsas'? Holy Pastas?",
    "My phone died in the cold. So did my will to live.",
    "I tried the reindeer stew. I feel bad. It was delicious.",
    "Wunderbar! Aber so kalt!",
    "Selfie? Just one more. Okay, eleven more.",
  ],
  drunk: [
    "Kippis! KIPPIS! …what does kippis mean?",
    "I love you, man. I love this snowbank.",
    "Where's my hotel? With the… the walls.",
    "Have you seen Mikko? He went for kebab in 2019.",
    "One more lonkero. Said that four lonkeros ago.",
    "I did the Black slope today! On my back, mostly!",
    "Shhh… the reindeer are listening.",
    "Jägerhirvi is basically medicine. Probably.",
    "Perkele! I learned that today. Perkele! PERKELE!",
    "Is this the club? A bus stop? Same thing tonight.",
  ],
  instructor: [
    "Bend ze knees! Always ze knees!",
    "Pizza! PIZZA! Not french fries! PIZZA!",
    "Lesson? 90 euros. Dignity not included.",
    "Weight on the downhill ski. No, the OTHER downhill.",
    "Look where you want to go, not at the tree. NOT at the tree!",
    "Group lesson at ten, don't be drunk.",
  ],
  skier: [
    "Fresh corduroy on the Front Slope this morning.",
    "Did you see that guy eat it on the black? Legendary.",
    "My legs are done. My liver is just getting started.",
    "Best snow in Europe. Worst sun in Europe.",
    "Last run! (This is my fifth last run.)",
    "No queue at the North chair. Don't tell anyone.",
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
  liftop: ["Lift pass, please. Kiitos. Next!", "Bar down, please. Yes, even for you.", "Skis together, sit down, smile."],
  partier: [
    "Kippis!",
    "Après-ski! Dancing in ski boots is a sport here.",
    "Lonkero for everybody! You pay.",
    "The DJ plays the same techno song every hour.",
    "Have you tried kossu? You'll remember it. Or not.",
    "Hullu Porsas tonight! You understand? CRAZY!",
    "I'm not drunk, I just can't feel my face.",
  ],
};

LINES.patrol = [
  "Helmet on, speed down, brain on. In that order.",
  "Slow zone! That sign is not a suggestion.",
  "Four tourists out of the trees today. Don't be number five.",
  "Akja ride? You just have to break something first.",
];
LINES.bouncer = [
  "ID.",
  "Not tonight, reindeer.",
  "Queue is over there. All the way over there.",
  "Ski boots are fine. Ski poles are not.",
  "I remember faces. Especially that one.",
];
LINES.bartender = [
  "Lonkero, beer or glögi? Choose wisely.",
  "Après-ski special: two beers for the price of two beers.",
  "Kippis! That'll be nine euros.",
  "Warm glögi! Warms the hands, ruins the morning.",
];
LINES.reindeer = [
  "*chews lichen, judging you silently*",
  "The reindeer stares at you like you owe it money.",
  "*snort* (Translation from Reindeer: 'tourists'.)",
  "It's not moving. You're the one who has to move.",
  "The reindeer ALWAYS has right of way.",
];

const AMBIENT = ["Moi!", "Kippis!", "Haha!", "Brrr…", "Joo joo.", "Perkele…", "Hei!", "No niin.", "Ihana!", "Kylmä!", "Okei."];

const MORE: Partial<Record<Role, string[]>> = {
  local: [
    "My neighbour said 'hello' to me. I had to move house.",
    "This is the city. The reindeer is the mayor.",
    "My cousin opened a sauna inside his sauna. Business is good.",
    "Ten degrees warmer tomorrow. Barbecue weather.",
  ],
  tourist: [
    "Kaamos Cola tastes like a forest at night. I love it?",
    "The brochure said 'cosy'. The room is 9 square metres.",
    "The Husky Feelings™ huskies did not have feelings for me.",
    "I asked a local for the centre. He pointed at a kiosk.",
    "Everyone stands two metres apart at the bus stop. Is it a dance?",
    "I said 'Moi' to a man at the bus stop. I think we're married.",
    "My GPS says 'continue straight for 140 km'. I have a ski pass for 3 days.",
  ],
  drunk: [
    "Lonkero plus glögi. I call it 'the Tuesday'.",
    "Who put a mountain here?! I was going to walk home!",
    "I am going to be FRIENDS with a reindeer.",
    "Salmiakki Supreme shot! Tastes like a tyre that loves you.",
    "My ski boots are on the wrong feet. Or I am.",
    "The DJ played a song about a beach and I felt the sand.",
  ],
  instructor: ["Lean forward! The mountain is not going to hug you!", "Snowplough is not a lifestyle. It is a phase.", "I've seen kids of three ski better."],
  skier: [
    "I did eleven runs. Or one run eleven times.",
    "Front Slope is for warming up. The terrace is for warming down.",
    "Pörriäinen energy drink at the top, regret at the bottom.",
    "Total yard sale. Poles went further than the person.",
  ],
  boarder: ["I landed a 540. Sideways. It still counts, bro.", "Bindings? Frozen. Hands? Frozen. Vibe? Immaculate."],
  kid: ["I licked a lamp post once. Now I'm smarter.", "My grandpa skis to the shop. Uphill both ways.", "I saw the northern lights. They said hi."],
  liftop: ["Smile, you're paying to sit in this wind.", "If you drop a pole, it's the mountain's pole now."],
  partier: [
    "It's not dancing, it's clomping with passion!",
    "Hullu Porsas closes at half past three. Not in my head.",
    "Next round is on Mikko. Mikko is in the snowbank.",
  ],
  police: ["Your licence, please. No, that's a ski pass.", "We don't have a reindeer patrol. Yet."],
  bartender: ["Kaamos Cola or Pörriäinen mixer? Both taste like poor choices.", "Happy hour 15 to 18. After that, sadder, same price."],
};
for (const k of Object.keys(MORE) as Role[]) LINES[k].push(...MORE[k]!);

const NIGHT: Partial<Record<Role, string[]>> = {
  local: ["Look up. Revontulet. Don't whistle.", "Grandma said a fox's tail makes the lights.", "Perfect night for drying socks outside. They become planks."],
  tourist: ["Is that green thing the aurora or a hotel sign?", "Four hours outside. We saw a satellite.", "My camera says 'battery cold'. Me too, camera."],
  drunk: ["The sky is GREEN. Or is that me?", "Last kebab or first breakfast? Philosophy!", "I whistled at the lights. Now they follow me."],
  partier: ["After-party at someone's mökki! Which someone? Find out!"],
  skier: ["Night skiing under the floodlights. Like a fridge, but faster."],
  kid: ["I'm just resting my eyes for the aurora."],
};

/** Said while half the day's length is at most `half` hours. */
const POLAR_NIGHT: Partial<Record<Role, { half: number; line: string }>> = {
  partier: { half: 2, line: "The night is young! The night is also 20 hours long here." },
  skier: { half: 0, line: "Who needs sleep when the sun doesn't come up anyway?" },
};

const AMBIENT_MORE = ["Kippis kippis!", "Ihan sama.", "Noh.", "Jaaha.", "Voi ei!", "Kaamos!", "Hyvä hyvä."];

const SOUP_DAY: Partial<Record<Role, string[]>> = {
  local: ["Thursday. Soup at eleven, mustard argument at five past.", "I agree to nothing on a Thursday after lunch."],
  tourist: ["They asked where I put the mustard. I think I failed.", "The pancake comes AFTER the pea soup. We checked."],
  instructor: ["The class skis slower after lunch. Mostly peas."],
  skier: ["Don't stand right behind me in the lift queue. It's Thursday."],
  kid: ["I had two pancakes and one pea."],
  liftop: ["On Thursdays I keep the window open. All winter."],
  driver: ["I take calls after the soup."],
  patrol: ["We had soup. Fall somewhere easy, please."],
};

const MAMMI_DAY: Partial<Record<Role, string[]>> = {
  local: ["Mämmi needs more cream. The cream needs more mämmi."],
  tourist: ["I ate something black from a birch box. I had seconds."],
  skier: ["Mämmi before the lift. I weigh the same as the chair now."],
  kid: ["I got an egg. Mum got the mämmi. Fair."],
};

const NAKIT_DAY: Partial<Record<Role, string[]>> = {
  local: ["Potato salad on the last day, potato salad on the first. Then it is January."],
  tourist: ["They boiled small sausages and the whole table cheered. So did I."],
  skier: ["Cold sausages for breakfast. The year is going well."],
  kid: ["I ate nine sausages. Dad counted eight."],
};

const EVE_DAY: Partial<Record<Role, string[]>> = {
  local: ["Christmas peace was read at noon. Nobody has honked since.", "First the sauna, then the ham."],
  tourist: ["We have a cabin, a ham and no oven instructions."],
  driver: ["One more drive, then home. The ham is in the oven."],
  skier: ["Last runs before the sauna. Then there is a ham."],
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
  const lunch = mammiServed(season) ? MAMMI_DAY[role] : nakitServed(season) ? NAKIT_DAY[role] : soupServed(season, hour) ? SOUP_DAY[role] : undefined;
  if (lunch && rng.next() < 0.3) return spoken.pick(rng, lunch);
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
  private spot: Spot = { x: 0, y: 0 };

  constructor(parent: HTMLElement = speechLayer()) {
    mountSpeechStyle();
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
      width: el.offsetWidth,
      height: el.offsetHeight,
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
      for (const b of this.list) b.measure = true;
    }
    if (this.list.length) this.plates.update(this.root);
    const boxes = this.plates.boxes;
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
      const half = (b.width * k) / 2;
      const height = b.height * k;
      let covers = false;
      if (!b.world) covers = boxes.hits(x - half, y - height, half * 2, height);
      else if (b.width) {
        const minX = this.insetL + 8;
        const maxX = w - this.insetR - 8 - half * 2;
        x = Math.max(minX, Math.min(maxX, x - half)) + half;
        y = Math.max(8 + height, Math.min(h - 8, y));
        const spot = this.spot;
        spot.x = x - half;
        spot.y = y - height;
        clearSpot(spot, half * 2, height, boxes, maxX, h - 8 - height, b.spot, minX);
        x = spot.x + half;
        y = spot.y + height;
        b.spot ??= { x: 0, y: 0 };
        b.spot.x = spot.x;
        b.spot.y = spot.y;
        boxes.add(spot.x, spot.y, spot.x + half * 2, spot.y + height);
      }
      b.el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -100%) scale(${k.toFixed(2)})`;
      b.el.style.opacity = covers ? "0" : String(a);
    }
    boxes.n = plates;
  }
}
