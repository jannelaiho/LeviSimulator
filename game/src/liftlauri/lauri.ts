import * as THREE from "three";
import { type Actor, Actors } from "../events/actors";
import type { AppContext } from "../features/context";
import { turnedTo } from "../math.ts";
import { apiAddress } from "../net/serverAddress";
import type { Ctx } from "../npc/common";
import { FEAT, type Look } from "../npc/rig";
import { pointAnchor } from "../place/anchors";
import { onFoot } from "../player/onFoot";
import { hourOfDay } from "../sim";
import type { SimState } from "../sim/types";
import { wxReport } from "../weather/report";
import { moodOf } from "./feelings";
import { KIND, type Ask, moodOfTalk, NAME, SAID_MAX, SERIOUS, THINKING, type Turn, TURNS_KEPT, tongueOf, unanswered } from "./talk";

const OWNER = "lift-lauri";
const LABEL = `${NAME} (AI)`;
const PROMPT = `Talk to ${LABEL}`;
const SEEN_M = 150;
const REACH_M = 2.6;
const LOOKS_M = 6;
const LEAVES_M = 12;
const HEARD_M = 80;
const WAITS_MS = 15_000;
const FORGETS_S = 120;
const BUBBLE_S = 7;
// a bubble lasts 8 s at most, too short for a line with a phone number
const AGAIN_S = 7.5;
const FIXED: ReadonlySet<string> = new Set([SERIOUS.en, SERIOUS.fi, KIND.en, KIND.fi]);
const HUMS_S = 1.5;

const dress = (l: Look): void => {
  l.jacket = new THREE.Color("#b8432f");
  l.pants = new THREE.Color("#2b3038");
  l.hat = new THREE.Color("#e3d9c2");
  l.bulk = 1.15;
  l.feat = ((l.feat ?? 0) | FEAT.MITTEN) & ~(FEAT.BACKPACK | FEAT.GOGGLES_UP);
};

async function answerTo(ask: Ask): Promise<string | null> {
  try {
    const res = await fetch(apiAddress("/api/villager"), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(ask),
      signal: AbortSignal.timeout(WAITS_MS),
    });
    if (res.status === 204) return null;
    if (res.status !== 200) throw new Error(`status ${res.status}`);
    const { answer } = (await res.json()) as { answer?: unknown };
    if (typeof answer !== "string" || !answer) throw new Error("no words in the answer");
    return answer;
  } catch (e) {
    console.warn("[liftlauri] no answer", e);
    return null;
  }
}

export class LiftLauri {
  readonly at = pointAnchor("villager.lauri");
  readonly spot = { ...this.at, r: 0.4 };
  private readonly home: number;
  private yaw: number;
  private readonly actors = new Actors();
  private readonly mouth = new THREE.Vector3();
  private state: SimState | null = null;
  private turns: Turn[] = [];
  private quiet = 0;
  private near = false;
  private waiting: SimState | null = null;
  private hummed = 0;
  private again: string | null = null;
  private againRange: number | undefined;
  private againIn = 0;

  constructor(private readonly ctx: AppContext) {
    const [sx, sz] = ctx.world.stats.square;
    this.home = this.yaw = Math.atan2(this.at.x - sx, this.at.z - sz);
    ctx.npcs.extras.push(this.draw);
  }

  private away(s: SimState): number {
    return s.interior ? Infinity : Math.hypot(s.player.x - this.at.x, s.player.z - this.at.z);
  }

  label(s: SimState): string | null {
    return onFoot(s) && !this.waiting && this.away(s) <= REACH_M ? PROMPT : null;
  }

  use(s: SimState): boolean {
    if (!this.label(s)) return false;
    this.ctx.get("net").ask(`Say something to ${NAME}. An AI answers.`, "", SAID_MAX, (text) => void this.hear(text));
    return true;
  }

  private async hear(said: string): Promise<void> {
    const s = this.state;
    if (!s || this.waiting) return;
    this.again = null;
    if (moodOf(said) === "desperate") {
      const answer = SERIOUS[tongueOf(said)];
      this.say(answer);
      this.remember({ said, answer });
      return;
    }
    this.waiting = s;
    this.hummed = 0;
    this.say(THINKING);
    let answer: string | null = null;
    try {
      answer = await answerTo({ said, before: this.turns, hour: Math.floor(hourOfDay(s)), tempC: wxReport().tempC });
    } catch (e) {
      console.warn("[liftlauri] ask", e);
    }
    this.waiting = null;
    if (s !== this.state) return;
    const says = answer ?? unanswered(said, this.turns);
    const serious = says === SERIOUS.en || says === SERIOUS.fi;
    if (this.away(s) > (serious ? HEARD_M : LEAVES_M)) return;
    this.say(says, serious ? HEARD_M : undefined);
    if (answer || moodOfTalk(said, this.turns) !== "plain") this.remember({ said, answer: says });
  }

  private remember(turn: Turn): void {
    this.quiet = 0;
    this.turns = [...this.turns, turn].slice(-TURNS_KEPT);
  }

  private say(text: string, range?: number, repeated = false): void {
    if (text !== THINKING) {
      this.again = !repeated && FIXED.has(text) ? text : null;
      this.againRange = range;
      this.againIn = AGAIN_S;
    }
    const { x, z } = this.at;
    this.ctx.npcs.bubbles.say(text, this.mouth.set(x, this.ctx.world.heightAt(x, z) + 2.1, z), {
      who: LABEL,
      range,
      seconds: text === THINKING ? 0 : BUBBLE_S,
      speaker: this,
      follow: () => this.mouth,
    });
  }

  update(dt: number, s: SimState): void {
    if (s !== this.state) {
      this.state = s;
      this.turns = [];
      this.again = null;
    }
    const d = this.away(s);
    this.near = d < SEEN_M;
    if (this.again && d > (this.againRange ?? LEAVES_M)) this.again = null;
    if (!this.near) return;
    this.quiet += dt;
    if (this.again && (this.againIn -= dt) <= 0) this.say(this.again, this.againRange, true);
    if (this.waiting === s && d <= LEAVES_M) {
      this.hummed += dt;
      if (this.hummed > HUMS_S) {
        this.hummed = 0;
        this.say(THINKING);
      }
    }
    if (this.turns.length && (d > LEAVES_M || this.quiet > FORGETS_S)) this.turns = [];
    const to = d < LOOKS_M ? Math.atan2(this.at.x - s.player.x, this.at.z - s.player.z) : this.home;
    this.yaw = turnedTo(this.yaw, to, 1 - Math.exp(-4 * dt));
  }

  hide(): void {
    this.near = false;
  }

  private readonly draw = (c: Ctx): void => {
    this.actors.begin();
    if (this.near) {
      const { x, z } = this.at;
      const a: Actor = this.actors.get(OWNER, "local", "local", dress);
      a.noTalk = a.pinned = true;
      this.actors.set(a, x, c.world.heightAt(x, z), z, this.yaw, "idle");
    }
    this.actors.end();
    this.actors.draw(c);
  };

  dispose(): void {
    const i = this.ctx.npcs.extras.indexOf(this.draw);
    if (i >= 0) this.ctx.npcs.extras.splice(i, 1);
  }
}
