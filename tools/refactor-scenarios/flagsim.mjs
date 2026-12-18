export default (M, seed, THREE) => {
  let s = seed * 104729 + 7;
  const r = () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296;
  const log = [];
  for (const [nu, nv, L, Hh, taper, carried] of [
    [12, 8, 3, 2, 0, false],
    [17, 4, 4, 1.5, 0.9, false],
    [8, 5, 0.48, 0.32, 0, true],
  ]) {
    const c = new M.Cloth(nu, nv, L, Hh, 0.01, taper, 0.15, null, new THREE.MeshBasicMaterial(), { kind: carried ? "carried" : "pole" });
    c.ph = r();
    for (let j = 0; j < nv; j++) {
      const y = 5 + c.v[j * nu];
      c.pin1.set([0, y, 0], j * 3);
    }
    c.reset((k, out) => out.set(c.u[k], 5 + c.v[k], 0));
    const pole = carried ? [0.1, 0.1, 0.02, 7] : [0, 0, 0.1, 8, 1.2, 0, 0.1, 8];
    const cap = carried ? [0, 0, 5, 6.2, 0.3] : null;
    for (let t = 0; t < 150; t++) {
      const x = r() * 8 - 2,
        z = r() * 8 - 4;
      if (t % 5 === 0) c.pin1.set([r() * 0.3, 5 + r() * 0.1, r() * 0.3], 0);
      c.pin0.set(c.pin1);
      c.step((t % 7) / 7, x, z, 0.5 + r(), t * 0.1, 0.05, cap, pole);
      if (t % 10 === 0)
        log.push(
          Array.from(c.p)
            .map((v) => v.toFixed(5))
            .join(","),
        );
    }
  }
  return log;
};
