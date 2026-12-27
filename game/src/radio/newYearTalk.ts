import { turn, winterDate, type Item } from "./station";

type Talk = readonly [string, string];

const YEAR: Talk[] = [
  ["In March the T-bar took a man's hat to the top without him.", "He has not been up since. The hat goes daily."],
  ["The kiosk sold its sausage in June.", "A new one was installed the same week."],
  ["The lost-and-found took in two hundred and twelve left mittens and one right.", "The right one is under guard."],
  ["Hinaus-Pertti pulled the same hire car out of the same ditch three times.", "Three different drivers. He has named the ditch."],
  ["The studio kettle was replaced in August.", "The reindeer-skin rug did not approve, and still does not."],
  ["A snowman stood on the square from November to April.", "It was the most reliable resident the village had."],
  ["Listener of the year is the woman who rang to say the aurora was too bright.", "We passed it on."],
  ["The gondola stopped once for wind and once for a proposal.", "She said yes. The wind said nothing."],
  ["Record of the year, by your votes. There were four votes.", "Three of them were for turning the radio down."],
  ["The plough driver took one week of holiday in February.", "We do not talk about that week."],
];

const EVE: Talk[] = [
  ["Tin-Tuula is melting tin by the square until the ladle gives up.", "A boat means travel. A lump means the year has not decided."],
  ["Rockets are sold at Raketti-Rasse on the square.", "Light them outdoors and away from houses. We say this every year for a reason."],
  ["The fireworks go up over the front slope at midnight.", "Stand on the square and look up. Your neck will forgive you by Epiphany."],
  ["The studio is taking resolutions.", "Last year's were: ski more, fall less, call mother. One out of three, the village reports."],
  ["Potato salad and sausages tonight, in every kitchen in the village.", "The potato salad was made early. It will outlast the year."],
  ["The village dogs have asked us to say that midnight will be loud.", "Keep them indoors with the radio on. We will play something calm. We will try."],
  ["The bars are open past midnight.", "At twelve you hug the person next to you. Ask first. That rule carries over."],
  ["The studio clock has been wound for midnight.", "It lost four minutes in the autumn and nobody rang in. Count with us anyway."],
];

const NIGHT: Talk[] = [
  ["The year is under way.", "So far it is dark and loud. That is all we know."],
  ["The square is emptying towards the bars.", "The rocket sticks are staying where they fell."],
  ["The first resolution of the year has been rung in from the square: to find the other mitten.", "We wish him luck. It is a left one."],
  ["Whatever your tin said now applies.", "No returns before morning."],
  ["The dogs report that it was as loud as promised.", "They are under the bed and want the radio left on."],
  ["Hinaus-Pertti's phone is on.", "It is the only one in the village that is."],
];

const MORNING: Talk[] = [
  ["Good morning to both of you who are up.", "The lifts open as usual. The lift staff ask you to speak quietly."],
  ["The square is covered in rocket sticks.", "Whoever picks them up is a better person than whoever lit them. It is often the same person."],
  ["The first sauna of the year is warming.", "It counts as a fresh start even if nothing else does."],
  ["The bakery is open.", "The baker did not go to bed, so be gentle."],
  ["Last night's tin fortunes come into force this morning.", "If yours said money, check your pockets. If it said travel, check where you woke up."],
  ["The first run of the year was made at first light by a groomer driver going home.", "He was not on skis. It still counts."],
];

const FIRST_DAY: Talk[] = [
  ["Resolutions, day one. Eleven are still standing and three have fallen.", "One was broken at four minutes past midnight."],
  ["Raketti-Rasse has rockets left, so the sky is not finished.", "The dogs have been told."],
  ["The year is not a day old and a hire car is already on its roof.", "Hinaus-Pertti says happy New Year, and that today is double rate."],
  ["Thank you for the New Year cards to the studio. There was one.", "It was addressed to the previous presenter. We have kept it."],
  ["The village has decided what kind of year this will be.", "Much like the last one, with newer snow."],
  ["The ski hire reports that everything rented yesterday has come back.", "Not all of it by the people who rented it."],
];

