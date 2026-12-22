import * as THREE from "three";
import type { TouchCtx } from "./touchTypes";
import { PHONE } from "./device";
import { tagText } from "./tagText";
import { toggleRadio } from "../radio/api";
import { voiceApi } from "../voice/flag";
import { spreadTags, type TagSpot } from "./tagSpots";

export type TMode = "foot" | "ski" | "seated" | "lift" | "drive" | "gun" | "mount" | "husky" | "sleigh" | "derby" | "conga" | "shotski" | "crashed" | "game";

export interface TouchGuns {
  aim: number;
  drawn(): string | null;
  setAim(on: boolean): void;
  fireOnce(): boolean;
  holster(): void;
  setBreath(on: boolean): void;
  swapShoulder(): void;
  ammo(): { mag: number; size: number; spare: number; gun: string } | null;
  reloadKey(): boolean;
  readonly reloading: boolean;
  readonly scoped: boolean;
  setScope(mag: 0 | 4 | 8): void;
  solve?(): { look: string } | null;
}

export interface TouchTag {
  id: string;
  key?: string;
  label: string;
  x: number;
  y?: number;
  z: number;
  top: boolean;
}

export interface ModeHooks {
  root: HTMLDivElement;
  send(code: string, down: boolean): void;
  tap(code: string): void;
  look(dx: number, dy: number): void;
  restick(): void;
  guns?: TouchGuns;
  tags?: (n: number) => TouchTag[];
  pickTag?: (t: TouchTag) => boolean;
  camera?: () => THREE.Camera | null;
  heightAt?: (x: number, z: number) => number;
  indoors?: () => boolean;
}

export function modeOf(c: TouchCtx): TMode {
  if (c.game || c.mg) return "game";
  if (c.mode === "crashed") return "crashed";
  if (c.mode === "drive") return "drive";
  if (c.mode === "lift") return "lift";
  if (c.derby) return "derby";
  if (c.ride) return "mount";
  if (c.tour === "husky") return "husky";
  if (c.tour) return "sleigh";
  if (c.gun) return "gun";
  if (c.shotski) return "shotski";
  if (c.conga) return "conga";
  if (c.seated) return "seated";
  if (c.mode === "ski") return "ski";
  return "foot";
}

export const DANGER = /^(jump off|bail out|give up|abandon|quit|steal\b|.*\banyway$|leave the vip)/i;
const LEAVE = /^<b>E<\/b>: (?:get|bail|jump) out\b(?!.*<b>Hold E<\/b>)/i;
export const driveActionOf = (prompt: string): "exit" | "context" | "none" => (LEAVE.test(prompt) ? "exit" : prompt ? "context" : "none");
export const CONFIRM_MS = 600;

