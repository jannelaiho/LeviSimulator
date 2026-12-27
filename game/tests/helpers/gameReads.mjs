import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { SyntaxKind } from "typescript/ast";
import { serverFS } from "typescript/fs";
import { API, isTypeParameter, NodeBuilderFlags } from "typescript/sync";

const GAME = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const REPO = path.join(GAME, "..");
const GAME_CODE = [path.join(GAME, "src"), path.join(REPO, "places", "levi", "content")];
const SCRIPTS = [path.join(GAME, "tests"), path.join(GAME, "tools"), path.join(REPO, "tools")];
// these three are only ever in memory
const CONFIG = path.join(GAME, "tsconfig.game-reads.json");
const HANDLES = path.join(GAME, "tests", "game-reads-handles.d.ts");
const OUTSIDE = path.join(GAME, "tests", "game-reads-outside.ts");
const NO_SUCH_NAME = new Set([2304, 2339, 2551, 2552]);
const ANYTHING = "$anything";
const WRITE_IN_FULL = NodeBuilderFlags.NoTruncation | NodeBuilderFlags.UseFullyQualifiedType | NodeBuilderFlags.IgnoreErrors;

const { useOS } = serverFS;
const HOST_FILES = { directoryExists: useOS, getAccessibleEntries: useOS, realpath: useOS, stat: useOS, writeFile: useOS, removeFile: useOS };

const filesIn = (dir, wanted) =>
  fs
    .readdirSync(dir, { recursive: true })
    .filter((f) => wanted(f) && !f.includes("node_modules"))
    .map((f) => path.join(dir, f));

const walk = (node, see) => {
  see(node);
  node.forEachChild((child) => void walk(child, see));
};

const configOf = (files) =>
  JSON.stringify({
    extends: "./tsconfig.json",
    compilerOptions: { allowJs: true, checkJs: true, strict: false, skipLibCheck: false, types: ["vite/client", "node"] },
    files,
  });

/** What one game file hands to the scripts: `parts` of `window.__levi`, `globals` such as `window.__leviNet`, and `views` that add fields to the state. */
function handlesIn(sourceFile) {
  const found = { parts: [], globals: [], views: [] };
  const properties = (object) =>
    (object.properties ?? []).filter((p) => p.name?.text?.startsWith("__")).map((p) => ({ name: p.name, value: p.initializer ?? p.name }));
  walk(sourceFile, (n) => {
    if (n.kind === SyntaxKind.CallExpression) {
      const [first, second] = n.arguments;
      const called = n.expression.getText();
      if (called === "ctx.debug") found.parts.push({ name: first, value: second });
      else if (called === "ctx.debugGlobal") found.globals.push({ name: first, value: second });
      else if (called === "Object.assign") {
        if (/^(window|globalThis)$/.test(first.getText())) found.globals.push(...properties(second));
        let into = null;
        walk(first, (m) => {
          if (m.kind === SyntaxKind.PropertyAccessExpression && m.name.text.startsWith("__")) into = m.name;
        });
        if (into) found.globals.push({ name: into, value: second });
      }
    } else if (n.kind === SyntaxKind.BinaryExpression && n.operatorToken.kind === SyntaxKind.EqualsToken) {
      if (n.left.kind === SyntaxKind.PropertyAccessExpression && n.left.name.text.startsWith("__")) found.globals.push({ name: n.left.name, value: n.right });
    } else if (n.kind === SyntaxKind.VariableDeclaration && n.name.text === "levi" && n.initializer?.kind === SyntaxKind.AsExpression) {
      found.parts.push({ name: null, value: n.initializer.expression });
    } else if (n.kind === SyntaxKind.IntersectionType && n.types.some((t) => t.getText() === "SimState")) {
      found.views.push(...n.types.filter((t) => t.getText() !== "SimState"));
    }
  });
  return found;
}

