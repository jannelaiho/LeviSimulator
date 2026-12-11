/**
 * Character creator (name, body, skin, hair, clothes, rewards) with a live rotating preview,
 * and the recovery-code dialog.
 */
import "./profiles.css";
import { cleanNick, NICK_MAX } from "../net/protocol";
import { randomNick } from "../net/identity";
import { REWARDS } from "../sim/progress";
import {
  ACCENT_COLOURS,
  BOOT_STYLES,
  effectiveLook,
  FACE_STYLES,
  GEAR_COLOURS,
  HAIR_COLOURS,
  HAND_STYLES,
  HAIR_STYLES,
  HAT_COLOURS,
  HAT_STYLES,
  hex,
  JACKET_COLOURS,
  JACKET_STYLES,
  OFF_ON,
  PANTS_COLOURS,
  PANTS_STYLES,
  SUIT_STYLES,
  randomCharLook,
  REWARD_LOOKS,
  SKIN_ORDER,
  SKIN_TONES,
  toRigLook,
  type CharLook,
} from "./look";
import type { LookPreview } from "./preview";

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const LOOK_NUMBER_KEYS = [
  "height",
  "build",
  "skin",
  "hair",
  "hairStyle",
  "face",
  "jacket",
  "jacketStyle",
  "accent",
  "pants",
  "pantsStyle",
  "hat",
  "scarf",
  "gear",
  "hands",
  "boots",
  "pack",
  "pass",
  "stickers",
  "suit",
] as const;

export function guard(el: HTMLElement): void {
  for (const ev of ["click", "mousedown", "pointerdown", "keydown", "keyup", "wheel"]) el.addEventListener(ev, (e) => e.stopPropagation());
}

export interface CreatorResult {
  name: string;
  look: CharLook;
}

export function toggleWear(l: CharLook, id: string): void {
  if (l.wear.includes(id)) {
    l.wear = l.wear.filter((x) => x !== id);
    return;
  }
  const slot = (x: string) => (REWARD_LOOKS[x]?.slot === "suit" ? "jacket" : REWARD_LOOKS[x]?.slot);
  l.wear = [...l.wear.filter((x) => slot(x) !== slot(id)), id];
}

export class Creator {
  private o: HTMLDivElement;
  private look: CharLook = randomCharLook();
  private name = "";
  private unlocked: string[] = [];
  private done: ((r: CreatorResult | null) => void) | null = null;

  constructor(
    parent: HTMLElement,
    private preview: LookPreview,
  ) {
    this.o = document.createElement("div");
    this.o.className = "overlay pf-creator";
    parent.append(this.o);
    guard(this.o);
    this.o.addEventListener("keydown", (e) => {
      if (e.key === "Escape") this.finish(null);
    });
  }

  get isOpen(): boolean {
    return this.o.classList.contains("show");
  }

  open(init?: { name: string; look: CharLook; unlocked: string[] }, title = init ? "Edit character" : "New character"): Promise<CreatorResult | null> {
    this.look = init ? { ...init.look, wear: [...init.look.wear] } : randomCharLook();
    this.name = init?.name ?? randomNick();
    this.unlocked = init?.unlocked ?? [];
    // Skip the substantial first WebGL render in the live creator preview on touch devices.
    const touchDevice = navigator.maxTouchPoints > 0 || window.matchMedia("(pointer: coarse)").matches;
    this.o.innerHTML = `
      <div class="pf-side">
        <h2>${esc(title)}</h2>
        <div class="pf-form"></div>
        <div class="pf-foot"><button class="btn" data-k="rand">Randomise</button><span class="grow"></span><button class="btn" data-k="cancel">Cancel</button><button class="btn primary" data-k="ok">${init ? "Save" : "Create"}</button></div>
      </div>
      <div class="pf-stage"><div class="hint">${touchDevice ? "3D preview paused on touch devices" : "Drag to turn"}</div></div>`;
    this.o.querySelector<HTMLButtonElement>("[data-k=cancel]")!.onclick = () => this.finish(null);
    this.o.querySelector<HTMLButtonElement>("[data-k=ok]")!.onclick = () => this.submit();
    this.o.querySelector<HTMLButtonElement>("[data-k=rand]")!.onclick = () => {
      const keepWear = this.look.wear;
      this.look = { ...randomCharLook(), wear: keepWear };
      this.renderForm();
    };
    this.renderForm();
    this.o.classList.add("show");
    if (!touchDevice) this.preview.start(this.o.querySelector(".pf-stage")!);
    return new Promise((res) => (this.done = res));
  }

  private submit(): void {
    const n = cleanNick(this.name);
    if (!n || n !== this.name) {
      this.o.querySelector<HTMLInputElement>("input[data-k=name]")?.focus();
      return;
    }
    this.finish({ name: n, look: this.look });
  }

  private finish(r: CreatorResult | null): void {
    this.preview.stop();
    this.o.classList.remove("show");
    const d = this.done;
    this.done = null;
    d?.(r);
  }

