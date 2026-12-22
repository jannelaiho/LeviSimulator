import { parsePrompt, plainPart } from "./parsePrompt";

const KEY = /^\s*(?:Hold )?<b>(?:Hold )?([^<]+)<\/b>/i;
const WHEEL = /^\s*<strong>Wheel<\/strong>/i;

/** True when every part of the prompt line is already written on a touch button. `action` is the prompt on the action button, whose hold label may list several things: "invite · give". */
export function promptOnButtons(html: string, keys: ReadonlySet<string>, action: string): boolean {
  const { hold } = parsePrompt(action);
  const held = hold ? hold.split(" · ") : [];
  return html.split(" · ").every((part) => {
    const key = KEY.exec(part)?.[1].trim().toLowerCase();
    return key === undefined ? WHEEL.test(part) || held.includes(plainPart(part)) : keys.has(key);
  });
}

/** Whether to hide the prompt line because the buttons say it all. The line keeps its last text while it fades out and the button is empty by then, so the last answer holds. */
export class PromptHider {
  private html = "";
  private hidden = false;

  update(html: string, keys: ReadonlySet<string>, action: string): boolean {
    if (action || html !== this.html) this.hidden = promptOnButtons(html, keys, action);
    this.html = html;
    return this.hidden;
  }
}
