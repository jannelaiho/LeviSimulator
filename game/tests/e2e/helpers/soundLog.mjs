import { writeFileSync } from "node:fs";

// the offline scene's street noise and music need a moment before the first recorded sound
export const LEAD_S = 6;
const TAIL_S = 6;
const SQUARE_REACH_M = 120;
const SQUARE_CROWD = 14;
const VENUE_KINDS = ["bar", "club", "cafe", "hotel", "restaurant"];
const warnings = [];
const round = (v, digits) => Number(v.toFixed(digits));

/** From now on every sound the page's game asks for by name is noted, with where the listener was. Loops and music are not: the replay's scene makes those. */
export async function recordSounds(page) {
  await page.evaluate(() => {
    if (window.__soundLog) return;
    const audio = window.__leviAudio;
    const levi = window.__levi;
    const log = [];
    const play = audio.play.bind(audio);
    const room = () => (levi.state.player.mode === "inside" || levi.state.interior ? (levi.state.player.venueId ?? levi.state.interior?.id ?? null) : null);
    audio.play = (name, pos, opts = {}) => {
      const played = play(name, pos, opts);
      const s = levi.state;
      const p = s.player;
      const ear = levi.camera.position;
      const inside = p.mode === "inside" || !!s.interior;
      // a room's camera is not in the world: a sound from outside is heard from where the player went in
      const walled = inside && opts.outside && opts.bus === "amb";
      log.push({
        ms: performance.now(),
        name,
        pos: pos ? [pos.x, pos.y, pos.z] : null,
        opts: { ...opts },
        played,
        ear: walled ? [p.x, p.y, p.z] : [ear.x, ear.y, ear.z],
        place: { x: p.x, z: p.z, minute: s.time % 1440, venue: room() },
      });
      return played;
    };
    window.__soundLog = log;
    window.__soundRoom = { now: room, from: room() };
  });
}

/** The calls noted since `recordSounds` or the last take, as they were made. Warns when the player has left the room it began in. */
export async function takeSounds(page) {
  const { log, left } = await page.evaluate(() => {
    if (!window.__soundLog) throw new Error("recordSounds was not called on this page");
    const room = window.__soundRoom;
    const now = room.now();
    const log = window.__soundLog.splice(0);
    const left = room.from !== null && [now, ...log.map((c) => c.place.venue)].some((at) => at !== room.from) ? room.from : null;
    room.from = now;
    return { log, left };
  });
  if (left)
    warnings.push(
      `WARNING the sound recording began in ${left} and the player has left it since: the rest is heard from elsewhere. A steps run puts players outdoors before each step without \`export const keep = true\`.`,
    );
  return log;
}

/** The warnings of the takes since the last call, one a line, or null. */
export const soundWarnings = () => warnings.splice(0).join("\n") || null;

/** Noted calls as a replay: seconds from the start, and positions as the listener heard them. */
export function asReplay(log, { lead = LEAD_S } = {}) {
  if (!log.length) throw new Error("the game asked for no sound while recording");
  const start = log[0].ms;
  const events = log.map((c) => ({
    at: round((c.ms - start) / 1000 + lead, 3),
    name: c.name,
    rel: c.pos && c.pos.every(Number.isFinite) ? c.pos.map((v, i) => round(v - c.ear[i], 1)) : null,
    opts: c.opts,
    played: c.played,
  }));
  const end = Math.max(...events.map((e) => e.at + (e.opts.delay ?? 0)));
  const { x, z, minute, venue } = log[0].place;
  return { place: { x: round(x, 1), z: round(z, 1), minute: round(minute, 2), venue }, seconds: Math.ceil(end + TAIL_S), events };
}

/** Writes what `takeSounds` gives as a file for `node tests/e2e/sound-replay.mjs`, and returns how many calls it holds. */
export async function saveSounds(page, file) {
  const replay = asReplay(await takeSounds(page));
  writeFileSync(file, JSON.stringify(replay));
  return replay.events.length;
}

/** Where the replay's listener stands: the recorded place, or a named scene (`square`, `quiet`, or a venue kind to stand inside). */
export function sceneOf(name, replay, features) {
  if (name === "recorded") {
    if (!replay.place) throw new Error("this file has no recorded place: name a scene with --scene");
    return { ...replay.place, crowd: 0 };
  }
  const minute = replay.place?.minute ?? 12 * 60;
  if (name === "quiet") return { x: 1500, z: -1500, minute, venue: null, crowd: 0 };
  if (name === "square") {
    const near = (v) => features.venues.filter((q) => Math.hypot(q.door[0] - v.door[0], q.door[1] - v.door[1]) < SQUARE_REACH_M).length;
    const busiest = features.venues.reduce((best, v) => (near(v) > near(best) ? v : best));
    return { x: busiest.door[0] + 18, z: busiest.door[1] + 8, minute, venue: null, crowd: SQUARE_CROWD };
  }
  if (VENUE_KINDS.includes(name)) {
    const v = features.venues.find((q) => q.kind === name);
    if (!v) throw new Error(`the world has no ${name}`);
    return { x: v.door[0], z: v.door[1], minute, venue: v.id, crowd: 0 };
  }
  throw new Error(`unknown scene "${name}": recorded, square, quiet, ${VENUE_KINDS.join(", ")}`);
}

