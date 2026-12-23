import { cleanChat, nameTrouble } from "../src/net/protocol.ts";

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

for (const emoji of ["👨‍👩‍👧", "❤️‍🔥", "🏳️‍🌈", "👩🏽‍⚕️", "👋🏽", "🇫🇮"]) ok(cleanChat(`hei ${emoji} moi`) === `hei ${emoji} moi`, `${emoji} arrives in one piece`);
ok(cleanChat("a\u200Db\u200D 👨\u200D x\u200B\u202Ey\u0007") === "ab 👨 xy", "a joiner anywhere else, and other invisible characters, are dropped");
for (const words of ["Привет", "こんにちは", "مرحبا", "שלום", "हिन्दी", "ภาษาไทยที่นี่", "Tiếng Việt", "Äkäslompolo"])
  ok(cleanChat(words) === words.normalize("NFC"), `${words} is kept`);
ok(cleanChat(`Z${"\u0335\u0321\u0322".repeat(20)}algo`).length <= 9, "marks piled on one letter are cut");
ok([...cleanChat("👨‍👩‍👧".repeat(100))].length === 200, "a long message is still cut at the limit");

const NAMES = { Aino: "", Väinö_2: "", "Mr.X-1": "" };
for (const [name, why] of Object.entries(NAMES)) ok(nameTrouble(name) === why, `${name} is a fine name`);
const reasons = ["Hitler", "Ai no", "Aino!", "A", ""].map(nameTrouble);
ok(
  reasons.every((r) => r),
  "every refused name gets a reason",
);
ok(/not allowed/.test(reasons[0]) && /spaces/.test(reasons[1]) && /Only/.test(reasons[2]) && reasons[3] === reasons[4], "and the reason says what is wrong");
ok(/2 to 16/.test(nameTrouble("A".repeat(17))), "a name that is too long says how long it may be");
process.exit(bad ? 1 : 0);