const S = String.raw;
export const MODE_CSS = S`
/* ---- (touch3) the thumb arc: USE capsule in the corner, JUMP above it, HANDS / HIT along the arc, emote by the capsule */
.tc{--u:1}
html.touch:not(.phone) .tc{--u:1.15}
@media (max-width:720px){.tc{--u:.9}} /* 667×375 phones: the cluster stays right of the middle */
.tc .b.tc-e{right:16px;bottom:14px;width:calc(184px*var(--u));height:calc(64px*var(--u));border-radius:32px;padding:0 14px 0 12px}
.tc .b.tc-e .t{font-size:15px;line-height:1.1;white-space:normal;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.tc .b.tc-e.long .t{font-size:13px}
.tc .b.tc-e.xlong .t{font-size:12px;}
.tc .b.tc-e .h{font-size:11px}
.tc .b.tc-e .ring{position:absolute;inset:-4px;border-radius:36px;pointer-events:none;box-shadow:0 0 0 3px var(--bad,#d9503f);clip-path:inset(0 100% 0 0);opacity:0}
.tc .b.tc-e.conf .ring{opacity:1;transition:clip-path ${CONFIRM_MS}ms linear;clip-path:inset(0 0 0 0)}
.tc .b.tc-e.danger{box-shadow:inset 0 0 0 2px var(--bad,#d9503f)}
.tc .tc-jump{right:16px;bottom:calc(92px*var(--u));width:calc(68px*var(--u));height:calc(68px*var(--u))!important}
.tc .b.tc-h{right:calc(96px*var(--u));bottom:calc(96px*var(--u));width:calc(60px*var(--u));height:calc(60px*var(--u))}
.tc .tc-f{right:calc(164px*var(--u));bottom:calc(100px*var(--u));width:calc(54px*var(--u));height:calc(54px*var(--u))!important}
.tc .tc-g{right:calc(232px*var(--u));bottom:calc(104px*var(--u))}
.tc .b.tc-emo{right:calc(214px*var(--u));bottom:22px}
/* compact USE (driving, gun drawn): a pill above the cluster */
/* The action above the driving dock is context-sensitive: exit actions stay quiet; a useful nearby action earns focus. */
.tc[data-m=drive][data-drive-action=exit] .b.tc-e{right:18px;bottom:calc(190px*var(--u));width:calc(126px*var(--u));height:44px;border-radius:12px;padding:0 10px;opacity:.92}
.tc[data-m=drive][data-drive-action=exit] .b.tc-e:not(.dn){background:var(--plate);color:var(--paper)}
.tc[data-m=drive][data-drive-action=exit] .b.tc-e .t{font-size:11px;line-height:1.05;-webkit-line-clamp:2}
.tc[data-m=drive][data-drive-action=exit] .b.tc-e .h{display:none}
.tc[data-m=drive][data-drive-action=exit] .b.tc-e.danger{width:calc(152px*var(--u));box-shadow:inset 0 0 0 1px var(--bad,#d9503f)}
.tc[data-m=drive][data-drive-action=exit] .b.tc-e.danger .h{display:block;font-size:11px}
.tc[data-m=drive][data-drive-action=context] .b.tc-e{right:18px;bottom:calc(190px*var(--u));width:calc(168px*var(--u));height:50px;border-radius:14px;background:var(--sign);color:var(--ink);opacity:1}
.tc[data-m=drive][data-drive-action=context] .b.tc-e .t{font-size:13px;line-height:1.1;-webkit-line-clamp:2}
.tc[data-m=drive][data-drive-action=context] .b.tc-e .h{display:block}
/* small phones: a message of several lines ends above the exit button */
@media (max-width:720px) and (max-height:400px){.tc[data-m=drive][data-drive-action] .b.tc-e{bottom:161px}}
@media (min-width:721px) and (max-height:360px){html.phone .tc[data-m=drive][data-drive-action] .b.tc-e{bottom:168px}html.phone .tc[data-m=drive] .b.x3.gas{height:142px!important}}
@media (max-width:620px){.tc[data-m=drive] .b.x3.gas{height:114px!important}.tc[data-m=drive][data-drive-action] .b.tc-e{bottom:138px}}
.tc[data-m=gun] .b.tc-e{right:16px;bottom:calc(178px*var(--u));width:calc(150px*var(--u));height:48px;border-radius:24px}
.tc[data-m=gun] .b.tc-e .h{display:none}
.tc[data-m=gun] .b.tc-e .t{font-size:13px}
.tc.tc-aimed[data-m=gun] .b.tc-e{display:none!important}
.tc[data-m=gun] .b.tc-e.danger{height:58px}
.tc[data-m=gun] .b.tc-e.danger .h{display:block}
/* phones: the licence and meat plate shows with the gun; through the scope only the rounds stay, clear of the lens */
html.phone:not(:has(.tc[data-m=gun])) .hunt-lic,html.phone:has(.tc.tc-scoped) :is(.hunt-lic,.minimap){visibility:hidden}
html.phone.touch:has(.tc.tc-scoped) .gun-ammo{right:auto;left:calc(16px + env(safe-area-inset-left));bottom:auto;top:calc(16px + env(safe-area-inset-top))}
html.phone:has(.fg-sheet.show) :is(.hunt-lic,.gun-ammo,.x3.hol){visibility:hidden}
html.phone:has(.tc[data-m=gun]) .fg-sheet{left:auto;right:calc(220px + env(safe-area-inset-right));transform:none;width:min(420px,max(320px,calc(100vw - 340px - env(safe-area-inset-left) - env(safe-area-inset-right))))} /* left of SCOPE */
.tc.tc-scoped .tc-c{display:none!important}
/* what each mode does not use */
.tc:is([data-m=ski],[data-m=seated],[data-m=lift],[data-m=mount],[data-m=husky],[data-m=sleigh],[data-m=derby],[data-m=conga],[data-m=shotski],[data-m=drive],[data-m=gun],[data-m=crashed]) :is(.tc-f,.tc-emo,.tc-g){display:none!important}
.tc:is([data-m=seated],[data-m=sleigh],[data-m=derby],[data-m=drive],[data-m=gun],[data-m=crashed]) .tc-jump{display:none!important} /* mount keeps JUMP (the reindeer jumps) */
.tc[data-m=mount] .tc-jump{right:16px;bottom:calc(176px*var(--u));width:calc(60px*var(--u));height:calc(60px*var(--u))!important} /* above GALLOP */
.tc:is([data-m=derby],[data-m=conga],[data-m=crashed]) .tc-h{display:none!important}
.tc[data-m=gun] .b.tc-h{right:26px;bottom:calc(112px*var(--u));width:calc(52px*var(--u));height:calc(52px*var(--u))}
.tc[data-m=gun] .tc-h .cap{font-size:11px}
.tc[data-m=drive] .b.tc-h{right:calc(232px*var(--u));bottom:6px;width:calc(72px*var(--u));height:44px;padding:2px 0 0;border-radius:12px}
.tc[data-m=drive] .tc-h .cap{font-size:11px}
.tc[data-m=drive] .b.tc-c{right:calc(232px*var(--u));bottom:56px;width:calc(72px*var(--u));padding:0;font-size:11px!important;letter-spacing:0;border-radius:12px} /* low enough to leave the middle of the view clear */
/* ---- extra buttons (only in their mode) */
.tc .x3{display:none}
.tc .b.x3{}
.tc[data-m=drive] .x3.drv,.tc[data-m=gun] .x3.gun.on,.tc[data-m=mount] .x3.mnt,.tc[data-m=derby] .x3.dby{display:flex}
.tc.tc-passenger[data-m=drive] .x3.drv:is(.gas,.brk,.hb){display:none}
/* Driving dock: throttle is the only bright, tall target; braking and utilities form a quiet companion column. */
.tc .b.x3.pedal{border-radius:16px;flex-direction:column;gap:4px;font-size:15px}
.tc .b.x3.pedal small{font:500 11px/1 var(--f-body);text-transform:none;letter-spacing:0;opacity:.72}
.tc .b.x3.gas{right:18px;bottom:18px;width:calc(92px*var(--u));height:calc(150px*var(--u))!important;background:var(--sign);color:var(--ink);box-shadow:0 3px 12px rgba(0,0,0,.24)}
.tc .b.x3.gas.dn{background:var(--paper)}
.tc .b.x3.brk{right:calc(122px*var(--u));bottom:18px;width:calc(98px*var(--u));height:calc(72px*var(--u))!important;border-radius:16px}
.tc .b.x3.rad{left:var(--tl-x,16px);top:var(--tl-b,64px);width:calc(56px*var(--u));height:calc(52px*var(--u))!important;border-radius:26px;font-size:11px;flex-direction:column;gap:2px;padding:2px 0 0}
.tc .b.x3.rad small{font:500 11px/1 var(--f-body);text-transform:none;opacity:.75}
.tc .b.x3.rad.hide{display:none!important}
/* Walking stays quiet. Combat controls appear only during an active exchange. */
.tc:is([data-m=foot],[data-m=ski]).tc-combat .x3.ft{display:flex}
.tc[data-m=foot].tc-combat .b.x3.grd{font-size:11px}
html.tc-cov .tc .x3{display:none!important} /* phone / menu up: KICK / GUARD and the other mode buttons step aside like HIT / JUMP do */
.tc .b.x3.kick{right:calc(150px*var(--u));bottom:calc(162px*var(--u));width:calc(54px*var(--u));height:calc(54px*var(--u))!important;border-radius:50%;font-size:13px;padding:3px 0 0}
.tc .b.x3.grd{right:calc(22px*var(--u));bottom:calc(168px*var(--u));width:calc(52px*var(--u));height:calc(52px*var(--u))!important;border-radius:50%;font-size:11px;padding:3px 0 0}
.tc .b.x3.grd.dn{background:var(--paper);color:var(--ink)}
.tc .x3.talk.on{display:flex} /* voice: hold to talk, top-left (under RADIO in a car) */
.tc .b.x3.talk{left:var(--tl-x,16px);top:var(--tl-b,64px);width:calc(64px*var(--u));height:calc(52px*var(--u))!important;border-radius:26px;font-size:12px;flex-direction:column;gap:2px;padding:2px 0 0}
.tc .b.x3.talk small{font:500 11px/1 var(--f-body);text-transform:none;opacity:.75}
.tc .b.x3.talk.dn{background:var(--sign);color:var(--ink)}
.tc[data-m=drive] .b.x3.talk{top:calc(var(--tl-b,64px) + 8px + 52px*var(--u))}
.tc .b.x3.hb{right:calc(122px*var(--u));bottom:calc(100px*var(--u));width:calc(98px*var(--u));height:max(44px,calc(44px*var(--u)))!important;border-radius:14px;font-size:11px;padding:2px 0 0}  /* 44 px: the smallest target a thumb hits reliably, also on 667-wide phones */
.tc .b.x3.fire{right:16px;bottom:16px;width:calc(84px*var(--u));height:calc(84px*var(--u))!important;border-radius:50%;background:var(--sign);color:var(--ink);font-size:17px;padding:3px 0 0}
.tc .b.x3.fire.dn{background:var(--paper)}
.tc .b.x3.aim{right:calc(112px*var(--u));bottom:22px;width:calc(62px*var(--u));height:calc(62px*var(--u))!important;border-radius:50%;padding:3px 0 0}
.tc .b.x3.aim.lit{background:var(--paper);color:var(--ink)}
.tc .b.x3.rld{right:calc(96px*var(--u));bottom:calc(100px*var(--u));width:calc(56px*var(--u));height:calc(52px*var(--u))!important;border-radius:26px;font-size:12px;padding:3px 6px 0}
.tc .b.x3.hol{right:calc(160px*var(--u));bottom:calc(100px*var(--u));width:calc(66px*var(--u));height:calc(52px*var(--u))!important;border-radius:26px;font-size:11px;letter-spacing:0;padding:3px 0 0}
.tc .b.x3.scp{right:calc(160px*var(--u));bottom:calc(96px*var(--u));width:calc(52px*var(--u));height:calc(52px*var(--u))!important;border-radius:50%;font-size:13px;padding:3px 0 0}
.tc .b.x3.scp.lit{background:var(--paper);color:var(--ink)}
.tc .b.x3.brt{right:calc(186px*var(--u));bottom:22px;width:calc(58px*var(--u));height:calc(58px*var(--u))!important;border-radius:50%;font-size:11px;padding:3px 0 0}
.tc .b.x3.sid{right:calc(92px*var(--u));bottom:calc(166px*var(--u));width:48px;height:44px!important;border-radius:22px;font-size:12px;padding:3px 0 0}
.tc .b.x3.big{right:16px;bottom:calc(92px*var(--u));width:calc(72px*var(--u));height:calc(72px*var(--u))!important;border-radius:50%;background:var(--sign);color:var(--ink);font-size:14px;padding:3px 0 0}
.tc .b.x3.big.dn{background:var(--paper)}
.tc .b.x3.alt{right:calc(100px*var(--u));bottom:calc(96px*var(--u));width:calc(60px*var(--u));height:calc(60px*var(--u))!important;border-radius:50%;font-size:13px;padding:3px 0 0}
/* ---- minigame pads: labelled buttons in the right thumb arc, Quit small at the top left */
.tc-gp{position:absolute;inset:0;pointer-events:none}
.tc-gp .b{border-radius:50%;padding:3px 0 0;font-size:14px}
.tc-gp .b.big{background:var(--sign);color:var(--ink);font-size:15px}
.tc-gp .b.big.dn{background:var(--paper)}
.tc-gp .b small{display:block;font:500 11px/1 var(--f-body);text-transform:none;letter-spacing:0;opacity:.8;margin-top:2px}
.tc-gp .b{flex-direction:column}
.tc-gp :is(.r2,.r3){font-size:26px;line-height:.8}
.tc-gp .r1{right:16px;bottom:16px;width:calc(88px*var(--u));height:calc(88px*var(--u))!important}
.tc-gp .r2{right:calc(26px*var(--u));bottom:calc(118px*var(--u));width:calc(62px*var(--u));height:calc(62px*var(--u))!important}
.tc-gp .r3{right:calc(118px*var(--u));bottom:24px;width:calc(62px*var(--u));height:calc(62px*var(--u))!important}
.tc-gp .l1{left:16px;bottom:16px;width:calc(76px*var(--u));height:calc(76px*var(--u))!important}
.tc-gp .l2{left:calc(104px*var(--u));bottom:16px;width:calc(76px*var(--u));height:calc(76px*var(--u))!important}
.tc-gp .k1{right:calc(104px*var(--u));bottom:16px;width:calc(76px*var(--u));height:calc(76px*var(--u))!important}
.tc-gp .k2{right:16px;bottom:16px;width:calc(76px*var(--u));height:calc(76px*var(--u))!important}
.tc-gp .quit{left:10px;top:8px;height:44px!important;min-width:72px;border-radius:22px;font-size:13px;padding:3px 14px 0}
.tc-gp .quit .ring,.tc-gp .b .ring{position:absolute;inset:-4px;border-radius:26px;pointer-events:none;box-shadow:0 0 0 3px var(--bad,#d9503f);clip-path:inset(0 100% 0 0);opacity:0}
.tc-gp .b.conf .ring{opacity:1;transition:clip-path ${CONFIRM_MS}ms linear;clip-path:inset(0 0 0 0)}
html.tc-game .hud-tl{visibility:hidden}
.tc[data-m=game]:is([data-g=karaoke],[data-g=ice],[data-g=pick],[data-g=arm],[data-g=avanto]) .tc-stick{display:none}
/* ---- world tags */
.tc-tags{position:absolute;inset:0;pointer-events:none;overflow:hidden}
.tc-tag{position:absolute;left:0;top:0;pointer-events:auto;min-height:44px;display:flex;align-items:center;justify-content:center;padding:0 4px;transform:translate(-50%,-100%);touch-action:none}
.tc-tag span{display:block;max-width:300px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;padding:5px 10px 4px;background:var(--plate);color:var(--paper);border-radius:14px;font:600 12px/1.1 var(--f-body);box-shadow:inset 0 0 0 1px rgba(255,255,255,.35)}
.tc-tag.top span{background:var(--sign);color:var(--ink)}
.tc-tag.dn span{background:var(--paper);color:var(--ink)}
.tc-tag:after{content:"";position:absolute;left:50%;bottom:2px;width:2px;height:6px;margin-left:-1px;background:rgba(255,255,255,.7)}
.tc:not([data-m=foot]):not([data-m=ski]):not([data-m=seated]) .tc-tags{display:none}
`;

