// A celebrity sighting that starts in full view, offline: the crowd does not pop up at the bar, it walks in from out
// of sight along the road; the player, who watched the bar from the start and walks up to it, is offered the selfie
// only at a drawn celebrity (never at an empty bar), and the marker goes where the celebrity is drawn.
import { chromium } from "playwright";
import { GPU_ARGS, check, exception, finish, boot, watchErrors, checkNoErrors } from "../lib.mjs";

const browser = await chromium.launch({ args: GPU_ARGS });
try {
  const page = watchErrors(await (await browser.newContext({ viewport: { width: 960, height: 540 } })).newPage());
  // offline: the clock is this client's own, so it can be set to just before a sighting
  await page.routeWebSocket(/.*/, (ws) => ws.close());
  await boot(page, { query: "&lowgfx=1" });

  // the next sighting, where it starts and a spot 20 m short of it with the bar in front of the camera
  const plan = await page.evaluate(() => {
    const L = window.__levi,
      R = L.events.rules,
      s = L.state;
    const d0 = Math.floor(s.time / 1440) + 1;
    let h = null;
    for (let d = d0; d <= d0 + 3 && !h; d++) h = R.plan(d).find((q) => q.kind === "celeb" && q.start > s.time + 2) ?? null;
    if (!h) return null;
    const o = R.at(h, h.start + 0.01);
    return { id: h.id, start: h.start, end: h.end, x: o[0], z: o[1] };
  });
  check(!!plan, `a sighting to watch (${plan?.id} at ${plan?.x.toFixed(1)},${plan?.z.toFixed(1)})`);
  if (plan) {
    // stand 20 m from the bar along a clear line, facing it, a few seconds before the sighting
    const stand = await page.evaluate((P) => {
      const L = window.__levi,
        w = L.world;
      for (let k = 0; k < 16; k++) {
        const a = (k / 16) * Math.PI * 2;
        const x = P.x + Math.cos(a) * 20,
          z = P.z + Math.sin(a) * 20;
        const V = L.camera.position.constructor;
        let clear = true;
        for (let t = 0; t <= 1 && clear; t += 0.05) if (w.collide(new V(x + (P.x - x) * t, 0, z + (P.z - z) * t), 0.5)) clear = false;
        if (clear) return { x, z, yaw: Math.atan2(-(P.x - x), -(P.z - z)) };
      }
      return null;
    }, plan);
    check(!!stand, "a clear spot 20 m from the bar");
    if (stand) {
      const step = (t, x, z, yaw) =>
        page.evaluate(
          ([t, x, z, yaw, id]) => {
            const L = window.__levi,
              s = L.state,
              p = s.player,
              E = L.events;
            if (t !== null) s.time = t;
            p.x = x;
            p.z = z;
            p.y = L.world.heightAt(x, z);
            p.vx = p.vz = 0;
            L.rig.yaw = yaw;
            const star = E.actors.map.get(`${id}:star`);
            const crowd = [...E.actors.map].filter(([k, a]) => k.startsWith(`${id}:`) && a.live);
            const act = E.rules.action(s);
            return {
              time: s.time,
              star: star && star.live ? { x: star.x, z: star.z } : null,
              crowd: crowd.map(([k, a]) => [k, a.x, a.z, E.unseen(a.x, a.z)]),
              lag: E.star.id === id ? E.star.lag : null,
              door: E.star.id === id && E.star.door >= 0 ? E.places.barWalk.doors[E.star.door] : null,
              prompt: act && act.h.id === id ? act.label : null,
              marker: E.targets.find((m) => m.key === id) ?? null,
              barInView: !E.unseen(...window.__leviBar),
            };
          },
          [t, x, z, yaw, plan.id],
        );
      await page.evaluate((P) => (window.__leviBar = [P.x, P.z]), plan);
      for (let k = 0; k < 20; k++) {
        await step(plan.start - 3, stand.x, stand.z, stand.yaw);
        await page.waitForTimeout(50);
      }
      const watched = await step(plan.start - 0.5, stand.x, stand.z, stand.yaw);
      check(watched.barInView, "the bar is in view as the sighting starts");

      // the clock runs on by itself from here; walk up to the celebrity, facing it
      const seen = new Map();
      let px = stand.x,
        pz = stand.z,
        yaw = stand.yaw,
        offered = null,
        promptNoStar = 0,
        promptFar = 0,
        popped = [],
        markerOff = 0,
        outOfDoor = 0,
        samples = 0;
      for (let k = 0; k < 600; k++) {
        const r = await step(null, px, pz, yaw);
        samples++;
        for (const [key, x, z, unseen] of r.crowd)
          if (!seen.has(key)) {
            seen.set(key, true);
            // out of sight, or stepping out of the bar's door
            const door = r.door && Math.hypot(x - r.door[0], z - r.door[1]) < 1;
            if (door) outOfDoor++;
            if (!unseen && !door) popped.push(`${key} at ${x.toFixed(1)},${z.toFixed(1)}`);
          }
        if (r.prompt) {
          if (!r.star) promptNoStar++;
          else if (Math.hypot(r.star.x - px, r.star.z - pz) > 6.5) promptFar++;
          offered ??= { k, time: r.time, star: r.star, lag: r.lag };
        }
        if (r.star && r.marker && Math.hypot(r.marker.x - r.star.x, r.marker.z - r.star.z) > 3) markerOff++;
        // and on until the last fan is out of the door: they step out one after another for several minutes
        if (offered && k > offered.k + 10 && seen.size === 13) break;
        if (r.time >= plan.end - 1) break;
        // walk at 3 m/s towards the drawn celebrity (the bar until there is one)
        const tx = r.star ? r.star.x : plan.x,
          tz = r.star ? r.star.z : plan.z;
        const dx = tx - px,
          dz = tz - pz,
          l = Math.hypot(dx, dz);
        if (l > 3) {
          px += (dx / l) * 0.15;
          pz += (dz / l) * 0.15;
        }
        yaw = Math.atan2(-dx, -dz);
        await page.waitForTimeout(50);
      }
      check(seen.size === 13, `the celebrity and twelve fans turned up (${seen.size})`);
      check(
        popped.length === 0,
        `nobody popped up in view: each one turned up out of sight or came out of the bar (${outOfDoor} by the door)${popped.length ? ` (${popped.slice(0, 3).join("; ")})` : ""}`,
      );
      check(
        !!offered,
        `the selfie is offered once the player reaches the celebrity${offered ? ` (after ${samples} samples, lag ${offered.lag?.toFixed(2)})` : ""}`,
      );
      check(promptNoStar === 0, `never a selfie prompt without a drawn celebrity (${promptNoStar})`);
      check(promptFar === 0, `the selfie prompt only within 6 m of the drawn celebrity (${promptFar} farther)`);
      check(markerOff === 0, `the marker stays on the drawn celebrity (${markerOff} off)`);
    }
  }
  checkNoErrors("A", page);
} catch (e) {
  await exception(e);
} finally {
  await finish(browser);
}
