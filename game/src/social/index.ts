/**
 * (social) "Do it together": nudges players who are online at the same time towards each other.
 *
 *   suggestions   one understated HUD line ("Kalle is at Hullu Poro · U go · K skip") built from real state:
 *                 the other players' mode / interior / activity, happenings, time of day. Long cooldowns, so
 *                 it never spams (one line every few minutes at most, each idea only once in a while).
 *   invitations   a player invites one player / everyone to an activity (server-validated "v" / "y" messages,
 *                 src/net/protocol.ts); the invitee gets the same line with accept / decline. Accepting points
 *                 the events arrow + a cyan beacon at the meeting point (EventSystem.socialTarget).
 *   phone         WhatsSnow shows a "Together" list: what everyone is doing, Go (arrow) / Invite buttons.
 *
 * Silent in single player / with nobody else online (NPC invitations live elsewhere).
 *
 * API for activities (keep it tiny):
 *   social.offer(act, x, z, interior?, { label, need, to })   invite now (to = player id, 0 / omitted = everyone)
 *   social.propose(act, x, z, interior?, opts)                 ask the local player first ("invite the others? U")
 *   social.addHint(fn)                                         extra text / score for a suggestion about a player,
 *                                                              e.g. "a shot ski needs 4" for someone in a bar
 * main.ts: construct after the phone; onKey() in controls.onPress; update() every frame.
 */
import type { Command, SimState } from "../sim";
import { hourOfDay } from "../sim";
import { driveOf, taxiFee } from "../sim/vehicle";
import type { World } from "../types";
import type { Net } from "../net";
import type { WireInvite } from "../net/protocol";
import { F, INVITE_ALL_MS, INVITE_MIN_MS } from "../net/protocol";
import type { EventSystem } from "../events";
import { livePos } from "../events/rules";
import { mmToClock } from "../events/schedule";
import type { InteriorSystem } from "../interiors";
import { escapeHtml } from "../ui/hud";
import { audio } from "../audio";
import type { Meetup, MeetDest } from "./meetup"; // (meetup)
import { BEAM_FEE } from "./meetup"; // (meetup)

/** Activities on the wire (any [a-z]{2,12} is accepted; unknown ones show as a generic meet-up). */
export const ACTS: Record<string, { icon: string; name: string; follow?: boolean }> = {
  meet: { icon: "📍", name: "meet up" },
  shotski: { icon: "🥃", name: "a shot ski" },
  race: { icon: "🏁", name: "a race to the bottom" },
  molkky: { icon: "🪵", name: "mölkky" },
  darts: { icon: "🎯", name: "darts" },
  arm: { icon: "💪", name: "arm wrestling" },
  sauna: { icon: "🧖", name: "the sauna" },
  ski: { icon: "⛷️", name: "a run together", follow: true },
  gondola: { icon: "🚡", name: "the gondola" },
  karaoke: { icon: "🎤", name: "karaoke" },
  icefish: { icon: "🎣", name: "ice fishing" },
  event: { icon: "⭐", name: "the happening" },
  dance: { icon: "🪩", name: "dancing" },
};

/** What a remote player is up to (as far as their wire state tells). */
export interface Doing {
  id: number;
  nick: string;
  act: string;
  /** "at Hullu Poro", "skiing Black 1", "on the Gondola" */
  what: string;
  /** meeting point (world m; indoors: the venue door) */
  x: number;
  z: number;
  interior: string;
  venueKind: string;
  venueName: string;
  /** players with the same key are doing the same thing together */
  group: string;
  /** they move: the arrow follows them */
  moving: boolean;
  /** lift top / piste bottom etc. when that is the better place to meet */
  meet?: { x: number; z: number; label: string };
}

export interface SocialOffer {
  label?: string;
  need?: number;
  to?: number;
  /** no "sent" / "wait" toasts (automatic offers from activities) */
  quiet?: boolean;
}

export interface SocialHint {
  /** appended after an em dash ("a shot ski needs 4") */
  tail?: string;
  /** extra score (0..3) */
  score?: number;
  /** activity to use if the player accepts (default: the one we inferred) */
  act?: string;
}

export interface SocialOptions {
  hudRoot: HTMLElement;
  world: World;
  net: Net;
  events: EventSystem;
  interiors: InteriorSystem;
  commands: Command[];
  getState: () => SimState;
  toast: (text: string, kind?: "info" | "good" | "bad") => void;
  /** outdoor activity spots (mölkky court, ice-fishing hut) */
  spots?: () => { act: string; x: number; z: number; r: number; label: string; title: string }[];
  /** a minigame has the keyboard (don't nag) */
  busy?: () => boolean;
  /**
   * Another part of the game uses this key here right now (B brushes the car you stand at, K is the car radio): a
   * meet-up line then leaves the key alone, because it can appear at any moment, unasked, while the player is using
   * it. Other lines keep K as they always had it, so an invite at the wheel can still be declined or muted.
   */
  keyBusy?: (code: string) => boolean;
  /** close the phone (after "Go") */
  closePhone?: () => void;
  /**
   * The local player's current group activity, if any (e.g. a shot ski round: { act: "shotski", open: still
   * gathering with free slots }). Invites for that act are dropped once you're in it (joined another way), and
   * your own open invites for it are withdrawn once it is no longer open (slots filled / round over).
   */
  activity?: (s: SimState) => { act: string; open: boolean } | null;
}

interface Line {
  kind: "sugg" | "invite" | "propose" | "taxi" | "meet"; // (meetup) meet = taxi / beam there
  key: string;
  html: string;
  until: number;
  ids: number[];
  // where accepting takes you
  target?: Target;
  // invites
  from?: number;
  fromNick?: string;
  // propose
  offer?: { act: string; x: number; z: number; interior: string; label: string; need: number };
  meet?: MeetDest; // (meetup)
  keys?: string; // (meetup) keycaps override
  /** a paid beam asked for once: a second B before this time (s) confirms it */
  beamAsk?: number;
}

interface Target {
  label: string;
  icon: string;
  x: number;
  z: number;
  interior: string;
  follow: number;
  until: number;
}

interface Invite {
  from: number;
  nick: string;
  act: string;
  x: number;
  z: number;
  interior: string;
  label: string;
  need: number;
  until: number;
}

