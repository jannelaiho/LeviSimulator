import { MicLease } from "../src/voice/micLease.ts";

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

{
  const l = new MicLease();
  l.callStarted(false, false);
  ok(l.callEnded(false), "a microphone opened by a call closes when the call ends");
  ok(!l.callEnded(false), "it closes once");
}
{
  const l = new MicLease();
  l.callStarted(true, false);
  ok(!l.callEnded(false), "a call that opened no microphone (it was already open) leaves it alone");
}
{
  const l = new MicLease();
  l.callStarted(false, false);
  l.usedByPlayer();
  ok(!l.callEnded(false), "a microphone the player also uses (T, open mic, meeting room) stays open after the call");
  l.callStarted(false, false);
  ok(l.callEnded(false), "the next call is judged on its own");
}

{
  const l = new MicLease();
  l.callStarted(false, false);
  l.callEnded(true);
  ok(l.unwanted, "a microphone allowed after its call ended is not wanted");
  l.callStarted(false, true);
  ok(!l.unwanted && l.callOnly, "a second call takes over the question the first one left open");
  ok(l.callEnded(false), "and the microphone closes with that call");
}
{
  const l = new MicLease();
  l.usedByPlayer();
  l.callStarted(false, true);
  ok(!l.callEnded(false), "a microphone the player asked for before the call stays open after it");
}
{
  const l = new MicLease();
  l.callStarted(false, false);
  l.callEnded(true);
  l.usedByPlayer();
  ok(!l.unwanted, "pressing T while the browser still asks keeps the microphone");
}

{
  const l = new MicLease();
  ok(l.comesBack(true, true), "an open microphone, or one still being opened again, returns after the page was hidden");
  ok(!l.comesBack(false, true) && !l.comesBack(true, false), "one that was closed, or that nobody holds open, does not");
  l.callStarted(false, false);
  ok(!l.comesBack(true, true), "a call's microphone does not return, because hiding the page ends the call");
}

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
