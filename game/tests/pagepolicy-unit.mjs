import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { policyFor } from "../pagePolicy.ts";

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};
const hash = (text) => `'sha256-${createHash("sha256").update(text).digest("base64")}'`;

const policy = policyFor(`<script>\n  a();\n</script><script type="module" crossorigin src="/assets/x.js"></script>`);
ok(policy.startsWith(`script-src 'self' ${hash("\n  a();\n")};`), "an inline script is allowed by its exact text, a file by being the page's own");
ok(!policy.includes("unsafe"), "nothing else may run");

const page = readFileSync(new URL("../index.html", import.meta.url), "utf8");
ok(!/<[^>]+\son[a-z]+\s*=/i.test(page.replace(/<script[\s\S]*?<\/script>/g, "")), "index.html has no inline handler, which the policy would silence");

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