const CSS = `
.so-line{position:absolute;left:50%;bottom:124px;transform:translateX(-50%);max-width:min(760px,90vw);display:none;align-items:center;gap:10px;padding:5px 10px 4px 9px;
  background:var(--plate);font:500 13px/18px var(--f-body);color:var(--paper);white-space:nowrap;pointer-events:none;opacity:0;transition:opacity .35s}
.so-line.show{display:flex}
.so-line.vis{opacity:1}
.so-line .sq{flex:none;width:8px;height:8px;background:var(--muted)}
.so-line.invite .sq,.so-line.taxi .sq,.so-line.meet .sq{background:#3fd8ff}
.so-line.propose .sq{background:var(--good)}
.so-line .t{overflow:hidden;text-overflow:ellipsis}
.so-line .t em{font-style:normal;color:var(--muted)}
.so-line .k{flex:none;font:600 12px/1 var(--f-display);letter-spacing:.08em;text-transform:uppercase;color:var(--muted)}
.so-line .k b{display:inline-block;min-width:16px;margin-right:4px;padding:2px 4px 0;box-sizing:border-box;background:var(--paper);color:var(--ink);border-radius:2px;font:700 13px/14px var(--f-display);text-align:center}
html.touch .so-line{gap:12px;padding:6px 8px 6px 10px}
html.touch .so-line .k b{pointer-events:auto;min-width:52px;padding:10px 8px 8px;font-size:18px;line-height:20px;margin-right:6px}
.ph-tg{display:flex;align-items:center;gap:6px;padding:5px 4px;border-bottom:1px solid rgba(28,36,24,.25)}
.ph-tg .n{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ph-tg .m{opacity:.75;font-size:11.5px}
.ph-tg .ph-btn{padding:5px 7px 3px;font-size:13px}
.ph-tg:has(+ .ph-tg.mt){border-bottom:0}
.ph-tg.mt{padding:0 4px 5px} /* (meetup) taxi / beam row under a Together row */
html.phone .so-line.meet{max-width:470px} /* three keys: end left of the thumb buttons (the line is zoomed to .66 on phones) */
`;

/** a first B on a meet line asks; a second B within this many seconds beams (and pays) */
const BEAM_ASK_S = 5;

/** Tunable timings (seconds). Tests shorten them via social.tune(). */
const T = {
  /** quiet period after other players appear */
  first: 40,
  /** between two lines */
  gap: 150,
  /** after K (skip) */
  skipGap: 300,
  /** after U (go) */
  goGap: 240,
  /** a suggestion stays up this long */
  show: 16,
  /** an invite stays up this long */
  invite: 30,
  /** the same idea comes back after (s) */
  keyCool: 900,
  /** the same player is suggested again after (s) */
  personCool: 300,
  /** "invite the others?" for the same activity after (s) */
  proposeCool: 720,
  /** stand at an activity this long before "invite the others?" */
  dwell: 5,
  /** an accepted target lasts */
  target: 480,
};

const now = () => performance.now() / 1000;
const km = (d: number) => (d < 1000 ? `${Math.round(d / 10) * 10} m` : `${(d / 1000).toFixed(1)} km`);
const names = (ns: string[]) => (ns.length <= 2 ? ns.join(" and ") : `${ns.slice(0, 2).join(", ")} and ${ns.length - 2} more`);
const are = (n: number) => (n > 1 ? "are" : "is");

export class SocialSystem {
  private el: HTMLDivElement;
  private line: Line | null = null;
  private target: Target | null = null;
  private invites: Invite[] = [];
  private hints: ((d: Doing) => SocialHint | null)[] = [];
  /** time when other players were first seen (0 = nobody online) */
  private companySince = 0;
  /** no new suggestion / proposal before this time */
  private quietUntil = 0;
  private keyT = new Map<string, number>();
  private personT = new Map<number, number>();
  private muted = new Map<number, number>();
  private dwell = { act: "", t: 0 };
  private lastInviteT = -1e9;
  private lastInviteAllT = -1e9;
  private paintT = 0;
  private html = "";
  private blocked = false;
  /** sent invites waiting for answers (id -> label), for the inviter's toasts */
  private pendingAnswers = new Map<number, string>();
  /** my open invites: act -> { sent (s), seen = the activity hook has reported this act since } */
  private outgoing = new Map<string, { t: number; seen: boolean }>();
  /** tests: last suggestion texts (plain) */
  readonly log: string[] = [];
  /** (meetup) taxi / beam to the player a prompt points at (src/social/meetup.ts); null = flag off */
  meetup: Meetup | null = null;

  constructor(private o: SocialOptions) {
    if (!document.getElementById("so-css")) {
      const st = document.createElement("style");
      st.id = "so-css";
      st.textContent = CSS;
      document.head.append(st);
    }
    this.el = document.createElement("div");
    this.el.className = "so-line";
    o.hudRoot.append(this.el);
    o.net.onInvite = (id, nick, inv) => this.receive(id, nick, inv);
    o.net.onInviteAnswer = (id, nick, ok) => this.answered(id, nick, ok);
    o.net.onInviteWithdrawn = (id, act) => this.dropInvites((q) => q.from === id && q.act === act);
    const ping0 = o.net.onPing; // (meetup) events set it first: chain
    o.net.onPing = (id, nick, x, z, label) => (ping0?.(id, nick, x, z, label), this.meetPing(id, nick, x, z, label)); // (meetup)
  }

  // ------------------------------------------------------------------ public API

  /** Shorten / change the timings (tests). */
  tune(t: Partial<typeof T>): void {
    Object.assign(T, t);
  }

  /** Extra text / score for suggestions about a player (e.g. the shot ski: "a shot ski needs 4" in bars). */
  addHint(fn: (d: Doing) => SocialHint | null): void {
    this.hints.push(fn);
  }

  /** Other players online right now (0 = solo). */
  get others(): number {
    return this.o.net.client.isOnline ? this.o.net.remotes.map.size : 0;
  }