type PadBtn = { code: string; label: string; sub?: string; pos: string; kind: "hold" | "tap" | "confirm"; big?: boolean };

export function padFor(mg: string): PadBtn[] | null {
  switch (mg) {
    case "darts":
      return [
        { code: "Space", label: "Throw", sub: "drag to aim", pos: "r1", kind: "tap", big: true },
        { code: "Escape", label: "Quit", pos: "quit", kind: "confirm" },
      ];
    case "arm":
      return [
        { code: "Space", label: "Pull", sub: "on the pulse", pos: "r1", kind: "tap", big: true },
        { code: "Escape", label: "Give up", pos: "quit", kind: "confirm" },
      ];
    case "molkky":
      return [
        { code: "Space", label: "Throw", sub: "drag: aim", pos: "r1", kind: "tap", big: true },
        { code: "KeyW", label: "+", sub: "power", pos: "r2", kind: "hold" },
        { code: "KeyS", label: "−", sub: "power", pos: "r3", kind: "hold" },
        { code: "Escape", label: "Quit", pos: "quit", kind: "confirm" },
      ];
    case "ice":
      return [
        { code: "Space", label: "Jig", sub: "hold: reel", pos: "r1", kind: "hold", big: true },
        { code: "Escape", label: "Stand up", pos: "quit", kind: "tap" },
      ];
    case "karaoke":
      return [
        { code: "ArrowLeft", label: "←", pos: "l1", kind: "hold" },
        { code: "ArrowDown", label: "↓", pos: "l2", kind: "hold" },
        { code: "ArrowUp", label: "↑", pos: "k1", kind: "hold" },
        { code: "ArrowRight", label: "→", pos: "k2", kind: "hold" },
        { code: "Escape", label: "Flee", pos: "quit", kind: "confirm" },
      ];
    case "avanto":
      return [
        { code: "Space", label: "Breathe", sub: "on the cue", pos: "r1", kind: "tap", big: true },
        { code: "KeyE", label: "Climb out", pos: "quit", kind: "tap" },
      ];
    case "pick":
      return [{ code: "Escape", label: "Never mind", pos: "quit", kind: "tap" }];
  }
  return null;
}

