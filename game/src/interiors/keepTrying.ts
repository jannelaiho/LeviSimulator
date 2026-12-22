/** Starts a load that is tried again until it works. Calling the returned function while it is under way changes nothing. */
export function keepTrying(load: () => Promise<unknown>, waitMs: number): () => void {
  let started = false;
  const attempt = (): void => {
    load().catch(() => setTimeout(attempt, waitMs));
  };
  return () => {
    if (started) return;
    started = true;
    attempt();
  };
}
