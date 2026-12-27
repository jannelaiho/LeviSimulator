/** The line under a conga. `led` is how many are in the line you lead, 0 when you follow; `eEnds` is whether E would end it now. */
export function congaHint(led: number, eEnds: boolean, touch: boolean): string {
  const line = led ? `Leading a conga (${led})` : "Conga!";
  if (touch) return `<i></i>${line} · <b>Kick</b> on the beat`;
  return `<i></i>${line} · <b>Space</b> on the kick · <b>${eEnds ? "E" : "Esc"}</b> ${led ? "stop" : "leave"}`;
}

export function shotSkiHint(host: boolean, free: number, touch: boolean): string {
  const line = host
    ? "Shot ski · waiting for the countdown…"
    : free > 0
      ? `Shot ski · ${free} free · others can join${touch ? "" : " with <b>E</b>"}`
      : "Shot ski · grip it…";
  return touch ? line : `${line} · <b>E</b> let go`;
}
