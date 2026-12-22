const OWN = ["game/shaders.html", "game/src/debug/shaders.ts", "game/src/debug/shaderWorld.ts", "game/tests/e2e/art-shaders.mjs", "game/package-lock.json"];
const GLSL = /art\/hooks|\bvec[234] |ShaderChunk|\bvarying |gl_[A-Z]|onBeforeCompile/;

/** Whether a changed file can break a shader of an art style. `read` returns its text, "" when it was deleted. */
export function touchesArtShaders(file, read) {
  if (OWN.includes(file) || (file.startsWith("game/src/art/") && !/\.(md|css)$/.test(file))) return true;
  return /^(game\/src|places)\/.*\.(ts|glsl)$/.test(file) && GLSL.test(read());
}
