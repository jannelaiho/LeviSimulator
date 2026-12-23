const lockName = (id: string): string => `levi.playing.${id}`;
export const TAB_KEY = "levi.playing.tab.";
const ASK_WAIT_MS = 2000;
const STORAGE_LAG_MS = 100;
const RECHECK_MS = 500;

interface Word {
  ask?: string;
  taken?: string;
}

const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

function openLine(): BroadcastChannel | null {
  try {
    return new BroadcastChannel("levi.tabs");
  } catch (e) {
    console.warn("[profiles] this tab cannot talk to the others", e);
    return null;
  }
}

function readTab(id: string): string | null {
  try {
    return localStorage.getItem(TAB_KEY + id);
  } catch {
    return null;
  }
}

/** The browser drops the lock by itself when the tab closes or crashes. */
function tellTabsPlaying(id: string): () => void {
  let release = (): void => {};
  const over = new Promise<void>((r) => (release = r));
  navigator.locks?.request(lockName(id), { mode: "shared" }, () => over).catch((e) => console.warn("[profiles] other tabs cannot see who is played here", e));
  return release;
}

export async function playedInSomeTab(id: string): Promise<boolean> {
  try {
    const { held } = (await navigator.locks?.query()) ?? {};
    return !!held?.some((l) => l.name === lockName(id));
  } catch (e) {
    console.warn("[profiles] cannot see who is played in other tabs", e);
    return false;
  }
}

/** A tab that is asleep, or runs an older version, does not answer: the player is not kept waiting for it. */
export async function askTabsToLeave(id: string): Promise<void> {
  if (!(await playedInSomeTab(id))) return;
  const line = openLine();
  if (!line) return;
  line.postMessage({ ask: id } satisfies Word);
  for (const end = Date.now() + ASK_WAIT_MS; Date.now() < end && (await playedInSomeTab(id)); ) await wait(50);
  line.close();
  await wait(STORAGE_LAG_MS);
}

/** This tab's hold on the character it plays, until another tab starts the same one. */
export class TabSeat {
  private readonly holder: string | null;
  private readonly release: () => void;
  private readonly line = openLine();
  private left = false;

  constructor(
    private readonly id: string,
    private readonly on: { asked(): void; lost(): void },
  ) {
    try {
      localStorage.setItem(TAB_KEY + id, Math.random().toString(36).slice(2) + Date.now().toString(36));
    } catch {}
    // full storage may have refused the line above: then whoever is written there is no newer tab
    this.holder = readTab(id);
    this.release = tellTabsPlaying(id);
    if (this.line) {
      this.line.onmessage = ({ data }: MessageEvent<Word>) => {
        if (data?.ask === id) this.on.asked();
        if (data?.taken !== id) return;
        this.look();
        // the message can overtake the other tab's write
        setTimeout(this.look, RECHECK_MS);
      };
      this.line.postMessage({ taken: id } satisfies Word);
    }
    globalThis.document?.addEventListener?.("visibilitychange", this.look);
  }

  get mine(): boolean {
    const now = readTab(this.id);
    return now === null || now === this.holder;
  }

  private readonly look = (): void => {
    if (!this.left && !this.mine) this.on.lost();
  };

  /** What is written stays, so that a tab that slept through all this knows it was not the last one to play. */
  leave(): void {
    this.left = true;
    this.release();
    this.line?.close();
    globalThis.document?.removeEventListener?.("visibilitychange", this.look);
  }
}
