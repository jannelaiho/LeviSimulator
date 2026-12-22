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