const V = new THREE.Vector3();

export class TouchModes {
  private el: HTMLDivElement;
  private gp: HTMLDivElement;
  private tagsEl: HTMLDivElement;
  private gpSig = "";
  private gas = false;
  private brake = false;
  private gallop = false;
  private fireBtn: HTMLDivElement;
  private aimBtn: HTMLDivElement;
  private rldBtn: HTMLDivElement;
  private holBtn: HTMLDivElement;
  private scpBtn: HTMLDivElement;
  private brtBtn: HTMLDivElement;
  private sidBtn: HTMLDivElement;
  private aimOn = false;
  private fireTouch = -1;
  private fireXY = { x: 0, y: 0 };
  private nearT = 0;
  private near = false;
  private tagT = 0;
  private tagSig = "";
  private tagList: TouchTag[] = [];
  private tagEls: HTMLDivElement[] = [];
  private tagSpots: TagSpot[] = [];
  private placed: TagSpot[] = [];
  private placedEls: HTMLDivElement[] = [];
  private plates = { right: 0, bottom: 0 };
  mode: TMode = "foot";
  game = "";
  private radioBtn!: HTMLDivElement;
  private talkBtn: HTMLDivElement | null = null;
  private talkLabel = "talk";

  constructor(private h: ModeHooks) {
    if (!document.getElementById("touch3-css")) {
      const st = document.createElement("style");
      st.id = "touch3-css";
      st.textContent = MODE_CSS;
      document.head.append(st);
    }
    this.el = h.root;
    this.tagsEl = div("tc-tags", this.el);
    this.el.prepend(this.tagsEl);
    this.btn("drv pedal gas", "Gas", (d) => ((this.gas = d), h.restick()));
    this.btn("drv pedal brk", "Brake<small>hold: reverse</small>", (d) => ((this.brake = d), h.restick()));
    this.btn("drv hb", "Handbrake", (d) => h.send("Space", d));
    this.radioBtn = this.btn("drv rad", "Radio", (d) => {
      if (!d) return;
      const lv = toggleRadio();
      this.radioBtn.innerHTML = lv < 0 ? "Radio" : ["Radio<small>off</small>", "Radio<small>low</small>", "Radio<small>loud</small>"][lv];
    });
    this.fireBtn = this.btn("gun fire", "Fire", () => {});
    this.fireButton(this.fireBtn);
    this.aimBtn = this.btn("gun aim", "Aim", (d) => d && this.setAim(!this.aimOn));
    this.holBtn = this.btn("gun hol", "Holster", (d) => d && h.guns?.holster());
    this.rldBtn = this.btn("gun rld", "Reload", (d) => d && h.guns?.reloadKey());
    this.scpBtn = this.btn("gun scp", "Scope", (d) => d && this.cycleScope());
    this.brtBtn = this.btn("gun brt", "Hold<br>breath", (d) => h.guns?.setBreath(d));
    this.sidBtn = this.btn("gun sid", "⇄", (d) => d && h.guns?.swapShoulder());
    this.btn("mnt big", "Gallop", (d) => ((this.gallop = d), h.restick()));
    this.btn("dby big", "Hyvä<br>poro!", (d) => h.send("KeyW", d));
    this.btn("dby alt", "Whoa", (d) => h.send("KeyS", d));
    this.btn("ft kick", "Kick", (d) => h.send("KeyV", d));
    this.btn("ft grd", "Guard", (d) => h.send("KeyG", d));
    this.talkBtn = this.btn("talk", "Talk<small>hold</small>", (d) => voiceApi.setTalking?.(d));
    const off = () => (this.talkBtn as (HTMLDivElement & { reset?: () => void }) | null)?.reset?.();
    addEventListener("blur", off);
    addEventListener("pagehide", off);
    document.addEventListener("visibilitychange", () => document.hidden && off());
    this.gp = div("tc-gp hide", this.el);
  }