  /**
   * Invite everyone (or opts.to) to `act` at x/z (metres; interior = the venue's interior id, then x/z should be its
   * door). False when offline / nobody else is here / rate-limited (a toast says why for the latter).
   */
  offer(act: string, x: number, z: number, interior = "", opts: SocialOffer = {}): boolean {
    if (!this.others) return false;
    const a0 = /^[a-z]{2,12}$/.test(act) ? act : "meet";
    if (opts.need === 0 && this.outgoing.has(a0)) return (this.withdraw(a0), false); // slots filled
    const t = performance.now();
    const to = opts.to ?? 0;
    const wait = Math.max(INVITE_MIN_MS - (t - this.lastInviteT), to ? 0 : INVITE_ALL_MS - (t - this.lastInviteAllT));
    if (wait > 0) {
      if (!opts.quiet) this.o.toast(`Invite sent a moment ago. Again in ${Math.ceil(wait / 1000)} s.`, "info");
      return false;
    }
    const a = /^[a-z]{2,12}$/.test(act) ? act : "meet";
    const label = (opts.label ?? this.placeName(x, z, interior, a)).slice(0, 40);
    if (!this.o.net.sendInvite(to, a, x, z, interior, label, opts.need ?? 0)) return false;
    this.lastInviteT = t;
    if (!to) this.lastInviteAllT = t;
    this.outgoing.set(a, { t: now(), seen: false });
    const who = to
      ? (this.o.net.remotes.map.get(to)?.nick ?? "them")
      : this.others === 1
        ? [...this.o.net.remotes.map.values()][0].nick
        : `the ${this.others} others online`;
    if (!opts.quiet) this.o.toast(`Invited ${who}: ${label}.`, "good");
    if (to) this.pendingAnswers.set(to, label);
    else for (const id of this.o.net.remotes.map.keys()) this.pendingAnswers.set(id, label);
    return true;
  }

  /** Withdraw my open invites for `act` (the invite line disappears on the others' screens). */
  withdraw(act: string): void {
    if (!this.outgoing.delete(act)) return;
    this.o.net.withdrawInvite(act);
  }

  /** Drop received invites (all, or for one act), e.g. after joining that activity another way. */
  clearInvites(act?: string): void {
    this.dropInvites((q) => !act || q.act === act);
  }

  private dropInvites(f: (q: Invite) => boolean): void {
    const gone = this.invites.filter(f);
    if (!gone.length) return;
    this.invites = this.invites.filter((q) => !f(q));
    const l = this.line;
    if (l?.kind === "invite" && gone.some((q) => q.from === l.from)) this.line = null;
  }

  /** Withdraw / drop invites that no longer apply (every frame while online). */
  private housekeeping(s: SimState, t: number): void {
    const a = this.o.activity?.(s) ?? null;
    // received: I'm already in that activity, or standing at the meeting point
    if (this.invites.length) {
      const p = s.player;
      const myVenue = s.interior ? s.interior.id.split(":")[0] : "";
      this.dropInvites(
        (q) =>
          (a !== null && a.act === q.act) ||
          (q.interior ? !!myVenue && q.interior.split(":")[0] === myVenue : !s.interior && Math.hypot(q.x - p.x, q.z - p.z) < 12),
      );
    }
    // sent: withdraw once the activity the hook reported is over or full; forget old ones
    for (const [act, o] of this.outgoing) {
      if (a?.act === act) {
        o.seen = true;
        if (!a.open) this.withdraw(act);
      } else if (o.seen) this.withdraw(act);
      else if (t - o.t > 90) this.outgoing.delete(act);
    }
  }

  /** Ask the local player "invite the others to …?" (U sends it). False when solo / something else is showing. */
  propose(act: string, x: number, z: number, interior = "", opts: SocialOffer = {}): boolean {
    if (!this.others || (this.line && this.line.kind !== "sugg")) return false;
    const label = (opts.label ?? this.placeName(x, z, interior, act)).slice(0, 40);
    const n = this.others;
    const offer = { act, x, z, interior, label, need: opts.need ?? 0 };
    this.show({
      kind: "propose",
      key: `propose:${act}`,
      html: `${escapeHtml(label)}<em> · invite ${n === 1 ? escapeHtml([...this.o.net.remotes.map.values()][0].nick) : `the ${n} others online`}?</em>`,
      until: now() + T.show,
      ids: [],
      offer,
    });
    this.keyT.set(`propose:${act}`, now());
    return true;
  }

  /** What everyone else is doing (phone list, tests). */
  doings(): Doing[] {
    const out: Doing[] = [];
    if (!this.o.net.client.isOnline) return out;
    const s = this.o.getState();
    for (const r of this.o.net.remotes.map.values()) {
      const d = this.describe(r.id, r.nick, r.cur, s);
      if (d) out.push(d);
    }
    return out;
  }

  /** Point the arrow at a player (phone "Go"). */
  goTo(id: number): void {
    const d = this.doings().find((q) => q.id === id);
    if (!d) return;
    this.setTarget({ label: d.nick, icon: "👥", x: d.x, z: d.z, interior: d.interior, follow: d.moving ? d.id : 0, until: now() + T.target });
    this.o.toast(`Arrow → ${d.nick} (${d.what}).`, "info");
    this.o.closePhone?.();
  }

  /** The local player's current "come join me" invite (phone button). */
  myOffer(s: SimState): { act: string; x: number; z: number; interior: string; label: string; need: number } {
    return this.context(s, true) ?? { act: "meet", ...this.here(s), need: 0 };
  }

  // ------------------------------------------------------------------ keys

  /** U = go / accept / invite, K = skip / decline (Shift+K on an invite: mute that player for 10 min). */
  onKey(code: string, e: KeyboardEvent, blocked: boolean): boolean {
    const l = this.line;
    if (!l || blocked || (code !== "KeyU" && code !== "KeyK" && !(code === "KeyB" && l.kind === "meet"))) return false;
    if (l.kind === "meet" && this.o.keyBusy?.(code)) return false;
    if (e.repeat) return true;
    const s = this.o.getState();
    if (l.kind === "meet" && code !== "KeyK") return (this.meetGo(l, code === "KeyB" ? "beam" : "taxi"), true); // (meetup)
    if (code === "KeyU") this.accept(l, s);
    else {
      if (l.kind === "invite" && l.from) {
        this.o.net.answerInvite(l.from, false);
        if (e.shiftKey) {
          this.muted.set(l.from, now() + 600);
          this.o.toast(`Muted invites from ${l.fromNick} for 10 minutes.`, "info");
        }
        this.invites = this.invites.filter((q) => q.from !== l.from);
      }
      this.hide(l.kind === "taxi" || l.kind === "meet" ? T.goGap : T.skipGap); // (meetup) meet
    }
    return true;
  }

