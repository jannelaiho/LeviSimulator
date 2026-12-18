# Levi in reality: gaps between the game and the real fell

Issue 274. Compared on 2026-12-18 with `look.mjs` pictures (low and normal tier, 10 Feb 2027 at 11:00 to 12:00, 21 Dec at noon, 20:30 night, dusk) against published facts about Levi. Few web sources were readable, so only the checks marked "measured" are firm. Items marked "unverified" need Janne's reference photos before anyone tunes them.

## What already matches

- Terrain is the National Land Survey height model: 182.5 m to 530.9 m in `public/world/meta.json`, against a real summit of 531 m and about 325 m of vertical.
- Lifts: 27 in the data (2 gondolas, 6 chairs, 10 T-bars, 5 platters, 4 carpets); sources give 26 or 27.
- The sun uses the real latitude (`season/solar.ts`), so the December polar twilight, the 3 weeks without sunrise and the midnight sun follow reality.
- The summit is treeless and the village is dark timber with snow-heavy roofs and warm windows, as in photos.
- The 286 piste features are OSM segments, not 286 runs (the resort has about 43), so the count is no gap.

## Gaps, ranked by impact

1. **Ordinary spruces carry too little snow in midwinter.** Measured: at 10 m on 10 Feb the nearest spruce is dark teal with only a few white tips, in both tiers. Real February forest on the Levi lower slopes is mostly white from the snow load. Trees fill the whole view off the pistes, so this has the widest effect.
2. **The upper fell is a flat, empty plateau.** Unverified: the summit shot shows a smooth bowl with a few rocks. Real tops are wind-sculpted, with crusted drifts, rime on the last stunted trees and a visible ridge line.
3. **Clear winter noon light is flat.** Unverified: at 11:00 on 10 Feb the sky is a uniform grey-lilac with no visible sun glow and weak warm and cool contrast on the snow. Real clear days at 67.8 N have a low sun of about 10 degrees, long blue shadows and a peach band on the southern horizon.
4. **Slope floodlights look like the village lights.** Checked against Janne's blue-hour photo of the village with the lit front slope behind: the lit corridor is bright white, clearly brighter than the warm shop and window light in front of it. The game lit the corridor with the same warm-orange glow as the village. Fixed: the piste glow is its own neutral-white channel, with larger lamp heads and halos.

Ground and snow-surface texture (corduroy, sastrugi) is already planned in the graphics plan and is not repeated here.

## Next step

Gaps 1 to 3 have issues. Gap 1 is the first to fix; a before and after on the same place, time and tier is the check.
