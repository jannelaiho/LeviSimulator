// (ride) ride, part 4 of 4: the safari paddock herd (the prompt names it, Antti's fee, homesick, walks home, the
// fence jump) and the forest herder's herd.
import { check, finish, until, shot, sleep, simWait } from "../lib.mjs";
import { errorsOk } from "../helpers/part.mjs";
import { openRide } from "../helpers/ride.mjs";
const { browser, page, ev } = await openRide();
// the long stretches are timed in sim seconds at the debug time scale 4 (__levi.timeScale: the same steps, faster)
const fast = (k) => ev((k) => window.__levi.timeScale(k), k);
await ev(() => {
  window.__levi.ride.smart = true;
});

// ---- the safari farm's paddock herd: tame, Antti charges for riding out, it pulls for home, walks back in
const farm = await ev(() => {
  const t = window.__levi.tours;
  return t ? { x: t.sites.reindeer.paddock.x, z: t.sites.reindeer.paddock.z, n: t.herd.length } : null;
});
if (farm && farm.n) {
  await ev((f) => window.__levi.commands.push({ type: "teleport", x: f.x - 4, z: f.z }), farm);
  (await until(
    page,
    () => {
      const L = window.__levi,
        p = L.state.player,
        c = L.ride.find(p.x, p.z);
      return !!c && c.kind === "paddock";
    },
    null,
    4000,
  )) ||
    (await ev(() => {
      const L = window.__levi,
        d = L.tours.herd.find((d) => !d.ridden && d.eatT <= 0);
      L.commands.push({ type: "teleport", x: d.x + 1.5, z: d.z });
    }));
  const ok = await until(
    page,
    () => {
      const L = window.__levi,
        p = L.state.player,
        c = L.ride.find(p.x, p.z);
      return !!c && c.kind === "paddock";
    },
    null,
    6000,
  );
  check(ok, "next to a paddock reindeer");
  await until(page, () => /Ride (Raili|Pertti|Sirpa|Urho|Lumi|the farm reindeer)/.test(document.body.innerText), null, 3000);
  const label = await ev(() => (document.body.innerText.match(/Ride (Raili|Pertti|Sirpa|Urho|Lumi|the farm reindeer)/) ?? [""])[0]);
  check(!!label, `the prompt names it ("${label}"${label ? "" : `; prompt: ${await ev(() => document.querySelector(".hud-prompt")?.textContent)}`})`);
  await ev(() => {
    window.__rnd = Math.random;
    Math.random = () => 0.5;
  });
  await page.keyboard.press("KeyE");
  await sleep(200);
  await ev(() => {
    Math.random = window.__rnd;
  });
  check(await ev(() => window.__levi.ride.riding && window.__levi.ride.ride.kind === "paddock"), "a paddock reindeer lets you on (chance 0.5 roll: tame)");
  check(await ev(() => window.__levi.tours.herd.some((d) => d.ridden)), "it is out of the paddock herd meanwhile");
  // out through the gate (east), at a trot
  const money0 = await ev((f) => {
    const L = window.__levi,
      r = L.ride.ride,
      p = L.state.player;
    r.x = p.x = r.px = f.x;
    r.z = p.z = r.pz = f.z;
    r.yaw = p.yaw = -Math.PI / 2;
    return L.state.stats.money;
  }, farm);
  await page.keyboard.down("KeyW");
  const out = await until(page, () => window.__levi.ride.stats.escapes > 0, null, 12000);
  await sleep(900);
  await shot(page, "paddock-gate-antti");
  await page.keyboard.up("KeyW");
  const money1 = await ev(() => window.__levi.state.stats.money);
  check(out && money0 - money1 === 25, `rode out of the paddock: Antti charges €${money0 - money1}`);
  // far out, facing away: it pulls for home
  const home = await ev((f) => {
    const L = window.__levi,
      r = L.ride.ride,
      p = L.state.player;
    r.x = p.x = r.px = f.x + 110;
    r.z = p.z = r.pz = f.z;
    r.yaw = p.yaw = -Math.PI / 2;
    r.v = 0;
    return 0;
  }, farm);
  void home;
  await fast(4);
  await page.keyboard.down("KeyW");
  await simWait(page, 5);
  await page.keyboard.up("KeyW");
  await fast(1);
  const hs = await ev((f) => {
    const r = window.__levi.ride.ride;
    const want = Math.atan2(-(f.x + 15.5 - r.x), -(f.z - r.z));
    return { off: Math.abs(Math.atan2(Math.sin(want - r.yaw), Math.cos(want - r.yaw))), v: r.v };
  }, farm);
  check(hs.off < 1.2, `110 m out, rider pushing away: it turns for home (${hs.off.toFixed(2)} rad off the way home, was 3.14)`);
  // off: it walks home through the gate by itself
  await page.keyboard.up("KeyW");
  await until(page, () => Math.abs(window.__levi.ride.ride?.v ?? 0) < 0.3, null, 6000);
  await page.keyboard.press("KeyE");
  await sleep(300);
  const d0 = await ev((f) => {
    const d = window.__levi.tours.herd.find((d) => d.out);
    return d ? Math.hypot(d.x - f.x, d.z - f.z) : -1;
  }, farm);
  await fast(4);
  await simWait(page, 6);
  await fast(1);
  const d1 = await ev((f) => {
    const d = window.__levi.tours.herd.find((d) => d.out);
    return d ? Math.hypot(d.x - f.x, d.z - f.z) : -1;
  }, farm);
  check(d0 > 0 && d1 > 0 && d1 < d0 - 5, `let go outside: it walks home (${d0.toFixed(0)} m -> ${d1.toFixed(0)} m from the paddock)`);
  // jumping the fence at a canter
  const fence = await ev((f) => {
    const L = window.__levi,
      t = L.tours,
      i = t.herd.findIndex((d) => !d.ridden && !d.out && d.eatT <= 0);
    if (i < 0) return false;
    const d = t.herd[i];
    const c = { kind: "paddock", ref: d, x: d.x, z: d.z, yaw: d.yaw, v: 0, scale: 1, tint: i % 5, spooked: false, name: "x" };
    L.ride.mount(L.state, c, false);
    const r = L.ride.ride,
      p = L.state.player;
    r.x = p.x = r.px = f.x;
    r.z = p.z = r.pz = f.z + 4;
    r.yaw = p.yaw = 0; // facing north, the fence 8.5 m ahead
    return true;
  }, farm);
  if (fence) {
    const h0 = await ev(() => window.__levi.ride.stats.hops);
    await page.keyboard.down("KeyW");
    const hopped = await until(page, () => window.__levi.ride.ride?.hop >= 0, null, 8000);
    await sleep(120);
    await ev(() => {
      window.__levi.rig.yaw = window.__levi.state.player.yaw + 1.9;
      window.__levi.rig.pitch = 0.1;
    });
    await shot(page, "fence-hop");
    await fast(4);
    await simWait(page, 1.5);
    await fast(1);
    await page.keyboard.up("KeyW");
    const r = await ev((f) => {
      const r = window.__levi.ride.ride;
      return r ? { d: Math.hypot(r.x - f.x, r.z - f.z), hops: window.__levi.ride.stats.hops } : null;
    }, farm);
    check(hopped && r && r.hops > h0 && r.d > 13.5, `at a canter it jumps the paddock fence (outside now: ${r?.d.toFixed(1)} m from the centre)`);
    await ev(() => window.__levi.ride.riding && window.__levi.ride.end(0, "test"));
  }
} else console.log("(no tours / paddock herd)");

