import { rng } from "../audio/songs";
import { LIBRARY, PRESENTERS, STATION, type Item } from "./station";
import type { Surprise } from "./surprises";

export interface RadioWorld {
  clock: string;
  hour: number;
  tempC: number;
  windMs: number;
  snow: number;
  cloud: number;
  aurora: number;
  wx: { kind: string; name: string; phase: string } | null;
  today: string;
  tomorrow: string;
  upperClosed: boolean;
  closingIn: number | null;
  liftHold: boolean;
  season: string;
  lifts: string[];
  events: { title: string; place: string; at: string; kind: string }[];
  surprises: Surprise[];
  auroraLine: string;
  crashes: { what: string; who: string; ago: number }[];
  crimes: { what: string; who: string; ago: number }[];
  reindeer: number;
  deerHits: number;
  results: { what: string; value: string; who: string }[];
  lost: string[];
  bars: { name: string; style: string; open: string }[];
  tours: { name: string; price: number; hours: string }[];
  company: string;
  slogan: string;
  groomers: number;
}

export const EMPTY_WORLD: RadioWorld = {
  clock: "12:00",
  hour: 12,
  tempC: -14,
  windMs: 3,
  snow: 0.2,
  cloud: 0.4,
  aurora: 0,
  wx: null,
  today: "",
  tomorrow: "",
  upperClosed: false,
  closingIn: null,
  liftHold: false,
  season: "xmas",
  lifts: ["Gondoli 2000", "Levi Six", "Sunny Express", "Glacier Express"],
  events: [],
  surprises: [],
  auroraLine: "",
  crashes: [],
  crimes: [],
  reindeer: 0,
  deerHits: 0,
  results: [],
  lost: [],
  bars: [{ name: "The bar", style: "apres", open: "12:00" }],
  tours: [{ name: "Husky safari", price: 45, hours: "08:00–20:00" }],
  company: "Lapland Overpromise Safaris",
  slogan: "Nature guarantees nothing. Neither do we.",
  groomers: 2,
};

export interface Line {
  at: number;
  who: string;
  text: string;
}

type R = () => number;
const pick = <T>(r: R, a: readonly T[]): T => a[Math.floor(r() * a.length) % a.length];

/** the next of `a` each time the day comes to an item of this kind, so that nothing is said twice in an hour */
const turn = <T>(it: Item, a: readonly T[]): T => a[((it.nth + it.start / 86400) | 0) % a.length];

function temp(w: RadioWorld): string {
  return `${w.tempC < 0 ? "minus " : ""}${Math.abs(Math.round(w.tempC))}`;
}

const Temp = (w: RadioWorld) => {
  const t = temp(w);
  return t[0].toUpperCase() + t.slice(1);
};

function weatherNow(r: R, w: RadioWorld): string[] {
  const out: string[] = [];
  if (w.wx && w.wx.phase !== "easing") {
    const k = w.wx.kind;
    if (k === "blizzard")
      out.push(
        w.wx.phase === "warning"
          ? `Weather warning: a blizzard is on its way. ${w.upperClosed ? "The upper lifts are already closed." : "Upper lifts will close."} Go indoors, or at least go sideways.`
          : `It is a proper blizzard out there. Visibility is about one reindeer. Stay in the bar, as the authorities recommend. They don't, but they should.`,
      );
    else if (k === "cold") out.push(`Pakkanen, ${temp(w)} degrees. Cars won't start, people won't either. Cover your face, and the face of anyone you love.`);
    else if (k === "bluebird")
      out.push(`A bluebird day: clear sky, ${temp(w)}, the sun is technically up. Sunglasses if you have them, squinting if you don't.`);
    else if (k === "powder") out.push(`Fresh powder overnight. If your boss calls, you are in a meeting. On the fell.`);
    else out.push(`${w.wx.name} in Levi today.`);
  } else if (w.snow > 0.6)
    out.push(`Heavy snow, ${temp(w)} degrees. The ploughs are out. Please don't park where the ploughs want to be, which is everywhere.`);
  else if (w.snow > 0.25) out.push(`Light snow, ${temp(w)} degrees, wind ${Math.round(w.windMs)} metres per second. Normal. Very normal.`);
  else
    out.push(
      pick(r, [
        `Clear and ${temp(w)} degrees. The kind of cold that makes your nose hairs crunch.`,
        `${Temp(w)} degrees and dry. Hanki is perfect. Your eyelashes may freeze together; that is a feature.`,
        `It is ${temp(w)} in the village and colder on the fell, as usual. Nobody is surprised.`,
      ]),
    );
  if (w.tomorrow) out.push(`Forecast: ${w.tomorrow.replace(/\.$/, "")}.`);
  else if (w.today) out.push(`Today: ${w.today.replace(/\.$/, "")}.`);
  return out;
}

