// Meet-up, two players: a taxi or a paid beam to the player a prompt points at.
//  - B invites A, A (at the wheel, where K is also the radio) says no and mutes B (Shift+K): B hears "can't right now" and cannot taxi / beam to A for a
//    while, also after reloading, and B's "meet me here" ping puts no taxi / beam line on A's screen;
//  - A invites B (that lifts it), B accepts (U): the prompt line offers taxi and beam; the first B asks, the second B
//    beams B next to A for €60;
//  - A's "meet me here" ping gives B a taxi / beam line; at a parked car B stays the car's key (no beam, no charge);
//    U books the taxi; a taxi booked from the phone follows A
//    when A moves, B gets in (E) and is dropped next to A;
//  - A leaves the room while B's next taxi is coming: it drives off, nothing paid.
// SKIP unless the build has `meetup` on (VITE_FLAGS=meetup).
import { chromium } from "playwright";
import {
  GPU_ARGS,
  check,
  exception,
  finish,
  until,
  untilNode,
  untilSim,
  shot,
  watchErrors,
  checkNoErrors,
  boot,
  skipFlagOff,
  skipIntro,
  sleep,
  SLACK,
} from "../lib.mjs";
const browser = await chromium.launch({ args: GPU_ARGS });
try {
  const player = async () => watchErrors(await (await browser.newContext({ viewport: { width: 1100, height: 650 } })).newPage());
  const [A, B] = await Promise.all([player(), player()]);
  await Promise.all([A, B].map((p) => boot(p, { query: "&lowgfx=1", online: true })));
  if (!(await A.evaluate(() => !!window.__levi.social.meetup))) await skipFlagOff(browser, "meetup");
  check(
    !!(await untilNode(
      async () => (await A.evaluate(() => window.__leviNet.remotes.map.size)) && (await B.evaluate(() => window.__leviNet.remotes.map.size)),
      20000,
    )),
    "A and B see each other",
  );
  const prep = (P) =>
    P.evaluate(() => {
      // no arrival taxi and no suggestions of its own mid-test; money for the fares; every toast kept for the checks
      window.__leviNet.arrivePending = 0;
      window.__levi.state.stats.money = 1000;
      window.__levi.social.tune({ first: 1e6, invite: 60 });
      window.__toasts = [];
      new MutationObserver(() => {
        for (const t of document.querySelectorAll(".toast")) if (!t.dataset.seen) (t.dataset.seen = "1"), window.__toasts.push(t.textContent);
      }).observe(document.body, { childList: true, subtree: true });
    });
  for (const P of [A, B]) await prep(P);
  const idA = await A.evaluate(() => window.__leviNet.selfId);
  let idB = await B.evaluate(() => window.__leviNet.selfId);
  const d2 = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
  const key = async (P, code) => {
    await P.keyboard.down(code);
    await sleep(60);
    await P.keyboard.up(code);
  };
  const place = (P, at) => P.evaluate((at) => window.__levi.commands.push({ type: "teleport", x: at.x, z: at.z }), at);
  const pos = (P) =>
    P.evaluate(() => {
      const p = window.__levi.state.player;
      return { x: p.x, z: p.z, money: window.__levi.state.stats.money };
    });
  const remoteNear = (P, id, at, r) =>
    untilNode(
      async () => {
        const c = await P.evaluate((id) => window.__leviNet.remotes.map.get(id)?.cur ?? null, id);
        return c && d2(c, at) < r;
      },
      15000,
      200,
    );
  /** a street point d0..d1 m from `from`, away from lifts, venues and pistes (so E there is the taxi's) */
  const streetSpot = (from, d0, d1) =>
    A.evaluate(
      ({ from, d0, d1 }) => {
        const w = window.__levi.world;
        for (const r of w.features.roads) {
          if (r.kind !== "street" && r.kind !== "main") continue;
          for (const q of r.points) {
            const d = Math.hypot(q[0] - from.x, q[1] - from.z);
            if (
              d < d0 ||
              d > d1 ||
              Math.abs(q[0]) > 2400 ||
              Math.abs(q[1]) > 2400 ||
              w.liftNear(q[0], q[1], 150) ||
              w.venueNear(q[0], q[1], 60) ||
              w.pisteAt(q[0], q[1])
            )
              continue;
            return { x: q[0] + 6, z: q[1] + 6 };
          }
        }
        return null;
      },
      { from, d0, d1 },
    );
  // the line's text is repainted a few times a second: wait for the text, not only the kind
  const lineIs = (P, kind, re) =>
    until(
      P,
      ({ kind, re }) => {
        const s = window.__levi.social.state;
        return s.kind === kind && new RegExp(re).test(s.line ?? "") && s.line;
      },
      { kind, re },
      10000,
    );

  const HOTEL = { x: -1433.3, z: -1826.6 };
  const FAR = await streetSpot(HOTEL, 900, 1800);
  check(!!FAR, `a street 0.9-1.8 km from the hotel for B (${FAR && d2(FAR, HOTEL).toFixed(0)} m)`);
  await place(A, HOTEL);
  await place(B, FAR);
  check(await remoteNear(B, idA, HOTEL, 30), "B sees A at the hotel");
  check(await remoteNear(A, idB, FAR, 30), "A sees B across the village");

  // ---- B invites A while A sits at the wheel, where K is also the car radio: A declines
  await A.evaluate(() => {
    const L = window.__levi,
      p = L.state.player;
    L.commands.push({ type: "drive", cmd: { a: "enterNpc", kind: "car", x: p.x + 3, z: p.z, yaw: p.yaw, color: "#2e8cc0" } });
  });
  check(
    !!(await until(A, () => window.__levi.state.player.mode === "drive" && window.__leviRadio.inCab(window.__levi.state), null, 10000)),
    "A sits in a car with a radio",
  );
  const vol0 = await A.evaluate(() => window.__leviRadio.pref.vol);
  await B.evaluate((to) => {
    const p = window.__levi.state.player;
    window.__levi.social.offer("meet", p.x, p.z, "", { label: "Meet on the street", to });
  }, idA);
  check(!!(await lineIs(A, "invite", "invites you")), "A gets B's invite on the prompt line");
  // Shift+K: "can't right now" and B muted for 10 minutes
  await A.keyboard.down("ShiftLeft");
  await key(A, "KeyK");
  await A.keyboard.up("ShiftLeft");
  check(!!(await until(B, () => window.__toasts.some((t) => /can't right now/.test(t)), null, 10000)), "A's Shift+K: B hears 'can't right now'");
  const vol1 = await A.evaluate(() => window.__leviRadio.pref.vol);
  check(vol1 === vol0, `the invite took K, the radio did not (volume ${vol0} -> ${vol1})`);
  await A.evaluate(() => window.__levi.commands.push({ type: "drive", cmd: { a: "exit" } }));
  check(!!(await until(A, () => window.__levi.state.player.mode !== "drive", null, 8000)), "A gets out of the car");
  // a muted player's "meet me here" ping reaches the chat but puts no taxi / beam line on A's screen
  await B.evaluate(() => {
    const p = window.__levi.state.player;
    window.__leviNet.sendPing(p.x, p.z, "the street");
  });
  check(
    !!(await until(A, () => /meet me at the street/.test(document.querySelector(".net-chat")?.textContent ?? ""), null, 10000)),
    "A gets muted B's ping in the chat",
  );
  check(await A.evaluate(() => window.__levi.social.state.kind !== "meet"), "but no taxi / beam line for it");
  const notNow = await B.evaluate((id) => {
    const M = window.__levi.social.meetup;
    const m = M.plan(M.playerDest(id), window.__levi.state);
    return `${m.taxiWhy} / ${m.beamWhy}`;
  }, idA);
  check(notNow === "they said not now / they said not now", `B cannot taxi or beam to A now: ${notNow}`);
  // B reloads (same character): the block holds
  await B.reload();
  await B.waitForSelector(".title.show", { timeout: 45000 * SLACK });
  await B.click(".pf-acts [data-k=play]");
  check(await skipIntro(B), "B is back in after a reload");
  await B.waitForFunction(() => window.__leviNet?.client.status === "online" && window.__leviNet.remotes.map.size > 0, null, { timeout: 30000 * SLACK });
  await prep(B);
  idB = await B.evaluate(() => window.__leviNet.selfId);
  await place(B, FAR);
  check(await remoteNear(A, idB, FAR, 30), "A sees B back across the village");
  const still = await until(
    B,
    (id) => {
      const M = window.__levi.social.meetup;
      return window.__leviNet.remotes.map.get(id)?.cur && M.plan(M.playerDest(id), window.__levi.state).taxiWhy;
    },
    idA,
    10000,
  );
  check(still === "they said not now", `after B's reload B still cannot taxi or beam to A: ${still}`);

  // ---- A invites B (lifts the block), B accepts and beams over
  await A.evaluate((to) => window.__levi.social.offer("meet", -1433.3, -1826.6, "", { label: "Meet at the hotel", to }), idB);
  check(!!(await lineIs(B, "invite", "invites you")), "B gets A's invite");
  // read before the line comes up: it lasts 12 s of wall time, and on a busy machine every round trip eats into it
  const here = await pos(B);
  const m0 = here.money;
  await key(B, "KeyU");
  const meet = await lineIs(B, "meet", "beam €60");
  check(!!meet && /Utaxi €\d+Bbeam €60Kwalk$/.test(meet), `U: B's line offers U taxi · B beam · K walk, prices on the keys: "${meet}"`);
  await shot(B, "meet-line");
  // the beam is paid at once: the first B only asks
  await key(B, "KeyB");
  const ask = await lineIs(B, "meet", "B again");
  check(!!ask && /Bbeam €60Kno$/.test(ask), `first B: the line asks before paying: "${ask}"`);
  check(d2(await pos(B), here) < 1 && (await pos(B)).money === m0, "nothing paid, nobody moved yet");
  await shot(B, "beam-ask");
  await key(B, "KeyB");
  const beamed = await untilSim(
    B,
    (h) => {
      const s = window.__levi.state,
        p = s.player;
      return Math.hypot(p.x - h.x, p.z - h.z) < 25 && { x: p.x, z: p.z, money: s.stats.money };
    },
    HOTEL,
    8,
  );
  check(!!beamed, `B: beamed next to A (${beamed && d2(beamed, HOTEL).toFixed(1)} m)`);
  check(beamed && m0 - beamed.money === 60, `B paid €60 (${m0} -> ${beamed?.money})`);
  // B's meet and ask lines last 10-12 s (src/social/index.ts): A's toast is checked once B has beamed, never waited on
  // before, so a slow relay or a busy toast queue cannot run B's lines out
  check(!!(await until(A, () => window.__toasts.some((t) => /on the way/.test(t)), null, 10000)), "A hears B is on the way");
  check(await remoteNear(A, idB, HOTEL, 25), "A sees B next to them");
  check(!!(await until(B, () => window.__levi.social.state.kind === null, null, 5000)), "B's prompt line clears");
  await shot(A, "beamed-in");

  // ---- A pings, B takes the taxi, A moves: the drop follows
  await place(B, FAR);
  check(await remoteNear(A, idB, FAR, 30), "B is back across the village");
  await A.evaluate(() => window.__leviNet.sendPing(-1433.3, -1826.6, "the hotel"));
  check(!!(await lineIs(B, "meet", "meet me at")), "A's ping: B gets a taxi / beam line");
  // B is busy at a parked car when the line turns up: B (and twice) stays the car's key, no beam, no €60
  const car = await B.evaluate(() => {
    const L = window.__levi,
      p = L.state.player;
    const cars = L.drive.takeables().filter((t) => t.kind === "car");
    cars.sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z));
    const c = cars[0];
    if (!c) return null;
    L.commands.push({ type: "teleport", x: c.x + 2.2, z: c.z, yaw: Math.PI / 2 });
    return { x: c.x + 2.2, z: c.z };
  });
  check(!!car && !!(await until(B, () => window.__levi.drive.usesB(window.__levi.state), null, 5000)), "B stands at a parked car, where B is the car's key");
  const m3 = (await pos(B)).money;
  await key(B, "KeyB");
  await key(B, "KeyB");
  check(
    !!(await until(B, () => window.__levi.social.state.kind === "meet" && !/B again/.test(window.__levi.social.state.line ?? ""), null, 3000)),
    "the line ignores B there",
  );
  const atCar = await pos(B);
  check(
    car && d2(atCar, car) < 3 && atCar.money === m3,
    `no beam, nothing paid (${car && d2(atCar, car).toFixed(1)} m from the car, €${m3} -> €${atCar.money})`,
  );
  await place(B, FAR);
  await until(B, (f) => Math.hypot(window.__levi.state.player.x - f.x, window.__levi.state.player.z - f.z) < 2, FAR, 5000);
  await key(B, "KeyU");
  const booked = await until(
    B,
    () => {
      const t = window.__levi.state.drive?.taxi;
      return t && t.phase === "coming" && { x: t.dest.x, z: t.dest.z, fee: t.fee };
    },
    null,
    5000,
  );
  check(!!booked && d2(booked, HOTEL) < 120, `U: B's taxi is coming, the drop ${booked && d2(booked, HOTEL).toFixed(0)} m from the ping`);
  // a ping is a fixed place; a trip booked to the player follows them: cancel, book from the phone's Together list
  await B.evaluate(() => window.__levi.commands.push({ type: "drive", cmd: { a: "cancelTaxi" } }));
  await until(B, () => !window.__levi.state.drive?.taxi, null, 15000);
  await B.evaluate(() => window.__levi.phone.open("friends"));
  check(!!(await until(B, () => !!document.querySelector(".ph [data-mt]"), null, 5000)), "B's phone Together row has a Taxi button for A");
  await shot(B, "together");
  await B.click(".ph [data-mt]");
  const trip = await until(
    B,
    () => {
      const t = window.__levi.state.drive?.taxi;
      return t?.phase === "coming" && window.__levi.social.meetup.trip && { who: window.__levi.social.meetup.trip, fee: t.fee };
    },
    null,
    5000,
  );
  check(!!trip, `the phone books a taxi that follows A (${trip?.who}, €${trip?.fee})`);
  const MOVED = await streetSpot(HOTEL, 250, 500);
  await place(A, MOVED);
  const fol = await untilNode(
    async () => {
      const t = await B.evaluate(() => window.__levi.state.drive?.taxi?.dest ?? null);
      return t && d2(t, MOVED) < 40 && t;
    },
    10000,
    200,
  );
  check(!!fol, `A moved ${d2(MOVED, HOTEL).toFixed(0)} m: B's drop follows (${fol && d2(fol, MOVED).toFixed(0)} m from A)`);

  // ---- the taxi comes, B walks up to it and gets in (E), and is dropped next to A
  const waiting = await untilSim(B, () => window.__levi.state.drive?.taxi?.phase === "waiting", null, 60);
  check(!!waiting, "the taxi pulls up at B");
  await B.evaluate(() => {
    const t = window.__levi.state.drive.taxi,
      p = window.__levi.state.player;
    const dx = t.x - p.x,
      dz = t.z - p.z,
      d = Math.hypot(dx, dz) || 1;
    const x = t.x - (dx / d) * 2.5,
      z = t.z - (dz / d) * 2.5,
      yaw = Math.atan2(-(t.x - x), -(t.z - z));
    window.__levi.commands.push({ type: "teleport", x, z, yaw });
    window.__levi.rig.yaw = yaw;
  });
  // the drop followed A, so the fare was re-priced: the prompt shows what E will charge
  const shown = await until(
    B,
    () => {
      const m = /Get in the taxi \(€(\d+)\)/.exec(window.__leviPromptAll?.() ?? "");
      return m && Number(m[1]) === window.__levi.state.drive?.taxi?.fee && Number(m[1]);
    },
    null,
    5000,
  );
  check(!!shown, `next to it, E says 'Get in the taxi (€${shown})' (booked at €${trip?.fee}, A has moved since)`);
  const m2 = (await pos(B)).money;
  await key(B, "KeyE");
  check(!!(await until(B, () => window.__levi.state.drive?.taxi?.phase === "riding", null, 5000)), "E: B gets in");
  const dropped = await untilSim(
    B,
    (m) => {
      const p = window.__levi.state.player;
      return p.mode === "walk" && Math.hypot(p.x - m.x, p.z - m.z) < 40 && { x: p.x, z: p.z };
    },
    MOVED,
    15,
  );
  check(!!dropped, `B is dropped next to A (${dropped && d2(dropped, MOVED).toFixed(0)} m)`);
  const paid = m2 - (await pos(B)).money;
  check(!!shown && paid === shown, `B paid the fare the prompt showed (€${paid}, shown €${shown})`);
  check(await remoteNear(A, idB, MOVED, 40), "A sees B arrive");
  await shot(B, "taxi-arrived");

  // ---- A leaves while B's next taxi is on its way: it drives off, nothing paid
  await place(B, FAR);
  check(await remoteNear(A, idB, FAR, 30), "B is across the village again");
  await until(B, () => !window.__levi.state.drive?.taxi, null, 15000);
  await B.evaluate(() => window.__levi.phone.open("friends"));
  await until(B, () => !!document.querySelector(".ph [data-mt]"), null, 5000);
  await B.click(".ph [data-mt]");
  check(
    !!(await until(B, () => window.__levi.state.drive?.taxi?.phase === "coming" && window.__levi.social.meetup.trip, null, 5000)),
    "B books another taxi to A",
  );
  const m1 = (await pos(B)).money;
  checkNoErrors("A", A);
  await A.context().close();
  const gone = await until(
    B,
    () => {
      const t = window.__levi.state.drive?.taxi;
      return (!t || t.phase === "leaving") && window.__toasts.find((x) => /left\. Taxi cancelled, no charge/.test(x));
    },
    null,
    20000,
  );
  check(!!gone, `A left: B's taxi is cancelled ("${gone}")`);
  check((await pos(B)).money === m1, "B paid nothing");
  check(!(await B.evaluate(() => window.__levi.social.meetup.trip)), "no trip left booked");
  checkNoErrors("B", B);
} catch (e) {
  await exception(e);
}
await finish(browser);
