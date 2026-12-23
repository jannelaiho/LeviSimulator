import { BUILD } from "../telemetry/build";

const MAX = 400;

export function renderFeedback(root: HTMLElement): void {
  root.innerHTML = `<div class="rw"><span class="n">Tell us what you think. Anonymous.</span><button data-fb-open>Feedback</button></div>`;
  const open = root.querySelector<HTMLButtonElement>("[data-fb-open]")!;
  open.onclick = () => {
    let rating = 0;
    root.innerHTML = `<div class="fb-form"><div class="fb-stars" role="radiogroup" aria-label="Rating">${[1, 2, 3, 4, 5]
      .map((n) => `<button type="button" data-r="${n}" role="radio" aria-checked="false" aria-label="${n} of 5">☆</button>`)
      .join(
        "",
      )}</div><textarea maxlength="${MAX}" rows="3" placeholder="What is fun, broken or missing? (optional)" spellcheck="true"></textarea><div class="rw"><span class="n fb-note" role="status"></span><button data-fb-send class="off">Send</button></div></div>`;
    const stars = [...root.querySelectorAll<HTMLButtonElement>("[data-r]")];
    const send = root.querySelector<HTMLButtonElement>("[data-fb-send]")!;
    const text = root.querySelector<HTMLTextAreaElement>("textarea")!;
    const note = root.querySelector<HTMLElement>(".fb-note")!;
    stars[0].focus();
    for (const b of stars)
      b.onclick = () => {
        rating = Number(b.dataset.r);
        for (const s of stars) {
          const on = Number(s.dataset.r) <= rating;
          s.textContent = on ? "★" : "☆";
          s.setAttribute("aria-checked", String(Number(s.dataset.r) === rating));
        }
        send.classList.remove("off");
      };
    send.onclick = async () => {
      if (!rating) return void (note.textContent = "Pick a rating first.");
      send.disabled = true;
      note.textContent = "Sending…";
      const sent = await fetch("/api/feedback", {
        method: "POST",
        body: JSON.stringify({ r: rating, t: text.value.slice(0, MAX), v: BUILD }),
        headers: { "content-type": "text/plain" },
        credentials: "omit",
        referrerPolicy: "no-referrer",
        keepalive: true,
        signal: AbortSignal.timeout(15_000),
      }).then(
        (r) => r.ok,
        () => false,
      );
      if (!sent) {
        send.disabled = false;
        note.textContent = "Not sent: the server didn't take it. Try again later.";
        return;
      }
      root.innerHTML = `<div class="rw"><span class="n" role="status" tabindex="-1">Thanks! Sent anonymously.</span></div>`;
      root.querySelector<HTMLElement>(".n")!.focus();
    };
  };
}
