import { unusedMembers } from "../tools/unused-members.mjs";

let failed = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` (${detail})` : ""}`);
  if (!ok) failed++;
};

const code = `export class Popups {
  constructor() {}
  forceCut() {}
  get qzLevel() { return 1; }
  qzNobody() {}
  qzCalled() { this.qzByString(); }
  qzByString() {}
  fetch() {}
}`;
const skill = "`L.popups.forceCut = 1` (power cut)";
const caller = 'popups.qzCalled(); popups["qzByString"]();';

const got = unusedMembers([["src/popups.ts", code]], [code, skill, caller]).join("; ");
const want = "src/popups.ts classMembers: Popups.qzLevel; src/popups.ts classMembers: Popups.qzNobody";
check("only the methods and getters nothing names are listed", got === want, got);

console.log(failed ? `${failed} FAILED` : "ALL OK");
process.exit(failed ? 1 : 0);