  private btn(cls: string, html: string, cb: (down: boolean) => void): HTMLDivElement {
    const b = div(`b x3 ${cls}`, this.el);
    b.innerHTML = html;
    let id = -1;
    b.addEventListener(
      "touchstart",
      (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (id >= 0) return;
        id = e.changedTouches[0].identifier;
        b.classList.add("dn");
        cb(true);
      },
      { passive: false },
    );
    const up = (e: TouchEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (![...e.changedTouches].some((t) => t.identifier === id)) return;
      id = -1;
      b.classList.remove("dn");
      cb(false);
    };
    b.addEventListener("touchend", up, { passive: false });
    b.addEventListener("touchcancel", up, { passive: false });
    (b as HTMLDivElement & { reset?: () => void }).reset = () => {
      if (id < 0) return;
      id = -1;
      b.classList.remove("dn");
      cb(false);
    };
    return b;
  }

  private fireButton(b: HTMLDivElement): void {
    b.addEventListener(
      "touchstart",
      (e) => {
        const t = e.changedTouches[0];
        if (this.fireTouch >= 0) return;
        this.fireTouch = t.identifier;
        this.fireXY = { x: t.clientX, y: t.clientY };
        this.h.guns?.fireOnce();
      },
      { passive: false },
    );
    b.addEventListener(
      "touchmove",
      (e) => {
        e.preventDefault();
        for (const t of e.changedTouches) {
          if (t.identifier !== this.fireTouch) continue;
          this.h.look(t.clientX - this.fireXY.x, t.clientY - this.fireXY.y);
          this.fireXY = { x: t.clientX, y: t.clientY };
        }
      },
      { passive: false },
    );
    const up = (e: TouchEvent) => {
      if ([...e.changedTouches].some((t) => t.identifier === this.fireTouch)) this.fireTouch = -1;
    };
    b.addEventListener("touchend", up);
    b.addEventListener("touchcancel", up);
  }