  private accept(l: Line, s: SimState): void {
    if (l.kind === "propose" && l.offer) {
      const f = l.offer;
      this.offer(f.act, f.x, f.z, f.interior, { label: f.label, need: f.need });
      return this.hide(T.goGap);
    }
    if (l.kind === "taxi" && l.target) {
      const t = l.target;
      this.o.commands.push({ type: "drive", cmd: { a: "callTaxi", name: t.label, x: t.x, z: t.z } });
      return this.hide(T.goGap);
    }
    if (l.kind === "invite" && l.from) {
      this.o.net.answerInvite(l.from, true);
      this.invites = this.invites.filter((q) => q.from !== l.from);
    }
    if (l.target) {
      this.setTarget(l.target);
      const p = s.player;
      const d = Math.hypot(l.target.x - p.x, l.target.z - p.z);
      if (
        this.meetup &&
        (l.kind === "sugg" || l.kind === "invite") &&
        this.showMeet(
          { label: l.target.label, follow: l.target.follow, who: l.ids, x: l.target.x, z: l.target.z, interior: l.target.interior },
          `Arrow set → ${l.target.label}, ${km(d)}`,
          "walk",
        )
      )
        return; // (meetup)
      const canTaxi = !s.interior && (p.mode === "walk" || p.mode === "ski") && !driveOf(s).taxi;
      if (d > 700 && canTaxi) {
        // far away on foot: offer a taxi as the follow-up line (U again)
        const fee = taxiFee(s, p.x, p.z, l.target.x, l.target.z);
        this.line = null;
        this.show({
          kind: "taxi",
          key: "taxi",
          html: `Arrow set → ${escapeHtml(l.target.label)}, ${km(d)}<em> · taxi there for €${fee}?</em>`,
          until: now() + 10,
          ids: [],
          target: l.target,
        });
        return;
      }
      this.o.toast(`Arrow → ${l.target.label} (${km(d)}). Follow the cyan beacon.`, "info");
    }
    this.hide(T.goGap);
  }

  // ------------------------------------------------------------------ (meetup) taxi / beam there

  /** (meetup) A "taxi or beam there?" line for dest (U taxi · B beam · K no). False = neither is possible / flag off. */
  private showMeet(dest: MeetDest, head: string, no: string): boolean {
    const m = this.meetup;
    if (!m) return false;
    const plan = m.plan(dest, this.o.getState());
    if (!plan.taxi && !plan.beam) return false;
    // the prices sit on the keys: on a phone the text is cut short, the keys never are
    const keys = `${plan.taxi ? `<span class="k"><b>U</b>taxi €${plan.taxi.fee}</span>` : ""}${plan.beam ? `<span class="k"><b>B</b>beam €${BEAM_FEE}</span>` : ""}<span class="k"><b>K</b>${no}</span>`;
    const note = m.offerNote(plan);
    this.line = null;
    this.show({
      kind: "meet",
      key: "meet",
      html: `${escapeHtml(head)}${note ? `<em> · ${escapeHtml(note)}</em>` : ""}`,
      until: now() + 12,
      ids: dest.who,
      meet: dest,
      keys,
    });
    return true;
  }

  /** (meetup) U / B on a meet line (or a phone button). */
  private meetGo(l: Line, kind: "taxi" | "beam"): void {
    const m = this.meetup;
    if (!m || !l.meet) return;
    // the beam is paid at once and cannot be undone: the first B only asks, a second B within BEAM_ASK_S pays
    if (kind === "beam" && !((l.beamAsk ?? 0) > now())) {
      const plan = m.plan(l.meet, this.o.getState());
      if (!plan.beam) return void m.go("beam", l.meet);
      l.beamAsk = now() + BEAM_ASK_S;
      l.until = Math.max(l.until, l.beamAsk);
      l.html = `Beam next to ${escapeHtml(m.nickOf(l.meet))} for €${BEAM_FEE}?<em> · B again to go</em>`;
      l.keys = `<span class="k"><b>B</b>beam €${BEAM_FEE}</span><span class="k"><b>K</b>no</span>`;
      this.paintT = 0;
      return;
    }
    if (!m.go(kind, l.meet)) return;
    if (kind === "beam") this.target = null; // already there: no "you made it" on top
    this.hide(T.goGap);
  }

  /** (meetup) Someone's "meet me here" ping: offer the ride / beam to the spot (only over a plain suggestion). */
  private meetPing(id: number, nick: string, x: number, z: number, label: string): void {
    if (!this.meetup || id === this.o.net.selfId || !this.others || this.blocked || (this.line && this.line.kind !== "sugg")) return;
    // muted with Shift+K: their pings offer no trip either, as their invites show no line
    if ((this.muted.get(id) ?? 0) > now()) return;
    const p = this.o.getState().player;
    this.showMeet({ label: nick, follow: 0, who: [id], x, z, interior: "" }, `${nick}: meet me at ${label}, ${km(Math.hypot(x - p.x, z - p.z))}`, "no");
  }

  // ------------------------------------------------------------------ net

  private receive(id: number, nick: string, inv: WireInvite): void {
    if ((this.muted.get(id) ?? 0) > now()) return;
    this.meetup?.invitedBy(nick);
    this.invites = this.invites.filter((q) => q.from !== id);
    this.invites.push({
      from: id,
      nick,
      act: inv.act,
      x: inv.x / 100,
      z: inv.z / 100,
      interior: inv.interior,
      label: inv.label || "here",
      need: inv.need,
      until: now() + T.invite,
    });
    if (this.invites.length > 3) this.invites.shift();
    const a = ACTS[inv.act] ?? ACTS.meet;
    this.o.net.chat.line("sys", `${nick} invites you: ${inv.label || a.name}${inv.need ? ` (${inv.need} more needed)` : ""}.`);
    audio.play("jingle", null, { bus: "ui", gain: 0.35 });
    if (this.line && this.line.kind !== "invite") this.line = null; // invites beat suggestions
  }

  private answered(id: number, nick: string, ok: boolean): void {
    const label = this.pendingAnswers.get(id);
    if (label === undefined) return;
    this.pendingAnswers.delete(id);
    // "can't right now": no taxi / beam to them for a while
    if (!ok) this.meetup?.notNow(nick);
    this.o.toast(ok ? `${nick} is on the way: ${label}.` : `${nick} can't right now.`, ok ? "good" : "info");
  }

  // ------------------------------------------------------------------ frame