function handleTypes(project, files, text) {
  const { checker, program } = project;
  const outside = program.getSourceFile(OUTSIDE);
  const written = (type) => checker.typeToString(isTypeParameter(type) ? checker.getBaseConstraintOfType(type) : type, outside, WRITE_IN_FULL);
  const typeOf = (node) => {
    const type = written(checker.getTypeAtLocation(node));
    if (!/: this\b/.test(type)) return type;
    let around = node;
    while (around.kind !== SyntaxKind.ClassDeclaration) around = around.parent;
    const self = written(checker.getDeclaredTypeOfSymbol(checker.getSymbolAtLocation(around.name)));
    return type.replace(/: this\b/g, () => `: ${self}`);
  };
  const nameOf = (node) =>
    node.kind === SyntaxKind.Identifier && node.parent.kind === SyntaxKind.CallExpression ? checker.getTypeAtLocation(node).value : node.text;
  const parts = [];
  const globals = new Map();
  const views = new Set();
  for (const f of files) {
    if (!/\bctx\.debug|\b__\w|SimState &|& SimState/.test(text(f))) continue;
    const found = handlesIn(program.getSourceFile(f));
    for (const { name, value } of found.parts) parts.push(name ? `{ "${nameOf(name)}": ${typeOf(value)} }` : typeOf(value));
    for (const { name, value } of found.globals) {
      const key = nameOf(name);
      if (key !== "__levi") globals.set(key, [...(globals.get(key) ?? []), `(${typeOf(value)})`]);
    }
    for (const view of found.views) {
      const type = checker.getTypeFromTypeNode(view);
      if (!checker.getIndexInfosOfType(type).length) views.add(`(${written(type)})`);
    }
  }
  return `type StateViews = ${[...views].join("\n  & ")};
type Levi = ${parts.join("\n  & ")};
declare module "../src/sim/types" { interface SimState extends StateViews {} }
declare global {
  var __levi: Levi;
  var ${ANYTHING}: any;
${[...globals].map(([name, types]) => `  var ${name}: ${types.join(" & ")};`).join("\n")}
}
export {};
`;
}

/** Code a script hands to the page as text (`--do "L.setup.ski()"`): `[{ line, code }]`. What is filled in later stands as `$anything`. */
function codeInStrings(sourceFile) {
  const constants = new Map();
  const textOf = (n) => {
    if (n.kind === SyntaxKind.StringLiteral || n.kind === SyntaxKind.NoSubstitutionTemplateLiteral) return n.text;
    if (n.kind === SyntaxKind.Identifier) return constants.get(n.text) ?? ANYTHING;
    if (n.kind !== SyntaxKind.TemplateExpression) return ANYTHING;
    return n.head.text + n.templateSpans.map((s) => textOf(s.expression) + s.literal.text).join("");
  };
  const found = [];
  walk(sourceFile, (n) => {
    if (n.kind === SyntaxKind.VariableDeclaration && n.initializer) {
      const text = textOf(n.initializer);
      if (text !== ANYTHING) constants.set(n.name.text, text);
    }
    if (![SyntaxKind.StringLiteral, SyntaxKind.NoSubstitutionTemplateLiteral, SyntaxKind.TemplateExpression].includes(n.kind)) return;
    const code = textOf(n);
    if (/\bL\.\w|\b__levi/.test(code)) found.push({ line: lineOf(sourceFile, n.getStart()), code });
  });
  return found;
}

/** Whether a script puts this name on `window` itself, for its own use. */
const setBy = (texts, name) => {
  const set = new RegExp(`\\b${name}(?: (?:=|\\?\\?=|\\|\\|=) |=(?!=)|\\+\\+|: )|(?:exposeFunction|exposeBinding)\\("${name}"`);
  return texts.some((t) => set.test(t));
};

const lineOf = (sourceFile, pos) => sourceFile.text.slice(0, pos).split("\n").length;

const nodeAt = (sourceFile, { pos, end }) => {
  let at = sourceFile;
  walk(sourceFile, (n) => {
    if (n.getStart() === pos && n.end === end) at = n;
  });
  return at;
};

/** The expression, or the pattern of a destructuring, that the missing member was looked for on; none for a name that stands alone. */
const ownerOf = (name) => {
  const n = name.parent;
  if (n.kind === SyntaxKind.BindingElement) return n.parent;
  return n.kind === SyntaxKind.PropertyAccessExpression && n.name === name ? n.expression : null;
};

/** `c` in `a.b ?? a.c` for the name `b`: a script that also runs older builds asks for both. */
const otherNames = (name) => {
  let n = name.parent;
  const names = [];
  const collect = (m) => {
    if (m.kind === SyntaxKind.PropertyAccessExpression) names.push(m.name);
    else if (m.kind === SyntaxKind.ParenthesizedExpression) collect(m.expression);
    else if (m.operatorToken?.kind === SyntaxKind.QuestionQuestionToken) {
      collect(m.left);
      collect(m.right);
    }
  };
  for (; n.parent && [SyntaxKind.BinaryExpression, SyntaxKind.ParenthesizedExpression].includes(n.parent.kind); n = n.parent) {
    if (n.parent.operatorToken?.kind !== SyntaxKind.QuestionQuestionToken) continue;
    collect(n.parent.left === n ? n.parent.right : n.parent.left);
  }
  return names;
};

/**
 * What the browser scripts read from the running game (`window.__levi` and the other debug handles) that the game does not have.
 * @param {Map<string, string>} [changed] text to use for a file, by its path from the top of the repository, in place of what is on disk
 * @returns {{ file: string, line: number, name: string, owner: string }[]}
 */
