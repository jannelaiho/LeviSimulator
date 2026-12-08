/**
 * (prompt2) Desktop bottom prompt: say something new, then get out of the way.
 *
 * Contextual parts (a door, a counter, a car to steal, a person to talk to) show while they are relevant.
 * Standing controls (the state you are in: at the wheel "Get out / Bail out" + "Horn", on a lift, on the reindeer,
 * seated, in a conga, a drink or weapon in your hand: every Q label) move to the contextual side guide while it is
 * visible. This bottom-line fallback shows for SHOW_S when the state begins (FIRST_S the first time ever on this
 * device), then fades. Controls come back for RESHOW_S
 *   - once per state when its kind changes (Get out → Bail out; live numbers such as km/h or sips don't count)
 *   - when E / Q did nothing (press() returned false): the player is looking for the controls
 * The bottom line shows one part at a time: a contextual action wins over standing reminders, and standing reminders
 * use their order in the caller as priority. Keys keep working while hidden.
 * Touch is unchanged (the E plate / HANDS button always show their labels): main.ts uses this on desktop only.
 */

export interface PromptPart {
  /** stable id of the thing (action id, "lift:ff", "ride") */
  id: string;
  html: string;
  standing: boolean;
  /** ambient: available almost everywhere (scoop / roll a snowball on open snow): shown the first AMBIENT_FIRST times,
   *  then only once the player has stood still STILL_S (once per stop) */
  ambient?: boolean;
}

/** standing E actions (by id); others are recognised by STANDING_RE on their label */
const STANDING_E = new Set([
  "seat",
  "liftexit",
  "ride:off",
  "sled:off",
  "conga:leave",
  "conga:stop",
  "conga:stop:in",
  "crime:buskStop",
  "pee:busy",
  "sit:stand",
  "tours:husky",
  "shotski:leave",
]);
const STANDING_RE =
  /^(<b>[^<]*<\/b>:?\s*)*(Get out|Bail out|Jump out|Crawl out|Abandon the|Step (out|off|back)|Get off|Jump off|Get up|Stand up|Leave the|Stop the conga|Stop busking|Let go|Zip up|Give up)/i;

/** E actions that are available almost anywhere outdoors (open snow): ambient, see PromptPart */
const AMBIENT_E = new Set(["crime:snowball", "snowball:pack", "snowman:roll"]);
export const isAmbientE = (id: string): boolean => AMBIENT_E.has(id);
const AMBIENT_FIRST = 2;
const STILL_S = 1.5;

export function isStandingE(id: string, html: string): boolean {
  return STANDING_E.has(id) || STANDING_RE.test(html.replace(/^<b>E<\/b>:\s*/, ""));
}

export const SHOW_S = 4;
export const FIRST_S = 6;
export const RESHOW_S = 2.5;
/** gone this long = a new state the next time it appears */
const GAP_S = 1.5;
const SEEN_KEY = "levi.prompt.seen";

/** kind of a label: tags, numbers and (…) asides removed ("Bail out (19 km/h!)" → "bail out") */
const kindOf = (html: string): string =>
  html
    .replace(/<[^>]+>/g, "")
    .replace(/\([^)]*\)/g, "")
    .replace(/[\d.,/%€+-]+/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();

export class PromptFade {
  private st = new Map<string, { seen: number; until: number; kind: string; reshown: boolean; stop?: boolean }>();
  private ambientN = new Map<string, number>();
  private poked = -1e9;
  private seenEver: Set<string>;

  constructor() {
    let ids: string[] = [];
    try {
      ids = JSON.parse(localStorage.getItem(SEEN_KEY) ?? "[]");
    } catch {
      ids = [];
    }
    this.seenEver = new Set(Array.isArray(ids) ? ids : []);
  }

  /** E / Q did nothing: show the standing controls again for a moment. */
  poke(now = performance.now() / 1000): void {
    this.poked = now;
  }

  /** The prompt line to show now. */
  compose(parts: PromptPart[], now = performance.now() / 1000, still = 0): string {
    let contextual = "";
    let standing = "";
    for (const p of parts) {
      if (!p.html) continue;
      if (!p.standing) {
        if (!contextual) contextual = p.html;
        continue;
      }
      const kind = kindOf(p.html);
      let e = this.st.get(p.id);
      if (p.ambient) {
        // first few times like a standing control, then once per stop (moving again re-arms it)
        if (!e || now - e.seen > GAP_S) {
          const n = this.ambientN.get(p.id) ?? 0;
          this.ambientN.set(p.id, n + 1);
          e = { seen: now, until: n < AMBIENT_FIRST ? now + SHOW_S : 0, kind, reshown: true, stop: false };
          this.st.set(p.id, e);
        }
        e.seen = now;
        if (still < STILL_S) e.stop = false;
        else if (!e.stop) (e.stop = true), (e.until = Math.max(e.until, now + SHOW_S));
        if (!standing && (now < e.until || now - this.poked < RESHOW_S)) standing = p.html;
        continue;
      }
      if (!e || now - e.seen > GAP_S) {
        const first = !this.seenEver.has(p.id);
        if (first) this.remember(p.id);
        e = { seen: now, until: now + (first ? FIRST_S : SHOW_S), kind, reshown: false };
        this.st.set(p.id, e);
      } else if (kind !== e.kind) {
        if (!e.reshown) {
          e.reshown = true;
          e.until = Math.max(e.until, now + RESHOW_S);
        }
        e.kind = kind;
      }
      e.seen = now;
      if (!standing && (now < e.until || now - this.poked < RESHOW_S)) standing = p.html;
    }
    return contextual || standing;
  }

  private remember(id: string): void {
    this.seenEver.add(id);
    try {
      localStorage.setItem(SEEN_KEY, JSON.stringify([...this.seenEver].slice(-200)));
    } catch {
      /* private mode */
    }
  }
}
