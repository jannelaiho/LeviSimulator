/**
 * (bgtick) Keeps the game running while the tab is hidden, minimised or covered.
 *
 * Browsers stop requestAnimationFrame in hidden tabs and throttle main-thread timers to about 1/s, or 1/min after a
 * while. Timers inside a dedicated Worker are not throttled like that, so a tiny inline worker posts a tick every
 * `ms` and the main loop runs a sim-only frame (no rendering) for each one while the page is hidden.
 */
export function startBackgroundTicker(onTick: () => void, ms = 100): () => void {
  if (typeof Worker === "undefined" || typeof Blob === "undefined") return () => undefined;
  let worker: Worker | null = null;
  let url = "";
  try {
    url = URL.createObjectURL(
      new Blob([`let t=null;onmessage=(e)=>{clearInterval(t);t=e.data>0?setInterval(()=>postMessage(0),e.data):null;};`], { type: "text/javascript" }),
    );
    worker = new Worker(url);
  } catch {
    if (url) URL.revokeObjectURL(url);
    return () => undefined; // CSP or old browser: fall back to the normal (paused-when-hidden) behaviour
  }
  const w = worker;
  w.onmessage = () => {
    if (document.hidden) onTick();
  };
  const sync = () => w.postMessage(document.hidden ? ms : 0);
  document.addEventListener("visibilitychange", sync);
  sync();
  return () => {
    document.removeEventListener("visibilitychange", sync);
    w.terminate();
    URL.revokeObjectURL(url);
  };
}