  /** Every frame. blocked = an overlay / the phone / the map is open; playing = in the game (not the title). */
  update(dt: number, s: SimState, playing: boolean, blocked: boolean): void {
    const t = now();
    this.blocked = blocked || !playing;
    this.trackTarget(s, t);
    this.meetup?.update(s); // (meetup) booked taxi follows them / refund
    const n = this.others;
    if (!n) {
      // solo: completely silent
      this.companySince = 0;
      this.invites.length = 0;
      if (this.line) this.hide(0);
      this.paint(dt);
      return;
    }
    if (!this.companySince) this.companySince = t;
    this.housekeeping(s, t);
    this.invites = this.invites.filter((q) => q.until > t && this.o.net.remotes.map.has(q.from));
    if (this.line && (this.line.until < t || (this.line.kind === "invite" && !this.invites.some((q) => q.from === this.line!.from)))) {
      this.hide(this.line.kind === "invite" ? 20 : T.gap);
    }
    if (!this.line && this.invites.length && !this.blocked) this.showInvite(this.invites[this.invites.length - 1], s);
    if (!this.line && !this.blocked && playing && t >= this.quietUntil && t - this.companySince >= T.first && !s.blackout && !this.o.busy?.()) {
      const prop = this.proposal(s, t, dt);
      if (prop) this.propose(prop.act, prop.x, prop.z, prop.interior, { label: prop.label, need: prop.need });
      else this.suggest(s, t);
    }
    this.paint(dt);
  }

  private showInvite(q: Invite, s: SimState): void {
    const a = ACTS[q.act] ?? ACTS.meet;
    const p = s.player;
    const door = q.interior ? this.o.interiors.interiorWorld(q.interior)?.door : null;
    const x = door ? door.x : q.x,
      z = door ? door.z : q.z;
    const d = Math.hypot(x - p.x, z - p.z);
    this.show({
      kind: "invite",
      key: `inv:${q.from}`,
      html: `<b>${escapeHtml(q.nick)}</b> invites you: ${escapeHtml(q.label)}${q.need ? ` <em>· ${q.need} more needed</em>` : ""}<em> · ${km(d)}</em>`,
      until: q.until,
      ids: [q.from],
      from: q.from,
      fromNick: q.nick,
      target: { label: `${q.nick}: ${q.label}`, icon: a.icon, x, z, interior: q.interior, follow: a.follow ? q.from : 0, until: now() + T.target },
    });
  }

  // ------------------------------------------------------------------ what are they doing

  private venueOf(interior: string): { id: string; name: string; kind: string; x: number; z: number } | null {
    const vid = interior.split(":")[0];
    const v = this.o.world.features.venues.find((q) => q.id === vid);
    const iw = this.o.interiors.interiorWorld(interior);
    if (!v && !iw) return null;
    return { id: vid, name: iw?.name || v?.name || "somewhere warm", kind: v?.kind ?? "", x: iw ? iw.door.x : v!.door[0], z: iw ? iw.door.z : v!.door[1] };
  }

  private describe(id: number, nick: string, c: { x: number; z: number; mode: string; interior: string; flags: number } | null, s: SimState): Doing | null {
    if (!c) return null;
    const w = this.o.world;
    const base = { id, nick, interior: "", venueKind: "", venueName: "", moving: false };
    if (c.interior) {
      const v = this.venueOf(c.interior);
      if (!v) return null;
      const d: Doing = {
        ...base,
        act: "meet",
        what: `at ${v.name}`,
        x: v.x,
        z: v.z,
        interior: c.interior,
        venueKind: v.kind,
        venueName: v.name,
        group: `v:${v.id}`,
      };
      const lay = this.o.interiors.layout(c.interior);
      const near = (t: string, r: number) => lay?.props.some((p) => p.t === t && Math.hypot(p.x - c.x, p.z - c.z) < r);
      if (v.kind === "sauna" || c.flags & F.plunge) Object.assign(d, { act: "sauna", what: `in the sauna at ${v.name}` });
      else if (near("oche", 1.6)) Object.assign(d, { act: "darts", what: `at the dartboard in ${v.name}`, group: `darts:${v.id}` });
      else if (near("armTable", 1.8)) Object.assign(d, { act: "arm", what: `arm wrestling in ${v.name}`, group: `arm:${v.id}` });
      else if (c.flags & F.sing) Object.assign(d, { act: "karaoke", what: `singing at ${v.name}` });
      else if (c.flags & F.dance) Object.assign(d, { act: "dance", what: `dancing at ${v.name}` });
      return d;
    }
    const x = c.x,
      z = c.z;
    if (c.mode === "lift") {
      const l = w.liftNear(x, z, 80);
      const gondola = !!(c.flags & F.gondola) || l?.type === "gondola";
      const top = l?.points[l.points.length - 1];
      const nm = l?.name || (gondola ? "gondola" : "lift");
      return {
        ...base,
        act: gondola ? "gondola" : "race",
        what: gondola ? `on the ${nm}` : `riding the ${nm}`,
        x,
        z,
        group: `lift:${l?.id ?? "?"}`,
        moving: true,
        meet: top ? { x: top[0], z: top[1], label: `top of the ${nm}` } : undefined,
      };
    }
    if (c.mode === "drive" || c.mode === "ride")
      return { ...base, act: "meet", what: c.mode === "drive" ? "driving" : "riding along", x, z, group: `car:${id}`, moving: true };
    if (c.mode === "crashed" || c.flags & F.down) return { ...base, act: "meet", what: "lying in the snow", x, z, group: `down:${id}` };
    // outdoor activity spots (mölkky, ice fishing)
    for (const sp of this.o.spots?.() ?? [])
      if (Math.hypot(sp.x - x, sp.z - z) < sp.r) return { ...base, act: sp.act, what: sp.label, x: sp.x, z: sp.z, group: `spot:${sp.act}` };
    // a live happening
    const h = this.o.events.rules
      .around(s.time)
      .find((q) => s.time >= q.start && s.time < q.end && q.kind !== "storm" && q.kind !== "aurora" && q.kind !== "bus");
    if (h) {
      const pos = livePos(this.o.events.places, h, s.time);
      if (Math.hypot(pos[0] - x, pos[1] - z) < 70) return { ...base, act: "event", what: `at the ${h.title}`, x: pos[0], z: pos[1], group: `ev:${h.id}` };
    }
    if (c.mode === "ski") {
      const pis = w.pisteAt(x, z);
      if (pis?.name) {
        const bottom = this.bottomOf(pis.points);
        return {
          ...base,
          act: "ski",
          what: `skiing ${pis.name}`,
          x,
          z,
          group: `piste:${pis.id}`,
          moving: true,
          meet: bottom ? { x: bottom[0], z: bottom[1], label: `bottom of ${pis.name}` } : undefined,
        };
      }
      return { ...base, act: "ski", what: "skiing", x, z, group: `ski:${id}`, moving: true };
    }
    const v = w.venueNear(x, z, 30);
    if (v) return { ...base, act: "meet", what: `outside ${v.name}`, x, z, group: `door:${v.id}`, venueName: v.name };
    return { ...base, act: "meet", what: "out and about", x, z, group: `walk:${Math.round(x / 60)}:${Math.round(z / 60)}`, moving: true };
  }

