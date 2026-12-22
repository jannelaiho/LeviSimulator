import type { AppContext } from "../features/context";
import type { SimState } from "../sim/types";
import { type HutAct, type HutReply, readableHut } from "./proto";
import { ownReply } from "./rules";

const STALE_MS = 60_000;
const NEWS_AGE_MS = 60 * 60_000;
const RETRY_MS = 20_000;
const SAME_FIRE_MS = 4000;

/** The hut as the server last told it. Without a server the player has a hut of their own, kept in the save. */
export class HutClient {
  private reply: HutReply | null = null;
  private who = "";
  private readAt = 0;
  private askedAt = 0;
  private gone = false;
  private reading = false;
  private acting = false;

  constructor(
    private readonly ctx: AppContext,
    private readonly day: () => number,
    private readonly heard: (r: HutReply) => void,
  ) {}

  private me(): string {
    const p = this.ctx.get("profiles");
    return (p.playing ?? p.store.active)?.id ?? "";
  }

  get busy(): boolean {
    return this.acting;
  }

  shared(): boolean {
    const { link } = this.ctx.get("scores");
    return !this.gone && link.online() && link.uploads;
  }

  /** What to show now; null while the shared hut has not answered yet. */
  now(s: SimState): HutReply | null {
    if (!this.shared()) return ownReply(s, this.day(), this.ctx.get("scores").link.nick());
    return this.who === this.me() ? this.reply : null;
  }

  /** The last answer about this character, for the main menu. */
  known(): HutReply | null {
    return this.who === this.me() ? this.reply : null;
  }

  /** For the main menu, where the player is not connected to a room yet. */
  readNews(): Promise<void> {
    return this.read(NEWS_AGE_MS, false);
  }

  async read(maxAgeMs = STALE_MS, connected = true): Promise<void> {
    const { link } = this.ctx.get("scores");
    const who = this.me();
    const at = Date.now();
    if (this.reading || this.acting || this.gone || (connected && !link.online())) return;
    if (who === this.who && this.reply && at - this.readAt < maxAgeMs) return;
    if (!this.reply && who === this.who && at - this.askedAt < RETRY_MS) return;
    if (who !== this.who) this.reply = null;
    this.who = who;
    this.askedAt = at;
    this.reading = true;
    try {
      const r = await link.call<HutReply>("GET", "/hut", undefined, { c: who });
      if (this.who !== who || this.acting) return;
      if (r && "status" in r && r.status === 404) this.gone = true;
      if (readableHut(r)) this.keep(r, who);
      else this.readAt = at - maxAgeMs + RETRY_MS;
    } finally {
      this.reading = false;
    }
  }

  /** Null when the server did not answer: nothing is then known to have happened. */
  async act(act: HutAct): Promise<HutReply | null> {
    if (this.acting) return null;
    const { link } = this.ctx.get("scores");
    const who = this.me();
    this.acting = true;
    try {
      const r = await link.call<HutReply>("POST", "/hut", { ...act, nick: link.nick() }, { c: who });
      if (!readableHut(r) || who !== this.me()) return null;
      this.keep(r, who);
      return r;
    } finally {
      this.acting = false;
    }
  }

  private keep(r: HutReply, who: string): void {
    this.who = who;
    this.reply = r;
    this.readAt = Date.now();
    this.heard(r);
  }

  /** Seconds the shared stove still burns, or null when the save already agrees. */
  fireChange(r: HutReply, s: SimState): number | null {
    const have = (s.hut?.fire ?? 0) * 1000;
    return Math.abs(have - r.fire) < SAME_FIRE_MS && have > 0 === r.fire > 0 ? null : r.fire / 1000;
  }
}