  private refreshPreview(): void {
    this.preview.setLook(toRigLook(effectiveLook(this.look, this.unlocked)));
  }

  private renderForm(): void {
    const L = this.look;
    const form = this.o.querySelector<HTMLDivElement>(".pf-form")!;
    const sw = (key: keyof CharLook, list: number[]) =>
      `<div class="pf-sw" data-sw="${key}">${list.map((c) => `<button data-v="${c}" class="${L[key] === c ? "on" : ""}" style="background:${hex(c)}" title="${hex(c)}"></button>`).join("")}</div>`;
    const seg = (key: keyof CharLook, names: string[]) =>
      `<div class="pf-seg" data-seg="${key}">${names.map((n, i) => `<button data-v="${i}" class="${L[key] === i ? "on" : ""}">${n}</button>`).join("")}</div>`;
    const f = (label: string, html: string) => `<div class="pf-f"><label>${label}</label><div>${html}</div></div>`;
    const skins = `<div class="pf-sw" data-sw="skin">${SKIN_ORDER.map((i) => `<button data-v="${i}" class="${L.skin === i ? "on" : ""}" style="background:${hex(SKIN_TONES[i])}"></button>`).join("")}</div>`;
    const rewards = REWARDS.filter((r) => this.unlocked.includes(r.id));
    form.innerHTML =
      `<div class="pf-sec">Who</div>` +
      f(
        "Name",
        `<input type="text" data-k="name" maxlength="${NICK_MAX}" value="${esc(this.name)}" spellcheck="false" title="2–${NICK_MAX} letters, digits, _ . -">`,
      ) +
      f("Height", `<input type="range" data-r="height" min="0.9" max="1.1" step="0.01" value="${L.height}">`) +
      f("Build", `<input type="range" data-r="build" min="0.95" max="1.18" step="0.01" value="${L.build}">`) +
      f("Skin", skins) +
      `<div class="pf-sec">Hair</div>` +
      f("Style", seg("hairStyle", HAIR_STYLES)) +
      f("Face", seg("face", FACE_STYLES)) +
      f("Colour", sw("hair", HAIR_COLOURS)) +
      `<div class="pf-sec">Jacket</div>` +
      f("Style", seg("jacketStyle", JACKET_STYLES)) +
      f("Colour", sw("jacket", JACKET_COLOURS)) +
      f("Detail", sw("accent", ACCENT_COLOURS)) +
      f("Lift pass", seg("pass", OFF_ON)) +
      `<div class="pf-sec">Pants</div>` +
      f("Outfit", seg("suit", SUIT_STYLES)) +
      f("Style", seg("pantsStyle", PANTS_STYLES)) +
      (L.suit ? "" : f("Colour", sw("pants", PANTS_COLOURS))) +
      `<div class="pf-sec">Hands &amp; feet</div>` +
      f("Hands", seg("hands", HAND_STYLES)) +
      f("Boots", seg("boots", BOOT_STYLES)) +
      `<div class="pf-sec">Head &amp; gear</div>` +
      f("Hat", seg("hatType", HAT_STYLES)) +
      f("Colour", sw("hat", HAT_COLOURS)) +
      (L.hatType === 0
        ? f(
            "Goggles",
            `<div class="pf-seg" data-bool="goggles"><button data-v="0" class="${L.goggles ? "" : "on"}">None</button><button data-v="1" class="${L.goggles ? "on" : ""}">On the beanie</button></div>`,
          )
        : "") +
      (L.hatType === 1 ? f("Stickers", seg("stickers", OFF_ON)) : "") +
      f("Scarf", sw("scarf", [...new Set([L.jacket, ...HAT_COLOURS])])) +
      f("Skis", sw("gear", GEAR_COLOURS)) +
      f("Backpack", seg("pack", OFF_ON)) +
      (rewards.length
        ? `<div class="pf-sec">Earned</div>` +
          f(
            "Wear",
            `<div class="pf-sw">${rewards.map((r) => `<button class="rw ${L.wear.includes(r.id) ? "on" : ""}" data-wear="${r.id}">${esc(r.name)}</button>`).join("")}</div>`,
          )
        : "");
    const nameIn = form.querySelector<HTMLInputElement>("input[data-k=name]")!;
    nameIn.addEventListener("input", () => {
      this.name = nameIn.value;
      const n = cleanNick(nameIn.value);
      nameIn.classList.toggle("bad", !n || n !== nameIn.value);
    });
    nameIn.addEventListener("keydown", (e) => {
      if (e.key === "Enter") this.submit();
    });
    form.querySelectorAll<HTMLInputElement>("input[data-r]").forEach((r) =>
      r.addEventListener("input", () => {
        const key = LOOK_NUMBER_KEYS.find((k) => k === r.dataset.r);
        if (!key) return;
        L[key] = Number(r.value);
        this.refreshPreview();
      }),
    );
    form.querySelectorAll<HTMLElement>("[data-sw]").forEach((g) =>
      g.querySelectorAll<HTMLButtonElement>("button").forEach((b) => {
        b.onclick = () => {
          const key = LOOK_NUMBER_KEYS.find((k) => k === g.dataset.sw);
          if (!key) return;
          L[key] = Number(b.dataset.v);
          g.querySelectorAll("button").forEach((x) => x.classList.toggle("on", x === b));
          this.refreshPreview();
        };
      }),
    );
    form.querySelectorAll<HTMLElement>("[data-seg]").forEach((g) =>
      g.querySelectorAll<HTMLButtonElement>("button").forEach((b) => {
        b.onclick = () => {
          const value = Number(b.dataset.v);
          if (g.dataset.seg === "hatType") {
            if (value !== 0 && value !== 1 && value !== 2) return;
            L.hatType = value;
          } else {
            const key = LOOK_NUMBER_KEYS.find((k) => k === g.dataset.seg);
            if (!key) return;
            L[key] = value;
          }
          // these show or hide other rows
          if (g.dataset.seg === "hatType" || g.dataset.seg === "suit") return this.rerender();
          g.querySelectorAll("button").forEach((x) => x.classList.toggle("on", x === b));
          this.refreshPreview();
        };
      }),
    );
    form.querySelectorAll<HTMLElement>("[data-bool]").forEach((g) =>
      g.querySelectorAll<HTMLButtonElement>("button").forEach((b) => {
        b.onclick = () => {
          if (g.dataset.bool !== "goggles") return;
          L.goggles = b.dataset.v === "1";
          g.querySelectorAll("button").forEach((x) => x.classList.toggle("on", x === b));
          this.refreshPreview();
        };
      }),
    );
    form.querySelectorAll<HTMLButtonElement>("[data-wear]").forEach((b) => {
      b.onclick = () => {
        toggleWear(L, b.dataset.wear!);
        this.rerender();
      };
    });
    this.refreshPreview();
  }

