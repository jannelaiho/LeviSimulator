// Node unit checks for phone calls across a room's hibernation (game/worker/voice.ts): the live call is kept in
// each connection's attachment, so a room that slept mid-call still relays the hang-up.
import { build } from "esbuild";
import { fileURLToPath } from "node:url";

const out = await build({
  entryPoints: [fileURLToPath(new URL("../worker/voice.ts", import.meta.url))],
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
});
const { voiceMessage } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const sent = [];
const saved = new Map();
const room = (conns) => ({
  conns,
  env: {},
  send: (ws, m) => sent.push([ws.name, m]),
  save: (ws, c) => saved.set(ws.name, structuredClone(c.a)),
  strike: (ws, c, n) => sent.push([ws.name, ["strike", n]]),
});
const wa = { name: "a" },
  wb = { name: "b" };
const conns = new Map([
  [wa, { a: { id: 1, s: null, v: 1, nick: "A" } }],
  [wb, { a: { id: 2, s: null, v: 1, nick: "B" } }],
]);
let R = room(conns);
let t = Date.now();
voiceMessage(R, wa, conns.get(wa), ["z", "ring", 2], t);
voiceMessage(R, wb, conns.get(wb), ["z", "accept", 1], (t += 2000));
ok(sent.some(([w, m]) => w === "b" && m[1] === "live") && sent.some(([w, m]) => w === "a" && m[1] === "accept"), "A rings B, B answers: the call is live");
ok(saved.get("a")?.cl?.[0] === 2 && saved.get("a")?.cl?.[1] === 2 && saved.get("b")?.cl?.[0] === 1, "both attachments hold the live call");

// the room hibernates: only the attachments come back
const woke = new Map([
  [wa, { a: structuredClone(saved.get("a") ?? conns.get(wa).a) }],
  [wb, { a: structuredClone(saved.get("b") ?? conns.get(wb).a) }],
]);
R = room(woke);
sent.length = 0;
voiceMessage(R, wa, woke.get(wa), ["z", "hangup", 2], (t += 60_000));
ok(
  sent.some(([w, m]) => w === "b" && m[0] === "Z" && m[1] === "hangup" && m[2] === 1),
  "after the room woke up, A's hang-up still reaches B",
);
ok(!saved.get("a")?.cl && !saved.get("b")?.cl, "the ended call is cleared from both attachments");

// a call that rang out long ago does not come back as busy
sent.length = 0;
voiceMessage(R, wa, woke.get(wa), ["z", "ring", 2], (t += 60_000));
ok(
  sent.some(([w, m]) => w === "b" && m[1] === "ring"),
  "A can call B again",
);

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