  private setAim(on: boolean): void {
    const g = this.h.guns;
    if (!g) return;
    this.aimOn = on && !!g.drawn();
    g.setAim(this.aimOn);
    if (!this.aimOn) g.setBreath(false);
  }

  private cycleScope(): void {
    const g = this.h.guns;
    if (!g) return;
    const cur = this.scopeMag;
    const next = (cur === 0 ? 4 : cur === 4 ? 8 : 0) as 0 | 4 | 8;
    this.scopeMag = next;
    g.setScope(next);
  }
  private scopeMag: 0 | 4 | 8 = 0;

  stick(v: { x: number; y: number; run: boolean } | null): { x: number; y: number; run: boolean } | null {
    if (this.mode === "drive") {
      const y = this.brake ? -1 : this.gas ? 1 : 0;
      if (!v && !y) return null;
      return { x: v ? v.x : 0, y, run: false };
    }
    if (this.mode === "mount") {
      if (this.gallop) return { x: v ? v.x : 0, y: 1, run: true };
      return v ? { x: v.x, y: Math.min(v.y, 0.8), run: false } : null;
    }
    return v;
  }

  get stickKeys(): boolean {
    return this.mode === "derby";
  }

  lookScale(): number {
    if (this.mode !== "gun") return 1;
    const g = this.h.guns;
    if (!g || g.aim < 0.5) return 1;
    let k = g.scoped ? 0.5 : 0.6;
    if (this.near) k *= 0.6;
    return k;
  }

  reset(all = true): void {
    for (const b of this.el.querySelectorAll<HTMLDivElement & { reset?: () => void }>(".x3")) if (all || b !== this.talkBtn) b.reset?.();
    for (const b of this.gp.querySelectorAll<HTMLDivElement & { reset?: () => void }>(".b")) b.reset?.();
    this.gas = this.brake = this.gallop = false;
    this.fireTouch = -1;
    this.h.guns?.setBreath(false);
  }

