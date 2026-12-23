/** Runs in the page before the game. Every draw is left out, so the game runs at speed without a graphics card and still builds each shader when it needs it. */
export function leaveOutDraws() {
  for (const k of ["drawArrays", "drawElements", "drawArraysInstanced", "drawElementsInstanced", "drawRangeElements"])
    WebGL2RenderingContext.prototype[k] = () => {};
  const { getExtension } = WebGL2RenderingContext.prototype;
  WebGL2RenderingContext.prototype.getExtension = function (name) {
    return name === "WEBGL_multi_draw" ? null : getExtension.call(this, name);
  };
}

/**
 * Runs in the page once the game is up. From then on `window.__shadersBuilt` gets a line for each shader built: the material and the
 * thing whose drawing asked for it, or no thing when it was built ahead of its first drawing. A frame that builds none pays one extra call per draw.
 */
export function watchShaders() {
  const { renderer } = window.__levi;
  const { programs } = renderer.info;
  const built = [];
  window.__shadersBuilt = built;
  let thing = null;
  let material = null;
  let shadow = false;
  const draw = renderer.renderBufferDirect;
  renderer.renderBufferDirect = (camera, scene, geometry, mat, object, group) => {
    thing = object;
    material = mat;
    // three.js draws shadow maps without a scene
    shadow = scene === null;
    draw.call(renderer, camera, scene, geometry, mat, object, group);
    thing = null;
  };
  const pathOf = (object) => {
    const names = [];
    for (let o = object; o; o = o.parent) names.unshift(o.name || o.type);
    return names.join("/");
  };
  programs.push = (program) => {
    built.push(
      thing
        ? { material: `${material.type} ${material.name}`.trim(), thing: pathOf(thing), ...(shadow ? { shadow } : {}) }
        : { material: program.type, ahead: true },
    );
    return Array.prototype.push.call(programs, program);
  };
}

/** Those that stopped the game for a moment and need not have: three.js cannot build a shadow's shader ahead. */
export const lateShaders = (built) => built.filter((b) => !b.ahead && !b.shadow);
