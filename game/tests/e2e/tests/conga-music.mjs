// Conga tune, two clients: the line's tune fades in for the leader, a bystander hears the same song at the same
// beat phase, joining makes it "mine", the kick window sits on the heard beat, the tune fades out for both when
// the line stops; indoors the tune ducks the venue's own music.
// The line under test is found by its id ("p:<host id>:<run>"): at party hours NPC conga lines ("n:<seed>") can
// be audible near the bar too.
import { chromium } from "playwright";
import { GPU_ARGS, SLACK, sleep, check, finish, skip, needRealTime, until, watchErrors, checkNoErrors, boot, sharedClock, worldTo } from "../lib.mjs";
const browser = await chromium.launch({ args: [...GPU_ARGS, "--autoplay-policy=no-user-gesture-required"] });
async function player() {
  const ctx = await browser.newContext({ viewport: { width: 1000, height: 600 } });
  const page = watchErrors(await ctx.newPage());
  await boot(page, { online: true });
  await sharedClock(page);
  return page;
}
const [A, B] = await Promise.all([player(), player()]);
// B's game messages (why B left a line, if it does), printed with the kick tries
await B.evaluate(() => {
  window.__toasts = [];
  setInterval(() => {
    const ev = window.__levi.state.events;
    if (ev.__t) return;
    const push = ev.push.bind(ev);
    ev.push = (...a) => {
      for (const e of a) window.__toasts.push(e.text.slice(0, 90));
      return push(...a);
    };
    ev.__t = true;
  }, 100);
});
await needRealTime(browser, [A, B], "music");
const ids = { A: await A.evaluate(() => window.__leviNet.selfId), B: await B.evaluate(() => window.__leviNet.selfId) };
const ci = (P) => P.evaluate(() => window.__leviAudio.congaInfo);
const info = (P) => P.evaluate(() => window.__levi.conga.info);
const audioState = await Promise.all([A, B].map((P) => until(P, () => window.__leviAudio.state === "running", null, 10000)));
// Everything below is measured on the audio clock. No audio output (a machine without a sound device and no
// null sink) or an audio clock that does not keep real time = nothing to test here: skip, loudly.
const clockRate = await B.evaluate(async () => {
  const ctx = window.__leviAudio.ctx;
  if (!ctx || ctx.state !== "running") return null;
  const a = ctx.currentTime,
    t = performance.now();
  await new Promise((r) => setTimeout(r, 1500));
  return (ctx.currentTime - a) / ((performance.now() - t) / 1000);
});
console.log("audio:", JSON.stringify(audioState), "audio clock runs at", clockRate?.toFixed(3), "x real time");
if (!audioState[0] || !audioState[1] || clockRate === null)
  await skip(browser, "music: no running AudioContext in this browser (no audio output device), the tune cannot be measured");
if (Math.abs(clockRate - 1) > 0.1)
  await skip(browser, `music: the audio clock runs at ${clockRate.toFixed(2)}x real time on this machine, beat timing cannot be measured`);
check(audioState[0] && audioState[1], "audio running on both clients");
const tods = await Promise.all([worldTo(A, 16.5 * 60), worldTo(B, 16.5 * 60)]);
check(tods[0] && tods[1], "both worlds fast-forwarded to 16:30 (après-ski)");

// ---- outdoors: A at an après bar, B a few metres behind A
const spot = await A.evaluate(() => {
  const L = window.__levi;
  const vs = L.world.features.venues.filter((v) => v.kind === "bar");
  vs.sort((a, b) => Math.hypot(a.door[0] + 1450, a.door[1] + 1800) - Math.hypot(b.door[0] + 1450, b.door[1] + 1800));
  const v = vs[0];
  const ox = v.door[0] - v.x,
    oz = v.door[1] - v.z,
    l = Math.hypot(ox, oz) || 1;
  const x = v.door[0] + (ox / l) * 7,
    z = v.door[1] + (oz / l) * 7,
    yaw = Math.atan2(-ox, -oz);
  L.commands.push({ type: "teleport", x, z, yaw });
  return { x, z, yaw };
});
const bSpot = { x: spot.x + Math.sin(spot.yaw) * 2.2, z: spot.z + Math.cos(spot.yaw) * 2.2, yaw: spot.yaw };
await B.evaluate(({ x, z, yaw }) => {
  window.__levi.commands.push({ type: "teleport", x, z, yaw });
}, bSpot);
const near = ({ x, z }) => {
  const r = [...window.__leviNet.remotes.map.values()][0];
  return !!r?.cur && Math.hypot(r.cur.x - x, r.cur.z - z) < 0.5;
};
const placed = await Promise.all([until(A, near, bSpot, 15000), until(B, near, spot, 15000)]);
check(placed[0] && placed[1], "A at the bar door, B 2.2 m behind");

