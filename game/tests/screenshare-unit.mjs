import { build } from "./helpers/build.mjs";

const out = await build({
  entryPoints: [new URL("../src/voice/screen.ts", import.meta.url).pathname],
  bundle: true,
  format: "esm",
  platform: "neutral",
  write: false,
  logLevel: "silent",
});
globalThis.document = { createElement: () => ({ play: () => Promise.resolve(), readyState: 4 }) };
globalThis.RTCRtpReceiver = {};
globalThis.MediaStream = class {
  constructor(t) {
    this.t = t;
  }
};
const { ScreenShare } = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const link = (id, dir) => ({
  id,
  pc: {},
  connected: true,
  vsent: false,
  vfail: 0,
  vtx: dir
    ? {
        currentDirection: dir,
        receiver: { track: {} },
        sender: { replaceTrack: () => Promise.resolve(), getParameters: () => ({ encodings: [{}] }), setParameters: () => Promise.resolve() },
      }
    : null,
});
function make(over = {}) {
  const st = { links: [], inMeet: true, room: new Set([2, 3]), toasts: [], changed: 0, self: 1 };
  const share = new ScreenShare({
    links: () => st.links,
    renegotiate() {},
    inMeet: () => st.inMeet,
    canView: () => true,
    inRoomWith: (id) => st.room.has(id),
    nick: (id) => `P${id}`,
    selfId: () => st.self,
    ready: () => true,
    toast: (t) => st.toasts.push(t),
    changed: () => st.changed++,
    ...over,
  });
  return { st, share };
}

{
  const { st, share } = make();
  const l = link(2, "recvonly");
  st.links = [l];
  share.afterAnswer(l);
  ok(share.viewing && share.from === 2, "a live picture from someone in the room is shown");
  st.room.delete(2);
  share.tick(5000);
  ok(share.from === 0, "it clears when the presenter leaves the room");
  st.room.add(2);
  share.tick(9000);
  ok(share.from === 2, "a viewer that cleared finds the live picture again on the next tick");
  l.vtx.currentDirection = "inactive";
  share.afterAnswer(l);
  ok(share.from === 0, "an inactive video ends the picture");
}
{
  const { st, share } = make();
  const l = link(3, "recvonly");
  st.links = [l];
  st.inMeet = false;
  share.afterAnswer(l);
  ok(share.from === 0, "outside the meeting room nothing is shown");
}
{
  const { st, share } = make();
  share.from = -1;
  share.onTrack(link(2), { currentDirection: "recvonly", receiver: { track: {} } });
  ok(share.sharing, "two start together: the lower id (us, 1) keeps the wall");
  st.self = 9;
  share.stop = () => (share.from = 0);
  share.onTrack(link(2), { currentDirection: "recvonly", receiver: { track: {} } });
  ok(!share.sharing && st.toasts.length === 1, "the higher id gives way and says why");
}
{
  const { st, share } = make();
  const l = link(2, "recvonly");
  st.links = [l];
  share.from = -1;
  l.vsent = true;
  l.vtx.currentDirection = "recvonly";
  for (let i = 0; i < 3; i++) (l.vsent = true), share.afterAnswer(l);
  ok(l.vfail === 3 && st.toasts.length === 1, "a link that never takes our picture is given up after three tries, with one message");
  const n = link(2, "recvonly");
  n.vtx.currentDirection = null;
  n.vsent = true;
  share.afterAnswer(n);
  ok(n.vfail === 0 && n.vsent, "a negotiation that did not settle our video is not counted as a refusal");
  share.giveUp(link(2));
  share.reset();
  ok(share.from === 0, "reset ends a share");
}

{
  const calls = [];
  const { st, share } = make({ renegotiate: (id) => calls.push(id) });
  share.stream = { getVideoTracks: () => [{}], getTracks: () => [] };
  const l = link(2, "inactive");
  st.links = [l];
  share.from = -1;
  l.vsent = true;
  share.afterAnswer(l, true);
  ok(
    share.sharing && l.vsent && l.vtx.direction === "sendonly" && calls.length === 1,
    "rival offer on a reused video line: the lower id (us) offers the picture again",
  );
  st.self = 9;
  const l2 = link(2, "inactive");
  st.links = [l2];
  share.from = -1;
  l2.vsent = true;
  share.afterAnswer(l2, true);
  ok(!share.sharing && st.toasts.at(-1) === "P2 started presenting first.", "rival offer on a reused video line: the higher id steps down and says why");
  const l3 = link(2, "sendonly");
  const x = make();
  x.st.links = [l3];
  x.share.from = -1;
  l3.vsent = true;
  x.share.afterAnswer(l3, false);
  ok(x.share.sharing && x.st.toasts.length === 0 && l3.vfail === 0, "no rival offer: an answer that takes our picture does not end our share");
}
{
  // a room-mate whose client cannot show a screen is never sent video
  const { st, share } = make({ canView: () => false });
  const l = link(2);
  l.pc = {
    addTransceiver() {
      throw new Error("must not send");
    },
  };
  st.links = [l];
  share.from = -1;
  share.tick(5000);
  ok(!l.vsent && l.vfail === 0, "a link whose player did not announce screen support is skipped");
}

{
  const { st, share } = make();
  const l = link(2, "sendonly");
  l.vsent = true;
  st.links = [l, link(3, "inactive")];
  share.from = -1;
  ok(share.viewers === 1, "the sharer counts only the links that take the picture");
}

{
  const { st, share } = make();
  const l = link(2, "sendonly");
  let stopped = 0;
  l.vtx.stop = () => stopped++;
  st.links = [l];
  const theirs = { currentDirection: "recvonly", receiver: { track: {} }, mid: "1", stop: () => stopped++ };
  share.onTrack(l, theirs);
  ok(stopped === 1 && l.vtx === theirs, "after two shares at once, the video that was never agreed on is stopped");
  share.onTrack(l, { ...theirs, mid: "2" });
  ok(stopped === 1, "a video that was agreed on is left running");
}

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