// ---- the forest herder's herd
const fh = await ev(() => {
  const L = window.__levi;
  return L.npcs.forestScene?.("herder") ?? false;
});
if (fh) {
  const got = await until(page, () => window.__levi.npcs.forest.deer.some((d) => d.active && d.scale >= 0.8), null, 8000);
  if (got) {
    await ev(() => {
      const L = window.__levi,
        d = L.npcs.forest.deer.find((d) => d.active && d.scale >= 0.8);
      L.commands.push({ type: "teleport", x: d.x + 1.2, z: d.z });
    });
    await until(
      page,
      () => {
        const L = window.__levi,
          p = L.state.player,
          c = L.ride.find(p.x, p.z);
        return !!c && c.kind === "forest";
      },
      null,
      4000,
    );
    await ev(() => {
      window.__rnd = Math.random;
      Math.random = () => 0.3;
    });
    await page.keyboard.press("KeyE");
    await sleep(200);
    await ev(() => {
      Math.random = window.__rnd;
    });
    const st = await ev(() => ({
      riding: window.__levi.ride.riding,
      kind: window.__levi.ride.ride?.kind,
      heat: window.__levi.ride.ride?.heat,
      ridden: window.__levi.npcs.forest.deer.filter((d) => d.ridden).length,
    }));
    check(st.riding && st.kind === "forest" && st.heat && st.ridden === 1, `the forest herder's reindeer can be ridden (${JSON.stringify(st)})`);
    await sleep(500);
    await shot(page, "forest-herd");
    await ev(() => window.__levi.ride.riding && window.__levi.ride.end(0, "test"));
    check(await ev(() => window.__levi.npcs.forest.deer.filter((d) => d.ridden).length === 0), "back with the forest herd after");
  } else console.log("(the herder scene spawned no reindeer)");
} else console.log("(no forest herder scene here)");

errorsOk("ride", page, false);
await finish(browser);
