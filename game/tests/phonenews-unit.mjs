import { build } from "./helpers/build.mjs";
import { installBrowserStubs } from "./helpers/browser.mjs";

installBrowserStubs();
globalThis.localStorage ??= { getItem: () => null, setItem() {} };
const out = await build({
  stdin: {
    contents: `export { Phone } from "./src/player/phone.ts"; export { Notifier } from "./src/ui/notif.ts"; export { allTimeOf, ScoresApp } from "./src/scores/app.ts";`,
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
const { allTimeOf, Phone, Notifier, ScoresApp } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let failed = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) failed++;
};

const press = (id, news, online = true) => {
  const did = [];
  const phone = Object.create(Phone.prototype);
  Object.assign(phone, {
    app: "home",
    homeIds: ["taxi", "friends", "selfie", "maps", "scores", "guide"],
    o: { net: { client: { isOnline: online } } },
    newsItem: (app) => Notifier.prototype.newestItem.call({ items: news }, app),
    show: (app) => did.push(app),
    camera: { feed: { focus: (i) => did.push(`post ${i}`) } },
    scoresApp: { focus: (i) => did.push(`board ${i}`) },
    guideApp: { focus: (i) => did.push(`place ${i}`) },
  });
  phone.launch(phone.homeIds.indexOf(id) + 1);
  return did.join();
};

const news = [
  { app: "scores", item: "ski.jump", t: 9 },
  { app: "scores", item: "ski.speed", t: 5 },
  { app: "guide", item: "sauna", t: 3 },
  { app: "feed", item: 12, t: 4 },
  { app: "calls", t: 6 },
];
ok(press("scores", news) === "board ski.jump,scores", "the Kunniataulu tile opens the board its newest news is about");
ok(press("guide", news) === "place sauna,guide", "the Visit Sirkka tile opens the place its news is about");
ok(press("selfie", news) === "post 12,feed", "the Frostagram tile opens at the photo its news is about");
ok(press("selfie", news, false) === "selfie", "offline the Frostagram tile is still the camera");
ok(press("friends", news) === "friends", "the WhatsSnow tile opens WhatsSnow");
ok(press("scores", []) === "scores" && press("guide", []) === "guide", "a tile without a number opens the plain app");

const opened = [];
const scores = new ScoresApp({ online: () => false });
scores.draw = () => opened.push(typeof scores.view === "object" ? scores.view.board : scores.view);
const app = scores.phoneApp();
globalThis.document.getElementById = () => ({});
const body = { isConnected: true, scrollTop: 0 };
app.focus("ski.jump");
app.render(body);
app.back();
app.render(body);
app.focus("no such board");
app.render(body);
ok(opened.join() === "ski.jump,home,home,home", "a board opened from news goes back to the list, and only opens once");
scores.sum = { boards: { "ski.jump": { top: { w: ["A", 9] } } } };
app.focus(allTimeOf("ski.jump"));
app.render(body);
ok(scores.view.board === "ski.jump" && scores.period === "a", "news of an all-time result opens the all-time table");
app.focus("ski.jump");
app.render(body);
ok(scores.period === "w", "other news this week's");

process.exit(failed ? 1 : 0);
