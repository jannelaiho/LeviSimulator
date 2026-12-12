// Node unit checks for the character backup's shared rules (src/cloudsave/proto.ts): the short recovery code's
// format and forgiving input, the write decision that never overwrites progress unseen, and the write body checks.
import { build } from "esbuild";

const out = await build({
  stdin: { contents: `export * from "./src/cloudsave/proto.ts";`, resolveDir: new URL("..", import.meta.url).pathname, loader: "ts" },
  bundle: true,
  format: "esm",
  platform: "neutral",
  write: false,
  logLevel: "silent",
});
const P = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));
const S = P;

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// codes
const bytes = new Uint8Array(20).map((_, i) => i * 37 + 5);
const key = P.newCloudKey(bytes);
ok(P.CLOUD_KEY_RE.test(key), `a new code has 20 Crockford characters: ${key}`);
ok(!/[ILOU]/.test(key), "a new code has no I, L, O or U");
for (let i = 0; i < 200; i++) {
  const k = P.newCloudKey(crypto.getRandomValues(new Uint8Array(20)));
  if (!P.CLOUD_KEY_RE.test(k)) ok(false, `random code ${k} is well formed`);
}
const shown = P.showCloudKey(key);
ok(/^LEVI-[0-9A-Z]{5}(-[0-9A-Z]{5}){3}$/.test(shown), `shown as LEVI- and four groups of five: ${shown}`);
ok(P.cleanCloudKey(shown) === key, "the shown code reads back");
ok(P.cleanCloudKey(shown.toLowerCase()) === key, "lower case reads back");
ok(P.cleanCloudKey(`  ${shown.replace(/-/g, " ")}\n`) === key, "spaces instead of dashes read back");
ok(P.cleanCloudKey(key) === key, "the bare 20 characters read back");
ok(P.cleanCloudKey("LEVI-0000O-1111I-2222L-33333") === "00000111112222133333", "O reads as 0, I and L as 1");
ok(P.cleanCloudKey("LEVI-00000-11111-22222-3333") === null, "a character short is refused");
ok(P.cleanCloudKey("LEVI-00000-11111-22222-333333") === null, "a character long is refused");
ok(P.cleanCloudKey("LEVI-0000U-11111-22222-33333") === null, "U is not in the alphabet");
ok(P.cleanCloudKey("LEVI1.abc.def") === null, "an offline LEVI1 code is not a short code");
ok(P.cleanCloudKey(42) === null && P.cleanCloudKey("x".repeat(200)) === null, "non-strings and long input are refused");

// write decisions: only a writer that saw the stored revision may replace it
ok(same(P.decidePut(null, 0), { ok: true, rev: 1 }), "a new code takes its first write as rev 1");
ok(same(P.decidePut(null, 7), { ok: true, rev: 8 }), "a code whose row was pruned takes a write after the writer's rev");
ok(same(P.decidePut({ rev: 3, at: 5 }, 3), { ok: true, rev: 4 }), "a write based on the stored rev is taken");
const stale = P.decidePut({ rev: 4, at: 9 }, 3);
ok(!stale.ok && same(stale.head, { rev: 4, at: 9 }), "a write based on an older rev is refused with the stored head");
ok(!P.decidePut({ rev: 4, at: 9 }, 5).ok, "a write based on a rev the server never had is refused");
ok(!P.decidePut({ rev: 4, at: 9 }, 0).ok, "a fresh device's first write cannot replace an existing backup");

// write bodies
const sum = "0123456789abcdef0123456789abcdef";
ok(same(P.cleanPutBody({ base: 2, data: "abc_-09", sum }), { base: 2, data: "abc_-09", sum }), "a good body is taken");
ok(P.cleanPutBody({ base: 2, data: "abc" }) === null, "a body without the writer's checksum is refused");
ok(P.cleanPutBody({ base: 2, data: "abc", sum: "XYZ" }) === null, "a malformed checksum is refused");
ok(P.cleanPutBody({ base: -1, data: "a", sum }) === null, "a negative base is refused");
ok(P.cleanPutBody({ base: 1.5, data: "a", sum }) === null, "a fractional base is refused");
ok(P.cleanPutBody({ base: 1, data: "", sum }) === null, "empty data is refused");
ok(P.cleanPutBody({ base: 1, data: "a+b/c=", sum }) === null, "data that is not base64url is refused");
ok(P.cleanPutBody({ base: 1, data: "a".repeat(P.CLOUD_MAX_DATA + 1), sum }) === null, "oversized data is refused");
ok(P.cleanPutBody({ base: 1, data: "a".repeat(P.CLOUD_MAX_DATA), sum }) !== null, "data at the cap is taken");
ok(P.cleanPutBody(null) === null && P.cleanPutBody("x") === null, "a body that is not an object is refused");

// unanswered writes: all on one base, so only the first to arrive can land; a long outage must keep the oldest
let sent = [];
for (let i = 0; i < S.SENT_KEEP + 5; i++) sent = S.keepSent(sent, `s${i}`);
ok(sent.length === S.SENT_KEEP, `the list stays at ${S.SENT_KEEP}`);
ok(sent[0] === "s0" && sent.includes(`s${S.SENT_KEEP - 2}`), "the oldest writes are kept through a long outage");
ok(sent[sent.length - 1] === `s${S.SENT_KEEP + 4}`, "the newest write replaces the previous newest");
ok(same(S.keepSent(["a", "b"], "a"), ["a", "b"]), "a write sent again is not listed twice");

// the stored id
const id = await P.cloudId(key);
ok(/^[0-9a-f]{32}$/.test(id) && id !== key, "the server keys rows by a hash of the code, not the code");
ok(id === (await P.cloudId(key)) && id !== (await P.cloudId(P.newCloudKey(new Uint8Array(20)))), "the hash is stable and differs per code");

if (bad) {
  console.log(`${bad} failed`);
  process.exit(1);
}
console.log("cloudsave: all passed");
