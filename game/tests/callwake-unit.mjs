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
const { voiceMessage, voiceOff } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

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

// a group call across the room: three players, signalling at any distance between members only, and a hibernation
{
  const wc = { name: "c" },
    wd = { name: "d" };
  const far = (x) => [x * 1e6, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, ""];
  const g = new Map([
    [wa, { a: { id: 1, s: far(0), v: 1, nick: "A", fx: 64 } }],
    [wb, { a: { id: 2, s: far(1), v: 1, nick: "B", fx: 64 } }],
    [wc, { a: { id: 3, s: far(2), v: 1, nick: "C", fx: 64 } }],
    [wd, { a: { id: 4, s: far(3), v: 1, nick: "D" } }],
  ]);
  R = room(g);
  const sdp = "v=0\r\na=candidate:1 1 udp 2 1.2.3.4 5 typ relay\r\n";
  let T = Date.now() + 10_000_000;
  const say = (ws, m) => voiceMessage(R, ws, g.get(ws), m, (T += 3000));
  say(wa, ["z", "ring", 2]);
  say(wb, ["z", "accept", 1]);
  sent.length = 0;
  say(wa, ["z", "invite", 4]);
  ok(sent.some(([w, m]) => w === "a" && m[1] === "fail" && m[3] === "unavailable") && !sent.some(([w]) => w === "d"), "an older client is not invited");
  sent.length = 0;
  say(wa, ["z", "invite", 3]);
  ok(
    sent.some(([w, m]) => w === "c" && m[1] === "ring" && m[2] === 1 && m[3] === "A" && m[4] === "g"),
    "the invitation rings C with the inviter's name",
  );
  // the room sleeps while C's phone rings
  const woke = new Map([...g].map(([w, c]) => [w, { a: structuredClone(saved.get(w.name) ?? c.a) }]));
  ok(woke.get(wc).a.cl?.[4] === 1, "the invitation survives hibernation");
  R = room(woke);
  sent.length = 0;
  voiceMessage(R, wc, woke.get(wc), ["z", "accept", 1], (T += 1000));
  const joins = sent
    .filter(([, m]) => m[1] === "join")
    .map(([w, m]) => `${w}:${m[2]}`)
    .sort();
  ok(JSON.stringify(joins) === JSON.stringify(["a:3", "b:3", "c:2"]), `joining tells the whole call (${joins})`);
  ok(woke.get(wb).a.cl?.[3]?.includes(3) && woke.get(wc).a.cl?.[3]?.includes(2), "every attachment lists the other members");
  sent.length = 0;
  voiceMessage(R, wb, woke.get(wb), ["d", 3, "o", sdp, "c"], (T += 1000));
  ok(
    sent.some(([w, m]) => w === "c" && m[0] === "D" && m[1] === 2),
    "two members far apart exchange signalling",
  );
  sent.length = 0;
  voiceMessage(R, wb, woke.get(wb), ["d", 4, "o", sdp, "c"], (T += 1000));
  ok(!sent.some(([w]) => w === "d"), "a non-member far away gets nothing, even claiming a call");
  // C closes the app right after a wake: nothing but its attachment is left of its voice state
  sent.length = 0;
  const w2 = new Map([...woke].map(([w, c]) => [w, { a: structuredClone(saved.get(w.name) ?? c.a) }]));
  R = room(w2);
  voiceOff(R, wc, w2.get(wc), true);
  ok(
    sent.filter(([, m]) => m[1] === "hangup" && m[2] === 3).length === 2 && !saved.get("c")?.cl && saved.get("a")?.cl?.[0] === 2,
    "a member that closes after a wake still leaves: the others hear it and the call goes on",
  );
  R = room(woke);
  sent.length = 0;
  voiceMessage(R, wc, woke.get(wc), ["z", "hangup", 1], (T += 1000));
  ok(
    sent.filter(([, m]) => m[1] === "hangup" && m[2] === 3).length === 2 && !saved.get("c")?.cl && saved.get("a")?.cl?.[0] === 2,
    "a member hangs up: both others hear it and the call goes on",
  );
}

{
  // screen-share capability bit: announced on "a", handed to everyone on "A", dropped with voice
  sent.length = 0;
  const wx = { name: "x" },
    wy = { name: "y" };
  const cs = new Map([
    [wx, { a: { id: 11, s: null, nick: "X" } }],
    [wy, { a: { id: 12, s: null, nick: "Y" } }],
  ]);
  const Rc = room(cs);
  let Tc = Date.now() + 1e7;
  voiceMessage(Rc, wx, cs.get(wx), ["a", 1, 1, 1], (Tc += 5000));
  ok(
    cs.get(wx).a.vk === 1 && sent.some(([w, m]) => w === "y" && m.join() === "A,11,1,1,1"),
    "a player announcing the screen bit is stored and told to the others",
  );
  voiceMessage(Rc, wy, cs.get(wy), ["a", 1, 0], (Tc += 5000));
  ok(
    !cs.get(wy).a.vk && sent.some(([w, m]) => w === "x" && m.join() === "A,12,1,0,0") && sent.some(([w, m]) => w === "y" && m.join() === "A,11,1,1,1"),
    "an old client sends no bit: it counts as 0 and still hears who can share",
  );
  voiceOff(Rc, wx, cs.get(wx), true);
  ok(cs.get(wx).a.vk === undefined, "voice off clears the bit");
  voiceMessage(Rc, wx, cs.get(wx), ["a", 1, 1, 7], (Tc += 5000));
  ok(
    cs.get(wx).a.vk === 3 && sent.some(([w, m]) => w === "y" && m.join() === "A,11,1,1,3"),
    "a sharer announces view and share bits; unknown bits are dropped",
  );
}

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
