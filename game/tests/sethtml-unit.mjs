import { build } from "./helpers/build.mjs";

const out = await build({
  stdin: { contents: `export * from "./src/ui/setHtml.ts";`, resolveDir: process.cwd(), loader: "ts" },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
});
const { setHTML, setText } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let failed = 0;
const ok = (good, what) => {
  console.log(`${good ? "PASS" : "FAIL"} ${what}`);
  if (!good) failed++;
};

globalThis.Node = { TEXT_NODE: 3 };
globalThis.NodeFilter = { SHOW_TEXT: 4 };
globalThis.document = {
  createTreeWalker: (el) => {
    const texts = el.nodes.filter((n) => n.nodeType === 3);
    let i = -1;
    return {
      nextNode: () => texts[++i] ?? null,
      get currentNode() {
        return texts[i];
      },
    };
  },
};
const plain = (s) => s.replace(/&lt;/g, "<").replace(/&amp;/g, "&");
class Line {
  nodes = [];
  built = 0;
  set innerHTML(html) {
    this.built++;
    this.nodes = html
      .split(/(<[^>]*>)/)
      .filter(Boolean)
      .map((s) => (s[0] === "<" ? { tag: s } : { nodeType: 3, data: plain(s) }));
  }
  get textContent() {
    return this.nodes.map((n) => n.data ?? "").join("");
  }
  set textContent(t) {
    this.built++;
    this.nodes = t ? [{ nodeType: 3, data: t }] : [];
  }
  get firstChild() {
    return this.nodes[0] ?? null;
  }
  get lastChild() {
    return this.nodes.at(-1) ?? null;
  }
}

const bail = (kmh) => `<b>E</b><i class="kc-sep">:</i> Bail out (${kmh} km/h!)`;
const line = new Line();
const shows = (html, text, builds, what) => {
  setHTML(line, html);
  ok(line.textContent === text && line.built === builds, `${what} ("${line.textContent}", built ${line.built} times)`);
};
shows(bail(15), "E: Bail out (15 km/h!)", 1, "a new line is built");
shows(bail(17), "E: Bail out (17 km/h!)", 1, "a running number keeps its elements");
shows(bail(17), "E: Bail out (17 km/h!)", 1, "the same line does nothing");
shows(`<b>E</b><i class="kc-sep">:</i> Get out`, "E: Get out", 1, "other words between the same tags are written in place");
shows(`<b>Q</b><i class="kc-sep">:</i> Horn &amp; lights`, "Q: Horn & lights", 2, "words with an escaped sign are built again");
shows(`<b>Q</b><i class="kc-sep">:</i> Horn`, "Q: Horn", 2, "and written in place after that");
shows(`<b>Q</b><em class="kc-sep">:</em> Horn`, "Q: Horn", 3, "another tag builds it again");
shows(`<b></b><em class="kc-sep">:</em> Horn`, ": Horn", 4, "words that go away build it again");
line.nodes.push({ nodeType: 3, data: "!" });
shows(`<b></b><em class="kc-sep">:</em> Honk`, ": Honk", 5, "a line somebody else changed is built again");
shows("", "", 6, "an empty line is empty");

const word = new Line();
setText(word, "10");
const node = word.firstChild;
setText(word, "11");
ok(word.textContent === "11" && word.firstChild === node && word.built === 1, "a word keeps its text node");
setText(word, "");
ok(word.textContent === "" && word.firstChild === null, "an empty word leaves nothing, so :empty still holds");
word.innerHTML = "<b>12</b>";
setText(word, "13");
ok(word.textContent === "13" && word.nodes.length === 1, "a word in place of tags takes them away");

if (failed) process.exit(1);
console.log("ALL OK");
