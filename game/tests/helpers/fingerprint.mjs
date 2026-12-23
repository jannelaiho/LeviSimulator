const FNV = 16777619;
const number = new Float64Array(1);
const words = new Uint32Array(number.buffer);

/** One number for everything that can be reached from `root`: values, which objects are shared, and the contents of arrays. */
export const fingerprint = (root) => {
  const ids = new Map([[root, 0]]);
  const queue = [root];
  let hash = 0x811c9dc5;
  const mix = (n) => {
    hash = Math.imul(hash ^ n, FNV);
  };
  const text = (s) => {
    mix(s.length);
    for (let i = 0; i < s.length; i++) mix(s.charCodeAt(i));
  };
  const value = (v) => {
    if (typeof v === "number") {
      number[0] = v;
      mix(words[0]);
      mix(words[1]);
    } else if (v !== null && (typeof v === "object" || typeof v === "function")) {
      let id = ids.get(v);
      if (id === undefined) {
        id = queue.push(v) - 1;
        ids.set(v, id);
      }
      mix(id);
    } else text(String(v));
  };
  for (let i = 0; i < queue.length; i++) {
    const o = queue[i];
    if (ArrayBuffer.isView(o)) {
      const whole = o.byteOffset % 4 === 0 ? o.byteLength >> 2 : 0;
      for (const n of new Uint32Array(o.buffer, whole && o.byteOffset, whole)) mix(n);
      for (const n of new Uint8Array(o.buffer, o.byteOffset + whole * 4, o.byteLength - whole * 4)) mix(n);
      continue;
    }
    if (o instanceof Map)
      for (const [k, v] of o) {
        value(k);
        value(v);
      }
    else if (o instanceof Set) for (const v of o) value(v);
    for (const key of Object.keys(o)) {
      text(key);
      value(o[key]);
    }
  }
  return hash >>> 0;
};
