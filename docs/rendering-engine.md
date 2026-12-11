# Rendering engine: Unity investigated, three.js kept

Investigated in December 2026 for the task "Investigate Unity as rendering choice". The recommendation is to
**stay on three.js** and not port the client to Unity. Revisit only if one of the triggers at the end becomes true.

## What a switch would mean

Unity does not slot in as "a renderer". A Unity Web build is a C# program compiled to WebAssembly that owns the
canvas, the frame loop, input and audio. Keeping our TypeScript simulation and drawing it with Unity would mean
two runtimes in one page talking through a JavaScript bridge every frame, so in practice a switch is a rewrite of
the client in C#.

Size of the client today (December 2026):

| Part | Size |
|---|---|
| Client TypeScript (`game/src`) | about 196,000 lines in 521 files |
| Files that use three.js directly | about 210, holding about 120,000 lines |
| Files with custom shaders (`onBeforeCompile`, `ShaderMaterial`) | 26 |
| Simulation (`game/src/sim`) | about 17,000 lines, no three.js |
| E2E tests | 73 scripts, driving the game through `window.__levi*` (over 1,700 uses) |

Only the Worker (`game/worker`, about 20,000 lines) and the Python world pipeline would carry over unchanged.

## Unity on the web, as of late 2026

- **Phones.** Unity 6 lists iOS Safari 15+ and Android Chrome as supported for Web builds
  ([browser compatibility](https://docs.unity3d.com/Manual/webgl-browsercompatibility.html)). In practice iOS is
  where Unity Web builds struggle: reports put the usable memory budget at about 400 to 500 MB, growing memory at
  runtime can fail, and iOS 18.x versions have crashed larger builds
  ([forum](https://discussions.unity.com/t/webgl-random-crashes-on-ios-18-works-fine-on-ios-18/1627624),
  [forum](https://discussions.unity.com/t/webgl-memory-increment-issue-and-crash-on-ios/894771)). Our worst
  problem on phones is already memory on the iPhone title screen; Unity adds its own fixed heap and a
  several-megabyte WebAssembly runtime on top of our geometry, so it would make that problem harder, not easier.
- **Download and start-up.** Our whole client is about 4.3 MB of JavaScript before compression (three.js itself
  is about 150 kB gzipped), split so the title screen loads first. A Unity Web runtime plus a world this size is a
  single large WebAssembly and data download that must finish before anything shows.
- **Multiplayer and voice.** Unity Web has no sockets of its own; WebSocket and WebRTC voice would go through
  hand-written `.jslib` plugins, which is what we already have in plain TypeScript (`net/client.ts`, `voice/`).
  The wire protocol (`net/protocol.ts`) would need a second implementation in C# kept compatible with the
  Worker and with old clients.
- **Cost and licence.** Unity Personal is free under USD 200,000 revenue a year and the Runtime Fee was
  dropped ([Unity Personal](https://unity.com/products/unity-personal)), so the "never add a cost" rule is not
  broken today. The editor and engine are proprietary, though, which sits awkwardly with an MIT game, and the
  terms have changed suddenly before (2023).
- **WebGPU.** three.js already ships a WebGPU renderer that falls back to WebGL 2. Unity's WebGPU support for the
  Web is not something we could confirm as production-ready for phones.

## How we work would change most

- **Agents could not build it.** The project is largely built by cloud agents. Unity's download hosts are not
  reachable from the cloud sessions (`download.unity3d.com` is refused by the network policy), the editor is
  several gigabytes, and each machine needs a signed-in Unity licence. Today a fresh container can type-check,
  build and run E2E tests in minutes with `npm`.
- **Scenes and prefabs are editor files.** Much of a Unity project lives in YAML scene and prefab files with
  generated ids, which merge badly and are hard to review in a pull request. Our world is code plus generated data,
  which reviews well.
- **Tests start over.** All 73 E2E scripts, the look tool, the affected-test map and the debug handles are
  written against the browser page and would have to be rebuilt for a Unity player.
- **Every feature stops** for the length of the port, while `main` must stay releasable.

## What Unity would give us

A visual editor for placing things, a mature physics engine, an animation system with blending and retargeting,
better tooling for lighting and profiling, and a native mobile app route later. None of these is what currently
limits the game: our problems are phone memory, load time and keeping many parallel changes merging cleanly, and
Unity makes all three worse.

## If rendering needs more, do this instead

- Try three.js's `WebGPURenderer` behind a flag on desktop, keeping WebGL 2 for phones and low graphics.
- Keep cutting geometry memory (positions and indices dominate world geometry).
- Use glTF assets, compressed textures (KTX2/Basis) and instancing where a feature adds many objects.

## When to look again

- The game becomes a native app store release rather than a browser game.
- A plan needs physics or character animation beyond what three.js and small libraries can reasonably do.
- Unity Web gains reliable small builds on iPhone and agents can build it in the cloud sessions.
