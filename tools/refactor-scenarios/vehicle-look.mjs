const KINDS = ["car", "taxi", "van", "police", "pickup", "snowmobile", "snowcat", "bus", "plow"];

const hashArr = (a, h) => {
  for (let i = 0; i < a.length; i++) h = Math.imul(h ^ Math.round(a[i] * 1e5), 16777619) >>> 0;
  return h;
};

export const geoHash = (g) => {
  let h = 2166136261;
  for (const k of Object.keys(g.attributes).sort()) h = hashArr(g.attributes[k].array, h);
  if (g.index) h = hashArr(g.index.array, h);
  return h.toString(16);
};

export default (M, seed) => {
  const log = [];
  const low = seed % 2 === 1;
  for (const kind of KINDS) {
    const variants = kind === "car" ? M.N_CAR_VARIANTS : 1;
    for (let v = 0; v < variants; v++) {
      const s = M.vehicleShape(kind, v, low);
      const parts = s.parts.map((p) => `${p.role}:${geoHash(p.geo)}`).join("|");
      const rest = JSON.stringify({ ...s, parts: undefined });
      log.push(`${kind}${v},${low},${rest.length},${parts}`, `${kind}${v}b,${rest}`);
    }
  }
  return log;
};
