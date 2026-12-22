import type { Command, SimState } from "../sim";
import type { Net } from "../net";
import type { ChoiceWheel } from "../ui/choiceWheel";
import { shortLabel } from "../ui/choiceLayout";
import { registerAction, PRIORITY, aimAt } from "../player/actions";
import { escapeHtml } from "../ui/hud";
import { GiveNet, GIVE_QID, GIVE_RANGE, TAKE_RANGE, describe, giveables, type GiveItem } from "./give";

export interface PlayerGiveDeps {
  net: Net;
  getState: () => SimState;
  playing?: () => boolean;
  toast: (text: string, kind?: "info" | "good" | "bad") => void;
  commands: Command[];
  choice: ChoiceWheel;
}

interface Near {
  id: number;
  nick: string;
  x: number;
  z: number;
  d: number;
}

export class PlayerGive {
  readonly give: GiveNet;
  private menuItems: GiveItem[] = [];
  private menuTo: Near | null = null;

  constructor(private d: PlayerGiveDeps) {
    const net = d.net;
    this.give = new GiveNet({
      send: (op, qid, data) => net.sendQuest(op, qid, data),
      selfId: () => net.selfId,
      getState: d.getState,
      playing: d.playing,
      near: (id) => this.within(id, TAKE_RANGE),
      toast: d.toast,
      cigOut: (nick) => void d.commands.push({ type: "carry", cmd: { a: "giveCig", player: nick } }),
      cigIn: (nick) => void d.commands.push({ type: "carry", cmd: { a: "gotCig", player: nick } }),
    });
    net.onMute((id, on) => on && this.give.inc?.from === id && this.give.decline());
    net.listenQuest(GIVE_QID, (id, nick, op, data) => void this.give.receive(id, nick, op, GIVE_QID, data));

    registerAction({
      id: "social:take",
      priority: PRIORITY.pickUp + 20,
      where: "both",
      label: () => {
        const l = this.give.pendingLabel();
        return l ? escapeHtml(l) : null;
      },
      run: () => this.give.accept(),
    });
    registerAction({
      id: "social:give",
      yields: true,
      priority: PRIORITY.talk - 2,
      where: "both",
      focus: "mobile",
      label: (s) => {
        const n = this.nearest(s);
        if (!n || this.give.out || this.give.pendingLabel() || !giveables(s).length) return null;
        return `Give something to ${escapeHtml(n.nick)}`;
      },
      run: (s) => this.openFor(s),
      aim: (s) => {
        const n = this.nearest(s);
        const me = s.interior ?? s.player;
        return n ? aimAt(me.x, me.z, me.yaw, n.x, n.z) : 0;
      },
      at: (s) => {
        const n = this.nearest(s);
        return n ? { x: n.x, z: n.z } : null;
      },
    });
  }

  private within(id: number, metres: number): boolean {
    const s = this.d.getState();
    const me = s.interior ?? s.player;
    const c = this.d.net.remotes.map.get(id)?.cur;
    return !!c && (c.interior ?? "") === (s.interior?.id ?? "") && Math.hypot(c.x - me.x, c.z - me.z) <= metres;
  }

  nearest(s: SimState): Near | null {
    const p = s.player;
    if (p.mode !== "walk" && p.mode !== "ski" && p.mode !== "inside") return null;
    const me = s.interior ?? p;
    const room = s.interior?.id ?? "";
    let best: Near | null = null;
    for (const r of this.d.net.remotes.map.values()) {
      const c = r.cur;
      if (r.muted || !c || (c.interior ?? "") !== room) continue;
      if (c.mode === "drive" || c.mode === "lift") continue;
      const d = Math.hypot(c.x - me.x, c.z - me.z);
      if (d > GIVE_RANGE) continue;
      if (d > 1.2 && aimAt(me.x, me.z, me.yaw, c.x, c.z) < 0.5) continue;
      if (!best || d < best.d) best = { id: r.id, nick: r.nick, x: c.x, z: c.z, d };
    }
    return best;
  }

  openFor(s: SimState): boolean {
    const n = this.nearest(s);
    if (!n) return false;
    const why = this.give.blocked(n.id);
    if (why) {
      this.d.toast(why, "info");
      return true;
    }
    this.menuItems = giveables(s);
    this.menuTo = n;
    const choices = this.menuItems.map((it, i) => {
      const what = describe(it).replace(/^the /, "");
      return { id: `sgive:${i}`, label: shortLabel(what.charAt(0).toUpperCase() + what.slice(1)), full: `Give ${describe(it)}` };
    });
    this.d.choice.open({
      title: `Give to ${n.nick}`,
      line: `${n.nick} is right here. They take it with E.`,
      choices,
      onPick: (e) => {
        const it = this.menuItems[Number(e.id.slice(6))];
        const to = this.menuTo;
        if (it && to) this.give.offer(to.id, to.nick, it);
      },
    });
    return true;
  }

  update(): void {
    this.give.update();
  }
}
