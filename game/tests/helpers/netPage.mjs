import { installBrowserStubs } from "./browser.mjs";

/** Just enough of a page for `new Net(...)`: call it before importing the client. Returns the maker of empty elements. */
export function installNetPage(storage) {
  installBrowserStubs({ storage });
  const node = () => {
    const el = {
      children: [],
      dataset: {},
      style: {},
      className: "",
      textContent: "",
      classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
      append(...n) {
        for (const c of n) if (typeof c === "object") (c.parent = el), el.children.push(c);
      },
      remove() {
        el.parent?.children.splice(el.parent.children.indexOf(el), 1);
      },
      addEventListener() {},
    };
    return el;
  };
  const canvas = document.createElement;
  Object.assign(document, {
    getElementById: () => null,
    createElement: (n) => (n === "canvas" ? canvas(n) : node()),
    createTextNode: (textContent) => ({ textContent }),
    head: node(),
  });
  return node;
}
