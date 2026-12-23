/** Runs in the page: the layout faults a picture alone is easy to miss. Sizes are what reaches the screen, after CSS zoom. */
export function auditLayout({ phone }) {
  const vw = innerWidth;
  const vh = innerHeight;
  const small = new Set();
  const cut = new Set();
  const tails = new Set();
  const targets = new Set();
  const overlaps = new Set();
  const contrast = new Set();
  const unmeasured = new Set();
  // [r, g, b, alpha] of a computed colour, or null for a colour space this cannot read
  const rgba = (css) => {
    const [r, g, b, a = 1] = (css.match(/[\d.]+(e-?\d+)?/g) ?? []).map(Number);
    if (css.startsWith("rgb")) return [r, g, b, a];
    return css.startsWith("color(srgb ") ? [r * 255, g * 255, b * 255, a] : null;
  };
  const over = ([r, g, b, a], under) => [r, g, b].map((c, i) => c * a + under[i] * (1 - a));
  const light = (colour) => {
    const [r, g, b] = colour.map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  // the worst contrast with the day and the night behind the plates, or null where a picture or the 3D view is what lies behind the text
  const contrastOf = (el) => {
    const plates = [];
    let opacity = 1;
    let cover = 0;
    for (let e = el; e; e = e.parentElement) {
      // a plate caught fading in or out reads faint only for that moment
      if (e.getAnimations().some((a) => a.playState === "running")) return null;
      const s = getComputedStyle(e);
      opacity *= Number(s.opacity);
      if (cover >= 1) continue;
      if (s.backgroundImage !== "none" || s.borderImageSource !== "none" || e instanceof SVGElement) return null;
      const colour = rgba(s.backgroundColor);
      if (!colour) return null;
      plates.push(colour);
      cover += (1 - cover) * colour[3];
    }
    const ink = rgba(getComputedStyle(el).color);
    if (cover < 0.5 || !ink) return null;
    const ratios = [
      [245, 247, 250],
      [10, 14, 22],
    ].map((world) => {
      const behind = plates.reduceRight((under, plate) => over(plate, under), world);
      const [a, b] = [light(over([ink[0], ink[1], ink[2], ink[3] * opacity], behind)), light(behind)];
      return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    });
    return Math.min(...ratios);
  };
  const name = (el) => {
    const path = [];
    for (let e = el; e && e.tagName !== "BODY" && path.length < 3; e = e.parentElement) {
      const cls = typeof e.className === "string" && e.className.trim();
      path.unshift(e.tagName.toLowerCase() + (cls ? `.${cls.split(/\s+/).slice(0, 2).join(".")}` : ""));
    }
    return path.join(">");
  };
  const visible = (e) => e.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  const zoomOf = (el) => {
    let zoom = 1;
    for (let e = el; e; e = e.parentElement) zoom *= Number.parseFloat(getComputedStyle(e).zoom) || 1;
    return zoom;
  };
  // a row below the fold of a scrolling list is reachable, not cut off
  const scrolled = (el) => {
    for (let e = el.parentElement; e && e !== document.body; e = e.parentElement) if (/auto|scroll/.test(getComputedStyle(e).overflowY)) return true;
    return false;
  };
  const pen = document.createElement("canvas").getContext("2d");
  // how far below the edge of its own box the last line of an element draws g, p and y
  const tailCut = (el, style) => {
    if (style.overflowY === "visible" || !/[gjpqy]/.test(el.textContent)) return 0;
    const line = document.createRange();
    line.selectNodeContents(el);
    const zoom = zoomOf(el);
    const bottom = el.getBoundingClientRect().bottom - Number.parseFloat(style.borderBottomWidth) * zoom;
    const last = Math.max(...[...line.getClientRects()].map((q) => q.bottom).filter((y) => y < bottom + Number.parseFloat(style.fontSize) * zoom * 0.5));
    pen.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    const { fontBoundingBoxDescent, actualBoundingBoxDescent } = pen.measureText("gjpqy");
    return last - (fontBoundingBoxDescent - actualBoundingBoxDescent) * zoom - bottom;
  };
  const text = (el) => el.textContent.trim().replace(/\s+/g, " ").slice(0, 30);

  for (const el of document.body.querySelectorAll("*")) {
    if (/^(SCRIPT|STYLE|CANVAS|OPTION)$/.test(el.tagName) || !visible(el)) continue;
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height || r.right <= 0 || r.bottom <= 0 || r.left >= vw || r.top >= vh) continue;
    const style = getComputedStyle(el);
    if ([...el.childNodes].some((n) => n.nodeType === 3 && n.nodeValue.trim())) {
      const px = Number.parseFloat(style.fontSize) * zoomOf(el);
      const ratio = contrastOf(el);
      if (ratio === null) unmeasured.add(`${name(el)} '${text(el)}'`);
      else if (ratio < (px >= 23.95 ? 3 : 4.5)) contrast.add(`${ratio.toFixed(1)}:1 at ${Math.round(px * 10) / 10} px ${name(el)} '${text(el)}'`);
      if (px < 10.95) small.add(`${Math.round(px * 10) / 10} px ${name(el)} '${text(el)}'`);
      if (el.clientWidth && el.scrollWidth > el.clientWidth + 2 && style.overflowX !== "visible") cut.add(`${name(el)} '${text(el)}'`);
      const tail = tailCut(el, style);
      if (tail > 0.5) tails.add(`${tail.toFixed(1)} px ${name(el)} '${text(el)}'`);
      if (!scrolled(el) && (r.right > vw + 1 || r.left < -1 || r.bottom > vh + 1 || r.top < -1)) cut.add(`off screen ${name(el)} '${text(el)}'`);
    }
    if (phone && el.matches("button,a,input,select,[role=button]") && style.pointerEvents !== "none" && Math.min(r.width, r.height) < 40) {
      targets.add(`${Math.round(r.width)}x${Math.round(r.height)} ${name(el)} '${text(el) || el.ariaLabel || el.title || "no name"}'`);
    }
  }

  const plates = [...document.querySelectorAll(".ui>*, #app>*:not(canvas):not(.ui), body>*:not(#app)")]
    .filter((e) => visible(e) && !e.matches(".overlay,script,style,canvas,.fx-fade,.fx-ghost"))
    .map((e) => [e, e.getBoundingClientRect()])
    .filter(([, r]) => r.width && r.height && r.width * r.height < vw * vh * 0.6);
  for (const [i, [a, p]] of plates.entries()) {
    for (const [b, q] of plates.slice(i + 1)) {
      const w = Math.min(p.right, q.right) - Math.max(p.left, q.left);
      const h = Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top);
      if (w > 3 && h > 3) overlaps.add(`${name(a)} and ${name(b)}`);
    }
  }
  return {
    small: [...small],
    cut: [...cut],
    tails: [...tails],
    targets: [...targets],
    overlaps: [...overlaps],
    contrast: [...contrast],
    unmeasured: [...unmeasured],
  };
}
