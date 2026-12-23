import { readdirSync, readFileSync } from "node:fs";
import { loadWorker } from "./helpers/worker.mjs";

const HELP = `
What the server stores and the list in tests/privacystore-unit.mjs differ. For anything new, read game/public/privacy.html: when it
does not already tell players about it and how long it is kept, change the page in this pull request. Then put it on the
list, under the part of the page that tells about it, or under NOT_ABOUT_PLAYERS. A moved call or a renamed variable needs only
the list changed.`;
const NOT_ABOUT_PLAYERS = "not about players";

// a table or record and its fields, or the key of a stored value
const LISTED = {
  "What others see": {
    "kept with a connection": "room id nick look s rx out tok v cl fx ft jt pk sp dp w cam",
    "roster entry": "tok id nick look jt pk",
    'room.ts "roster"': "",
  },
  "What you leave in the village": { 'room.ts "parked"': "", 'room.ts "drops"': "", 'room.ts "snowmen"': "", 'room.ts "cannonheaps"': "" },
  "Your progress": { "table saves": "id rev at sum data" },
  Chat: { 'room.ts "chat"': "" },
  Frostagram: {
    "table posts": "id ts who nick col cap filter place gtime img likes reports hidden tags own",
    "table likes": "post who",
    "table comments": "id post ts who nick col text reports hidden own",
    "table commentlog": "who ts",
    "table ratelog": "who ts",
    "table notelog": "src ts",
    "table tagnotes": "who nick ts",
  },
  Results: {
    "table scores": "board period who nick value rv detail ts",
    "table ghosts": "piste who nick time run ts",
    "table dayruns": "day course who nick score time run ts",
    "table hut": "day who nick line stacked remain took warmed warmedAt ts",
    "table hutfire": "id until nick",
    "table hidden": "kind place who period rv value nick detail time run ts",
  },
  "Counting visits": {
    "visit counts": "n rc pk sec len dev gfx ver f rep",
    "error row": "k m n b d p pb",
    'stats.ts "cur"': "",
    "stats.ts { [H + done.hk]: done.h, [day]: d, cur }": "",
    "stats.ts key, day": "",
    "stats.ts U_ALL, all": "",
    "stats.ts key, rows": "",
  },
  Feedback: {
    "feedback message": "t r x v",
    'stats.ts F + String(fb.t).padStart(14, "0") + String(fbSeq++ % 1000).padStart(3, "0"), fb': "",
  },
  "Network address": {
    "table quota": "kind tag until n",
    "table quotasalt": "id v",
    "table flags": "post who kind net",
    "table cflags": "comment who net",
  },
  [NOT_ABOUT_PLAYERS]: {
    "table meta": "k v",
    "table rooms": "name t",
    'voice.ts "voiceRealT"': "",
    'voice.ts "voiceBudget"': "",
    "liveWeather.ts key, res.clone()": "",
    'room.ts "roofs"': "",
  },
};

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

/** The text inside the bracket that opens at `open`, and its parts between the outermost commas. */
function inside(src, open) {
  const parts = [];
  let depth = 0;
  let from = open + 1;
  for (let i = open; i < src.length; i++) {
    if ("([{".includes(src[i])) depth++;
    else if (")]}".includes(src[i])) depth--;
    if (depth === 0 || (depth === 1 && src[i] === ",")) {
      parts.push(src.slice(from, i).replace(/\s+/g, " ").trim());
      from = i + 1;
    }
    if (depth === 0)
      return {
        text: src
          .slice(open + 1, i)
          .replace(/\s+/g, " ")
          .trim(),
        parts,
      };
  }
  throw new Error(`no closing bracket after: ${src.slice(open, open + 60)}`);
}

