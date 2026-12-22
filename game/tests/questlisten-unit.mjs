import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { flatSource } from "./flat-source.mjs";
import { questNet } from "./helpers/questNet.mjs";

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

{
  const net = questNet();
  const heard = [];
  const stopA = net.listenQuest("a", (...m) => heard.push(["a", ...m]));
  const stopB = net.listenQuest("b", (...m) => heard.push(["b", ...m]));
  net.hearQuest(4, "Aino", "done", "a", [1, 2]);
  ok(JSON.stringify(heard) === '[["a",4,"Aino","done",[1,2]]]', "a message reaches only the feature that listens to its quest id");
  net.hearQuest(4, "Aino", "done", "constructor", []);
  ok(heard.length === 1, "an id nobody listens to is ignored");
  stopA();
  net.hearQuest(4, "Aino", "done", "a", []);
  net.hearQuest(4, "Aino", "done", "b", []);
  ok(heard.length === 2 && heard[1][0] === "b", "the feature mounted first can stop and the one after it still hears");
  stopB();
}
{
  const net = questNet();
  const heard = [];
  const same = () => heard.push("same");
  net.listenQuest("a", () => heard.push("first"));
  const stop = net.listenQuest("a", same);
  net.listenQuest("a", same);
  net.hearQuest(1, "", "done", "a", []);
  ok(heard.join() === "same,same,first", "several features can listen to one id, the newest hears first");
  heard.length = 0;
  stop();
  stop();
  net.hearQuest(1, "", "done", "a", []);
  ok(heard.join() === "same,first", "stopping twice takes away one listener only");
}
{
  const net = questNet();
  const heard = [];
  const stop = net.listenQuest("a", () => {
    heard.push("new");
    stop();
  });
  net.listenQuest("a", () => heard.push("newest"));
  net.hearQuest(1, "", "done", "a", []);
  net.hearQuest(1, "", "done", "a", []);
  ok(heard.join() === "newest,new,newest", "a feature that stops while it hears a message cuts nobody off");
}
{
  const root = fileURLToPath(new URL("../..", import.meta.url));
  const files = ["game/src", "places"].flatMap((d) =>
    fs
      .readdirSync(path.join(root, d), { recursive: true })
      .filter((f) => f.endsWith(".ts"))
      .map((f) => path.join(d, f)),
  );
  const wraps = files.filter((f) => /\bonQuest\s*\??[=:]/.test(fs.readFileSync(path.join(root, f), "utf8")));
  ok(files.length > 500 && !wraps.length, `features listen with net.listenQuest, none wraps net.onQuest${wraps.length ? `: ${wraps.join(", ")}` : ""}`);
}
{
  const net = flatSource(new URL("../src/net/index.ts", import.meta.url));
  ok(
    net.includes(
      "quest:(id,nick,op,qid,data)=>!this.client.watch&&!(isPersonalQuest(qid,op)&&this.isMuted(id))&&this.questListeners.hear(id,nick,op,qid,data)",
    ),
    "the game hands every quest message to the listeners, except while only watching",
  );
}

process.exit(bad ? 1 : 0);
