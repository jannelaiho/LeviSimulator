const world = new Proxy({ collide: () => false, heightAt: () => 0 }, { get: (t, k) => (k in t ? t[k] : () => 0), has: (t, k) => k in t });
const kinds = ["person", "person", "bouncer", "deer", "patrol", "kid"];

export default (M, seed) => {
  const b = new M.Brawl();
  b.onPlayerHit = (h) => log.push(`hit,${h.by},${h.strength},${h.move},${h.zone}`);
  b.onLand = () => log.push("land");
  const log = [];
  let s = seed * 9301 + 49297;
  const rnd = () => (s = (s * 9301 + 49297) % 233280) / 233280;
  const bodies = kinds.map((kind, i) => ({
    kind,
    drunk: i === 0 ? 1 : 0,
    x: 3 + i * 1.5,
    y: 0,
    z: 2 - i,
    r: 0.4,
    h: 1.8,
    yaw: 0,
    role: null,
    friends: null,
    fight: null,
  }));
  bodies[0].friends = [bodies[1]];
  const c = { world, bodies, dt: 0.05, hour: 12, pmode: "walk", px: 0, py: 0, pz: 0, pyaw: 0, say() {}, time: 0 };
  for (let t = 0; t < 2500; t++) {
    c.time = t * 0.05;
    c.px = 6 * Math.cos(t / 90);
    c.pz = 6 * Math.sin(t / 70);
    c.pmode = t % 900 > 800 ? "inside" : "walk";
    b.playerDown = t % 700 > 640;
    if (t % 120 === 0) {
      const k = bodies[Math.floor(rnd() * bodies.length)];
      const r = rnd();
      if (r < 0.5) b.provoke(c, k, "hey");
      else if (r < 0.75) b.launch(c, k, (rnd() - 0.5) * 12, 2, (rnd() - 0.5) * 12);
      else b.bump(c, k, (rnd() - 0.5) * 8, (rnd() - 0.5) * 8);
    }
    b.update(c);
    for (const k of bodies)
      log.push(
        [
          k.fight ? k.fight.mode : "none",
          k.x.toFixed(3),
          k.z.toFixed(3),
          k.yaw.toFixed(3),
          k.y.toFixed(3),
          k.fight ? `${k.fight.t.toFixed(2)},${k.fight.hp.toFixed(1)},${k.fight.swing.toFixed(2)}` : "",
        ].join(","),
      );
  }
  return log;
};