function liftsLine(r: R, w: RadioWorld): string {
  if (w.liftHold) return "Lifts: everything is stopped for the weather. The lift staff are having coffee. Join them in spirit.";
  if (w.upperClosed)
    return `Lifts: the upper lifts are closed for wind${w.closingIn ? "" : ""}. ${pick(r, w.lifts)} is running down low. Queue as if you mean it.`;
  if (w.closingIn !== null && w.closingIn > 0)
    return `Lifts close in about ${Math.round(w.closingIn)} minutes on the upper fell. Plan your last run, or your last regret.`;
  if (w.hour < 9 || w.hour >= 19) return "Lifts are closed for the night. The slopes belong to the groomers and to people who should not be there.";
  return pick(r, [
    `Lifts: all running. ${pick(r, w.lifts)} has a queue, ${pick(r, w.lifts)} has a man explaining the T-bar to his family.`,
    `All lifts open. ${pick(r, w.lifts)} is quickest right now. You heard it here, so it is no longer true.`,
  ]);
}

function trafficLine(r: R, w: RadioWorld): string {
  const c = w.crashes[0];
  if (c && c.ago < 25)
    return `Traffic: ${c.what}${c.who ? `, involving ${c.who}` : ""}. ${pick(r, ["Hinaus-Pertti is on his way. Slowly.", "Drive around it and don't film it.", "No one was hurt except the paintwork."])}`;
  if (w.deerHits > 0)
    return `Traffic: there have been ${w.deerHits === 1 ? "a reindeer collision" : `${w.deerHits} reindeer collisions`} today. The reindeer are fine and very offended.`;
  return pick(r, [
    "Traffic: a hire car is on its roof on the main road again. It is not the same one as yesterday. Probably.",
    "Traffic: the road to Sirkka is slippery, as is every road, as is every surface in Lapland.",
    `Traffic: ${w.groomers > 0 ? "groomers are working on the fell; " : ""}reindeer are on the road near the village. They have right of way, legally and spiritually.`,
    "Traffic: a tour bus is reversing somewhere. You'll hear it.",
  ]);
}

function policeLine(r: R, w: RadioWorld, it: Item): string {
  const c = w.crimes[0];
  if (c && c.ago < 40)
    return `Poliisi notice: ${c.what}${c.who ? `, ${c.who} is described as a person of interest` : ""}. ${pick(r, ["The poliisi ask the public not to approach. Or applaud.", "The poliisi say they have a lead. They do not.", "If you are that person: please turn the music down."])}`;
  return turn(it, [
    "Poliisi notice: a quiet day. One snowman reported missing; foul play is not suspected.",
    "Poliisi remind visitors that urinating in the snow is visible. For days.",
    "Poliisi remind drivers that a glögi is a drink. Two glögis is a taxi.",
    "Poliisi notice: the person selling lift passes to reindeer has been spoken to. So have the reindeer.",
    "Poliisi remind everyone that a kick sled has no reverse gear, no lights and no excuses.",
    "Poliisi notice: the noise complaint from the fell was the wind. The wind has been given a warning.",
  ]);
}

