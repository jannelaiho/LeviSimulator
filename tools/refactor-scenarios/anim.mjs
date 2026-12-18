export default (M, seed) => {
  const log = [];
  const p = {};
  let s = seed * 31 + 7;
  const rnd = () => (s = (Math.imul(s, 1103515245) + 12345) >>> 0) / 4294967296;
  for (let i = 0; i < 4000; i++) {
    const sp = i % 7 === 0 ? rnd() * 9 : rnd() * 3;
    M.walkPose(p, rnd() * 20 - 5, sp, { soft: rnd() < 0.3 ? rnd() : 0, accel: (rnd() - 0.5) * 14, turn: (rnd() - 0.5) * 9 });
    log.push(
      `p,${i},${Object.keys(p)
        .sort()
        .map((k) => (typeof p[k] === "number" ? p[k].toFixed(6) : String(p[k])))
        .join(",")}`,
    );
  }
  return log;
};