const clock = (minute) => `${String(Math.floor(minute / 60) % 24).padStart(2, "0")}:${String(Math.floor(minute % 60)).padStart(2, "0")}`;
const db = (v) => v.toFixed(1);
const row = (windows) => windows.map((w) => `${w.mean.toFixed(0)}/${w.loud.toFixed(0)}`).join(" ");
const counts = (names) => {
  const by = {};
  for (const n of names) by[n] = (by[n] ?? 0) + 1;
  return Object.entries(by)
    .sort((a, b) => b[1] - a[1])
    .map(([n, c]) => `${n} ${c}`)
    .join(", ");
};

/** The lines printed for one render of the page (`only` is `all` or the one slider left open). */
export function report(only, r, windowS, settleS) {
  const lines = [
    `${only}: mean ${db(r.whole.mean)} dB, loudest ${db(r.whole.loud)}, peak ${db(r.whole.peak)}, most voices ${r.voices}`,
    `  phone speaker: mean ${db(r.phone.mean)}, loudest ${db(r.phone.loud)}`,
    `  every ${windowS} s from ${settleS} s, mean/loudest: ${row(r.windows)}`,
    `  the same on a phone speaker:      ${row(r.phoneWindows)}`,
  ];
  if (r.refused.length) {
    const perWindow = r.windows.map((_, i) => r.refused.filter((q) => Math.floor((q.at - settleS) / windowS) === i).length);
    lines.push(`  refused by the voice limit: ${r.refused.length} of ${r.asked} (${counts(r.refused.map((q) => q.name))}), by window: ${perWindow.join(" ")}`);
  } else lines.push(`  refused by the voice limit: none of ${r.asked}`);
  if (r.unknown.length) lines.push(`  no such sound in this build: ${counts(r.unknown)}`);
  return lines;
}

const PHONE_FROM_HZ = 500;
const SILENT_DB = -120;
const hz = (v) => (v >= 1000 ? `${v / 1000} kHz` : `${v} Hz`);
const signed = (v) => `${v > 0 ? "+" : ""}${v.toFixed(0)}`;

/** The lines that set recorded sounds rendered alone against the same room rendered without them. */
export function against(sounds, room, loudestS) {
  const lines = [
    `  the room without them: mean ${db(room.whole.mean)} dB, loudest ${db(room.whole.loud)}; phone speaker: mean ${db(room.phone.mean)}, loudest ${db(room.phone.loud)}`,
  ];
  const heard = sounds.bands.filter((b) => b.loud > SILENT_DB);
  if (!heard.length) return [...lines, "  the sounds alone are silent"];
  const over = heard.map((b) => {
    const inRoom = room.bands.find((q) => q.hz === b.hz).mean;
    return { hz: b.hz, by: b.loud - inRoom, silentRoom: inRoom <= SILENT_DB };
  });
  if (over.every((b) => b.silentRoom)) return [...lines, "  the room alone is silent"];
  const pick = (bands) => {
    const alone = bands.find((b) => b.silentRoom);
    if (alone) return `alone at ${hz(alone.hz)}`;
    if (!bands.length) return "nothing";
    const best = bands.reduce((a, b) => (b.by > a.by ? b : a));
    return `${signed(best.by)} dB at ${hz(best.hz)}`;
  };
  lines.push(
    `  the sounds' loudest ${loudestS} s over the room's mean, by octave: ${over.map((b) => `${hz(b.hz)} ${b.silentRoom ? "alone" : signed(b.by)}`).join(", ")}`,
  );
  lines.push(`  clearest: ${pick(over)}; on a phone speaker (${hz(PHONE_FROM_HZ)} and up): ${pick(over.filter((b) => b.hz >= PHONE_FROM_HZ))}`);
  return lines;
}

export function header(name, scene, replay) {
  const where = scene.venue ? `inside ${scene.venue}` : `x ${scene.x.toFixed(0)}, z ${scene.z.toFixed(0)}`;
  const refusedLive = replay.events.filter((e) => e.played === false).length;
  return `scene ${name} (${where}, first sound at ${clock(scene.minute)}), ${replay.seconds} s, ${replay.events.length} sounds asked for, ${refusedLive} of them not played in the recorded game`;
}
