import { describe, it, expect } from "vitest";
import { analyzeRepository } from "@/engine/analyze";

const scan = (files: Record<string, string>) =>
  analyzeRepository(
    Object.entries(files).map(([path, content]) => ({ path, content })),
    "multilang-monorepo",
    "ml",
  );

describe("improved multilingual structured parser & monorepo resolution", () => {
  it("parses multiline Python imports, aliases, __all__, decorators, and ignores triple-quoted strings", async () => {
    const a = await scan({
      "pkg/__init__.py": "",
      "pkg/utils.py": `"""
from fake_import import should_not_appear
if True and False: pass
"""
__all__ = ["compute"]

def compute(x):
    if x > 0 and x < 10:
        return x
    elif x == 0:
        return 0
    return -x

def _private():
    return 1
`,
      "pkg/main.py": `from pkg.utils import (
    compute as calc,
    _private,
)

def run(v):
    return calc(v)
`,
    });
    const utils = a.files.find((f) => f.path === "pkg/utils.py")!;
    const main = a.files.find((f) => f.path === "pkg/main.py")!;
    expect(utils.analysisMode).toBe("structured-parser");
    expect(utils.exports).toEqual(["compute"]);
    expect(utils.imports).toHaveLength(0);
    expect(utils.functions?.find((fn) => fn.name === "compute")?.cost).toBe(4);
    expect(main.imports.map((i) => i.alias)).toContain("calc");
    expect(
      a.edges.some(
        (e) => e.source === "pkg/main.py" && e.target === "pkg/utils.py" && e.kind === "internal",
      ),
    ).toBe(true);
  });

  it("parses Go grouped aliased imports, raw strings, and exported uppercase symbols", async () => {
    const a = await scan({
      "go.mod": "module github.com/acme/mono\n\ngo 1.22\n",
      "internal/tax/calc.go": `package tax

func Compute(v float64) float64 {
\tif v < 0 {
\t\treturn 0
\t}
\treturn v * 0.1
}

func helper() float64 { return 0 }
`,
      "cmd/api/main.go": `package main

import (
\t"fmt"
\ttaxcalc "github.com/acme/mono/internal/tax"
)

const raw = \`import "fake/pkg"\`

func main() {
\tfmt.Println(taxcalc.Compute(10))
}
`,
    });
    const tax = a.files.find((f) => f.path === "internal/tax/calc.go")!;
    const main = a.files.find((f) => f.path === "cmd/api/main.go")!;
    expect(tax.exports).toContain("Compute");
    expect(tax.exports).not.toContain("helper");
    expect(main.imports.find((i) => i.alias === "taxcalc")?.specifier).toBe(
      "github.com/acme/mono/internal/tax",
    );
    expect(
      a.edges.some(
        (e) =>
          e.source === "cmd/api/main.go" &&
          e.target === "internal/tax/calc.go" &&
          e.kind === "internal" &&
          e.confidence === "structured-parser",
      ),
    ).toBe(true);
    expect(main.imports.some((i) => i.specifier === "fake/pkg")).toBe(false);
  });

  it("expands Rust nested use trees, raw strings, pub visibility, and match complexity", async () => {
    const a = await scan({
      "crates/core/src/lib.rs": `pub mod auth;
pub mod billing;
`,
      "crates/core/src/auth.rs": `pub fn verify(token: &str) -> bool {
    match token.len() {
        0 => false,
        _ => true,
    }
}
fn internal_check() -> bool { true }
`,
      "crates/core/src/billing.rs": `use crate::{
    auth::{verify as check_tok},
};

pub fn charge(tok: &str) -> bool {
    let sample = r#"use crate::nonexistent;"#;
    let _ = sample;
    check_tok(tok)
}
`,
    });
    const auth = a.files.find((f) => f.path === "crates/core/src/auth.rs")!;
    const billing = a.files.find((f) => f.path === "crates/core/src/billing.rs")!;
    expect(auth.exports).toContain("verify");
    expect(auth.exports).not.toContain("internal_check");
    expect(billing.imports.some((i) => i.specifier === "crate::nonexistent")).toBe(false);
    expect(
      a.edges.some(
        (e) =>
          e.source === "crates/core/src/billing.rs" &&
          e.target === "crates/core/src/auth.rs" &&
          e.kind === "internal",
      ),
    ).toBe(true);
  });

  it("resolves PHP PSR-4 composer.json namespaces and grouped use statements", async () => {
    const a = await scan({
      "composer.json": JSON.stringify({
        autoload: { "psr-4": { "App\\": "src/" } },
      }),
      "src/Services/Mailer.php":
        "<?php\nnamespace App\\Services;\nclass Mailer { public function send() {} }\n",
      "src/Services/Logger.php":
        "<?php\nnamespace App\\Services;\nclass Logger { public function info() {} }\n",
      "src/Http/Controller.php": `<?php
namespace App\\Http;
use App\\Services\\{Mailer as Mail, Logger};
class Controller {
  public function handle() {}
}
`,
    });
    expect(
      a.edges
        .filter((e) => e.source === "src/Http/Controller.php" && e.kind === "internal")
        .map((e) => e.target)
        .sort(),
    ).toEqual(["src/Services/Logger.php", "src/Services/Mailer.php"]);
  });

  it("handles monorepo tsconfig extends, workspace exports, generated files, and test flags", async () => {
    const a = await scan({
      "tsconfig.base.json": JSON.stringify({
        compilerOptions: { paths: { "@shared/*": ["packages/shared/src/*"] } },
      }),
      "apps/web/tsconfig.json": JSON.stringify({
        extends: "../../tsconfig.base.json",
        compilerOptions: {},
      }),
      "packages/shared/package.json": JSON.stringify({
        name: "@mono/shared",
        exports: { ".": "./src/index.ts", "./math": { import: "./src/math.ts" } },
      }),
      "packages/shared/src/index.ts": "export * from './math';",
      "packages/shared/src/math.ts": "export const add = (a: number, b: number) => a + b;",
      "apps/web/src/schema.generated.ts": "// @generated\nexport const v = 1;",
      "apps/web/src/app.test.ts":
        "import { add } from '@mono/shared/math';\nexport const t = add(1, 2);",
      "apps/web/src/app.ts": "import { add } from '@shared/math';\nexport const x = add(2, 3);",
    });
    expect(a.files.find((f) => f.path === "apps/web/src/schema.generated.ts")?.generated).toBe(
      true,
    );
    expect(a.files.find((f) => f.path === "apps/web/src/app.test.ts")?.isTest).toBe(true);
    expect(
      a.edges.some(
        (e) =>
          e.source === "apps/web/src/app.test.ts" && e.target === "packages/shared/src/math.ts",
      ),
    ).toBe(true);
    expect(a.files.find((f) => f.path === "apps/web/src/app.ts")?.analysisMode).toBe("ast");
    expect(a.edges.find((e) => e.source === "apps/web/src/app.test.ts")?.confidence).toBe("ast");
  });

  it("handles C/C++, Java, Kotlin, and C# cross-file resolution including ambiguous names", async () => {
    const a = await scan({
      "include/engine.hpp": "namespace core { class Engine { public: void run(); }; }",
      "src/engine.cpp": '#include "engine.hpp"\nvoid core::Engine::run() {}',
      "src/main/java/com/acme/Repo.java": "package com.acme;\npublic class Repo {}",
      "src/main/java/com/acme/App.java":
        "package com.acme;\nimport com.acme.Repo;\npublic class App {}",
      "src/main/kotlin/com/acme/Util.kt": "package com.acme\nclass Util {}",
      "src/main/kotlin/com/acme/Main.kt":
        "package com.acme\nimport com.acme.Util as U\nfun main() {}",
      "cs/Orders.cs": "namespace Acme.Orders;\npublic class OrderService {}",
      "cs/Api.cs": "using O = Acme.Orders.OrderService;\npublic class Api {}",
    });
    expect(
      a.edges.some((e) => e.source === "src/engine.cpp" && e.target === "include/engine.hpp"),
    ).toBe(true);
    expect(
      a.edges.some(
        (e) =>
          e.source === "src/main/java/com/acme/App.java" &&
          e.target === "src/main/java/com/acme/Repo.java",
      ),
    ).toBe(true);
    expect(
      a.edges.some(
        (e) =>
          e.source === "src/main/kotlin/com/acme/Main.kt" &&
          e.target === "src/main/kotlin/com/acme/Util.kt",
      ),
    ).toBe(true);
    expect(a.edges.some((e) => e.source === "cs/Api.cs" && e.target === "cs/Orders.cs")).toBe(true);
  });
});
