export type QuestHandler = (id: number, nick: string, op: string, data: unknown[]) => void;
export type ListenQuest = (qid: string, handler: QuestHandler) => () => void;

export class QuestListeners {
  private byId = new Map<string, readonly QuestHandler[]>();

  listen(qid: string, handler: QuestHandler): () => void {
    const own: QuestHandler = (id, nick, op, data) => handler(id, nick, op, data);
    this.byId.set(qid, [own, ...(this.byId.get(qid) ?? [])]);
    return () => {
      this.byId.set(
        qid,
        (this.byId.get(qid) ?? []).filter((h) => h !== own),
      );
    };
  }

  hear(id: number, nick: string, op: string, qid: string, data: unknown[]): void {
    const heard = this.byId.get(qid);
    if (heard) for (const h of heard) h(id, nick, op, data);
  }
}