// A line ends by itself after 12 s standing still (STILL_END in src/player/conga.ts). A stands still until B has
// joined, and on a busy machine the steps before the join took longer than that, so the line had ended before B
// pressed E. The debug switch holds it until B is in the line; walking is tested after the join.
const keepLine = (on) =>
  A.evaluate((on) => {
    window.__levi.conga.holdStill = on;
  }, on);
await keepLine(true);
// A starts the conga; sample the gain of A's own tune while it fades in
const fade = await A.evaluate(
  async ([me, slack]) => {
    const L = window.__levi,
      au = window.__leviAudio;
    const mine = () => au.congaInfo?.slots.find((q) => q.id.startsWith(`p:${me}:`));
    L.conga["start"](L.state);
    const gains = [];
    const t0 = performance.now();
    for (;;) {
      const s = mine();
      if (s) gains.push(s.gain);
      if ((s && s.target > 0 && s.gain >= s.target * 0.95) || performance.now() - t0 > 8000 * slack) break;
      await new Promise((r) => setTimeout(r, 40));
    }
    const s = mine();
    return { mode: L.conga.info.mode, gains, ms: Math.round(performance.now() - t0), id: s?.id ?? "", target: s?.target ?? 0, song: s?.title ?? "" };
  },
  [ids.A, SLACK],
);
const lineId = fade.id;
console.log(`A's line ${lineId} "${fade.song}": fade-in gains ${fade.gains.filter((_, i) => i % 3 === 0).join(" → ")} (${fade.ms} ms)`);
check(fade.mode === 1 && !!lineId, "A leads a conga and its tune has a voice");
const g = fade.gains;
check(
  g.length > 1 && g[0] < fade.target * 0.6 && g[g.length - 1] >= fade.target * 0.95,
  `the tune fades in (${g[0]} → ${g[g.length - 1]}, target ${fade.target})`,
);

// the bystander B hears the same line: same song, same beat phase
const slot = (c, id) => c?.slots.find((q) => q.id === id) ?? null;
const heard = await until(
  B,
  (id) => {
    const s = window.__leviAudio.congaInfo?.slots.find((q) => q.id === id);
    return !!s && s.target > 0 && s.gain >= s.target * 0.9;
  },
  lineId,
  10000,
);
/** song beat at a common wall-clock instant (both pages share Date.now() on this machine) */
const phase = (s) => {
  const cyc = s.bars * 4;
  const b = s.beat - ((s.wall - 1.7e12) / 1000) * 2.2;
  return ((b % cyc) + cyc) % cyc;
};
const phaseDiffMs = async () => {
  const [a, b] = (await Promise.all([ci(A), ci(B)])).map((c) => slot(c, lineId));
  if (!a || !b) return null;
  const cyc = a.bars * 4;
  let d = phase(a) - phase(b);
  d = ((((d + cyc / 2) % cyc) + cyc) % cyc) - cyc / 2; // shortest way round the loop
  return { ms: (d / 2.2) * 1000, a, b };
};
const p1 = await phaseDiffMs();
console.log("A", JSON.stringify(p1?.a), "\nB (near, not in line)", JSON.stringify(p1?.b));
check(!!heard && !!p1 && p1.b.target > 0, `B (not in the line) hears A's tune (gain ${p1?.b.gain})`);
check(!!p1 && p1.a.song === p1.b.song && p1.a.bpm === 132, `same song for both: "${p1?.a.title}" at ${p1?.a.bpm} bpm`);
check(!!p1 && Math.abs(p1.ms) < 60, `same beat phase on both clients (${p1?.ms.toFixed(1)} ms apart)`);
const duckA = (await ci(A)).duck,
  duckB = (await ci(B)).duck;