function storedIn(files) {
  const found = {};
  const unread = [];
  const added = [];
  for (const { file, src } of files) {
    for (const m of src.matchAll(/CREATE\s+(?:TEMP\s+)?TABLE\s+(?:IF NOT EXISTS\s+)?(\w+\s*\()?/gi)) {
      if (!m[1]) unread.push(`${file}: ${src.slice(m.index, m.index + 60)}`);
      else {
        const columns = inside(src, m.index + m[0].length - 1).parts.filter((c) => !/^(PRIMARY KEY|UNIQUE|CHECK|FOREIGN KEY|CONSTRAINT)\b/i.test(c));
        const name = `table ${m[1].replace(/\s*\($/, "")}`;
        const now = columns.map((c) => c.split(" ")[0]).join(" ");
        found[name] = found[name] && found[name] !== now ? `${found[name]} | ${now}` : now;
      }
    }
    for (const m of src.matchAll(/addColumn\(exec, "(\w+)", "(\w+)"\)/g)) added.push([`table ${m[1]}`, m[2]]);
    for (const m of src.matchAll(/(ALTER\s+TABLE (?!\$\{table\} ADD COLUMN \$\{column\})|addColumn\((?!exec: |exec, "\w+", "\w+"\)))/gi))
      unread.push(`${file}: ${src.slice(m.index, m.index + 60)}`);
    for (const m of src.matchAll(/(?<!\bthis)\.put(?:<[^()]*>)?\(/g)) {
      const { text, parts } = inside(src, m.index + m[0].length - 1);
      const fixedKey = /^"[^"]*"$/.test(parts[0]);
      const name = `${file} ${fixedKey ? parts[0] : text}`;
      if (!fixedKey && name in found) unread.push(`${name} (twice: give one of them other names)`);
      found[name] = "";
    }
  }
  for (const [table, column] of added) found[table] += ` ${column}`;
  return { found, unread };
}

const dir = new URL("../worker/", import.meta.url);
const files = readdirSync(dir, { recursive: true })
  .filter((f) => f.endsWith(".ts") && !f.endsWith(".d.ts"))
  .map((file) => ({ file, src: readFileSync(new URL(file, dir), "utf8") }));
const { found, unread } = storedIn(files);

const { addErr, emptyAgg, parseFeedback, rosterOf } = await loadWorker(`
export { rosterOf } from "./src/net/resume.ts";
export { parseFeedback } from "./worker/stats.ts";
export { addErr, emptyAgg } from "./worker/statsAgg.ts";
`);
const fields = (o) => Object.keys(o).join(" ");
const room = files.find((f) => f.file === "room.ts").src;
const attachment = room.match(/^interface Attachment \{\n([\s\S]*?)^\}/m)[1];
found["kept with a connection"] = [...attachment.matchAll(/^ {2}(\w+)\??:/gm)].map((m) => m[1]).join(" ");
const errors = {};
addErr(errors, { k: "error", h: "h", m: "m", b: "b", d: "desktop", p: "p" }, 1);
found["visit counts"] = fields(emptyAgg());
found["error row"] = fields(errors.h);
found["feedback message"] = fields(parseFeedback({ r: 5, t: "text", v: "1" }, 1));
found["roster entry"] = fields(rosterOf([{ tok: "t", id: 1, nick: "n" }], { map: new Map() })[0]);

const listed = Object.assign({}, ...Object.values(LISTED));
for (const name of new Set([...Object.keys(found), ...Object.keys(listed)])) {
  if (!(name in listed)) ok(false, `${name} (${found[name]}) is stored but not on the list`);
  else if (!(name in found)) ok(false, `${name} is on the list but not found in the code`);
  else ok(found[name] === listed[name], `${name}: stores "${found[name]}", the list says "${listed[name]}"`);
}
ok(unread.length === 0, `every table, column and stored value is written so that this test can read it ${unread.join("; ")}`);

if (bad) console.log(HELP);
const page = readFileSync(new URL("../public/privacy.html", import.meta.url), "utf8");
for (const part of Object.keys(LISTED)) if (part !== NOT_ABOUT_PLAYERS) ok(page.includes(`<dt>${part}</dt>`), `the page has the part "${part}"`);

const sample = storedIn([
  {
    file: "a.ts",
    src: 'exec(`CREATE TABLE IF NOT EXISTS mail(\n who TEXT, email TEXT DEFAULT (1), PRIMARY KEY(who, email))`); addColumn(exec, "mail", "ip"); storage.put("seen", [a, b]); kv.put(who, x); kv.put(who, x)',
  },
  { file: "b.ts", src: "exec(`CREATE TABLE $" + "{name}(id)`); exec(`ALTER TABLE mail ADD COLUMN age`); addColumn(exec, name, column)" },
]);
ok(
  JSON.stringify(sample.found) === JSON.stringify({ "table mail": "who email ip", 'a.ts "seen"': "", "a.ts who, x": "" }),
  "finds a new table, column and stored value",
);
ok(sample.unread.length === 4, "says so when it cannot read a table, column or stored value");

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
