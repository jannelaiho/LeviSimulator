import { equipShown } from "../equip/slot";
import { MENU } from "../menu/names";
import { type ActionKind, needsConfirm } from "../player/actionKind";
import type { Stow } from "../player/stow";
import { buttonNote, parsePrompt } from "./parsePrompt";
import { PromptHider } from "./promptDup";
import { setHTML, setText } from "./setHtml";
import { CaptionOnce, rackCaption, skisPillLabel, skisPillShown, stowLabel } from "./skisPill";
import { subtitles } from "./subtitles";
import type { TouchConfirm } from "./touchConfirm";
import { div, show } from "./touchDom";
import { ICON, handsIcon, iconFor, setPicture } from "./touchIcons";
import type { TMode } from "./touchModes";
import type { TouchCtx } from "./touchTypes";

const CAPTION_MS = 6000;

export interface ActionButtons {
  e: HTMLElement;
  hands: HTMLElement;
  skis: HTMLElement;
  stow: HTMLElement;
  jump: HTMLElement;
  emote: HTMLElement;
  aim: HTMLElement;
  punch: HTMLElement;
  gear: HTMLElement;
}

function shortQ(label: string, kind?: ActionKind | null): string {
  if (!label) return "";
  if (kind === "put") return "Put down";
  return label.length <= 9 ? label : label.split(" ")[0];
}

export class TouchLabels {
  jumpLabel = "Jump";
  private hider = new PromptHider();

  constructor(
    private b: ActionButtons,
    private risk: TouchConfirm,
    private canEmote: () => boolean,
  ) {}

  stowNamed(): boolean {
    return this.stowCaption.settled(performance.now());
  }

  update(c: TouchCtx, mode: TMode, menuOpen: boolean): void {
    this.setE(c.e, needsConfirm(c.eKind), c.mode === "drive");
    if (performance.now() > this.eReadAt && !this.risk.danger) this.b.e.classList.toggle("read", true);
    this.setHands(c, mode);
    if (performance.now() > this.hReadAt) this.b.hands.classList.toggle("read", true);
    const foot = c.mode === "walk" || c.mode === "inside";
    show(this.b.emote, foot && !c.gun && this.canEmote());
    show(this.b.aim, c.gun);
    const punch = foot && !!c.fighting && !c.gun && equipShown.icon !== "hand";
    show(this.b.punch, punch);
    this.b.hands.classList.toggle("crowded", punch);
    const cp = c.c ?? "";
    if (cp !== this.cSig) {
      const { label, hold } = parsePrompt(cp);
      this.cSig = cp;
      this.cLabel = label;
      this.cHold = hold;
      this.cRack = rackCaption(hold);
    }
    const cKind = c.cKind ?? null;
    if (cKind === "skisOff") this.lastOff = this.cLabel;
    const skis = skisPillLabel(c.skisWorn ?? false, this.cLabel, this.lastOff);
    const eSame = !!cKind && !this.cHold && c.eKind === cKind;
    const skisShown = skisPillShown(c.mode, skis, cKind, eSame, mode);
    show(this.b.skis, skisShown);
    this.setStow(c.stow ?? null, stowLabel(c.stow ?? null, this.cHold, skisShown, !!c.fighting, mode), !c.camera && !menuOpen);
    // worn skis keep the button, and its last words, while they are too fast to take off
    const picture = cKind === "getUp" ? "getUp" : cKind === "skisOn" ? "skisOn" : "skisOff";
    if (skis) setPicture(this.b.skis, picture, skis);
    this.setRackCaption(skisShown ? this.cRack : "", !c.camera && !menuOpen);
    const pr = document.querySelector<HTMLElement>(".hud-prompt");
    const keys = new Set(["e", "q", "c", "space", this.jumpLabel.toLowerCase()]);
    const dup = !!pr && this.hider.update((pr as HTMLElement & { _h?: string })._h ?? pr.innerHTML, keys, c.e);
    document.documentElement.classList.toggle("tc-dup", dup);
    const jl = c.shotski
      ? "Drink"
      : c.xc
        ? "Pole"
        : c.mode === "lift"
          ? "▶▶"
          : mode === "conga"
            ? "Kick"
            : mode === "husky"
              ? "Brake"
              : c.mode === "drive"
                ? "Brake"
                : "Jump";
    if (this.b.jump.textContent !== jl) this.b.jump.textContent = jl;
    this.b.jump.classList.toggle("drink", !!c.shotski);
    this.jumpLabel = jl;
  }

