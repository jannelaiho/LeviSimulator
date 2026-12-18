import venues from "../../../places/levi/venues.json" with { type: "json" };

interface VenueFile {
  tags: Record<string, string[]>;
  streets: { wide: string[]; square: string };
}

const file: VenueFile = venues;

export function venueHasTag(venueId: string, tag: string): boolean {
  return file.tags[venueId]?.includes(tag) ?? false;
}

export function taggedVenueId(tag: string): string {
  const id = Object.keys(file.tags).find((k) => file.tags[k].includes(tag));
  if (id === undefined) throw new Error(`place has no venue tagged "${tag}"`);
  return id;
}

export function venueTagValue(venueId: string, prefix: string): string | undefined {
  return file.tags[venueId]?.find((t) => t.startsWith(`${prefix}:`))?.slice(prefix.length + 1);
}

export function findTagged<T extends { id: string }>(list: readonly T[], tag: string): T | undefined {
  return list.find((v) => venueHasTag(v.id, tag));
}

export const WIDE_STREETS: ReadonlySet<string> = new Set(file.streets.wide);
export const SQUARE_STREET = file.streets.square;
