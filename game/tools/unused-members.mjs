import { parseSync } from "vite";

// Called by the runtime, the browser or three.js, so no code of ours has to name them.
const CALLED_FROM_OUTSIDE = new Set([
  "alarm",
  "attributeChangedCallback",
  "connectedCallback",
  "disconnectedCallback",
  "fetch",
  "onAfterRender",
  "onBeforeRender",
  "process",
  "toJSON",
  "toString",
  "valueOf",
  "webSocketClose",
  "webSocketError",
  "webSocketMessage",
]);

function declared(file, code) {
  const out = [];
  const visit = (node, owner) => {
    if (Array.isArray(node)) {
      for (const n of node) visit(n, owner);
      return;
    }
    if (!node || typeof node.type !== "string") return;
    if (node.type === "ClassDeclaration" || node.type === "ClassExpression") owner = node.id?.name ?? "(class)";
    if (node.type === "MethodDefinition" && node.kind !== "constructor" && !node.computed && node.key.type === "Identifier")
      out.push({ file, owner, name: node.key.name });
    for (const v of Object.values(node)) if (v && typeof v === "object") visit(v, owner);
  };
  visit(parseSync(file, code).program, "");
  return out;
}

/** Methods and getters whose name stands nowhere but where it is declared. `corpus` must hold the sources too. */
export function unusedMembers(sources, corpus) {
  const members = sources.flatMap(([file, code]) => declared(file, code));
  const declarations = new Map();
  for (const { name } of members) declarations.set(name, (declarations.get(name) ?? 0) + 1);
  const uses = new Map();
  for (const text of corpus) {
    for (const [word] of text.matchAll(/[A-Za-z_$][\w$]*/g)) if (declarations.has(word)) uses.set(word, (uses.get(word) ?? 0) + 1);
  }
  return members
    .filter(({ name }) => !CALLED_FROM_OUTSIDE.has(name) && (uses.get(name) ?? 0) <= declarations.get(name))
    .map(({ file, owner, name }) => `${file} classMembers: ${owner}.${name}`);
}
