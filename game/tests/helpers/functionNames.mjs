import { parseSync } from "vite";

const isFunction = (node) => /^(FunctionDeclaration|FunctionExpression|ArrowFunctionExpression)$/.test(node.type);
const isClass = (node) => /^Class(Declaration|Expression)$/.test(node.type);
const ownName = (key) => key.name ?? (key.value === undefined ? "[...]" : String(key.value));

const startAfter = (before) => (isFunction(before) || isClass(before) ? before.end : before.start);

/** What a node calls the function, class or object written in it, or null when it gives no name. */
function nameFrom(node) {
  switch (node.type) {
    case "MethodDefinition":
    case "PropertyDefinition":
    case "Property": {
      const key = node.computed ? "[...]" : ownName(node.key);
      return node.kind === "get" || node.kind === "set" ? `${node.kind} ${key}` : key;
    }
    case "VariableDeclarator":
      return node.id.name ?? null;
    case "AssignmentExpression":
      return node.left.property?.name ?? node.left.name ?? null;
    case "CallExpression":
    case "NewExpression":
      return `${node.callee.property?.name ?? node.callee.name ?? ""}(...)`;
    default:
      return null;
  }
}

/** The functions and classes of a source, outer before inner: { start, end, name }, with the names around each in front of its own. */
function scopesOf(file, source) {
  const { program, errors } = parseSync(file, source);
  if (errors.length) throw new Error(`${file} could not be read: ${errors[0].message}`);
  const scopes = [];
  const visit = (node, names, namedBy) => {
    if (Array.isArray(node)) {
      for (const child of node) visit(child, names, namedBy);
      return;
    }
    if (typeof node?.type !== "string") return;
    let inside = names;
    let giver = null;
    if (isFunction(node) || isClass(node)) {
      const own = node.id?.name ?? (namedBy ? null : "(unnamed)");
      if (own && own !== names.at(-1)) inside = [...names, own];
      scopes.push({ start: namedBy?.start ?? node.start, end: node.end, name: inside.join(" > ") });
    } else {
      const name = nameFrom(node);
      if (name) {
        inside = [...names, name];
        giver = node;
      }
    }
    const call = /^(Call|New)Expression$/.test(node.type);
    for (const [key, child] of Object.entries(node)) {
      if (!child || typeof child !== "object") continue;
      if (call && key !== "arguments") visit(child, names, null);
      // a minified build's source map often has no entry at a callback, so its place is found at the word or the argument before it
      else if (call) child.forEach((given, i) => visit(given, inside, { start: startAfter(child[i - 1] ?? node.callee.property ?? node.callee) }));
      else visit(child, inside, giver);
    }
  };
  visit(program, [], null);
  return scopes;
}

/**
 * Names the function that begins at a place of a source, so that it can be found again in another version, where its line has moved:
 * `(line, column) => "Crowd > update > forEach(...)"`, both counted from 0. Empty for code outside every function.
 */
export function functionNames(file, source) {
  const scopes = scopesOf(file, source);
  const lines = [0];
  for (let i = source.indexOf("\n"); i >= 0; i = source.indexOf("\n", i + 1)) lines.push(i + 1);
  return (line, column) => {
    const at = lines[line] + column;
    let best = null;
    for (const scope of scopes) if (scope.start <= at && at < scope.end && !(best?.start > scope.start)) best = scope;
    return best?.name ?? "";
  };
}
