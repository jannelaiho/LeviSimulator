import { onPrefs, prefs } from "../ui/prefs";

const GROW_BELOW = 24;
const PX = /(?:^|\s)([\d.]+)px(?=\s|\/|$)/;
/** Labels that fill their place already: touch buttons, wheels (the hand wheel grows whole instead) and app names. */
const FIXED = /\.(tc|rwheel|ph-app)\b/;

export const biggerPx = (px: number): number => (px >= GROW_BELOW ? px : Math.max(14, Math.round(px * 1.25)));

type RuleList = CSSStyleSheet | CSSGroupingRule | CSSStyleRule;
type Style = Pick<CSSStyleDeclaration, "getPropertyValue" | "getPropertyPriority"> & Iterable<string>;

/** The declarations that make the text of a rule bigger, or "" when it sets no size in px. */
export function biggerStyle(style: Style): string {
  const out: string[] = [];
  const grow = (from: string, to: string): void => {
    const px = Number(PX.exec(style.getPropertyValue(from))?.[1]);
    if (px && biggerPx(px) !== px) out.push(`${to}:${biggerPx(px)}px${style.getPropertyPriority(from) && " !important"}`);
  };
  // the size inside a `font` that names a variable can be read from the shorthand only
  grow(style.getPropertyValue("font-size") ? "font-size" : "font", "font-size");
  for (const name of style) if (name.startsWith("--t-")) grow(name, name);
  return out.join(";");
}

const added: { list: RuleList; rule: CSSRule }[] = [];
let seen = new WeakSet<CSSStyleSheet>();
let watcher: MutationObserver | null = null;

/** Puts a rule of the same weight right after each rule that sets a small size, so taking it out again leaves no trace. */
function growRules(list: RuleList): void {
  for (let i = list.cssRules.length - 1; i >= 0; i--) {
    const rule = list.cssRules[i];
    if ((rule as CSSGroupingRule).cssRules?.length) growRules(rule as CSSGroupingRule);
    if (!(rule instanceof CSSStyleRule) || FIXED.test(rule.selectorText)) continue;
    const bigger = biggerStyle(rule.style);
    if (!bigger) continue;
    list.insertRule(`${rule.selectorText}{${bigger}}`, i + 1);
    added.push({ list, rule: list.cssRules[i + 1] });
  }
}

function growAll(): void {
  for (const sheet of document.styleSheets) {
    if (seen.has(sheet)) continue;
    let ready = false;
    try {
      ready = !!sheet.cssRules;
    } catch {
      // a style sheet that is still loading, or one of a browser extension, cannot be read
    }
    if (!ready) continue;
    seen.add(sheet);
    growRules(sheet);
  }
}

function set(on: boolean): void {
  if (on === !!watcher) return;
  document.documentElement.classList.toggle("big-text", on);
  if (on) {
    growAll();
    watcher = new MutationObserver(growAll);
    watcher.observe(document.head, { childList: true });
    return;
  }
  watcher?.disconnect();
  watcher = null;
  for (const { list, rule } of added.splice(0)) list.deleteRule([...list.cssRules].indexOf(rule));
  seen = new WeakSet();
}

export function mountBigText(): void {
  set(prefs.bigText);
  onPrefs((p) => set(p.bigText));
}
