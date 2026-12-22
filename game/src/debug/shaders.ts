import type { Material } from "three";
import { ART_STYLES, activeStyle, loadArtStyle, NO_STYLE } from "../art/styles";

const asked = new URLSearchParams(location.search).get("style") ?? "";
const choice = ART_STYLES.find((s) => s.id === asked);
if (!choice && asked !== NO_STYLE) throw new Error(`no art style "${asked}"`);

/** The materials the style was given, by hook. */
const given = new Map<string, Material[]>();
// The game's modules build their materials as they load, so the hooks are watched before any of them does.
const hooks = ((choice && (await choice.load()).default.materials) ?? {}) as Record<string, (today: Material | Record<string, Material>) => void>;
for (const [slot, change] of Object.entries(hooks)) {
  const seen: Material[] = [];
  given.set(slot, seen);
  hooks[slot] = (today) => {
    change(today);
    seen.push(...("isMaterial" in today ? [today as Material] : Object.values(today)));
  };
}
await loadArtStyle(false);
if (activeStyle() !== asked) throw new Error("the style did not start");
const { compileAll } = await import("./shaderWorld");
document.body.dataset.programs = String(await compileAll(given));
document.body.dataset.ready = "1";
