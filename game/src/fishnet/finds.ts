export type FindId =
  | "boot"
  | "ladle"
  | "phone"
  | "roomkey"
  | "ring"
  | "bottle"
  | "skate"
  | "teeth"
  | "gnome"
  | "clock"
  | "bell"
  | "sign"
  | "accordion"
  | "ski"
  | "photo";

export interface FindDef {
  /** Saved, and its place in the list is its bit on the wire: append, never renumber. */
  id: FindId;
  name: string;
  line: string;
}

export const FINDS: readonly FindDef[] = [
  { id: "boot", name: "a rubber boot", line: "Rubber boot, left, size 43. Someone has been walking in circles since 1996." },
  { id: "ladle", name: "a sauna ladle", line: "Sauna ladle. 'Property of' is still readable. The rest was scratched off by whoever it became property of." },
  { id: "phone", name: "a phone that still rings", line: "The phone. Years under the ice, and the battery shows two bars." },
  { id: "roomkey", name: "a hotel key", line: "Hotel key, room 9. The hotel changed to cards long ago. The key deposit is still open." },
  { id: "ring", name: "a wedding ring", line: "Wedding ring. Inside it says 'Aino & Pekka 1974'. There is a Pekka with a hut on the ice." },
  { id: "bottle", name: "a message in a bottle", line: "Message in a bottle: 'Sauna too hot. Send help, or beer.' No date. No beer either." },
  { id: "skate", name: "a hockey skate", line: "Hockey skate. A small perch had moved in. It has been asked to leave." },
  { id: "teeth", name: "a set of dentures", line: "Dentures, upper. They smile at everybody who comes in, also in the dark." },
  { id: "gnome", name: "a garden gnome", line: "Garden gnome. Every morning he faces the wall. You have never turned him." },
  { id: "clock", name: "an alarm clock", line: "Alarm clock, stopped at 05:40. The only kind thing it ever did." },
  { id: "bell", name: "a reindeer bell", line: "Reindeer bell. Ring it and something outside answers." },
  { id: "sign", name: "a weak ice sign", line: "Sign: 'Weak ice'. It was right." },
  { id: "accordion", name: "an accordion", line: "Accordion. One squeeze gives half a tango and a litre of lake." },
  { id: "ski", name: "one ski", line: "One ski. The other is presumably still going." },
  { id: "photo", name: "Pekka's wedding photo", line: "Pekka and Aino, 1974. She is holding flowers. He is holding a pike." },
];

export const PHONE_CALLS: readonly string[] = [
  "'Finally! Is the pizza coming or not?' They hang up before you can say it was 2004.",
  "'Where are you?' Under the ice, for the most part. 'Again?'",
  "A recorded voice says your call is important. You did not call.",
  "Somebody breathes, then says 'Sorry, wrong lake.'",
  "'Mum here. Do you have a hat on?' You do now.",
];

const GIVEN_ONLY: readonly FindId[] = ["photo"];
export const NETTED: readonly FindId[] = FINDS.map((f) => f.id).filter((id) => !GIVEN_ONLY.includes(id));

export const isFind = (id: unknown): id is FindId => FINDS.some((f) => f.id === id);
export const findDef = (id: FindId): FindDef => FINDS.find((f) => f.id === id)!;

export function findsMask(list: readonly FindId[]): number {
  let m = 0;
  for (let i = 0; i < FINDS.length; i++) if (list.includes(FINDS[i].id)) m |= 1 << i;
  return m;
}

/** Bits a newer game knows and this one does not are left out. */
export const findsFromMask = (mask: number): FindId[] => FINDS.filter((_, i) => mask & (1 << i)).map((f) => f.id);
