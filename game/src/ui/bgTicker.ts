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
    return () => undefined;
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