export const SURPRISE_NEWS: Record<string, [now: string, over: string]> = {
  blackout: [
    "Power cut in Sirkka. The fuse box by the square has given up. Candles are advised, panic is optional.",
    "The power is back in Sirkka. The fuse box by the square says it was only resting.",
  ],
  tree: [
    "A tree is lying across the main road and the cars are queuing. Bring a saw, or a friend with a saw.",
    "The fallen tree is off the main road. The queue has dispersed, mostly into the bar.",
  ],
  husky: [
    "A husky team has slipped its stake on the main road. The dogs describe it as the best day of their lives.",
    "The runaway huskies are no longer news. The dogs have declined to comment.",
  ],
  moose: [
    "A moose is standing on the main road. It was there first and it knows it.",
    "An update on the moose on the main road: it has stopped just standing there. We will say no more.",
  ],
  herd: [
    "A reindeer herd is using the main road. Traffic may proceed when the herd has finished thinking.",
    "The reindeer herd has moved off the main road. Drivers may now unclench.",
  ],
  wallet: [
    "A wallet has been dropped on the village main road. Its owner is patting every pocket in Lapland.",
    "The lost wallet business on the main road is over. Pockets may stand down.",
  ],
  injured: [
    "A skier is down on the piste and can't get up. The ski patrol would welcome a hand.",
    "The skier who went down on the piste is off the snow, with a bruised leg and a worse ego.",
  ],
  impostor: [
    "There are too many Santas on the square. At least one is not licensed. Check the footwear.",
    "The surplus Santa situation on the square is over. The reindeer refuse to identify anyone.",
  ],
  flight: [
    "A tourist at the bus stop is about to miss a flight and needs a lift to the airport.",
    "The tourist with the flight problem is gone from the bus stop. The airport will not say more.",
  ],
  lost: [
    "A tourist on the main road cannot find their hotel. All the hotels look like a hotel.",
    "The lost tourist is no longer lost, or at least no longer our problem.",
  ],
  stranded: [
    "A guide is stuck beside the main road with a dead snowmobile. It wants a spark plug. So does the guide.",
    "The broken snowmobile beside the main road is old news. The guide is calling it a planned stop.",
  ],
  wedding: [
    "A hotel wedding is waiting for its cake. The couple are being very brave.",
    "The cake crisis at the hotel wedding is over. We do not ask what state the cake was in.",
  ],
  drone: [
    "The drone light show is on above the square. One drone appears to have ideas of its own.",
    "The drone business above the square is settled. One drone is reconsidering its career.",
  ],
  whiteout: [
    "A family is lost off-piste in a whiteout. If you hear shouting on the fell, follow it.",
    "The search for the family on the fell has ended. The fell is giving no interviews.",
  ],
  celeb: [
    "A celebrity has been sighted in the village. Please queue for selfies in an orderly Finnish manner.",
    "The celebrity has left the village streets, taking their sunglasses with them.",
  ],
  bolt: [
    "A racing reindeer is loose at the reindeer field. Do not place bets on catching it.",
    "The runaway racing reindeer is no longer running away. It remains unrepentant.",
  ],
  nuutti: [
    "Four goats have arrived by coach and are knocking on cabin doors. They say it is a custom. They are asking for ham.",
    "The goats have left the cabins and caught their coach. Christmas is over. The driver has the windows open.",
  ],
  sunrise: [
    "The sun is back today, for the first time in three weeks. Go to the top of the fell and look south. Do not blink for long.",
    "The sun has risen and set. The whole thing took less time than the ski rental queue. It will try again tomorrow.",
  ],
  lastparcels: [
    "Joulupukki has been seen sitting down by the village square. Even he needs a moment this evening.",
    "Nothing more to report about Joulupukki's sit-down by the village square. We did not ask about the sack.",
  ],
  trulli: [
    "Small witches with willow twigs are on the village square. A blessing is two euros. They also take cards.",
    "The Easter witches have gone home to count the money. The square is blessed until next year.",
  ],
};

function surpriseLine(r: R, w: RadioWorld): string | null {
  const known = w.surprises.filter((x) => SURPRISE_NEWS[x.kind]);
  const live = known.filter((x) => !x.over);
  const from = live.length ? live : known;
  if (!from.length) return null;
  const x = pick(r, from);
  return SURPRISE_NEWS[x.kind][x.over ? 1 : 0];
}

function lyricsLine(i: number, r: R): string | null {
  const l = LIBRARY[i];
  return l.lyrics.length ? pick(r, l.lyrics) : null;
}

