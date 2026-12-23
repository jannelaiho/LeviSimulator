const lockName = (id: string): string => `levi.playing.${id}`;

/** The browser drops the lock by itself when the tab closes or crashes. */
export function tellTabsPlaying(id: string): () => void {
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