  update(c: TouchCtx, covered: boolean): TMode {
    const m = covered ? this.mode : modeOf(c);
    if (m !== this.mode) {
      const was = this.mode;
      this.mode = m;
      this.reset(false);
      if (was === "gun") this.setAim(false), (this.scopeMag = 0), this.el.classList.remove("tc-aimed", "tc-scoped");
      this.h.restick();
    }
    this.el.dataset.m = m;
    const fighting = (m === "foot" || m === "ski") && !!c.fighting;
    this.el.classList.toggle("tc-combat", fighting);
    this.el.classList.toggle("tc-passenger", m === "drive" && !!c.passenger);
    const driveAction = m === "drive" ? driveActionOf(c.e) : "none";
    if (this.el.dataset.driveAction !== driveAction) this.el.dataset.driveAction = driveAction;
    const g = c.mg ?? (c.game === "karaoke" ? "karaoke" : "");
    if (this.el.dataset.g !== g) this.el.dataset.g = g;
    document.documentElement.classList.toggle("tc-game", m === "game" && !covered);
    if (m === "gun") this.gunUpdate();
    this.radioBtn.classList.toggle("hide", !c.radio);
    if (this.talkBtn) {
      const idle = (m === "foot" || m === "ski" || m === "lift") && (voiceApi.talkPill?.() ?? "talk") === "talk" && !voiceApi.inOpenMeeting?.();
      const on = !covered && m !== "game" && !!voiceApi.available?.() && !idle;
      if (!on) (this.talkBtn as HTMLDivElement & { reset?: () => void }).reset?.();
      vis(this.talkBtn, on);
      const lb = on ? (voiceApi.talkPill?.() ?? "talk") : this.talkLabel;
      if (lb !== this.talkLabel) {
        this.talkLabel = lb;
        this.talkBtn.innerHTML = lb === "mute" ? "Mute<small>tap</small>" : lb === "unmute" ? "Unmute<small>tap</small>" : "Talk<small>hold</small>";
      }
    }
    if (m === "game" && !covered) this.padUpdate(g);
    else if (!this.gp.classList.contains("hide")) {
      this.gp.classList.add("hide");
      this.gpSig = "";
      this.gp.innerHTML = "";
    }
    this.tagsUpdate(c, covered);
    return m;
  }

  get padOwned(): boolean {
    return !this.gp.classList.contains("hide");
  }

  private gunUpdate(): void {
    const g = this.h.guns;
    if (!g) return;
    if (this.aimOn && !g.drawn()) this.setAim(false);
    const aimed = this.aimOn;
    const am = g.ammo();
    const rifle = am?.gun === "rifle" || g.drawn() === "rifle";
    const canReload = !!am && am.size > 0 && am.mag < am.size && am.spare > 0 && !g.reloading;
    this.el.classList.toggle("tc-aimed", aimed);
    this.el.classList.toggle("tc-scoped", aimed && g.scoped);
    this.aimBtn.classList.toggle("lit", aimed);
    this.aimBtn.textContent = aimed ? "Aimed" : "Aim";
    vis(this.fireBtn, true);
    vis(this.holBtn, !aimed);
    vis(this.aimBtn, true);
    vis(this.rldBtn, canReload || g.reloading);
    this.rldBtn.textContent = g.reloading ? "…" : "Reload";
    vis(this.scpBtn, aimed && rifle);
    if (!aimed && this.scopeMag) this.scopeMag = 0;
    this.scpBtn.textContent = this.scopeMag ? `×${this.scopeMag}` : "Scope";
    this.scpBtn.classList.toggle("lit", this.scopeMag > 0);
    vis(this.brtBtn, aimed);
    vis(this.sidBtn, aimed);
    const now = performance.now();
    if (aimed && g.solve && now - this.nearT > 120) {
      this.nearT = now;
      try {
        const k = g.solve()?.look;
        this.near = k === "body" || k === "remote";
      } catch {
        this.near = false;
      }
    } else if (!aimed) this.near = false;
  }

  private padUpdate(g: string): void {
    const spec = padFor(g);
    const sig = g + (spec ? "" : "-");
    if (!spec) {
      if (!this.gp.classList.contains("hide")) this.gp.classList.add("hide");
      this.gpSig = "";
      return;
    }
    this.gp.classList.remove("hide");
    if (sig === this.gpSig) return;
    this.gpSig = sig;
    this.gp.innerHTML = "";
    for (const k of spec) {
      const b = div(`b ${k.pos}${k.big ? " big" : ""}`, this.gp);
      b.innerHTML = `${esc(k.label)}${k.sub ? `<small>${esc(k.sub)}</small>` : ""}${k.kind === "confirm" ? '<i class="ring"></i>' : ""}`;
      b.dataset.code = k.code;
      let id = -1,
        timer = 0;
      const down = (e: TouchEvent) => {
        e.preventDefault();
        e.stopPropagation();
        if (id >= 0) return;
        id = e.changedTouches[0].identifier;
        b.classList.add("dn");
        if (k.kind === "hold") this.h.send(k.code, true);
        else if (k.kind === "tap") this.h.tap(k.code);
        else {
          b.classList.add("conf");
          timer = window.setTimeout(() => {
            timer = 0;
            b.classList.remove("conf");
            this.h.tap(k.code);
          }, CONFIRM_MS);
        }
      };
      const up = (e: TouchEvent | null) => {
        e?.preventDefault();
        e?.stopPropagation();
        if (e && ![...e.changedTouches].some((t) => t.identifier === id)) return;
        if (id < 0) return;
        id = -1;
        b.classList.remove("dn", "conf");
        if (timer) clearTimeout(timer), (timer = 0);
        if (k.kind === "hold") this.h.send(k.code, false);
      };
      b.addEventListener("touchstart", down, { passive: false });
      b.addEventListener("touchend", up, { passive: false });
      b.addEventListener("touchcancel", up, { passive: false });
      (b as HTMLDivElement & { reset?: () => void }).reset = () => up(null);
    }
  }