check(duckA < 0.9 && duckB > 0.9, `other music ducks for the dancer only (A ${duckA}, B ${duckB})`);

// B joins: the tune becomes B's own (louder, ducking)
const bBefore = p1?.b.target ?? 0;
await until(B, () => [...document.querySelectorAll("div")].some((d) => /Join the conga/.test(d.textContent ?? "") && d.textContent.length < 120), null, 8000);
await B.keyboard.press("KeyE");
const joined = await until(B, () => window.__levi.conga.info.mode === 3, null, 8000);
const own = await until(
  B,
  ([id, t]) => {
    const c = window.__leviAudio.congaInfo;
    const s = c?.slots.find((q) => q.id === id);
    return !!s && s.target > t && c.duck < 0.9 ? { target: s.target, duck: c.duck } : null;
  },
  [lineId, bBefore],
  8000,
);
console.log("B conga", JSON.stringify(await info(B)), "B tune", JSON.stringify(own));
// (split) why a join failed (seen only with other tests running in parallel: run.sh runs this job alone)
if (!joined || !own)
  console.log(
    "join diag B:",
    JSON.stringify(
      await B.evaluate(() => {
        const L = window.__levi,
          n = window.__leviNet,
          p = L.state.player,
          r = [...n.remotes.map.values()][0]?.cur;
        return {
          prompt: window.__leviPromptAll?.() ?? "",
          heads: [...(L.conga.heads ?? new Map()).entries()].map(([k, h]) => [k, h.run, h.members, Math.round(performance.now() - h.seen)]),
          dA: r ? +Math.hypot(r.x - p.x, r.z - p.z).toFixed(2) : null,
          mode: L.conga.mode,
          tok: n.questTok,
        };
      }),
    ),
    "A:",
    JSON.stringify(
      await A.evaluate(() => ({
        mode: window.__levi.conga.mode,
        roster: window.__levi.conga.roster,
        tok: window.__leviNet.questTok,
        p: [window.__levi.state.player.x, window.__levi.state.player.z].map((v) => +v.toFixed(1)),
      })),
    ),
  );
check(!!joined && !!own, `B joined: the tune is B's own now (target ${bBefore} → ${own?.target}, duck ${own?.duck})`);
await keepLine(false);

// A leads a bit; still in phase
for (let i = 0; i < 3; i++) {
  await A.keyboard.down("KeyW");
  await sleep(1200);
  await A.keyboard.up("KeyW");
}
const p2 = await phaseDiffMs();
check(!!p2 && Math.abs(p2.ms) < 60 && p2.b.gain > 0.3, `still in phase after walking (${p2?.ms.toFixed(1)} ms apart, B gain ${p2?.b.gain})`);

// Space on the kick (B). The real key first (wired to the kick at all?), then two kicks timed in the page on the
// HEARD beat: just before an odd beat = inside the kick window, so the music and the window are in sync, and one
// right on it (congasync): that one must be judged centred, GREAT.
await B.keyboard.press("Space");
const cue = await until(B, () => document.querySelector(".conga-cue")?.textContent || "", null, 5000);
console.log("B Space (untimed):", cue);
check(/HEY|off the beat/.test(cue ?? ""), `Space is a conga kick ("${cue}")`);
const kick = (tg) =>
  B.evaluate(
    ([tg, id, slack]) =>
      new Promise((res) => {
        const L = window.__levi,
          au = window.__leviAudio,
          t0 = performance.now();
        const f = () => {
          const s = au.congaInfo.slots.find((q) => q.id === id);
          if (!s || performance.now() - t0 > 20000 * slack) return res(null);
          const fr = ((s.beat % 2) + 2) % 2; // 1 = an odd beat (the kick)
          const idx = Math.round((s.beat + (1 - fr) - 1) / 2);
          // the game's kick clock (beats), and how far the heard tune is from it right now (ms, + = the tune is ahead)
          const g = ((s.server % 3_600_000) / 1000) * 2.2,
            d = ((((s.beat - g) % 2) + 3) % 2) - 1;
          // one press per kick: not on a kick that already has its press (the untimed Space above, or the last try)
          if (fr >= tg - 0.005 && fr < tg + 0.03 && Math.round((g - 1) / 2) !== L.conga.pressedIdx) {
            // (congasync) at tg (was: up to 0.03 beats early)
            L.conga.onKey("Space");
            // (congasync) where the kick clock judged it (ms from the kick beat, - = early) vs where on the heard beat it was
            const judgedMs = Math.round(((g - (Math.round((g - 1) / 2) * 2 + 1)) / 2.2) * 1000),
              heardMs = Math.round(((fr - 1) / 2.2) * 1000);
            res({
              cue: document.querySelector(".conga-cue")?.textContent ?? "",
              mode: L.conga.info.mode,
              pmode: L.state.player.mode,
              combo: L.conga.info.combo,
              idx: L.conga.pressedIdx,
              heard: idx,
              tuneAheadMs: Math.round((d / 2.2) * 1000),
              judgedMs,
              heardMs,
              lagMs: s.lagMs,
            });
          } else setTimeout(f, 2);
        };
        f();
      }),
    [tg, lineId, SLACK],
  );
