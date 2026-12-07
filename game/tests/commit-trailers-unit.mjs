import { disallowedCommitTrailers } from "../../tools/checkCommitTrailers.mjs";

let failed = false;

function test(name, actual, expected) {
  const pass = actual.length === expected;
  console.log(`${pass ? "PASS" : "FAIL"} ${name}`);
  if (!pass) {
    console.log(`  expected ${expected} matches, got ${JSON.stringify(actual)}`);
    failed = true;
  }
}

test("allows a normal commit", disallowedCommitTrailers("fix: keep the player visible"), 0);
test(
  "allows human trailers",
  disallowedCommitTrailers("fix: keep the player visible\n\nReviewed-by: Levi <levi@example.com>\nSigned-off-by: Levi <levi@example.com>"),
  0,
);
test("rejects every Co-authored-by trailer", disallowedCommitTrailers("fix: keep the player visible\n\nCo-authored-by: Levi <levi@example.com>"), 1);
test("rejects a disallowed one-line commit", disallowedCommitTrailers("Co-authored-by: Copilot <copilot@github.com>"), 1);
test(
  "matches Copilot trailers case-insensitively",
  disallowedCommitTrailers("fix: keep the player visible\n\nCO-AUTHORED-BY: GitHub Copilot <copilot@github.com>"),
  1,
);
test("rejects another agent in a trailer value", disallowedCommitTrailers("fix: keep the player visible\n\nSigned-off-by: Claude <assistant@example.com>"), 1);
test("rejects generated-by trailers", disallowedCommitTrailers("fix: keep the player visible\n\nGenerated-by: an internal tool"), 1);
test("rejects generated-with footers", disallowedCommitTrailers("fix: keep the player visible\n\nGenerated with an automated coding tool"), 1);
test("does not scan ordinary prose", disallowedCommitTrailers("feat: add an assistant to the hotel\n\nA helpful hotel assistant now gives directions."), 0);

console.log(failed ? "SOME FAILED" : "ALL OK");
process.exit(failed ? 1 : 0);