  private bottomOf(pts: [number, number][] | number[][]): number[] | null {
    if (!pts.length) return null;
    let best = pts[0],
      by = Infinity;
    for (const p of pts) {
      const y = this.o.world.heightAt(p[0], p[1]);
      if (y < by) (by = y), (best = p);
    }
    return best;
  }

  // ------------------------------------------------------------------ suggestions

  private suggest(s: SimState, t: number): void {
    const p = s.player;
    const myVenue = s.interior ? s.interior.id.split(":")[0] : "";
    const ds = this.doings();
    // already with someone: no nagging
    if (
      ds.some((d) => (d.interior && myVenue && d.interior.split(":")[0] === myVenue) || (!d.interior && !s.interior && Math.hypot(d.x - p.x, d.z - p.z) < 40))
    )
      return;
    const groups = new Map<string, Doing[]>();
    for (const d of ds) groups.set(d.group, [...(groups.get(d.group) ?? []), d]);
    const hod = hourOfDay(s);
    const evening = hod >= 16 || hod < 4;
    let best: { score: number; line: Line; text: string } | null = null;
    for (const [g, list] of groups) {
      const d0 = list[0];
      if (list.every((d) => (this.personT.get(d.id) ?? -1e9) > t - T.personCool)) continue;
      const key = `${g}:${d0.act}`;
      if ((this.keyT.get(key) ?? -1e9) > t - T.keyCool) continue;
      const n = list.length;
      const who = names(list.map((d) => d.nick));
      const mx = d0.meet?.x ?? d0.x,
        mz = d0.meet?.z ?? d0.z;
      const dist = Math.hypot(mx - p.x, mz - p.z);
      if (dist > 6000 || (dist < 40 && !s.interior)) continue;
      let text = "",
        score = 0,
        icon = ACTS[d0.act]?.icon ?? "👥",
        label = d0.nick,
        follow = 0;
      switch (d0.act) {
        case "sauna":
          text = `${who} ${are(n)} in the sauna at ${d0.venueName}: löyly for ${n + 1}?`;
          score = evening ? 2.6 : 1.8;
          label = `Sauna at ${d0.venueName}`;
          break;
        case "darts":
          text = `${who} ${are(n)} at the dartboard in ${d0.venueName}: challenge ${n > 1 ? "them" : "them to a leg"}`;
          score = 2.5;
          label = `Darts at ${d0.venueName}`;
          break;
        case "arm":
          text = `${who} ${are(n)} arm wrestling in ${d0.venueName}: you're next`;
          score = 2.4;
          label = `Arm wrestling at ${d0.venueName}`;
          break;
        case "karaoke":
        case "dance":
          text = `${who} ${are(n)} ${d0.act === "dance" ? "dancing" : "singing"} at ${d0.venueName}`;
          score = evening ? 2.4 : 1.4;
          label = d0.venueName;
          break;
        case "molkky":
        case "icefish":
          text =
            d0.act === "molkky" ? `Mölkky at the village green: ${who} ${are(n)} playing, join in` : `${who} ${are(n)} ice fishing at the hut: bring snacks`;
          score = 2.5;
          label = d0.act === "molkky" ? "Mölkky" : "Ice fishing hut";
          break;
        case "event":
          text = `${d0.what.replace(/^at the /, "The ")} is on: ${who} ${are(n)} there`;
          score = 2.8;
          label = d0.what.replace(/^at the /, "");
          break;
        case "gondola":
        case "race":
          text = n > 1 || d0.act === "race" ? `${who} ${are(n)} ${d0.what}: meet at the top and race down` : `Join ${who} ${d0.what}: meet at the top`;
          score = evening ? 1.2 : 2.1;
          label = d0.meet?.label ?? d0.what;
          break;
        case "ski":
          if (n > 1) {
            text = `${n} players are ${d0.what}: race them to the bottom`;
            score = evening ? 1.4 : 2.3;
            label = d0.meet?.label ?? d0.what;
          } else {
            text = `${who} is ${d0.what}: catch them up`;
            score = evening ? 0.8 : 1.4;
            follow = d0.id;
          }
          break;
        default:
          if (d0.interior && (d0.venueKind === "bar" || d0.venueKind === "club" || d0.venueKind === "restaurant" || d0.venueKind === "cafe")) {
            text = `${who} ${are(n)} at ${d0.venueName}`;
            score = (evening ? 2 : 1.1) + (n - 1) * 0.4;
            label = d0.venueName;
          } else if (d0.what === "lying in the snow") {
            if (dist > 400) continue;
            text = `${who} wiped out nearby: help them up (or film it)`;
            score = 1;
            follow = d0.id;
          } else if (n > 1 && !d0.group.startsWith("car:")) {
            text = `${who} are hanging out ${d0.venueName ? `outside ${d0.venueName}` : "together"}`;
            score = 1.2;
          } else continue;
      }
      // pluggable extras (the shot ski: "a shot ski needs 4")
      let act = d0.act;
      for (const h of this.hints) {
        const r = h(d0);
        if (!r) continue;
        if (r.tail) text += `: ${r.tail}`;
        score += r.score ?? 0;
        if (r.act) act = r.act;
      }
      score += Math.min(2, (n - 1) * 0.5) - dist / 2500;
      if (!best || score > best.score) {
        const target: Target = {
          label,
          icon: ACTS[act]?.icon ?? icon,
          x: mx,
          z: mz,
          interior: d0.meet ? "" : d0.interior,
          follow: d0.meet ? 0 : follow || (d0.moving ? d0.id : 0),
          until: t + T.target,
        };
        best = {
          score,
          text,
          line: { kind: "sugg", key, html: `${escapeHtml(text)}<em> · ${km(dist)}</em>`, until: t + T.show, ids: list.map((d) => d.id), target },
        };
      }
    }
    // happenings starting soon that someone is already waiting at
    for (const h of this.o.events.rules.around(s.time)) {
      if (h.start <= s.time || h.start - s.time > 60 || h.kind === "storm" || h.kind === "bus" || h.kind === "aurora" || h.surprise) continue;
      const key = `soon:${h.id}`;
      if ((this.keyT.get(key) ?? -1e9) > t - T.keyCool) continue;
      const pos = livePos(this.o.events.places, h, h.start);
      const at = ds.filter((d) => Math.hypot(d.x - pos[0], d.z - pos[1]) < 120);
      if (!at.length) continue;
      const dist = Math.hypot(pos[0] - p.x, pos[1] - p.z);
      if (dist < 60 || dist > 6000) continue;
      const score = 2.7 + at.length * 0.3 - dist / 2500;
      if (!best || score > best.score) {
        const text = `${h.title} at ${mmToClock(h.start)}: ${names(at.map((d) => d.nick))} ${are(at.length)} already there`;
        best = {
          score,
          text,
          line: {
            kind: "sugg",
            key,
            html: `${escapeHtml(text)}<em> · ${km(dist)}</em>`,
            until: t + T.show,
            ids: at.map((d) => d.id),
            target: { label: h.title, icon: h.icon, x: pos[0], z: pos[1], interior: "", follow: 0, until: t + T.target },
          },
        };
      }
    }
    if (!best) return;
    this.keyT.set(best.line.key, t);
    for (const id of best.line.ids) this.personT.set(id, t);
    this.log.push(best.text);
    if (this.log.length > 20) this.log.shift();
    this.show(best.line);
  }