// (a kick that misses is tried again on a later beat, up to 3 times; the log line below shows every try)
const tries = [];
const kickOn = async (tg) => {
  let k = null;
  for (let i = 0; i < 3 && !/HEY/.test(k?.cue ?? ""); i++) tries.push((k = await kick(tg)));
  return k;
};
const k1 = await kickOn(0.99),
  k2 = await kickOn(0.9),
  k0 = await kickOn(1.0);
console.log("B kick tries:", JSON.stringify(tries));
console.log("B messages:", JSON.stringify(await B.evaluate(() => window.__toasts.slice(-8))));
console.log("B kick 0.01 beat before the heard kick:", JSON.stringify(k1), "| 0.10 before:", JSON.stringify(k2), "| on it:", JSON.stringify(k0));
// (congasync) the heard tune and the kick clock agree: a kick on the heard beat is judged centred (was: the tune read
// 67-71 ms ahead, so a kick right on it scored "Good"); output latency as the browser reports it
const audioLat = await B.evaluate(() => {
  const c = window.__leviAudio.ctx;
  const ts = c.getOutputTimestamp?.();
  return {
    base: Math.round((c.baseLatency || 0) * 1000),
    output: Math.round((c.outputLatency || 0) * 1000),
    ts: ts ? Math.round((c.currentTime - (ts.contextTime + (performance.now() - ts.performanceTime) / 1000)) * 1000) : null,
  };
});
console.log("B output latency (ms):", JSON.stringify(audioLat), "the tune's lag", tries[0]?.lagMs);
const offs = tries.filter(Boolean).map((t) => t.tuneAheadMs);
check(offs.length > 0 && offs.every((o) => Math.abs(o) < 15), `the heard tune sits on the kick clock (${offs.join("/")} ms; must be under 15)`);
check(
  /GREAT/.test(k0?.cue ?? "") && Math.abs(k0.judgedMs) < 15,
  `a kick right on the heard beat is judged centred: "${k0?.cue}", ${k0?.judgedMs} ms off the kick beat`,
);
check(
  /HEY/.test(k1?.cue ?? "") && /HEY/.test(k2?.cue ?? ""),
  `kicks on the heard beat count ("${k1?.cue}", "${k2?.cue}"; ${tries.length} tries for 2 kicks, tune vs kick clock ${tries.map((t) => t?.tuneAheadMs).join("/")} ms)`,
);
check(!!k1 && !!k2 && (k2.idx === k1.idx + 1 ? k2.combo === k1.combo + 1 : k2.combo >= 1), `back-to-back kicks build a combo (×${k1?.combo} → ×${k2?.combo})`);
// (congasync) A's own heard phase vs the kick clock too (the leader, not just B)
const aOff = await A.evaluate((id) => {
  const s = window.__leviAudio.congaInfo.slots.find((q) => q.id === id);
  if (!s) return null;
  const g = ((s.server % 3_600_000) / 1000) * 2.2;
  return Math.round(((((((s.beat - g) % 2) + 3) % 2) - 1) / 2.2) * 1000);
}, lineId);
check(aOff !== null && Math.abs(aOff) < 15, `A hears the tune on the kick clock too (${aOff} ms)`);

