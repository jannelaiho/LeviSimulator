import { TOUCH } from "../ui/device";

export const keyHint = (key: string, word: string, touch = TOUCH): string =>
  touch ? `<span class="k"><b data-code="Key${key}">${word}</b></span>` : `<span class="k"><b>${key}</b>${word}</span>`;