export function scriptFor(it: Item, w: RadioWorld): Line[] {
  const r = rng(it.seed ^ 0x5bd1e995);
  const host = PRESENTERS[it.presenter];
  const who = `Radio · ${host.name}`;
  const texts: string[] = [];
  const S = STATION;
  switch (it.kind) {
    case "ident":
      return [
        {
          at: 3.4,
          who: S.name,
          text: `${S.name}, ${S.freq}. ${pick(r, [`Reaching you up to one poronkusema away.`, "The only station in Lapland. Allegedly.", "Music, news and quiet disapproval.", "Broadcasting from a cupboard in Sirkka."])}`,
        },
      ];
    case "news": {
      texts.push(`${w.clock}. The news, read by ${host.full}.`);
      const surprise = surpriseLine(r, w);
      if (surprise) texts.push(surprise);
      texts.push(...weatherNow(r, w));
      texts.push(liftsLine(r, w));
      texts.push(trafficLine(r, w));
      texts.push(policeLine(r, w, it));
      if (w.season === "nye") texts.push("A reminder: fireworks are pointed at the sky, not at the hotel.");
      else if (w.season === "xmas") texts.push("Christmas markets are open. The glögi is hot and the prices are hotter.");
      break;
    }
    case "link": {
      const prev = it.prev !== undefined && it.prev >= 0 ? LIBRARY[it.prev] : null;
      const next = it.next !== undefined && it.next >= 0 ? LIBRARY[it.next] : null;
      if (prev)
        texts.push(
          pick(r, [
            `That was ${prev.artist} with "${prev.title}".`,
            `"${prev.title}", ${prev.artist}. Lovely. Moving on.`,
            `${prev.artist} there. I have no comment.`,
          ]),
        );
      texts.push(
        turn(it, [`It is ${w.clock}, ${temp(w)} degrees.`, `${w.clock} on ${S.name}. ${Temp(w)} outside.`, `${Temp(w)} degrees. Wear the other hat as well.`]),
      );
      texts.push(
        turn(it, [
          "A listener asks if the aurora can be heard. No. Please stop listening to it.",
          "A reminder that the sauna is not a place for business calls.",
          "I have been asked to say that the lost-and-found box is now full. Of mittens.",
          "If you are skiing while listening to this: please don't.",
          "Kippis to everyone in the gondola. Yes, all of you. I can hear you.",
          "In the studio today: me, a kettle and a reindeer-skin rug that judges me.",
          "Somebody has written in to say the music is too cheerful. We are looking into it.",
          "The studio window has frozen shut. This is good news for the neighbours.",
        ]),
      );
      if (next)
        texts.push(
          pick(r, [`Next: ${next.artist}, "${next.title}".`, `Here is "${next.title}". Sorry in advance.`, `Coming up: ${next.artist}. Brace yourselves.`]),
        );
      break;
    }
    case "special":
      texts.push(...special(it, r, w));
      break;
    case "ad":
      return adLines(it, r, w);
    default:
      break;
  }
  return spread(texts, it.dur, who, 0.4);
}

function special(it: Item, r: R, w: RadioWorld): string[] {
  switch (it.special) {
    case "snow":
      return [
        "The snow report.",
        w.wx?.kind === "powder"
          ? "Powder on the upper fell. Real powder. Not the kind you find at the after-party."
          : pick(r, [
              "Hard-packed on the pistes, soft in the forest, icy wherever you fall.",
              "Groomed corduroy this morning, moguls by lunch, despair by three.",
              "Fifty centimetres on the fell, seventy in your boots.",
            ]),
        liftsLine(r, w),
      ];
    case "lost": {
      const items = [
        ...w.lost,
        ...[
          "one left mitten, red, slightly chewed",
          "a lift pass in the name of somebody's dignity",
          "one ski, no explanation",
          "a cinnamon bun, half",
          "a pair of goggles that have seen things",
        ],
      ];
      return ["Lost and found.", `Handed in today: ${pick(r, items)}.`, `Also: ${pick(r, items.slice(1))}. Collect from the kiosk, or don't.`];
    }
    case "reindeer":
      return [
        "Reindeer warning.",
        w.reindeer > 0
          ? `About ${w.reindeer} reindeer are near the roads. They are not moving. They will not be moving.`
          : "Reindeer are near the roads, as always. Slow down; they don't.",
        w.deerHits > 0
          ? `${w.deerHits} close encounters with reindeer today. Insurance does not cover embarrassment.`
          : "Remember: honking at a reindeer only makes it think.",
      ];
    case "aurora":
      return [
        "The aurora forecast.",
        w.aurora > 0.4
          ? "Revontulet are up right now. Look north. No, the other north."
          : w.auroraLine ||
            (w.cloud > 0.6
              ? "Cloudy, so: no. But you can still stand outside and feel cold."
              : "Clear skies tonight: a decent chance after dark. Turn your headlights off. Not while driving."),
        "Photos of the aurora always look better than the aurora. That's not a complaint.",
      ];
    case "today": {
      const ev = w.events.slice(0, 3);
      if (!ev.length)
        return [
          "What's on today.",
          "Nothing official. Unofficially: the bars.",
          `${w.bars[0] ? w.bars[0].name : "The bars"} from ${w.bars[0]?.open ?? "noon"}.`,
        ];
      return ["What's on today.", ...ev.map((e) => `${e.at}: ${e.title}${e.place ? ` at ${e.place}` : ""}.`)];
    }
    case "results": {
      const rs = w.results.slice(0, 2);
      if (!rs.length)
        return [
          "Today's results.",
          "No results yet. Everyone is still finding their skis.",
          "If you set a record, call the studio. We won't answer, but call.",
        ];
      return ["Today's results.", ...rs.map((x) => `${x.what}: ${x.value}${x.who ? `, by ${x.who}` : ""}.`), "Congratulations. Now have a sit-down."];
    }
    default:
      return ["Traffic and travel.", trafficLine(r, w), policeLine(r, w, it)];
  }
}

