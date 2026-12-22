import { loadWorker } from "./helpers/worker.mjs";

const { otherServer } = await loadWorker(`export { otherServer } from "./src/net/serverAddress.ts";`);

let bad = 0;
const is = (got, want, m) => {
  console.log(`${got === want ? "PASS" : "FAIL"} ${m}${got === want ? "" : `: ${got}`}`);
  if (got !== want) bad++;
};
const page = (hostname, server) => ({ hostname, search: server ? `?server=${encodeURIComponent(server)}` : "" });
const away = "wss://other.example/api/ws";

is(otherServer(page("game.example"), undefined), "", "a page plays on its own server");
is(otherServer(page("game.example"), away), away, "or on the one it was built for");
is(otherServer(page("localhost", away), undefined), away, "a local page may name any server");
is(otherServer(page("game.example", "ws://localhost:8787/api/ws"), undefined), "ws://localhost:8787/api/ws", "any page may name a local one");
is(otherServer(page("game.example", away), undefined), "", "another page keeps its own");
is(otherServer(page("game.example", "wss://localhost.other.example/"), undefined), "", "also when the name only starts like a local one");
is(otherServer(page("game.example", "wss://localhost@other.example/"), undefined), "", "or holds one before an @");
is(otherServer(page("localhost", "https://other.example/"), undefined), "", "only a socket address counts");

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