// A stops: the tune fades out on both
await A.keyboard.press("KeyQ");
const silent = (id) => {
  const s = window.__leviAudio.congaInfo?.slots.find((q) => q.id === id);
  return !s || s.gain < 0.05;
};
const out = await Promise.all([until(A, silent, lineId, 10000), until(B, silent, lineId, 10000)]);
const modes = await Promise.all([
  until(A, () => window.__levi.conga.info.mode === 0, null, 5000),
  until(B, () => window.__levi.conga.info.mode === 0 && window.__levi.conga.info.heads.length === 0, null, 8000),
]);
console.log("A conga after stop", JSON.stringify(await info(A)), "B", JSON.stringify(await info(B)));
check(out[0] && out[1] && modes[0] && modes[1], "A stopped (Q): the line ended and the tune faded out on both clients");

// ---- indoors (A only): a bar at night with its own music
await worldTo(A, 23 * 60);
const venue = await A.evaluate(() => {
  const L = window.__levi;
  const v = L.world.features.venues
    .filter((v) => (v.kind === "club" || v.kind === "bar") && L.interiors.layout(v.id))
    .sort((a, b) => Math.hypot(a.door[0] + 1450, a.door[1] + 1800) - Math.hypot(b.door[0] + 1450, b.door[1] + 1800))[0];
  L.commands.push({ type: "teleport", x: v.door[0], z: v.door[1] });
  return { id: v.id, x: v.door[0], z: v.door[1] };
});
await until(
  A,
  ({ x, z }) => {
    const p = window.__levi.state.player;
    return Math.hypot(p.x - x, p.z - z) < 4;
  },
  venue,
  5000,
);
await A.evaluate((id) => window.__levi.commands.push({ type: "enter", venueId: id }), venue.id);
const inside = await until(
  A,
  (id) => {
    const s = window.__levi.state;
    return s.interior?.id === id && s.player.mode === "inside";
  },
  venue.id,
  15000,
);
await A.evaluate(() => {
  const L = window.__levi,
    lay = L.interiors.layout(L.state.interior.id);
  const d = lay.spots.find((q) => q.act === "dance") ?? lay.spots.find((q) => q.act === "stand");
  if (d) L.commands.push({ type: "interiorWarp", x: d.x + 1.2, z: d.z + 1.2, yaw: 0 });
});
const venueMusic = await until(
  A,
  (id) => {
    const au = window.__leviAudio;
    const m = au.nowPlaying.find((q) => q.key === id && q.gain > 0.3);
    return m && au.congaInfo.duck > 0.9 ? { genre: m.genre, gain: m.gain, duck: au.congaInfo.duck } : null;
  },
  venue.id,
  15000,
);
console.log("indoors", venue.id, "venue music", JSON.stringify(venueMusic));
check(!!inside && !!venueMusic, `inside ${venue.id} at 23:00: the venue plays its own music (${venueMusic?.genre}, gain ${venueMusic?.gain}, no ducking)`);
await A.evaluate(() => window.__levi.conga["start"](window.__levi.state));
const ducked = await until(
  A,
  (me) => {
    const c = window.__leviAudio.congaInfo;
    const s = c.slots.find((q) => q.id.startsWith(`p:${me}:`));
    return window.__levi.conga.info.mode === 1 && !!s && s.gain > 0.5 && c.duck < 0.5 ? { duck: c.duck, gain: s.gain, title: s.title } : null;
  },
  ids.A,
  10000,
);
console.log("indoor conga", JSON.stringify(await info(A)), "tune", JSON.stringify(ducked));
check(!!ducked, `indoor conga: the tune plays and ducks the venue music (duck ${ducked?.duck}, tune gain ${ducked?.gain})`);
await A.keyboard.press("KeyQ");
const restored = await until(
  A,
  () => {
    const c = window.__leviAudio.congaInfo;
    return window.__levi.conga.info.mode === 0 && c.slots.length === 0 && c.duck > 0.9 ? { duck: c.duck } : null;
  },
  null,
  15000,
);
console.log("indoor after stop", JSON.stringify(restored));
check(!!restored, `stopped: tune gone, venue music back (duck ${restored?.duck})`);
checkNoErrors("A", A);
checkNoErrors("B", B);
await finish(browser);
