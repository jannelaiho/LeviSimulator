// Runs in the page. Playwright sends it as source, so it may use nothing from this module's scope.
/**
 * Hides meshes and zooms into a part of the view, only while the game draws: every change is undone before `render` returns.
 * A name is an object's own, with `*` for any letters, and takes everything under it; `name#2` is the second mesh of those.
 */
export function installPictureView(win, { hide = [], only = [], offset = null }) {
  const gfx = win.__gfx;
  const hadOwn = Object.hasOwn(gfx, "render");
  const before = gfx.render;
  const selector = (text) => {
    const [, name, nth] = /^(.*?)(?:#(\d+))?$/.exec(text);
    const pattern = new RegExp(`^${name.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*")}$`);
    return { text, pattern, nth: nth ? Number(nth) : 0, seen: 0 };
  };
  const hidden = hide.map(selector);
  const shown = only.map(selector);
  const all = [...hidden, ...shown];
  const names = new Set();
  let count = 0;

  const select = (scene) => {
    const out = [];
    names.clear();
    for (const s of all) s.seen = 0;
    const takes = (s, under) => under.has(s) && (++s.seen === s.nth || s.nth === 0);
    const walk = (o, above) => {
      if (o.name) names.add(o.name);
      const here = all.filter((s) => !above.has(s) && s.pattern.test(o.name));
      const under = here.length ? new Set([...above, ...here]) : above;
      if (o.isMesh || o.isPoints || o.isLine || o.isSprite) {
        const wanted = shown.filter((s) => takes(s, under)).length > 0 || shown.length === 0;
        const unwanted = hidden.filter((s) => takes(s, under)).length > 0;
        if (unwanted || !wanted) out.push(o);
      }
      for (const c of o.children) walk(c, under);
    };
    walk(scene, new Set());
    return out;
  };

  gfx.render = (scene, camera, outdoor) => {
    const off = all.length ? select(scene) : [];
    count = off.length;
    const masks = off.map((o) => o.layers.mask);
    const lights = [];
    if (off.length) scene.traverse((o) => o.isLight && o.castShadow && lights.push(o));
    const redrawShadows = () => {
      for (const l of lights) l.shadow.needsUpdate = true;
    };
    for (const o of off) o.layers.mask = 0;
    if (offset) camera.setViewOffset(...offset);
    redrawShadows();
    try {
      return before.call(gfx, scene, camera, outdoor);
    } finally {
      off.forEach((o, i) => {
        o.layers.mask = masks[i];
      });
      if (offset) camera.clearViewOffset();
      redrawShadows();
    }
  };

  const canvas = win.__levi.renderer.domElement;
  const style = offset ? win.document.createElement("style") : null;
  if (style) {
    canvas.dataset.lookCrop = "";
    style.textContent = "body *{visibility:hidden!important;transition:none!important}canvas[data-look-crop]{visibility:visible!important}";
    win.document.head.append(style);
  }

  win.__pictureView = {
    report() {
      const missing = all.filter((s) => s.seen === 0 || s.seen < s.nth).map((s) => s.text);
      return { hidden: count, missing, names: missing.length ? [...names].sort() : [] };
    },
    remove() {
      if (hadOwn) gfx.render = before;
      else delete gfx.render;
      style?.remove();
      delete canvas.dataset.lookCrop;
      delete win.__pictureView;
    },
  };
}