const AFTER: Talk[] = [
  ["Tin-Tuula is by the square until Epiphany.", "If you did not like your fortune, pour another. That is more than the year offers."],
  ["Resolutions update. The hotel gym had nine visitors on New Year's Day.", "Eight of them were looking for the sauna."],
  ["People are still writing last year's date on the ski hire forms.", "The staff correct it with a red pen and visible joy."],
  ["Christmas trees stay up until Epiphany.", "Then they go out by the door, or by the window if nobody is looking."],
  ["Raketti-Rasse still has stock.", 'He calls the small ones "mostly whistle". He says it as a good thing.'],
  ["The days are getting longer, by about four minutes each.", "Do not plan anything around it."],
  ["The leftover potato salad has been declared finished across the village.", "The sausages finished days ago. Nobody declared anything."],
  ["The first lost mitten of the year has been handed in. A left one.", "The year is going to plan."],
];

const EPIPHANY: Talk[] = [
  ["Loppiainen. Christmas is over, and so is the excuse.", "The shops are shut. The slopes are not."],
  ["The trees go out today.", "Leave yours by the road, not on it. The plough does not go around trees."],
  ["Last day for Tin-Tuula's ladle by the square.", "After today your future is your own problem again."],
  ["The last gingerbread in the village will be eaten today.", "It was baked in November. It is ready."],
  ["The Christmas records go back in the box tonight.", "We know which four you will miss. We will not."],
  ["Raketti-Rasse's New Year prices end tonight.", "From tomorrow the same rockets are off-season stock and cost more. He sees no contradiction."],
];

function left(hour: number): string {
  if (hour < 12) return "New Year's Eve.";
  if (hour === 23) return "New Year's Eve. Less than an hour of the year left.";
  return `New Year's Eve. Less than ${24 - hour} hours of the year left.`;
}

const next = (it: Item, talks: Talk[]): Talk => talks[it.nth % talks.length];

export function newYearTalk(it: Item): string[] {
  const { month, day, hour } = winterDate(it.start);
  if (month === 12 && day < 31) return ["The year in Sirkka.", ...next(it, YEAR)];
  if (month === 12) return [left(hour), ...next(it, EVE)];
  if (day === 1) return ["New Year's Day.", ...next(it, hour < 6 ? NIGHT : hour < 12 ? MORNING : FIRST_DAY)];
  if (day === 6) return ["Epiphany.", ...next(it, EPIPHANY)];
  return ["The new year so far.", ...next(it, AFTER)];
}

const REMINDERS = [
  "A reminder: fireworks are pointed at the sky, not at the hotel.",
  "A reminder: rockets are lit away from houses. The fine is forty euros and a look.",
  "A reminder: Tin-Tuula pours fortunes by the square until Epiphany. The tin is free. So is her opinion.",
];
const EVE_REMINDERS = [
  "Midnight is at midnight this year. The countdown is on this station.",
  "The fireworks are over the front slope at midnight. Point your own at the sky, not at the hotel.",
];

export function newYearReminder(it: Item): string {
  const { month, day } = winterDate(it.start);
  return turn(it, month === 12 && day === 31 ? EVE_REMINDERS : REMINDERS);
}

export function firstNewsOfTheYear(it: Item): boolean {
  const { month, day, hour } = winterDate(it.start);
  return month === 1 && day === 1 && hour === 0 && (it.start + 2 * 3600) % 3600 < 60;
}

const NEW_YEAR_JOKES = [
  "A listener asks if the fireworks can be turned down. No. Neither can the aurora.",
  "If your tin came out as a lump, so did everyone's. The year has not decided.",
  "The studio has one sparkler. We are saving it. We do not know what for.",
  "To whoever lit a rocket in the gondola queue: the queue remembers.",
  "The year's last cinnamon bun and its first are the same bun. The kiosk confirms it.",
  "We have been asked for a slow one for midnight. Everything we own is a humppa.",
  "My resolution is to read the traffic slower. Hire cars. On. Their. Roofs.",
  "The calendar at the ski hire is last year's all year. Do not go by it.",
];

export const MIDNIGHT_GREETING = "Hyvää uutta vuotta! Happy New Year, Sirkka.";

export function countdown(it: Item, who: string): { at: number; who: string; text: string }[] {
  const zero = it.dur;
  return [
    { at: 0.4, who, text: "Half a minute of the year left. Stop what you are doing, unless you are driving." },
    { at: 9.4, who, text: "The village is on the square and the rest of you are here with us. Glasses up." },
    { at: zero - 10, who, text: "Ten… nine… eight…" },
    { at: zero - 7, who, text: "Seven… six… five… four…" },
    { at: zero - 3, who, text: "Three… two… one…" },
  ];
}

export const withNewYearJokes = (jokes: readonly string[]): string[] => jokes.flatMap((joke, i) => [joke, NEW_YEAR_JOKES[i % NEW_YEAR_JOKES.length]]);