  private tagsUpdate(c: TouchCtx, covered: boolean): void {
    const on = !covered && (this.mode === "foot" || this.mode === "ski" || this.mode === "seated") && !!this.h.tags && !!this.h.camera;
    const now = performance.now();
    if (!on) {
      if (this.tagList.length) this.setTags([]);
      return;
    }
    if (now - this.tagT > 150) {
      this.tagT = now;
      let list = this.h.tags!(3);
      if (list.length < 2) list = [];
      const sig = list.map((t) => `${t.id}|${t.key ?? ""}|${t.label}|${t.top}`).join(";");
      if (sig !== this.tagSig) {
        this.tagSig = sig;
        this.setTags(list);
      } else this.tagList = list;
      if (list.length) this.measureTags();
    }
    this.placeTags();
    void c;
  }

  private setTags(list: TouchTag[]): void {
    this.tagList = list;
    this.tagsEl.innerHTML = "";
    this.tagSpots = list.map(() => ({ x: 0, y: 0, from: 0, w: 0 }));
    this.tagEls = list.map((t) => {
      const d = div(`tc-tag${t.top ? " top" : ""}`, this.tagsEl);
      const sp = document.createElement("span");
      sp.textContent = tagText(t.label);
      d.append(sp);
      let id = -1,
        x0 = 0,
        y0 = 0;
      d.addEventListener(
        "touchstart",
        (e) => {
          e.preventDefault();
          e.stopPropagation();
          const p = e.changedTouches[0];
          id = p.identifier;
          x0 = p.clientX;
          y0 = p.clientY;
          d.classList.add("dn");
        },
        { passive: false },
      );
      d.addEventListener(
        "touchend",
        (e) => {
          e.preventDefault();
          e.stopPropagation();
          d.classList.remove("dn");
          const p = [...e.changedTouches].find((q) => q.identifier === id);
          id = -1;
          if (!p || Math.hypot(p.clientX - x0, p.clientY - y0) > 20) return;
          const cur = this.tagList.find((q) => q.id === t.id && q.key === t.key) ?? t;
          if (DANGER.test(cur.label)) return; // never fire those from a tag (the capsule asks for a hold)
          if (this.h.pickTag?.(cur)) this.h.tap("KeyE");
        },
        { passive: false },
      );
      d.addEventListener("touchcancel", () => ((id = -1), d.classList.remove("dn")));
      return d;
    });
  }

  private measureTags(): void {
    const o = this.el.getBoundingClientRect();
    this.plates.right = this.plates.bottom = 0;
    for (const el of document.querySelectorAll(PHONE ? ".hud-tl,.minimap,.drv-heat" : ".hud-tl,.drv-heat")) {
      const r = el.getBoundingClientRect();
      if (!r.width) continue;
      this.plates.right = Math.max(this.plates.right, r.right - o.left);
      this.plates.bottom = Math.max(this.plates.bottom, r.bottom - o.top);
    }
    this.tagEls.forEach((el, i) => (this.tagSpots[i].w = el.offsetWidth));
  }

  private placeTags(): void {
    const cam = this.h.camera?.();
    if (!cam || !this.tagEls.length) return;
    const r = this.el.getBoundingClientRect();
    const W = r.width,
      H = r.height;
    const inside = !!this.h.indoors?.();
    let n = 0;
    for (let i = 0; i < this.tagList.length; i++) {
      const t = this.tagList[i];
      const el = this.tagEls[i];
      if (!el) continue;
      const y = t.y ?? (this.h.heightAt ? this.h.heightAt(t.x, t.z) : 0);
      V.set(t.x, y + (inside ? 1.55 : 2.1), t.z).project(cam);
      const sx = (V.x * 0.5 + 0.5) * W,
        sy = (-V.y * 0.5 + 0.5) * H;
      const spot = this.tagSpots[i];
      const ok = V.z < 1 && V.z > -1 && sx > 30 && sx < W - 30 && sy > 50 && sy < H - 10;
      if (!ok || underThumb(sx, sy, W, H)) {
        if (el.style.visibility !== "hidden") el.style.visibility = "hidden";
        continue;
      }
      const half = spot.w / 2 + 6;
      spot.x = Math.round(Math.max(half, Math.min(W - half, sx)));
      spot.y = spot.from = Math.round(Math.max(60, sy));
      this.placed[n] = spot;
      this.placedEls[n++] = el;
    }
    spreadTags(this.placed, n, this.plates);
    for (let i = 0; i < n; i++) {
      const { x, y: moved, from } = this.placed[i];
      const y = underThumb(x, moved, W, H) ? from : moved;
      this.placedEls[i].style.visibility = "";
      this.placedEls[i].style.transform = `translate(${x}px,${y}px) translate(-50%,-100%)`;
    }
  }
}

// a tag must never sit under a thumb: the right cluster and the stick corner
const underThumb = (x: number, y: number, W: number, H: number): boolean => (x > W - 250 && y > H - 200) || (x < 190 && y > H - 190);

function esc(s: string): string {
  return s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
}
function div(cls: string, parent: HTMLElement): HTMLDivElement {
  const d = document.createElement("div");
  d.className = cls;
  parent.append(d);
  return d;
}
function vis(el: HTMLElement, on: boolean): void {
  if (el.classList.contains("on") !== on) el.classList.toggle("on", on);
}
