/** Runs in the page before the game: counts the bytes of every texture, buffer and render buffer the game holds. */
export function countGpu() {
  const P = WebGL2RenderingContext.prototype;
  const held = { tex: new Map(), buf: new Map(), rb: new Map() };
  const bound = new Map();
  const buffers = new Map();
  let unit = 0;
  let renderbuffer = null;
  const wrap = (name, after) => {
    const original = P[name];
    P[name] = function (...args) {
      const result = original.apply(this, args);
      after(this, args);
      return result;
    };
  };
  // bytes per texel by internal format; anything not listed counts as four
  const BYTES = { 33321: 1, 33323: 2, 34842: 8, 34836: 16, 33325: 2, 33328: 8, 36013: 8, 33189: 2, 6409: 1, 6410: 2, 6403: 1, 33330: 1, 36168: 1 };
  const bpp = (format) => BYTES[format] ?? 4;
  const target = (t) => (t >= 34069 && t <= 34074 ? 34067 : t);
  const current = (t) => bound.get(`${unit}:${target(t)}`);
  const put = (t, key, bytes) => {
    const texture = current(t);
    if (!texture) return;
    if (!held.tex.has(texture)) held.tex.set(texture, new Map());
    held.tex.get(texture).set(key, bytes);
  };
  const pyramid = (levels, w, h, d, format) => {
    let sum = 0;
    for (let i = 0; i < levels; i++) sum += Math.max(1, w >> i) * Math.max(1, h >> i) * d * bpp(format);
    return sum;
  };
  wrap("activeTexture", (_, [u]) => (unit = u));
  wrap("bindTexture", (_, [t, texture]) => bound.set(`${unit}:${t}`, texture));
  wrap("deleteTexture", (_, [texture]) => held.tex.delete(texture));
  wrap("texImage2D", (_, a) => {
    const [w, h] = a.length >= 9 ? [a[3], a[4]] : [a[5].videoWidth || a[5].width, a[5].videoHeight || a[5].height];
    put(a[0], `${a[0]}:${a[1]}`, w * h * bpp(a[2]));
  });
  wrap("texImage3D", (_, a) => put(a[0], `${a[1]}`, a[3] * a[4] * a[5] * bpp(a[2])));
  wrap("texStorage2D", (_, [t, n, f, w, h]) => put(t, "s", pyramid(n, w, h, t === 34067 ? 6 : 1, f)));
  wrap("texStorage3D", (_, [t, n, f, w, h, d]) => put(t, "s", pyramid(n, w, h, d, f)));
  wrap("bindBuffer", (_, [t, buffer]) => buffers.set(t, buffer));
  wrap("bindVertexArray", () => buffers.delete(34963));
  wrap("bufferData", (gl, a) => {
    const buffer = buffers.get(a[0]) ?? gl.getParameter({ 34962: 34964, 34963: 34965, 35345: 35368 }[a[0]]);
    if (buffer) held.buf.set(buffer, typeof a[1] === "number" ? a[1] : a[1].byteLength);
  });
  wrap("deleteBuffer", (_, [buffer]) => held.buf.delete(buffer));
  wrap("bindRenderbuffer", (_, [, rb]) => (renderbuffer = rb));
  wrap("renderbufferStorage", (_, [, f, w, h]) => renderbuffer && held.rb.set(renderbuffer, w * h * bpp(f)));
  wrap("renderbufferStorageMultisample", (_, [, n, f, w, h]) => renderbuffer && held.rb.set(renderbuffer, Math.max(1, n) * w * h * bpp(f)));
  wrap("deleteRenderbuffer", (_, [rb]) => held.rb.delete(rb));
  // 2D canvas pixels sit outside the script heap; weak, so that counting does not keep one alive
  const canvases = new Set();
  const getContext = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (kind, ...args) {
    if (kind === "2d" && !this.__counted) {
      this.__counted = true;
      canvases.add(new WeakRef(this));
    }
    return getContext.call(this, kind, ...args);
  };
  window.__held = () => {
    const total = (map, of = (v) => v) => [...map.values()].reduce((sum, v) => sum + of(v), 0);
    let pixels = 0;
    for (const ref of canvases) {
      const c = ref.deref();
      if (c) pixels += c.width * c.height * 4;
      else canvases.delete(ref);
    }
    // three.js never deletes the buffers of a shape that was not disposed, so their number shows a small leak
    return { tex: total(held.tex, (m) => total(m)), buf: total(held.buf) + total(held.rb), canvas: pixels, buffers: held.buf.size };
  };
}
