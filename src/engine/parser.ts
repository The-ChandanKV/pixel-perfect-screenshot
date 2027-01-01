import ts from "typescript";
import { parseOther } from "./languages";
import { fingerprint } from "./fingerprint";
import type { SourceInput, AnalyzedFile, SymbolInfo, ImportInfo } from "../types/repository";
import { detectLanguage, normalizePath, shouldIgnore } from "./scanner";

function parseScript(file: AnalyzedFile, text: string) {
  const kind =
    file.kind === "js"
      ? ts.ScriptKind.JS
      : file.kind === "jsx"
        ? ts.ScriptKind.JSX
        : file.kind === "tsx"
          ? ts.ScriptKind.TSX
          : ts.ScriptKind.TS;
  const source = ts.createSourceFile(file.path, text, ts.ScriptTarget.Latest, false, kind);
  const line = (node: ts.Node) =>
    source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
  const diagnostics = (source as ts.SourceFile & { parseDiagnostics?: readonly ts.Diagnostic[] })
    .parseDiagnostics;
  if (diagnostics?.length)
    file.warnings.push(`${diagnostics.length} syntax errors. Analysis may be incomplete.`);
  const exported = (name: string, node: ts.Node) => {
    file.exportLines[name] = line(node);
  };
  const symbol = (name: string, kind: SymbolInfo["kind"], node: ts.Node) => {
    file.symbols.push({ name, kind, line: line(node) });
  };
  const initializerKind = (value: ts.Expression | undefined) =>
    value && (ts.isArrowFunction(value) || ts.isFunctionExpression(value))
      ? "function"
      : value && ts.isClassExpression(value)
        ? "class"
        : "variable";
  for (const node of source.statements) {
    const modifiers = ts.canHaveModifiers(node) ? ts.getModifiers(node) : undefined;
    const def = modifiers?.some((m) => m.kind === ts.SyntaxKind.DefaultKeyword);
    const add = (name: string, kind: SymbolInfo["kind"], at: ts.Node = node) => {
      symbol(name, kind, at);
      if (modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword))
        exported(def ? "default" : name, at);
    };
    if (ts.isFunctionDeclaration(node)) add(node.name?.text ?? "default", "function");
    else if (ts.isClassDeclaration(node)) add(node.name?.text ?? "default", "class");
    else if (ts.isInterfaceDeclaration(node)) add(node.name.text, "interface");
    else if (ts.isEnumDeclaration(node)) add(node.name.text, "enum");
    else if (ts.isTypeAliasDeclaration(node)) add(node.name.text, "type");
    else if (ts.isVariableStatement(node)) {
      for (const d of node.declarationList.declarations)
        if (ts.isIdentifier(d.name)) add(d.name.text, initializerKind(d.initializer), d);
    } else if (ts.isExportDeclaration(node)) {
      const c = node.exportClause;
      if (c && ts.isNamedExports(c)) for (const item of c.elements) exported(item.name.text, item);
      else exported(c?.name.text ?? "*", node);
    } else if (ts.isExportAssignment(node)) {
      exported("default", node);
      const k = initializerKind(node.expression);
      if (k !== "variable") symbol("default", k, node);
    } else if (
      ts.isExpressionStatement(node) &&
      ts.isBinaryExpression(node.expression) &&
      node.expression.operatorToken.kind === ts.SyntaxKind.EqualsToken
    ) {
      const match = /^(?:module\.exports|exports)(?:\.(\w+))?$/.exec(
        node.expression.left.getText(source),
      );
      if (match) {
        exported(match[1] ?? "default", node);
        symbol(match[1] ?? "default", initializerKind(node.expression.right), node);
      }
    }
  }
  file.exports = Object.keys(file.exportLines);
  const functions = (file.functions = [
    { name: "<module>", line: 1, cost: 1, calls: [] as string[] },
  ]);
  let current = functions[0]!;
  function visit(node: ts.Node, parent?: ts.Node) {
    const previous = current;
    if (ts.isFunctionLike(node) && "body" in node && node.body) {
      const name =
        (node.name && ts.isIdentifier(node.name) ? node.name.text : undefined) ??
        (parent && ts.isVariableDeclaration(parent) && ts.isIdentifier(parent.name)
          ? parent.name.text
          : parent && ts.isExportAssignment(parent)
            ? "default"
            : undefined);
      if (name) {
        current = { name, line: line(node), cost: 1, calls: [] };
        functions.push(current);
      }
    }
    if (
      ts.isIfStatement(node) ||
      ts.isForStatement(node) ||
      ts.isForInStatement(node) ||
      ts.isForOfStatement(node) ||
      ts.isWhileStatement(node) ||
      ts.isDoStatement(node) ||
      ts.isCaseClause(node) ||
      ts.isCatchClause(node) ||
      ts.isConditionalExpression(node) ||
      (ts.isBinaryExpression(node) &&
        [
          ts.SyntaxKind.AmpersandAmpersandToken,
          ts.SyntaxKind.BarBarToken,
          ts.SyntaxKind.QuestionQuestionToken,
        ].includes(node.operatorToken.kind))
    )
      current.cost++;
    const callee =
      ts.isCallExpression(node) || ts.isNewExpression(node)
        ? node.expression
        : ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)
          ? node.tagName
          : null;
    if (callee && (ts.isIdentifier(callee) || ts.isPropertyAccessExpression(callee))) {
      const name = ts.isIdentifier(callee) ? callee.text : callee.name.text;
      if (current.calls.length < 500 && !current.calls.includes(name)) current.calls.push(name);
    }
    const record = (s: ts.Node | undefined, type: ImportInfo["type"], names = ["*"]) => {
      if (s && ts.isStringLiteralLike(s))
        file.imports.push({ specifier: s.text, type, line: line(node), names });
    };
    if (ts.isImportDeclaration(node)) {
      const clause = node.importClause,
        b = clause?.namedBindings;
      const names = clause?.name ? ["default"] : [];
      if (b && ts.isNamedImports(b))
        names.push(...b.elements.map((e) => (e.propertyName ?? e.name).text));
      else if (b) names.push("*");
      record(
        node.moduleSpecifier,
        clause?.isTypeOnly ||
          (!clause?.name &&
            b &&
            ts.isNamedImports(b) &&
            b.elements.length &&
            b.elements.every((e) => e.isTypeOnly))
          ? "type"
          : "static",
        names,
      );
    } else if (ts.isExportDeclaration(node))
      record(
        node.moduleSpecifier,
        node.isTypeOnly ? "type" : "re-export",
        node.exportClause && ts.isNamedExports(node.exportClause)
          ? node.exportClause.elements.map((e) => (e.propertyName ?? e.name).text)
          : ["*"],
      );
    else if (
      ts.isImportEqualsDeclaration(node) &&
      ts.isExternalModuleReference(node.moduleReference)
    )
      record(node.moduleReference.expression, "require");
    else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument))
      record(node.argument.literal, "type");
    else if (ts.isCallExpression(node)) {
      if (node.expression.kind === ts.SyntaxKind.ImportKeyword)
        record(node.arguments[0], "dynamic");
      else if (ts.isIdentifier(node.expression) && node.expression.text === "require")
        record(node.arguments[0], "require");
    }
    ts.forEachChild(node, (child) => visit(child, node));
    current = previous;
  }
  visit(source);
  file.complexity = functions.reduce((max, f) => Math.max(f.cost, max), 1);
}

export function parseFile(input: SourceInput): AnalyzedFile | undefined {
  const path = normalizePath(input.path);
  if (!path || shouldIgnore(path) || input.content.includes("\0")) return undefined;
  const extension = path.split(".").at(-1)?.toLowerCase() ?? "";
  const format = detectLanguage(path);
  if (!format) return undefined;
  const name = path.split("/").at(-1) ?? path;
  const directory = path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : ".";
  const lines = input.content.length === 0 ? 0 : input.content.split(/\r\n|\n|\r/).length;
  const base: AnalyzedFile = {
    path,
    name,
    directory,
    extension,
    language: format.language,
    kind: format.kind,
    lines,
    bytes: new TextEncoder().encode(input.content).length,
    imports: [],
    exports: [],
    exportLines: Object.create(null),
    symbols: [],
    fullyAnalyzed: format.parse,
    fingerprint: fingerprint(input.content),
    warnings: [],
  };
  if (!format.parse) {
    parseOther(base, input.content);
    return base;
  }

  try {
    parseScript(base, input.content);
  } catch {
    base.fullyAnalyzed = false;
    base.warnings.push("Parsing failed. Metadata only.");
  }
  return base;
}
