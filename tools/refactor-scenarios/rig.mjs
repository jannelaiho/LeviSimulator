const hash = (arr, n) => {
  let h = 2166136261;
  const m = Math.min(n, arr.length);
  for (let i = 0; i < m; i++) h = Math.imul(h ^ Math.round(arr[i] * 1e5), 16777619) >>> 0;
  return h.toString(16);
};

export default (M, seed, THREE) => {
  let s = seed * 7919 + 13;
  const rnd = () => (s = (Math.imul(s, 1103515245) + 12345) >>> 0) / 4294967296;
  const col = () => new THREE.Color(rnd(), rnd(), rnd());
  const batch = new M.CharacterBatch(64);
  const log = [];
  if (seed === 1) {
    batch.meshes.forEach((m, p) => log.push(`geo,${p},${hash(m.geometry.attributes.position.array, 1e9)},${hash(m.geometry.index.array, 1e9)}`));
  }
  const flags = ["akja", "board", "boardCarry", "poles", "sled", "phone", "cup", "shovel", "badge", "xc"];
  for (let round = 0; round < 6; round++) {
    batch.begin();
    for (let i = 0; i < 40; i++) {
      const pose = M.newPose();
      for (const k of M.NUMERIC_POSE_KEYS) if (typeof pose[k] === "number" && rnd() < 0.5) pose[k] = (rnd() - 0.5) * 2;
      for (const f of flags) pose[f] = rnd() < 0.25;
      pose.skis = Math.floor(rnd() * 4);
      pose.expr = Math.floor(rnd() * 3);
      if (rnd() < 0.3) pose.cig = 1 + Math.floor(rnd() * 3);
      const look = {
        jacket: col(),
        pants: col(),
        hat: col(),
        glove: col(),
        boot: col(),
        scarf: col(),
        skin: col(),
        gear: col(),
        hatType: Math.floor(rnd() * 3),
        scale: 0.9 + rnd() * 0.2,
        bulk: 0.9 + rnd() * 0.3,
        feat: Math.floor(rnd() * 0xffffff),
        seed: rnd(),
        bare: rnd() < 0.15,
        hatless: rnd() < 0.2,
        knit: rnd() < 0.2,
        stoop: rnd() < 0.3 ? rnd() * 0.3 : 0,
        limb: rnd() < 0.3 ? 1.1 : 1,
      };
      if (rnd() < 0.5) look.accent = col();
      const head = new THREE.Vector3();
      batch.add(rnd() * 50, rnd() * 5, rnd() * 50, rnd() * 6.28, pose, look, i % 4 === 3 ? 2 : i % 3 === 0 ? 1 : 0, head);
      log.push(`add,${i},${head.x.toFixed(4)},${head.y.toFixed(4)},${head.z.toFixed(4)}`);
    }
    batch.meshes.forEach((m, p) => {
      const n = batch.counts[p];
      log.push(
        `mesh,${round},${p},${n},${hash(m.instanceMatrix.array, n * 16)},${hash(m.instanceColor.array, n * 3)},${hash(batch.col2[p].array, n * 3)},${hash(batch.params[p].array, n * 4)}`,
      );
    });
    log.push(`blobs,${round},${batch.nBlob},${hash(batch.blobs.instanceMatrix.array, batch.nBlob * 16)}`);
  }
  return log;
};
