import { build } from "esbuild";
import { flatSource } from "./flat-source.mjs";

const out = await build({
  stdin: {
    contents: `export { HeldSlots, keepsSlot, RESUME_GRACE_MS, CLOSE_RECONNECTING } from "./src/net/resume.ts";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "neutral",
  write: false,
  logLevel: "silent",
});
const { HeldSlots, keepsSlot, RESUME_GRACE_MS, CLOSE_RECONNECTING } = await import(
  "data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64")
);

let bad = 0;
const ok = (condition, message) => {
  console.log(`${condition ? "PASS" : "FAIL"} ${message}`);
  if (!condition) bad++;
};

ok(!keepsSlot(1000) && !keepsSlot(1001), "a deliberate close or a closed page leaves at once");
ok(keepsSlot(1006) && keepsSlot(CLOSE_RECONNECTING) && keepsSlot(1011), "a lost network, a client reconnecting or a server error keeps the slot");

const slot = (tok, id, extra = {}) => ({ tok, id, nick: `P${id}`, look: null, s: null, rx: 0, ...extra });
const H = new HeldSlots();
ok(H.nextDue(0) === -1, "nothing held, nothing due");
H.hold(slot("aaaaaaaa", 3, { pk: [17] }), 1000);
H.hold(slot("bbbbbbbb", 5), 6000);
ok(H.hasId(3) && H.hasId(5) && !H.hasId(4), "held ids stay reserved so nobody new takes them");
ok(H.owns(17) && !H.owns(18), "a held player's parked car stays theirs");
ok(H.nextDue(1000) === RESUME_GRACE_MS, "the first slot is due one grace period after the drop");
const short = new HeldSlots(6000);
short.hold(slot("eeeeeeee", 9), 1000);
ok(short.nextDue(1000) === 6000, "a shorter grace given to the constructor is the one used");
ok(H.take(undefined, 2000) === null && H.take("cccccccc", 2000) === null, "an unknown or missing token resumes nothing");
const back = H.take("aaaaaaaa", 1000 + RESUME_GRACE_MS - 1);
ok(back?.id === 3 && back.pk?.[0] === 17 && !H.hasId(3), "the same page back within the grace gets its id and cars back, once");
ok(H.expire(6000 + RESUME_GRACE_MS - 1).length === 0, "a slot is kept until its grace is over");
const gone = H.expire(6000 + RESUME_GRACE_MS);
ok(gone.length === 1 && gone[0].id === 5 && H.map.size === 0, "then it is given up, for the room to announce");
H.hold(slot("dddddddd", 7), 0);
ok(H.take("dddddddd", RESUME_GRACE_MS) === null && H.map.size === 1, "a token back too late is a new arrival; its old slot waits to be announced as gone");
ok(H.expire(RESUME_GRACE_MS)[0]?.id === 7 && H.map.size === 0, "and expire() announces it");

const room = flatSource(new URL("../worker/room.ts", import.meta.url));
const client = flatSource(new URL("../src/net/client.ts", import.meta.url));
ok(/this\.leave\(\w+,keepsSlot\(\w+\)\)/.test(room), "the room holds a slot only for a close that is not a goodbye");
ok(/\.re=1/.test(room), "the room tells a resumed player it is a resume");
ok(/this\.expireHeld\(\);let\w+/.test(room), "a hello first announces slots past their time, so none is dropped silently");
ok(/failed\(\w+:string\):void\{this\.drop\(CLOSE_RECONNECTING\)/.test(client), "a client that gives up on a socket says it is coming back");
ok(/if\(!\w+\.persisted\)\{?this\.drop\(\);/.test(client), "a page that goes away says goodbye with 1000");

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
