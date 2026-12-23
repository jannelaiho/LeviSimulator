import { build } from "./helpers/build.mjs";

const out = await build({
  stdin: {
    contents: `export { Hud } from "./src/ui/hud.ts"; export { promptHtml } from "./src/ui/promptHtml.ts";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
  loader: { ".css": "empty" },
  define: { "import.meta.env.DEV": "false" },
});
const { installBrowserStubs } = await import("./helpers/browser.mjs");
installBrowserStubs();
const { Hud, promptHtml } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let failed = 0;
const ok = (condition, message) => {
  console.log(`${condition ? "PASS" : "FAIL"} ${message}`);
  if (!condition) failed++;
};

let wheelOpen = false;
let dreaming = false;
document.documentElement = { classList: { contains: (c) => (c === "choice-open" && wheelOpen) || (c === "dreaming" && dreaming) } };

const shown = [];
const hud = Object.assign(Object.create(Hud.prototype), { held: null, queue: [], cur: null, show: (t) => shown.push(t.text) });
const heard = [];
const toast = hud.toast.bind(hud);
hud.toast = (t) => {
  heard.push(t.text);
  toast(t);
};
hud.holdToasts(true);
hud.toast({ text: "Beamed", kind: "good" });
hud.toast({ text: "Teleported", kind: "info" });
ok(!shown.length, "a message sent behind the loading screen waits");
hud.holdToasts(false);
hud.pump();
ok(shown.join() === "Beamed,Teleported", "the messages come, in order, when the loading screen goes");
ok(heard.join() === "Beamed,Teleported", "a listener wrapped round toast hears each message once");
hud.toast({ text: "Next", kind: "info" });
ok(shown.at(-1) === "Next", "later messages come at once");

const find = document.querySelector;
document.querySelector = (q) => (q === ".pop-card.show" ? {} : null);
hud.toast({ text: "First drink", kind: "good" });
hud.pump();
ok(shown.at(-1) === "Next", "a message waits while a card covers its place");
document.querySelector = find;
hud.pump();
ok(shown.at(-1) === "First drink", "and comes when the card has gone");

dreaming = true;
hud.toast({ text: "Snowfall", kind: "info" });
hud.pump();
ok(shown.at(-1) === "First drink", "a message waits while a film or the dream has the screen");
dreaming = false;
hud.pump();
ok(shown.at(-1) === "Snowfall", "and comes when it ends");

hud.holdForSong(true);
hud.toast({ text: "During the song", kind: "info" });
hud.toast({ text: "You flee", kind: "bad" });
hud.holdToasts(true);
hud.holdToasts(false);
hud.pump();
ok(shown.at(-1) === "Snowfall", "a message waits while the song's notes fall, also after a loading screen");
hud.holdForSong(false);
ok(shown.at(-1) === "During the song" && hud.queue[0].text === "You flee", "messages come one at a time after the song, so a bad one wipes out none");
hud.pump();

hud.holdToasts(true);
hud.toast({ text: "Guide's hint", kind: "info", after: true });
hud.toast({ text: "1…", kind: "info", life: 1100 });
hud.toast({ text: "News", kind: "info" });
hud.holdToasts(false);
hud.pump();
ok(shown.slice(-2).join() === "News,Guide's hint", "a hint still gives way to news behind a loading screen, and an old count is dropped");

const message = (t) => ({ e: { remove() {} }, t, at: 0, outT: 0 });
hud.hideCur = () => {};
hud.show = (t) => {
  shown.push(t.text);
  hud.cur = message(t);
};
const news = { text: "A long piece of news", kind: "info" };
hud.show(news);
hud.toast({ text: "Later news", kind: "info" });
hud.toast({ text: "3…", kind: "info", life: 1100 });
ok(shown.at(-1) === "3…" && hud.queue[0] === news, "a count shows on its second, and the message it covers waits to come back");
hud.toast({ text: "Someone waved", kind: "info" });
hud.toast({ text: "2…", kind: "info", life: 1100 });
ok(shown.at(-1) === "2…" && hud.queue.length === 3, "the next count replaces the last one and keeps the line");
hud.cur = null;
hud.toast({ text: "1…", kind: "info", life: 1100 });
ok(shown.at(-1) === "1…" && hud.queue.length === 3, "a count goes ahead of the messages in line");

const under = (t) => {
  hud.queue = [];
  hud.cur = { ...message(t), at: performance.now() };
  document.querySelector = (q) => (q === ".pop-card.show" ? {} : null);
  hud.holdUnread();
};
under(news);
ok(!hud.cur && hud.queue[0] === news, "a message a card opens over before it is read waits");
under({ text: "3…", kind: "info", life: 1100 });
ok(hud.cur && !hud.queue.length, "a count under a card is not kept for later");
hud.cur = null;
hud.queue = [news];
hud.toast({ text: "You are exhausted", kind: "bad" });
hud.toast({ text: "You are freezing", kind: "bad" });
ok(hud.queue.map((t) => t.text).join() === `You are exhausted,You are freezing,${news.text}`, "warnings behind a card come out first, in order");
document.querySelector = find;

hud.queue = [];
hud.cur = message({ text: "Round 3", kind: "drunk", series: "contest" });
hud.toast({ text: "Other news", kind: "info" });
hud.toast({ text: "Round 4", kind: "drunk", series: "contest" });
hud.toast({ text: "Round 5", kind: "drunk", series: "contest" });
ok(hud.queue.map((t) => t.text).join() === "Other news,Round 5", "a newer round replaces the one that still waits");
hud.toast({ text: "Round 6: you lose", kind: "bad", series: "contest" });
ok(shown.at(-1) === "Round 6: you lose" && hud.queue.map((t) => t.text).join() === "Other news", "no earlier round shows after the result, other news does");

const classes = new Set();
const e = { remove() {}, classList: { toggle: (c, on) => (on ? classes.add(c) : classes.delete(c)) } };
const said = "Skis, boots, poles.";
hud.prompt = { _h: said, textContent: said };
hud.cur = { e, t: { text: said, kind: "good" }, at: 0, outT: 0 };
hud.hideEcho();
ok(!classes.has("echo"), "with no wheel open a shop's answer shows as a message");
wheelOpen = true;
hud.hideEcho();
ok(classes.has("echo"), "an open wheel says the answer itself, so the message is hidden");
Object.assign(hud.prompt, { _h: "Boot size?", textContent: "Boot size?" });
hud.hideEcho();
ok(!classes.has("echo"), "a message the wheel does not say stays");
wheelOpen = false;
Object.assign(hud.prompt, { _h: said, textContent: said });
hud.hideEcho();
ok(!classes.has("echo"), "and it comes back when the wheel closes");

wheelOpen = true;
const beer = "Beer (big one), to go. Q: sip · hold Q: throw it. Take-away terrace culture!";
const onPrompt = promptHtml(beer, true);
Object.assign(hud.prompt, { _h: onPrompt, textContent: onPrompt.replace(/<[^>]*>/g, "") });
hud.cur = { e, t: { text: beer, kind: "good" }, at: 0, outT: 0 };
hud.hideEcho();
ok(hud.prompt.textContent.startsWith("Beer big one,") && classes.has("echo"), "an answer with brackets, which the wheel's line leaves out, is not said twice");
hud.cur = { e, t: { text: "Beer (small one), to go.", kind: "good" }, at: 0, outT: 0 };
hud.hideEcho();
ok(!classes.has("echo"), "another message with brackets stays beside the wheel");

process.exit(failed ? 1 : 0);