function adLines(it: Item, r: R, w: RadioWorld): Line[] {
  const who = "Radio · advert";
  const texts: string[] = [];
  switch (it.ad) {
    case "safari": {
      const t = pick(r, w.tours.length ? w.tours : EMPTY_WORLD.tours);
      texts.push(`${w.company}! ${t.name}, only ${t.price} euros.`, `Open ${t.hours}.`, `${w.slogan}`);
      break;
    }
    case "bar": {
      const b = pick(r, w.bars.length ? w.bars : EMPTY_WORLD.bars);
      texts.push(
        `${b.name}! ${pick(r, ["Happy hour every hour.", "Live music, dead serious drinks.", "Our floor is sticky so you don't fall over."])}`,
        `Open from ${b.open}. ${pick(r, ["Bring your friends. Or make new ones by spilling on them.", "Dress code: whatever survived the slope.", "Ask for the house special. It's the same as the normal."])}`,
      );
      break;
    }
    case "hire":
      texts.push(
        ...turn(it, [
          ["Skis too long? Boots too tight? Life too short?", "Rent everything at the ski hire. Return it in one piece. Ideally."],
          ["Your own skis are at home, dry and safe. Clever skis.", "Ours are at the ski hire, and they have seen it all. Ask for a helmet too."],
          ["Never skied before? Neither had the last forty people.", "The ski hire. We adjust the bindings. You adjust your expectations."],
        ]),
      );
      break;
    case "tow":
      texts.push(
        ...turn(it, [
          ["On your roof again? Call Hinaus-Pertti.", "He'll get you back on your wheels. Eventually. Card accepted, judgement free of charge."],
          ["Is your car in a ditch? Is the ditch in Lapland?", "Hinaus-Pertti knows the ditch. Hinaus-Pertti has pulled your cousin out of it."],
          ["Hinaus-Pertti tows cars, vans and the occasional pride.", "Stay with the vehicle. He will find you by the shouting."],
        ]),
      );
      break;
    case "kiosk":
      texts.push(
        ...turn(it, [
          ["The kiosk: sausages, batteries, emergency mittens.", "Open while you still have money."],
          ["Forgot something? The kiosk remembers.", "Lip balm, crisps and one pair of sunglasses. Be quick about the sunglasses."],
          ["Today at the kiosk: a sausage. Tomorrow at the kiosk: the same sausage.", "Come today."],
        ]),
      );
      break;
    default:
      texts.push(
        ...turn(it, [
          ["Sauna this evening? Of course you are.", "Löyly, vihta, a swim in the avanto. Your heart will thank you, after it restarts."],
          ["Cold? Tired? Slightly bent? There is a room for that and it is ninety degrees.", "The sauna. No phones, no shoes, no small talk."],
        ]),
      );
      break;
  }
  return spread(texts, it.dur, who, 0.4);
}

function spread(texts: string[], dur: number, who: string, from: number): Line[] {
  const tot = texts.reduce((a, t) => a + t.length + 20, 0);
  const span = Math.max(1, dur - from - 0.8);
  const out: Line[] = [];
  let at = from;
  for (const text of texts) {
    out.push({ at, who, text });
    at += (span * (text.length + 20)) / tot;
  }
  return out;
}

export function lyricFor(songIdx: number, chorusNo: number, seed: number): { who: string; text: string } | null {
  const r = rng((seed * 13 + chorusNo * 7919) >>> 0);
  if (chorusNo > 2 || r() < 0.4) return null;
  const t = lyricsLine(songIdx, r);
  return t ? { who: `♪ ${LIBRARY[songIdx].artist}`, text: `♪ ${t} ♪` } : null;
}
