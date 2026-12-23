import { buildArt } from "./art.mjs";

const out = await buildArt({ contents: `export { QuestListeners } from "./src/net/questListeners.ts";` });
const { QuestListeners } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

/** The part of Net that quest messages go through: listenQuest and onMute as features call them, hearQuest to play the server. */
export const questNet = () => {
  const q = new QuestListeners();
  return {
    sendCatchUp(...m) {
      return this.sendQuest(...m);
    },
    onMute() {},
    listenQuest: (qid, handler) => q.listen(qid, handler),
    hearQuest: (id, nick, op, qid, data) => q.hear(id, nick, op, qid, data),
  };
};
