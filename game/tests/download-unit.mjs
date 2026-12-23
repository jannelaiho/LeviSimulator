import { build } from "./helpers/build.mjs";

const out = await build({
  entryPoints: [new URL("../src/world/download.ts", import.meta.url).pathname],
  bundle: true,
  format: "esm",
  write: false,
  logLevel: "silent",
});
const { download, Tally } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);
let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const quick = { waitMs: 1, silentMs: 60 };
const bytes = (n) => new Uint8Array(n).fill(7);
const hang = (signal) => new Promise((_, no) => signal.addEventListener("abort", () => no(new Error("aborted"))));
/** a server that gives these answers one after another */
const serve = (...answers) => {
  const asked = { n: 0 };
  globalThis.fetch = async (_url, { signal }) => {
    const a = answers[Math.min(asked.n++, answers.length - 1)];
    if (a === "down") throw new TypeError("Failed to fetch");
    if (a === "silent") return hang(signal);
    if (typeof a === "number") return new Response("", { status: a });
    const body = new ReadableStream({
      async pull(c) {
        const next = a.parts.shift();
        if (next === "silent") await hang(signal);
        else if (next === "cut") c.error(new TypeError("network error"));
        else if (next) c.enqueue(bytes(next));
        else c.close();
      },
    });
    return new Response(body, { headers: a.headers ?? { "content-length": String(a.size) } });
  };
  return asked;
};
const fails = (p) =>
  p.then(
    () => "",
    (e) => e.message,
  );

{
  const said = [];
  const tally = new Tally(2, (t) => said.push(t));
  serve({ size: 2_000_000, parts: [500_000, 1_500_000] });
  const got = await download("/a", tally, quick);
  ok(got.byteLength === 2_000_000 && new Uint8Array(got)[1_999_999] === 7, "a file arrives whole from its parts");
  ok(said.join("|") === "0.0 MB|0.5 MB|2.0 MB", `with another file still to be heard of, only what has come is told (${said})`);
  serve({ size: 1_000_000, parts: [1_000_000] });
  await download("/b", tally, quick);
  ok(said.at(-1) === "3.0 of 3.0 MB", "then out of how much");
}
{
  const said = [];
  serve({ parts: [900], headers: { "content-length": "300", "content-encoding": "gzip" } });
  const got = await download("/a", new Tally(1, (t) => said.push(t)), quick);
  ok(got.byteLength === 900 && !said.length, "a compressed file is taken at its unpacked size and not counted");
}
{
  const said = [];
  const asked = serve("down", 503, { size: 1_000_000, parts: [600_000, "cut"] }, { size: 1_000_000, parts: [1_000_000] });
  const got = await download("/a", new Tally(1, (t) => said.push(t)), quick);
  ok(got.byteLength === 1_000_000 && asked.n === 4, "a dropped connection, a server in trouble and a file cut off are tried again");
  ok(said.at(-1) === "1.0 of 1.0 MB", "and what came the first time is not counted twice");
}
{
  const asked = serve("silent", { size: 10, parts: [4, "silent"] }, { size: 10, parts: [10] });
  ok((await download("/a", undefined, quick)).byteLength === 10 && asked.n === 3, "a connection that went silent is given up and tried again");
}
{
  const slow = () => new Promise((r) => setTimeout(r, 60));
  const asked = { n: 0 };
  globalThis.fetch = async (url, { signal }) => {
    asked.n++;
    let left = 8;
    const body = new ReadableStream({
      async pull(c) {
        if (url === "/waits" && left === 8) await Promise.race([hang(signal), new Promise((r) => setTimeout(r, 400))]);
        else await Promise.race([hang(signal), slow()]);
        if (left--) c.enqueue(bytes(10));
        else c.close();
      },
    });
    return new Response(body);
  };
  const got = await Promise.all([download("/a", undefined, { waitMs: 1, silentMs: 300 }), download("/waits", undefined, { waitMs: 1, silentMs: 300 })]);
  ok(got.every((b) => b.byteLength === 80) && asked.n === 2, `a slow file, and one that waits for its turn behind it, are left to finish (${asked.n} asked)`);
}
{
  const asked = serve({ size: 10, parts: [4] }, { size: 10, parts: [10] });
  ok((await download("/a", undefined, quick)).byteLength === 10 && asked.n === 2, "a file that ends too early is asked for again");
}
{
  const asked = serve(404);
  ok(/404/.test(await fails(download("/a", undefined, quick))) && asked.n === 1, "a missing file is not asked for twice");
}
{
  const asked = serve("down");
  ok(/connection/.test(await fails(download("/a", undefined, quick))) && asked.n === 4, "after four tries the player is told to check the connection");
}
if (bad) process.exit(1);
