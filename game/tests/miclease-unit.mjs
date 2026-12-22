import { MicLease } from "../src/voice/micLease.ts";

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

{
  const l = new MicLease();
  l.openedForCall();
  ok(l.callEnded(), "a microphone opened by a call closes when the call ends");
  ok(!l.callEnded(), "it closes once");
}
{
  const l = new MicLease();
  ok(!l.callEnded(), "a call that opened no microphone (it was already open) leaves it alone");
}
{
  const l = new MicLease();
  l.openedForCall();
  l.usedByPlayer();
  ok(!l.callEnded(), "a microphone the player also uses (T, open mic, meeting room) stays open after the call");
  l.openedForCall();
  ok(l.callEnded(), "the next call is judged on its own");
}

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
