/**
 * Selects venues for the phone's taxi destination list without touching UI state.
 */
import type { VenueData } from "../types";

const GENERIC_VENUE_NAME = /^(bar|club|restaurant|cafe|hotel|shop|sauna|rental)$/i;

export function phoneTaxiVenues(venues: readonly VenueData[]): VenueData[] {
  return venues
    .filter((venue) => !GENERIC_VENUE_NAME.test(venue.name) || venue.kind === "bar" || venue.kind === "restaurant")
    .sort((a, b) => (a.name === b.name ? 0 : a.name < b.name ? -1 : 1) || (a.id === b.id ? 0 : a.id < b.id ? -1 : 1));
}