export function strayReads(changed = new Map()) {
  const memory = new Map([...changed].map(([f, text]) => [path.join(REPO, f), text]));
  const text = (f) => memory.get(f) ?? fs.readFileSync(f, "utf8");
  const gameFiles = GAME_CODE.flatMap((dir) => filesIn(dir, (f) => f.endsWith(".ts")));
  const inGame = new Set([...gameFiles, HANDLES].map((f) => f.toLowerCase()));
  // the handles are written down in a file of their own, which can only name types that are exported
  for (const f of gameFiles) {
    const kept = text(f);
    const open = kept.replace(/^(?=(?:declare |abstract )*(?:interface|type|class|enum|const enum) \w)/gm, "export ");
    if (open !== kept) memory.set(f, open);
  }
  const allScripts = SCRIPTS.flatMap((dir) => filesIn(dir, (f) => f.endsWith(".mjs") && !f.endsWith("-unit.mjs") && !path.basename(f).startsWith("zz-")));
  const scripts = allScripts.filter((f) => /\bwindow\.__\w|\b__levi|\bL\.\w/.test(text(f)));
  const scriptTexts = allScripts.map(text);
  for (const f of scripts)
    memory.set(f, text(f).replace(/(?<=\((?:[^()]*, )?)\bL(?=(?:, [^()]*)?\) =>)|(?<=\bfunction \w*\((?:[^()]*, )?)\bL(?=[,)])/g, "$& = window.__levi"));
  memory.set(OUTSIDE, "export {};\n");
  memory.set(CONFIG, configOf([OUTSIDE, ...scripts]));

  const api = new API({ cwd: GAME, fs: { ...HOST_FILES, readFile: (f) => memory.get(f) ?? useOS, fileExists: (f) => memory.has(f) || useOS } });
  try {
    const before = api.createSnapshot({ openProjects: [CONFIG] });
    const first = before.getConfiguredProject(CONFIG);
    memory.set(HANDLES, handleTypes(first, gameFiles, text));
    // the code that is looked at → the script it stands in, and the lines above it there
    const looked = new Map(scripts.map((f) => [f, { script: f, above: 0 }]));
    for (const script of scripts)
      codeInStrings(first.program.getSourceFile(script)).forEach(({ line, code }, i) => {
        const f = `${script}.${i}.js`;
        memory.set(f, `((L = window.__levi) => { ${code}\n});\nexport {};\n`);
        looked.set(f, { script, above: line - 1 });
      });
    memory.set(CONFIG, configOf([HANDLES, ...looked.keys()]));
    const { program, checker } = before
      .update({ openProjects: [CONFIG], fileNotifications: { changed: [CONFIG], created: [HANDLES, ...looked.keys()] } })
      .getConfiguredProject(CONFIG);
    const unclear = [...program.getSyntacticDiagnostics(HANDLES), ...program.getSemanticDiagnostics(HANDLES)];
    if (unclear.length) throw new Error(`the types of the debug handles could not be written down: ${unclear.map((d) => d.text).join("\n")}`);

    const fromGame = (type) =>
      type?.isUnionType() || type?.isIntersectionType()
        ? type.getTypes().some(fromGame)
        : !!type?.getSymbol()?.declarations.some((d) => inGame.has(d.path.toLowerCase()));
    const has = (type, name) => (type.isUnionType() ? type.getTypes().some((t) => has(t, name)) : !!checker.getPropertyOfType(type, name));
    const stray = [];
    for (const [f, { script, above }] of looked) {
      const missing = program.getSemanticDiagnostics(f).filter((d) => NO_SUCH_NAME.has(d.code));
      // a string that is no code is a message to a person
      if (!missing.length || (f !== script && program.getSyntacticDiagnostics(f).length)) continue;
      const sourceFile = program.getSourceFile(f);
      const names = missing.map((d) => nodeAt(sourceFile, d));
      const missingAt = new Set(names.map((n) => n.pos));
      for (const n of names) {
        if (n.text === ANYTHING) continue;
        const from = ownerOf(n);
        const type = from && checker.getTypeAtLocation(from);
        const owner = type ? checker.typeToString(type).slice(0, 80) : "window";
        const ofGame = !type || owner.startsWith("Window") ? n.text.startsWith("__") && !setBy(scriptTexts, n.text) : fromGame(type) && !has(type, n.text);
        if (!ofGame || otherNames(n).some((o) => !missingAt.has(o.pos))) continue;
        stray.push({ file: path.relative(REPO, script), line: above + lineOf(sourceFile, n.getStart()), name: n.text, owner });
      }
    }
    return stray;
  } finally {
    api.close();
  }
}
