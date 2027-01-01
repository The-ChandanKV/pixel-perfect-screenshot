import { parseArgs } from "node:util";
import { writeFile, readFile } from "node:fs/promises";
import { analyzeFolder } from "./local";
import { htmlReport } from "../src/engine/publication";
import { documentation } from "../src/engine/assistant";
import { standard, evaluate } from "../src/engine/quality";
import { z } from "zod";
async function main() {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      format: { type: "string", default: "text" },
      out: { type: "string" },
      rules: { type: "string" },
      "min-score": { type: "string", default: "0" },
      help: { type: "boolean" },
    },
  });
  if (values.help) {
    console.log(
      "bun run analyze [folder] [--format text|json|html|markdown] [--out new-file] [--rules rules.json] [--min-score 0..100]",
    );
    return;
  }
  const threshold = z.coerce.number().int().min(0).max(100).parse(values["min-score"]);
  const format = z.enum(["text", "html", "json", "markdown"]).parse(values.format);
  if (positionals.length > 1) throw Error("Choose one directory.");
  const custom = values.rules
    ? z
        .object({
          complexity: z.number().int().positive(),
          lines: z.number().int().positive(),
          entries: z.string(),
          licenses: z.string(),
          boundary: z.string().max(2000),
        })
        .partial()
        .strict()
        .parse(JSON.parse(await readFile(values.rules, "utf8")))
    : {};
  const rules = Object.assign({ ...standard }, custom);
  const a = await analyzeFolder(positionals[0] ?? ".");
  const q = evaluate(a, rules);
  const text =
    format === "json"
      ? JSON.stringify({ analysis: a, quality: q }, null, 2)
      : format === "html"
        ? htmlReport(a, rules)
        : format === "markdown"
          ? documentation(a)
          : [
              "RepoLens · " + a.name,
              "Health " +
                q.score +
                "/100 · " +
                a.files.length +
                " files · " +
                a.metrics.internalDependencies +
                " links · " +
                q.issues.length +
                " findings",
              ...q.issues
                .slice(0, 30)
                .map((i) => i.file + " L" + i.line + " · " + i.category + " · " + i.message),
              ...a.warnings,
            ].join("\n");
  if (values.out) await writeFile(values.out, text, { flag: "wx" });
  else process.stdout.write(text + "\n");
  if (q.score < threshold) {
    console.error("Health below " + threshold);
    process.exitCode = 2;
  }
}
main().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