  // ------------------------------------------------------------------ "invite the others?"

  /** What the local player is doing that others could join (null = nothing in particular). */
  private context(s: SimState, any = false): { act: string; x: number; z: number; interior: string; label: string; need: number } | null {
    const p = s.player;
    if (s.interior) {
      const v = this.venueOf(s.interior.id);
      if (!v) return null;
      const lay = this.o.interiors.layout(s.interior.id);
      const it = s.interior;
      const near = (t: string, r: number) => lay?.props.some((q) => q.t === t && Math.hypot(q.x - it.x, q.z - it.z) < r);
      const at = { x: v.x, z: v.z, interior: s.interior.id, need: 0 };
      if (v.kind === "sauna") return { act: "sauna", ...at, label: `Sauna at ${v.name}` };
      if (near("oche", 2)) return { act: "darts", ...at, label: `Darts at ${v.name}` };
      if (near("armTable", 2.2)) return { act: "arm", ...at, label: `Arm wrestling at ${v.name}` };
      return any ? { act: "meet", ...at, label: `Drinks at ${v.name}` } : null;
    }
    for (const sp of this.o.spots?.() ?? [])
      if (Math.hypot(sp.x - p.x, sp.z - p.z) < sp.r) return { act: sp.act, x: sp.x, z: sp.z, interior: "", label: sp.title, need: sp.act === "molkky" ? 1 : 0 };
    if (p.mode === "lift" && p.liftId) {
      const l = this.o.world.features.lifts.find((q) => q.id === p.liftId);
      const top = l?.points[l.points.length - 1];
      if (l && top) return { act: "race", x: top[0], z: top[1], interior: "", label: `Race down from the top of ${l.name || "the lift"}`, need: 0 };
    }
    if (!any) return null;
    if (p.mode === "ski") {
      const pis = this.o.world.pisteAt(p.x, p.z);
      return { act: "ski", x: p.x, z: p.z, interior: "", label: pis?.name ? `Ski ${pis.name} together` : "Ski together", need: 0 };
    }
    return null;
  }

  private here(s: SimState): { x: number; z: number; interior: string; label: string } {
    const p = s.player;
    const v = this.o.world.venueNear(p.x, p.z, 40);
    if (v) return { x: v.door[0], z: v.door[1], interior: "", label: `Meet at ${v.name}` };
    const l = this.o.world.liftNear(p.x, p.z, 60);
    if (l) return { x: p.x, z: p.z, interior: "", label: `Meet at the ${l.name} lift` };
    const pis = this.o.world.pisteAt(p.x, p.z);
    return { x: p.x, z: p.z, interior: "", label: pis?.name ? `Meet on ${pis.name}` : "Meet me here" };
  }

  private proposal(s: SimState, t: number, dt: number): ReturnType<SocialSystem["context"]> {
    const c = this.context(s);
    if (!c || !this.o.net.client.isOnline) {
      this.dwell.act = "";
      return null;
    }
    if (this.dwell.act !== c.act) this.dwell = { act: c.act, t: 0 };
    this.dwell.t += dt;
    if (this.dwell.t < T.dwell) return null;
    if ((this.keyT.get(`propose:${c.act}`) ?? -1e9) > t - T.proposeCool) return null;
    // everyone's already here: nothing to invite them to
    const p = s.player;
    const myVenue = s.interior ? s.interior.id.split(":")[0] : "";
    const away = [...this.o.net.remotes.map.values()].filter(
      (r) => r.cur && !(myVenue && r.cur.interior.split(":")[0] === myVenue) && !(!myVenue && !r.cur.interior && Math.hypot(r.cur.x - p.x, r.cur.z - p.z) < 40),
    );
    if (!away.length) return null;
    return c;
  }

  // ------------------------------------------------------------------ target (arrow + beacon)

  private setTarget(t: Target): void {
    this.target = t;
    this.trackTarget(this.o.getState(), now());
  }

  private trackTarget(s: SimState, t: number): void {
    const g = this.target;
    if (g) {
      if (g.follow) {
        const r = this.o.net.remotes.map.get(g.follow);
        const c = r?.cur;
        if (c) {
          const door = c.interior ? this.venueOf(c.interior) : null;
          if (door) (g.x = door.x), (g.z = door.z), (g.interior = c.interior);
          else if (!c.interior) (g.x = c.x), (g.z = c.z), (g.interior = "");
        }
      }
      const p = s.player;
      const inside = g.interior && s.interior && s.interior.id.split(":")[0] === g.interior.split(":")[0];
      if (inside || (!s.interior && Math.hypot(g.x - p.x, g.z - p.z) < (g.follow ? 12 : 15))) {
        this.target = null;
        this.o.toast(`You made it: ${g.label}. Now do something together.`, "good");
      } else if (g.until < t) this.target = null;
    }
    const cur = this.target;
    this.o.events.socialTarget = cur ? { x: cur.x, z: cur.z, label: cur.label, icon: cur.icon } : null;
  }

