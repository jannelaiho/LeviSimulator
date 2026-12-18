const recorder = (log) => {
  const fns = new Map();
  const g = new Proxy(
    {},
    {
      get: (_t, k) => {
        if (k === "createLinearGradient")
          return (...a) => {
            log.push(`call,${k},${a.join(",")}`);
            return { addColorStop: (...b) => log.push(`stop,${b.join(",")}`) };
          };
        if (!fns.has(k)) fns.set(k, (...a) => log.push(`call,${String(k)},${a.join(",")}`));
        return fns.get(k);
      },
      set: (_t, k, v) => {
        log.push(`set,${String(k)},${v}`);
        return true;
      },
    },
  );
  return g;
};

const LABELS = {
  streets: ["Levintie", "Tähtitie", "Hissitie"],
  dirs: [
    { text: "↑ Eturinne", brown: false },
    { text: "← Keskusta", brown: true },
  ],
  pistes: [
    { ref: "3", color: "#2e9e44" },
    { ref: "L12", color: "#1f5fd1" },
  ],
  lifts: ["Gondoli", "Black Express"],
};

export default (M, _seed, THREE) => {
  const log = [];
  const doc = globalThis.document;
  const create = doc.createElement;
  let canvas;
  doc.createElement = (n) => {
    if (n !== "canvas") return create.call(doc, n);
    canvas = { width: 0, height: 0, style: {}, getContext: () => recorder(log), addEventListener() {} };
    return canvas;
  };
  try {
    for (const labels of [undefined, { streets: [], dirs: [], pistes: [], lifts: [] }, LABELS]) {
      log.push(`atlas,${labels ? labels.streets.length : "none"}`);
      const a = M.buildSignAtlas(labels);
      log.push(`size,${canvas.width},${canvas.height}`);
      for (const k of Object.keys(a.rect).sort()) log.push(`rect,${k},${a.rect[k].map((v) => v.toFixed(6)).join(",")}`);
    }
  } finally {
    doc.createElement = create;
  }
  return log;
};