  private rerender(): void {
    const form = this.o.querySelector<HTMLDivElement>(".pf-form")!;
    const top = form.scrollTop;
    this.renderForm();
    form.scrollTop = top;
  }
}

export class CodeDialog {
  private o: HTMLDivElement;
  constructor(parent: HTMLElement) {
    this.o = document.createElement("div");
    this.o.className = "overlay pf-code";
    parent.append(this.o);
    guard(this.o);
  }

  show(name: string, code: string): void {
    this.o.innerHTML = `<div class="card"><h2>Recovery code · ${esc(name)}</h2>
      <p>Everything about this character (look, skills, rewards, money, quests, where you left them) in one line of text. Keep it somewhere safe, or paste it into <b>Import code</b> on another device. It stays on your device unless you copy it.</p>
      <textarea readonly spellcheck="false"></textarea><div class="err"></div>
      <div class="row"><button class="btn" data-k="dl">Download .txt</button><button class="btn" data-k="copy">Copy</button><button class="btn primary" data-k="close">Done</button></div></div>`;
    const ta = this.o.querySelector("textarea")!;
    ta.value = code;
    this.o.querySelector<HTMLButtonElement>("[data-k=close]")!.onclick = () => this.hide();
    this.o.querySelector<HTMLButtonElement>("[data-k=copy]")!.onclick = async () => {
      ta.select();
      const err = this.o.querySelector(".err")!;
      try {
        await navigator.clipboard.writeText(code);
        err.textContent = "Copied.";
      } catch {
        err.textContent = "Select the text and copy it (Ctrl/Cmd + C).";
      }
    };
    this.o.querySelector<HTMLButtonElement>("[data-k=dl]")!.onclick = () => {
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([code + "\n"], { type: "text/plain" }));
      a.download = `levi-${name}.txt`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    };
    this.o.classList.add("show");
    ta.focus();
    ta.select();
  }

  ask(onCode: (code: string) => Promise<string | null>): void {
    this.o.innerHTML = `<div class="card"><h2>Import a character</h2>
      <p>Paste a recovery code (starts with <b>LEVI1.</b>). The character is added as a new slot on this device.</p>
      <textarea spellcheck="false" placeholder="LEVI1.…"></textarea><div class="err"></div>
      <div class="row"><button class="btn" data-k="close">Cancel</button><button class="btn primary" data-k="ok">Import</button></div></div>`;
    const ta = this.o.querySelector("textarea")!;
    const err = this.o.querySelector(".err")!;
    this.o.querySelector<HTMLButtonElement>("[data-k=close]")!.onclick = () => this.hide();
    this.o.querySelector<HTMLButtonElement>("[data-k=ok]")!.onclick = async () => {
      err.textContent = "";
      const e = await onCode(ta.value.trim());
      if (e) err.textContent = e;
      else this.hide();
    };
    this.o.classList.add("show");
    ta.focus();
  }

  hide(): void {
    this.o.classList.remove("show");
  }
}