  // ------------------------------------------------------------------ HUD line

  private show(l: Line): void {
    this.line = l;
    this.html = "";
    this.paintT = 0;
  }

  private hide(quiet: number): void {
    if (this.line && this.line.kind !== "invite") this.quietUntil = Math.max(this.quietUntil, now() + quiet);
    this.line = null;
  }

  private paint(dt: number): void {
    this.paintT -= dt;
    if (this.paintT > 0) return;
    this.paintT = 0.25;
    const l = this.blocked ? null : this.line;
    const keys = !l
      ? ""
      : l.keys // (meetup)
        ? l.keys
        : l.kind === "invite"
          ? `<span class="k"><b>U</b>join</span><span class="k"><b>K</b>no</span>`
          : l.kind === "propose"
            ? `<span class="k"><b>U</b>invite</span><span class="k"><b>K</b>no</span>`
            : l.kind === "taxi"
              ? `<span class="k"><b>U</b>taxi</span><span class="k"><b>K</b>walk</span>`
              : `<span class="k"><b>U</b>go</span><span class="k"><b>K</b>skip</span>`;
    const html = l ? `<i class="sq"></i><span class="t">${l.html}</span>${keys}` : "";
    if (html !== this.html) {
      this.html = html;
      if (html) {
        this.el.innerHTML = html;
        this.el.className = `so-line show ${l!.kind}`;
        requestAnimationFrame(() => this.el.classList.add("vis"));
      } else this.el.className = "so-line";
    }
  }

  // ------------------------------------------------------------------ phone ("Together" in WhatsSnow)

  private phoneHtml = "";

  /** Fill the phone's Together section (called on open and every 0.5 s while it shows). */
  fillPhone(el: HTMLElement): void {
    const s = this.o.getState();
    const p = s.player;
    const ds = this.doings().sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z));
    if (!ds.length) {
      if (this.phoneHtml !== "") el.innerHTML = this.phoneHtml = "";
      return;
    }
    const mine = this.myOffer(s);
    const rows = ds
      .map((d) => {
        const dist = Math.hypot(d.x - p.x, d.z - p.z);
        return `<div class="ph-tg"><span class="n"><b>${escapeHtml(d.nick)}</b> <span class="m">${escapeHtml(d.what)} · ${km(dist)}</span></span><button class="ph-btn alt" data-go="${d.id}" title="Arrow to them">Go</button><button class="ph-btn alt" data-inv="${d.id}" title="Invite: ${escapeHtml(mine.label)}">Invite</button></div>${this.meetRow(d, s)}`; // (meetup) meetRow
      })
      .join("");
    const html = `<div class="ph-sec">Together</div>${rows}<button class="ph-btn" data-invall>Invite everyone: ${escapeHtml(mine.label)}</button>`;
    if (html === this.phoneHtml && el.childElementCount) return;
    this.phoneHtml = html;
    el.innerHTML = html;
    el.querySelectorAll<HTMLButtonElement>("[data-go]").forEach((b) => (b.onclick = () => this.goTo(Number(b.dataset.go))));
    el.querySelectorAll<HTMLButtonElement>("[data-inv]").forEach(
      (b) =>
        (b.onclick = () => {
          const m = this.myOffer(this.o.getState());
          this.offer(m.act, m.x, m.z, m.interior, { label: m.label, need: m.need, to: Number(b.dataset.inv) });
        }),
    );
    for (const [sel, kind] of [
      ["[data-mt]", "taxi"],
      ["[data-mb]", "beam"],
    ] as const) // (meetup) taxi / beam buttons
      el.querySelectorAll<HTMLButtonElement>(sel).forEach(
        (b) => (b.onclick = () => this.meetup?.go(kind, this.meetup.playerDest(Number(b.dataset.mt ?? b.dataset.mb))) && this.o.closePhone?.()),
      ); // (meetup)
    const all = el.querySelector<HTMLButtonElement>("[data-invall]");
    if (all)
      all.onclick = () => {
        const m = this.myOffer(this.o.getState());
        this.offer(m.act, m.x, m.z, m.interior, { label: m.label, need: m.need });
      };
  }

  /** (meetup) Together: a second row with Taxi / Beam (or why not). */
  private meetRow(d: Doing, s: SimState): string {
    if (!this.meetup) return "";
    const m = this.meetup.plan(this.meetup.playerDest(d.id, d.nick), s);
    const why =
      m.taxi && m.beam
        ? m.taxi.note
          ? m.taxi.note
          : ""
        : !m.taxi && !m.beam
          ? m.taxiWhy === m.beamWhy
            ? m.taxiWhy
            : `${m.taxiWhy}; ${m.beamWhy}`
          : m.taxi
            ? `no beam: ${m.beamWhy}`
            : `no taxi: ${m.taxiWhy}`;
    const tb = m.taxi ? `<button class="ph-btn alt" data-mt="${d.id}" title="Taxi there">Taxi €${m.taxi.fee}</button>` : "";
    const bb = m.beam ? `<button class="ph-btn alt" data-mb="${d.id}" title="Beam there, instantly">Beam €${BEAM_FEE}</button>` : "";
    return `<div class="ph-tg mt"><span class="n"><span class="m">${escapeHtml(why)}</span></span>${tb}${bb}</div>`;
  }

  private placeName(x: number, z: number, interior: string, act: string): string {
    const v = interior ? this.venueOf(interior) : null;
    const a = ACTS[act] ?? ACTS.meet;
    const where = v?.name ?? this.o.world.venueNear(x, z, 40)?.name ?? "";
    const nm = a.name.charAt(0).toUpperCase() + a.name.slice(1);
    return where ? `${nm} at ${where}` : nm;
  }

  /** Debug / tests. */
  get state(): { line: string | null; kind: string | null; target: Target | null; invites: number } {
    return { line: this.line ? this.el.textContent : null, kind: this.line?.kind ?? null, target: this.target, invites: this.invites.length };
  }
}
