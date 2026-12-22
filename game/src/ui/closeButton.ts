import { TOUCH } from "./device";

export const closeButton = (touch = TOUCH): string => `<button type="button" data-a="close">Close${touch ? "" : " <kbd>Esc</kbd>"}</button>`;
