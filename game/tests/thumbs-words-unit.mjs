import { buttonWords } from "./e2e/helpers/thumbsPage.mjs";

const element = ({ text = "", label = null, title = null, inside = [] }) => ({
  innerText: text,
  getAttribute: (name) => ({ "aria-label": label, title })[name] ?? null,
  querySelectorAll: () => inside,
});
const found = (e, text) => buttonWords(e).some((w) => new RegExp(text, "i").test(w));

let failed = 0;
const check = (ok, what) => {
  if (!ok) failed++;
  console.log(`${ok ? "PASS" : "FAIL"} ${what}`);
};

const unread = element({ text: " 1 ", label: "Phone" });
check(found(unread, "Phone"), "a button whose text is its unread number is found by its name");
check(found(unread, "^1$"), "and still by the number it shows");
check(found(element({ title: "Radio" }), "radio"), "a button with only a hint is found by the hint");
check(found(element({ inside: [element({ label: "Handbrake" })] }), "Handbrake"), "a button is found by the name of the picture inside it");
check(found(element({ text: "Enter" }), "Enter"), "a button with plain text is found by its text");
check(!found(element({ text: "Enter", label: "" }), "Phone"), "a button that says something else is not found");
check(buttonWords(element({})).length === 0, "a button that says nothing gives no words");
process.exit(failed ? 1 : 0);
