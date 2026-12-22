import { onPrefs, prefs } from "../ui/prefs";

const GROW_BELOW = 24;
const PX = /^([\d.]+)px$/;
/** The labels of touch buttons fill their buttons already. */
const FIXED = /\.tc(\b|-)/;

export const biggerPx = (px: number): number => (px >= GROW_BELOW ? px : Math.max(14, Math.round(px * 1.25)));

interface Grown {
  style: CSSStyleDeclaration;
  prop: string;
  was: string;
  priority: string;
}

const grown: Grown[] = [];
const seen = new WeakSet<CSSStyleSheet>();
let watcher: MutationObserver | null = null;

function grow(style: CSSStyleDeclaration, prop: string): void {
  const was = style.getPropertyValue(prop).trim();
  const px = Number(PX.exec(was)?.[1]);
  if (!px || biggerPx(px) === px) return;
  const priority = style.getPropertyPriority(prop);
  grown.push({ style, prop, was, priority });
  style.setProperty(prop, `${biggerPx(px)}px`, priority);
}

function growRules(rules: CSSRuleList): void {
  for (const rule of rules) {
    if (rule instanceof CSSStyleRule && !FIXED.test(rule.selectorText)) {
      grow(rule.style, "font-size");
      for (const name of rule.style) if (name.startsWith("--t-")) grow(rule.style, name);
    }
    const inner = (rule as CSSGroupingRule).cssRules;
    if (inner?.length) growRules(inner);
  }
}

function growAll(): void {
  for (const sheet of document.styleSheets) {
    if (seen.has(sheet)) continue;
    try {
      growRules(sheet.cssRules);
      seen.add(sheet);
    } catch {
      // a style sheet that is still loading, or one of a browser extension, cannot be read
    }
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
  for (const g of grown.splice(0)) g.style.setProperty(g.prop, g.was, g.priority);
  for (const sheet of document.styleSheets) seen.delete(sheet);
}

export function mountBigText(): void {
  set(prefs.bigText);
  onPrefs((p) => set(p.bigText));
}
