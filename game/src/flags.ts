/**
 * Every feature flag in one place, each with a one-line description and the default that `npm run build` ships.
 * It holds switches only; what a flag turns on lives in the feature's own folder.
 *
 * Each flag must keep exactly this form, one per line under its comment:
 *     export const NAME_ENABLED: boolean = true;      (or false)
 * Literal values let the bundler drop the code and lazy chunks of a flag that is off, so players do not
 * download unfinished features. The Worker imports this file too (worker/voice.ts, src/scores/boards.ts), so it
 * stays plain constants with no imports and no `import.meta`.
 */
// ---- Held back: off in production until the feature is finished

/** Open-area dressing (src/world/openYards): seeded furniture and life in courtyards, squares, car parks and village gaps. */
export const YARDS_ENABLED: boolean = false;
/** Worn winter street surfaces (src/world/streets.ts: wear map and road shader layer). */
export const STREETS_ENABLED: boolean = false;
/** Tuikkuu, the panorama restaurant on the fell's north shoulder (src/world/tuikku.ts, src/interiors/tuikku.ts, src/tuikku). Off = the plain venue building. */
export const TUIKKU_ENABLED: boolean = false;
/** Things that do something: warmth from fires, usable yard props, readable trail maps and boards, the Nosto ATM and vending machines (src/things). */
export const THINGS_ENABLED: boolean = false;
/** Board the buses (src/bus) and join the happenings (src/events/join.ts). */
export const JOIN_ENABLED: boolean = false;
/** Taking skis from NPCs (src/crime/skirob.ts). */
export const SKIROB_ENABLED: boolean = false;
/** "Get there": prompts that suggest going to another player offer a taxi there or a paid beam. Off = the old prompts. */
export const MEETUP_ENABLED: boolean = false;

// ---- Live: on in production

/** Proximity voice chat (src/voice, lazy chunk; players opt in). Also the Worker's switch (worker/voice.ts VOICE_SERVER_ON). */
export const VOICE_ENABLED: boolean = true;
/** Findable items around the world (src/loot): melee weapons, throwables, rare ranged finds, pocket things. */
export const LOOT_ENABLED: boolean = true;
/** "Visit Sirkka": the things-to-do phone app, map icons, brochure racks and suggestions (src/guide). */
export const GUIDE_ENABLED: boolean = true;
/** Radio Poronkusema, the parody local station in cars, bars, cafés and lift huts (src/radio, lazy chunk). */
export const RADIO_ENABLED: boolean = true;
/** Achievements: tracker, toasts, the Achievements phone app, claimable rewards, the points leaderboard (lazy chunk). */
export const ACHIEVEMENTS_ENABLED: boolean = true;
/** Daily challenges in the Achievements app: goals, rewards, streak, the daily.streak board. Needs ACHIEVEMENTS_ENABLED. */
export const DAILY_ENABLED: boolean = true;
/** Bufo cards: packs, the Bufo Album phone app, hidden packs, the shop entry, the collection leaderboards. */
export const CARDS_ENABLED: boolean = true;
/** Leaderboards: personal bests, the Kunniataulu phone app, /api/scores submissions, "#1 taken" chat lines. */
export const SCORES_ENABLED: boolean = true;
/** NPC invites, giving and asking the way, player-to-player giving, bribing the poliisi (src/social). */
export const SOCIAL_ENABLED: boolean = true;
/** Snowballs anywhere (scoop, throw, splats, reactions) and the Lumisota snowball fight. */
export const SNOWBALL_ENABLED: boolean = true;
/** Knocking street props over on foot (src/props/footKnock.ts) and building snowmen (src/snowman). */
export const KNOCK_ENABLED: boolean = true;
/** The sled hill (src/sledhill): toboggans, snow tubes, NPC sledders, the speed trap. */
export const SLEDHILL_ENABLED: boolean = true;
/** Day trips: husky safari, reindeer sleigh ride, guided snowmobile safari, aurora hunt (src/tours). */
export const TOURS_ENABLED: boolean = true;
/** Riding reindeer (src/player/reindeerRide.ts): E on a reindeer to mount it. */
export const RIDE_ENABLED: boolean = true;
/** Climbing and vaulting on foot (src/sim/climb.ts, src/player/climb.ts). */
export const CLIMB_ENABLED: boolean = true;
/** Cross-country skiing: rental items, tracks, XC movement, NPCs, wire bits (src/sim/xcTrack.ts). */
export const XC_ENABLED: boolean = true;
/** Downhill speed feel: physics, camera, audio, spray, HUD top speed, denser piste poles. */
export const SKIFUN_ENABLED: boolean = true;
/** Driving on snow (src/sim/snowCar.ts): roost, camera, audio and HUD. Off = the old driving model. */
export const SNOWCAR_ENABLED: boolean = true;
/** Deterministic weather events: blizzard, cold snap, bluebird day. */
export const WEATHER_EVENTS_ENABLED: boolean = true;
/** The real-date season calendar: Christmas, New Year, spring and so on. */
export const SEASON_ENABLED: boolean = true;
