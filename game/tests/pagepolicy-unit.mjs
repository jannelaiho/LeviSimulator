import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build } from "vite";
import { pagePolicy, policyFor } from "../pagePolicy.ts";
import { releaseName, releaseTag } from "../releaseTag.ts";

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};
const hash = (text) => `'sha256-${createHash("sha256").update(text).digest("base64")}'`;

const policy = policyFor(`<script>\n  a();\n</script><script type="module" crossorigin src="/assets/x.js"></script>`);
ok(policy.startsWith(`script-src 'self' ${hash("\n  a();\n")};`), "an inline script is allowed by its exact text, a file by being the page's own");
ok(policyFor("<script>\r\n  a();\r\n</script>").includes(hash("\n  a();\n")), "line endings count as the browser reads them");
ok(!policy.includes("unsafe"), "nothing else may run");

const page = readFileSync(new URL("../index.html", import.meta.url), "utf8");
ok(!/<[^>]+\son[a-z]+\s*=/i.test(page.replace(/<script[\s\S]*?<\/script>/g, "")), "index.html has no inline handler, which the policy would silence");

const out = mkdtempSync(join(tmpdir(), "page-policy-"));
try {
  mkdirSync(join(out, "src"));
  writeFileSync(join(out, "index.html"), page);
  writeFileSync(join(out, "src/start.ts"), "document.title = 'x';");
  await build({ root: out, configFile: false, logLevel: "silent", build: { chunkImportMap: true }, plugins: [releaseTag("v1.2.3"), pagePolicy()] });
  const built = readFileSync(join(out, "dist/index.html"), "utf8");
  const tag = built.match(/http-equiv="Content-Security-Policy" content="([^"]*)"/)?.[1].replaceAll("&#39;", "'");
  const script = built.match(/<script>([\s\S]*?)<\/script>/)[1];
  ok(
    tag?.includes(hash(script)) && built.indexOf("Content-Security-Policy") < built.indexOf("<script"),
    "a built page carries the policy, for its own inline script, ahead of every script",
  );
  const list = built.match(/<script type="importmap">([\s\S]*?)<\/script>/)?.[1];
  ok(list && tag?.includes(hash(list)), "and for the list of the scripts' real names, without which none of them loads");
  ok(built.includes('<meta name="release" content="v1.2.3">'), "a built page names its release");
} finally {
  rmSync(out, { recursive: true });
}

ok(
  releaseName("preview 1a2b3c4") === "preview-1a2b3c4" && releaseName(undefined) === "" && releaseName(" v1.0.9 ") === "v1.0.9",
  "a release name fits what the server takes",
);
ok(releaseTag("").transformIndexHtml().length === 0, "a build that is no release names none");

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
