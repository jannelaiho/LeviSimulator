import { build } from "./helpers/build.mjs";

const out = await build({
  entryPoints: [new URL("../src/boot/cover.ts", import.meta.url).pathname],
  bundle: true,
  format: "esm",
  write: false,
  logLevel: "silent",
});
const { Cover } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let failed = 0;
const ok = (condition, message) => {
  console.log(`${condition ? "PASS" : "FAIL"} ${message}`);
  if (!condition) failed++;
};
const settled = () => new Promise((r) => setTimeout(r, 0));

const make = (warm, playing = () => true, held = () => false) => {
  const log = [];
  const covered = [];
  const cover = new Cover({
    show: (message) => {
      log.push(`show ${message}`);
      return () => log.push("hide");
    },
    covered: (on) => covered.push(on),
    stepNow: () => log.push("step"),
    warm: () => {
      log.push("warm");
      return warm();
    },
    playing,
    held,
  });
  return { cover, covered, log, said: () => log.splice(0).join() };
};

{
  let ready;
  const { cover, covered, log, said } = make(() => new Promise((r) => (ready = r)));
  let t = performance.now();
  const frame = (ms = 16) => cover.frame((t += ms));
  frame();
  ok(!cover.active && !cover.holds && !cover.blind, "nothing happens until a jump");
  cover.jump("Away", () => log.push("go"));
  ok(said() === "show Away" && cover.holds, "the loading screen comes first and the game waits");
  frame();
  ok(said() === "" && cover.holds, "the move waits until the loading screen has been painted");
  frame();
  ok(said() === "go,step" && cover.blind && !cover.holds, "then the player moves, with the new place still undrawn");
  frame();
  frame();
  ok(said() === "warm" && cover.holds, "the shaders are built while the game waits");
  frame();
  ready();
  await settled();
  ok(cover.active && !cover.holds && !cover.blind, "once they are ready the game draws behind the loading screen");
  t = performance.now();
  frame();
  frame(900);
  for (let i = 0; i < 3; i++) frame();
  ok(cover.active, "a slow picture starts the wait for smooth ones again");
  frame();
  ok(!cover.active && said() === "hide", "after a few smooth pictures the loading screen goes");
  ok(covered.join() === "true,false", "messages wait from the moment it comes until it goes");
}

{
  const { cover, said } = make(() => new Promise(() => {}));
  let t = performance.now();
  cover.jump("Away", () => {});
  for (let i = 0; i < 40 && cover.active; i++) cover.frame((t += 500));
  ok(!cover.active && said().endsWith("hide"), "shaders that never finish and slow pictures cannot keep the loading screen up");
}

{
  const { cover, said } = make(() => Promise.reject(new Error("lost")));
  let t = performance.now();
  cover.jump("Away", () => {});
  for (let i = 0; i < 4; i++) cover.frame((t += 16));
  await settled();
  ok(cover.active && !cover.holds, "a failed shader build still shows the new place");
  t = performance.now();
  for (let i = 0; i < 4; i++) cover.frame((t += 16));
  ok(!cover.active && said().endsWith("hide"), "and the loading screen goes");
}

{
  const { cover, log, said } = make(() => Promise.resolve());
  cover.jump("Away", () => {
    throw new Error("no");
  });
  cover.frame(1);
  let threw = false;
  try {
    cover.frame(2);
  } catch {
    threw = true;
  }
  ok(threw && !cover.active && said().endsWith("hide"), "a move that fails takes the loading screen down");
  cover.jump("One", () => log.push("one"));
  cover.jump("Two", () => log.push("two"));
  ok(said() === "show One,two", "a second move while one is going on happens at once, behind the same loading screen");
}

{
  let playing = false;
  const { cover, log, said } = make(
    () => Promise.resolve(),
    () => playing,
  );
  cover.arrive(() => log.push("hide"));
  let t = performance.now();
  for (let i = 0; i < 20; i++) cover.frame((t += 16));
  ok(cover.holds && said() === "", "after a reload the loading screen waits for the trip to go on");
  playing = true;
  cover.frame((t += 16));
  ok(cover.blind, "then the player is there");
  for (let i = 0; i < 2; i++) cover.frame((t += 16));
  await settled();
  t = performance.now();
  for (let i = 0; i < 4; i++) cover.frame((t += 16));
  ok(!cover.active && said() === "warm,hide", "the page's own loading screen stays until the place is drawn");
}

{
  const { cover, log, said } = make(
    () => Promise.resolve(),
    () => false,
  );
  cover.arrive(() => log.push("hide"));
  cover.frame(performance.now() + 20_000);
  ok(!cover.active && said() === "hide", "a trip that never goes on leaves the title screen");
  cover.arrive(() => log.push("hide"));
  cover.drop();
  cover.drop();
  ok(!cover.active && said() === "hide", "the arrival film takes the loading screen down");
}

{
  let waits = true;
  const { cover, said } = make(
    async () => {},
    () => false,
    () => waits,
  );
  let t = performance.now();
  cover.arrive(() => {});
  for (let i = 0; i < 4; i++) cover.frame((t += 10_000));
  ok(cover.active, "a trip that still waits for its own things keeps the cover");
  waits = false;
  cover.frame((t += 10_000));
  ok(cover.active, "the usual wait counts from there");
  cover.frame((t += 10_000));
  ok(!cover.active && said() === "", "and ends as before");
}

process.exit(failed ? 1 : 0);