  private eReadAt = 0;
  private eSig: string | null = null;
  private eRisky = false;
  private cSig = "";
  private cLabel = "";
  private lastOff = "";
  private cHold = "";
  private cRack = "";

  private setE(html: string, risky: boolean, driving: boolean): void {
    if (html === this.eSig && risky === this.eRisky) return;
    this.eSig = html;
    this.eRisky = risky;
    const { label, hold } = parsePrompt(html);
    this.risk.hold = hold;
    show(this.b.e, !!(label || hold));
    subtitles.recheck();
    if (!label && !hold) return;
    setHTML(this.b.e.querySelector(".ic")!, ICON[iconFor(label || hold)]);
    setText(this.b.e.querySelector(".t")!, label || hold.charAt(0).toUpperCase() + hold.slice(1));
    this.risk.guard(!!label && risky, driving);
    this.b.e.classList.toggle("danger", this.risk.danger);
    setText(this.b.e.querySelector(".h")!, buttonNote(label, this.risk.danger && !this.risk.tapHolds ? "" : hold, this.risk.danger));
    const len = (label || hold).length;
    this.b.e.classList.toggle("long", len > 22);
    this.b.e.classList.toggle("xlong", len > 36);
    this.eReadAt = performance.now() + CAPTION_MS;
    this.b.e.classList.remove("read");
  }

  private stowCaption = new CaptionOnce(CAPTION_MS);
  private setStow(what: Stow | null, label: string, inSight: boolean): void {
    const changed = this.stowCaption.set(label, performance.now(), inSight);
    const read = this.stowCaption.read();
    if (this.b.stow.classList.contains("read") !== read) this.b.stow.classList.toggle("read", read);
    if (!changed) return;
    show(this.b.stow, !!label);
    if (!label) return;
    const name = label.charAt(0).toUpperCase() + label.slice(1);
    if (this.b.stow.ariaLabel === name) return;
    setPicture(this.b.stow, what === "skis" ? "stow" : "putDown", name);
    div("cap", this.b.stow).textContent = name;
  }

  private rackCaptionOnce = new CaptionOnce(CAPTION_MS);
  private rackCap = document.createElement("div");
  private setRackCaption(text: string, inSight: boolean): void {
    if (this.rackCaptionOnce.set(text, performance.now(), inSight)) {
      this.rackCap.className = "cap";
      this.rackCap.textContent = text;
    }
    this.b.skis.classList.toggle("read", this.rackCaptionOnce.read());
    if (!text) this.rackCap.remove();
    else if (this.rackCap.parentElement !== this.b.skis) this.b.skis.append(this.rackCap);
  }

  private hSig = "";
  private hReadAt = 0;
  private setHands(c: TouchCtx, mode: TMode): void {
    const { label } = parsePrompt(c.q);
    const drive = c.mode === "drive";
    const vis = drive ? !!label : c.mode !== "crashed";
    show(this.b.gear, !drive && c.mode !== "crashed" && mode !== "derby" && mode !== "conga");
    const icon = drive ? "horn" : handsIcon(equipShown.icon, equipShown.verb, label);
    const word = shortQ(label, c.qKind);
    const sig = `${vis}|${icon}|${label}|${word}`;
    if (sig === this.hSig) return;
    this.hSig = sig;
    show(this.b.hands, vis);
    this.b.hands.querySelector(".ic")!.innerHTML = ICON[icon];
    this.b.hands.ariaLabel = label || (icon === "punch" ? "Punch" : MENU.gear);
    this.b.hands.querySelector(".cap")!.textContent = word;
    this.hReadAt = performance.now() + CAPTION_MS;
    this.b.hands.classList.remove("read");
  }
}
