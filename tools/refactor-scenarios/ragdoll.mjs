export default (M, seed, THREE) => {
  let s = seed * 131 + 5;
  const rnd = () => (s = (Math.imul(s, 1103515245) + 12345) >>> 0) / 4294967296;
  const phases = ["air", "tumble", "fall", "rest", "up"];
  const log = [];
  const pose = {};
  for (let i = 0; i < 3000; i++) {
    const f = new M.FallAnim(rnd() * 6, rnd());
    f.phase = phases[Math.floor(rnd() * 4.99)];
    f.roll = rnd() * 30;
    f.dist = rnd() * 40;
    f.speed = rnd() * 9;
    f.t = rnd();
    f.backLock = rnd() < 0.3 ? null : rnd() < 0.5;
    f.hands = rnd() < 0.3;
    f.skiFall = rnd() < 0.5;
    f.slideForward = rnd() - 0.5;
    f.slideSide = rnd() < 0.5 ? 1 : -1;
    f.impactPulse = rnd();
    f.phaseBlendT = rnd() < 0.5 ? 1 : rnd();
    f.lagP = (rnd() - 0.5) * 0.4;
    f.lagR = (rnd() - 0.5) * 0.4;
    f.q.setFromEuler(new THREE.Euler(rnd() * 6, rnd() * 6, rnd() * 6));
    f.align = rnd();
    f.ph = 0.1 + rnd();
    if (f.phase === "up") {
      f.up = { q: new THREE.Quaternion(), h: 0.9, align: 0, pose: { shL: rnd(), hipR: rnd() }, back: rnd() < 0.5 };
      f.upBlend = { a: rnd() < 0.5 ? null : { shL: rnd() }, b: { shR: rnd(), kneeL: rnd() }, f: rnd() };
    }
    f.apply(pose, rnd() * 6, 0.9 + rnd() * 0.2, rnd() * 50);
    f.apply(pose, rnd() * 6, 1, rnd() * 50);
    log.push(
      `g,${i},${Object.keys(pose)
        .sort()
        .map((k) => (typeof pose[k] === "number" ? pose[k].toFixed(6) : String(pose[k])))
        .join(",")}`,
    );
  }
  return log;
};
