import type { AnalyzedFile, DependencyEdge, SourceInput } from "../types/repository";
import { indexEdges } from "./graph";
import { fingerprint } from "./fingerprint";

export type SecuritySeverity = "high" | "medium" | "low";
export type SecurityConfidence = "structural" | "heuristic";

export interface TaintStep {
  file: string;
  line: number;
  role: "source" | "propagation" | "sink";
  label: string;
}

export interface SecurityFinding {
  id: string;
  ruleId: string;
  category:
    | "secret"
    | "deserialization"
    | "injection"
    | "crypto"
    | "xss"
    | "ssrf"
    | "tls"
    | "prototype-pollution"
    | "path-traversal"
    | "auth";
  severity: SecuritySeverity;
  confidence: SecurityConfidence;
  needsReview: true;
  file: string;
  line: number;
  title: string;
  why: string;
  evidence: string;
  recommendation: string;
  taintPath?: TaintStep[];
}

export interface SecurityReport {
  findings: SecurityFinding[];
  summary: {
    total: number;
    high: number;
    medium: number;
    low: number;
    taintFlows: number;
  };
  disclaimer: string;
}

type RuleDef = {
  id: string;
  category: SecurityFinding["category"];
  severity: SecuritySeverity;
  confidence: SecurityConfidence;
  title: string;
  why: string;
  recommendation: string;
  pattern: RegExp;
  languages?: string[];
  redact?: boolean;
  skipTest?: boolean;
  filter?: (line: string, match: RegExpMatchArray, file: AnalyzedFile) => boolean;
};

const SECRET_PLACEHOLDER =
  /(?:example|placeholder|your[_-]|changeme|dummy|sample|fake|test[_-]?key|xxx+|process\.env|import\.meta\.env|getenv)/i;

const RULES: RuleDef[] = [
  {
    id: "RL-SEC-001",
    category: "secret",
    severity: "high",
    confidence: "heuristic",
    title: "Possible hardcoded AWS access key",
    why: "Matched the AKIA/ASIA access key identifier pattern in source text.",
    recommendation:
      "Move credentials to environment variables or a secret manager and rotate if exposed.",
    pattern: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/,
    redact: true,
    skipTest: true,
  },
  {
    id: "RL-SEC-002",
    category: "secret",
    severity: "high",
    confidence: "heuristic",
    title: "Possible hardcoded GitHub token",
    why: "Matched a GitHub personal/fine-grained token prefix pattern.",
    recommendation:
      "Revoke the token if real and inject credentials at runtime from a secret store.",
    pattern: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b|\bgithub_pat_[A-Za-z0-9_]{22,}\b/,
    redact: true,
    skipTest: true,
  },
  {
    id: "RL-SEC-003",
    category: "secret",
    severity: "high",
    confidence: "heuristic",
    title: "Possible hardcoded private key header",
    why: "Found a PEM private key block marker inside source content.",
    recommendation:
      "Remove private keys from source control and rotate compromised keys immediately.",
    pattern: /-----BEGIN (?:RSA |DSA |EC |OPENSSH )?PRIVATE KEY-----/,
    redact: true,
  },
  {
    id: "RL-SEC-004",
    category: "secret",
    severity: "medium",
    confidence: "heuristic",
    title: "Possible hardcoded secret literal",
    why: "A secret-like variable name is assigned a literal string of at least 12 characters.",
    recommendation:
      "Verify whether this is a real credential. If so, load it from a secure environment.",
    pattern:
      /\b(?:api[_-]?key|secret[_-]?key|auth[_-]?token|access[_-]?token|password|passwd|client[_-]?secret)\s*[:=]\s*["'`]([^"'`\s]{12,})["'`]/i,
    redact: true,
    skipTest: true,
    filter: (line, match) =>
      !SECRET_PLACEHOLDER.test(match[1] ?? "") && !SECRET_PLACEHOLDER.test(line),
  },
  {
    id: "RL-SEC-010",
    category: "deserialization",
    severity: "high",
    confidence: "structural",
    title: "Dynamic code execution via eval/Function",
    why: "eval() or new Function() executes strings as code, risking injection if input is untrusted.",
    recommendation:
      "Replace dynamic evaluation with structured parsing (e.g., JSON.parse) or explicit dispatch.",
    pattern: /\b(?:eval\s*\(|new\s+Function\s*\()/,
    languages: [
      "JavaScript",
      "JavaScript React",
      "TypeScript",
      "TypeScript React",
      "Python",
      "PHP",
    ],
  },
  {
    id: "RL-SEC-011",
    category: "deserialization",
    severity: "high",
    confidence: "structural",
    title: "Unsafe Python pickle deserialization",
    why: "pickle.loads/load can execute arbitrary code when fed untrusted bytes.",
    recommendation: "Use JSON or a restricted schema format for untrusted inputs.",
    pattern: /\b(?:pickle|cPickle)\.(?:loads?|Unpickler)\s*\(/,
    languages: ["Python"],
  },
  {
    id: "RL-SEC-012",
    category: "deserialization",
    severity: "medium",
    confidence: "heuristic",
    title: "YAML load without explicit SafeLoader",
    why: "PyYAML yaml.load() without SafeLoader can construct arbitrary Python objects.",
    recommendation: "Use yaml.safe_load() or pass Loader=yaml.SafeLoader explicitly.",
    pattern: /\byaml\.load\s*\(/,
    languages: ["Python"],
    filter: (line) => !/SafeLoader|safe_load/i.test(line),
  },
  {
    id: "RL-SEC-013",
    category: "deserialization",
    severity: "high",
    confidence: "heuristic",
    title: "Unsafe native object deserialization",
    why: "ObjectInputStream, unserialize(), or BinaryFormatter may instantiate arbitrary gadget classes.",
    recommendation: "Prefer strict JSON/protobuf schemas or allowlisted deserialization filters.",
    pattern: /\b(?:ObjectInputStream|BinaryFormatter|\bunserialize\s*\()/,
    languages: ["Java", "Kotlin", "C#", "PHP"],
  },
  {
    id: "RL-SEC-020",
    category: "injection",
    severity: "high",
    confidence: "heuristic",
    title: "Possible SQL injection via string interpolation",
    why: "A database query call concatenates or interpolates dynamic values directly into SQL text.",
    recommendation: "Use parameterized queries or prepared statements with bound parameters.",
    pattern:
      /\b(?:query|execute|exec|raw)\s*\(\s*(?:`[^`]*\b(?:SELECT|INSERT|UPDATE|DELETE)\b[^`]*\$\{|["'][^"']*\b(?:SELECT|INSERT|UPDATE|DELETE)\b[^"']*["']\s*\+)/i,
  },
  {
    id: "RL-SEC-021",
    category: "injection",
    severity: "high",
    confidence: "heuristic",
    title: "Possible command injection via shell execution",
    why: "A shell/command execution helper uses dynamic interpolation, concatenation, or shell=True.",
    recommendation:
      "Use argument arrays without a shell (e.g., execFile/spawn with shell: false) and validate inputs.",
    pattern:
      /\b(?:child_process\.)?(?:exec|execSync)\s*\(\s*(?:`[^`]*\$\{|[^,)]*\+)|\bsubprocess\.(?:run|Popen|call)\s*\([^)]*shell\s*=\s*True|\bos\.system\s*\(/,
  },
  {
    id: "RL-SEC-022",
    category: "xss",
    severity: "medium",
    confidence: "heuristic",
    title: "Raw HTML injection sink",
    why: "dangerouslySetInnerHTML, innerHTML, outerHTML, or document.write can introduce XSS if input is unescaped.",
    recommendation:
      "Render text nodes directly or sanitize HTML with a vetted sanitizer before insertion.",
    pattern: /\bdangerouslySetInnerHTML\b|\.(?:innerHTML|outerHTML)\s*=|\bdocument\.write\s*\(/,
    languages: ["JavaScript", "JavaScript React", "TypeScript", "TypeScript React", "HTML"],
  },
  {
    id: "RL-SEC-023",
    category: "path-traversal",
    severity: "medium",
    confidence: "heuristic",
    title: "Filesystem call with possible dynamic path",
    why: "A file read/write helper joins or accepts a request-like variable without visible containment check.",
    recommendation:
      "Resolve against a fixed base directory and verify the normalized path stays within it.",
    pattern:
      /\b(?:readFile|readFileSync|writeFile|writeFileSync|sendFile)\s*\([^)]*(?:req\.|request\.|params\.|query\.)/,
  },
  {
    id: "RL-SEC-030",
    category: "crypto",
    severity: "medium",
    confidence: "structural",
    title: "Weak cryptographic hash algorithm (MD5 or SHA-1)",
    why: "MD5 and SHA-1 are vulnerable to collision attacks and unsuitable for security integrity or passwords.",
    recommendation:
      "Use SHA-256/SHA-512 for integrity checks and Argon2/scrypt/bcrypt for passwords.",
    pattern:
      /\bcreateHash\s*\(\s*["'](?:md5|sha1)["']\)|\bhashlib\.(?:md5|sha1)\s*\(|\bMessageDigest\.getInstance\s*\(\s*["'](?:MD5|SHA-1)["']\)|\b(?:md5|sha1)\.New\s*\(/i,
  },
  {
    id: "RL-SEC-031",
    category: "crypto",
    severity: "high",
    confidence: "structural",
    title: "Weak cipher or ECB block mode",
    why: "DES, RC4, and ECB mode do not provide modern confidentiality guarantees.",
    recommendation:
      "Use AES-256-GCM or ChaCha20-Poly1305 with a unique random nonce per encryption.",
    pattern:
      /\bcreateCipheriv\s*\(\s*["'][^"']*(?:des|rc4|ecb)[^"']*["']|\bAES\/ECB\b|\bDES\/(?:ECB|CBC)\b/i,
  },
  {
    id: "RL-SEC-032",
    category: "crypto",
    severity: "low",
    confidence: "heuristic",
    title: "Math.random() used in security-named context",
    why: "Math.random() is not cryptographically secure and should not generate tokens, secrets, or IDs.",
    recommendation:
      "Use crypto.getRandomValues() or crypto.randomBytes() for security-sensitive values.",
    pattern:
      /\b(?:token|secret|nonce|salt|key|otp|session|password|csrf)\w*\s*[:=][^\n;]*\bMath\.random\s*\(/i,
  },
  {
    id: "RL-SEC-040",
    category: "tls",
    severity: "high",
    confidence: "structural",
    title: "TLS certificate verification disabled",
    why: "Disabling certificate verification exposes connections to interception.",
    recommendation: "Enable TLS verification and configure trusted CAs explicitly when needed.",
    pattern:
      /\brejectUnauthorized\s*:\s*false|\bNODE_TLS_REJECT_UNAUTHORIZED\s*=\s*["']?0|\bverify\s*=\s*False\b|\bInsecureSkipVerify\s*:\s*true/,
  },
  {
    id: "RL-SEC-041",
    category: "auth",
    severity: "high",
    confidence: "heuristic",
    title: "Possible weak JWT 'none' algorithm",
    why: "Allowing algorithm 'none' bypasses JWT signature verification.",
    recommendation:
      "Explicitly allowlist strong asymmetric or HMAC algorithms during verification.",
    pattern: /\balgorithms?\s*[:=]\s*\[?[^\]\n]*["']none["']/i,
  },
  {
    id: "RL-SEC-042",
    category: "prototype-pollution",
    severity: "medium",
    confidence: "heuristic",
    title: "Direct __proto__ assignment",
    why: "Assigning to __proto__ can lead to prototype pollution across objects.",
    recommendation:
      "Use Object.create(null) or Map for dynamic dictionaries and validate property keys.",
    pattern: /\[["']__proto__["']\]\s*=|\.__proto__\s*=/,
  },
  {
    id: "RL-SEC-043",
    category: "ssrf",
    severity: "medium",
    confidence: "heuristic",
    title: "Outbound HTTP request using request-derived URL",
    why: "Passing user-supplied URLs directly to HTTP clients can allow server-side request forgery.",
    recommendation: "Validate URL schemes, resolve hosts, and allowlist permitted destinations.",
    pattern:
      /\b(?:fetch|axios(?:\.(?:get|post|put|delete))?|requests\.(?:get|post)|http\.get)\s*\(\s*(?:req\.|request\.|params\.|query\.)/,
  },
];

const SOURCE_PATTERNS = [
  {
    label: "HTTP request input (req.query/params/body/headers)",
    re: /\b(?:req|request)\.(?:query|params|body|headers|url)(?:\.(\w+)|\[["'](\w+)["']\])?/,
  },
  {
    label: "URLSearchParams / window.location input",
    re: /\b(?:searchParams\.get|window\.location\.(?:search|hash|href))/,
  },
  { label: "CLI / environment input", re: /\b(?:process\.argv|sys\.argv|os\.Args)/ },
];

const SINK_PATTERNS = [
  {
    label: "SQL query sink",
    category: "injection" as const,
    severity: "high" as const,
    re: /\b(?:query|execute|exec|raw)\s*\(([^)]+)\)/i,
  },
  {
    label: "Shell command sink",
    category: "injection" as const,
    severity: "high" as const,
    re: /\b(?:exec|execSync|os\.system|subprocess\.(?:run|Popen))\s*\(([^)]+)\)/,
  },
  {
    label: "Dynamic code sink (eval/Function)",
    category: "deserialization" as const,
    severity: "high" as const,
    re: /\b(?:eval|Function)\s*\(([^)]+)\)/,
  },
  {
    label: "HTML/DOM sink",
    category: "xss" as const,
    severity: "medium" as const,
    re: /\b(?:dangerouslySetInnerHTML|innerHTML\s*=|outerHTML\s*=|document\.write\s*\()([^;\n]+)/,
  },
  {
    label: "HTTP fetch sink (SSRF)",
    category: "ssrf" as const,
    severity: "medium" as const,
    re: /\b(?:fetch|axios\.get|axios\.post|requests\.get)\s*\(([^,)]+)/,
  },
  {
    label: "Filesystem path sink",
    category: "path-traversal" as const,
    severity: "medium" as const,
    re: /\b(?:readFile|readFileSync|writeFile|writeFileSync|sendFile)\s*\(([^,)]+)/,
  },
];

function redactSnippet(line: string): string {
  return line
    .trim()
    .slice(0, 120)
    .replace(/\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g, "[REDACTED_AWS_KEY]")
    .replace(
      /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b|\bgithub_pat_[A-Za-z0-9_]{22,}\b/g,
      "[REDACTED_GH_TOKEN]",
    )
    .replace(/(["'`])([^"'`\s]{12,})(["'`])/g, "$1[REDACTED]$3");
}

function stableFindingId(ruleId: string, file: string, evidence: string) {
  return ruleId + ":" + fingerprint(file + "\n" + evidence.replace(/L\d+/g, ""));
}

export function scanSecurity(
  files: AnalyzedFile[],
  inputs: SourceInput[],
  edges: DependencyEdge[],
): SecurityReport {
  const findings: SecurityFinding[] = [];
  const fileByPath = new Map(files.map((f) => [f.path, f]));
  const inputByPath = new Map(inputs.map((i) => [i.path, i.content]));
  const { outgoing } = indexEdges(edges);
  const seenIds = new Set<string>();

  const push = (f: SecurityFinding) => {
    if (seenIds.has(f.id)) return;
    seenIds.add(f.id);
    findings.push(f);
  };

  // Track simple variable taint assignments per file for local + 1-hop cross-file taint tracing.
  const fileTaintedExports = new Map<
    string,
    { varName: string; line: number; sourceLabel: string }
  >();

  for (const input of inputs) {
    const file = fileByPath.get(input.path);
    if (!file || !file.fullyAnalyzed) continue;
    const lines = input.content.split(/\r?\n/);
    const tainted = new Map<string, { line: number; label: string }>();

    for (let idx = 0; idx < lines.length; idx++) {
      const raw = lines[idx]!;
      const trimmed = raw.trim();
      const lineNo = idx + 1;
      if (
        !trimmed ||
        trimmed.startsWith("//") ||
        (file.language === "Python" && trimmed.startsWith("#"))
      ) {
        continue;
      }

      // 1. Pattern rules
      for (const rule of RULES) {
        if (rule.languages && !rule.languages.includes(file.language)) continue;
        if (rule.skipTest && file.isTest) continue;
        const m = raw.match(rule.pattern);
        if (!m) continue;
        if (rule.filter && !rule.filter(raw, m, file)) continue;
        const evidence = rule.redact ? redactSnippet(raw) : trimmed.slice(0, 140);
        push({
          id: stableFindingId(rule.id, file.path, rule.title + ":" + evidence),
          ruleId: rule.id,
          category: rule.category,
          severity: rule.severity,
          confidence: rule.confidence,
          needsReview: true,
          file: file.path,
          line: lineNo,
          title: rule.title,
          why: rule.why,
          evidence,
          recommendation: rule.recommendation,
        });
      }

      // 2. Track local taint sources: const x = req.query.id
      const assign = raw.match(/^\s*(?:const|let|var)?\s*([a-zA-Z_]\w*)\s*=\s*(.+)$/);
      if (assign) {
        const varName = assign[1]!;
        const rhs = assign[2]!;
        let matchedSource: { line: number; label: string } | undefined;
        for (const src of SOURCE_PATTERNS) {
          if (src.re.test(rhs)) {
            matchedSource = { line: lineNo, label: src.label };
            break;
          }
        }
        if (!matchedSource) {
          for (const [prevVar, info] of tainted) {
            if (new RegExp("\\b" + prevVar + "\\b").test(rhs)) {
              matchedSource = {
                line: info.line,
                label: `Derived from '${prevVar}' (${info.label})`,
              };
              break;
            }
          }
        }
        if (matchedSource && tainted.size < 200) {
          tainted.set(varName, matchedSource);
          if (file.exports.includes(varName) || /^\s*export\s/.test(raw)) {
            fileTaintedExports.set(file.path + ":" + varName, {
              varName,
              line: lineNo,
              sourceLabel: matchedSource.label,
            });
          }
        }
      }

      // 3. Check sinks against tracked tainted variables
      for (const sink of SINK_PATTERNS) {
        const m = raw.match(sink.re);
        if (!m) continue;
        const argText = m[1] ?? "";
        for (const [varName, srcInfo] of tainted) {
          if (!new RegExp("\\b" + varName + "\\b").test(argText)) continue;
          const taintPath: TaintStep[] = [
            { file: file.path, line: srcInfo.line, role: "source", label: srcInfo.label },
          ];
          if (srcInfo.line !== lineNo) {
            taintPath.push({
              file: file.path,
              line: lineNo,
              role: "propagation",
              label: `Variable '${varName}' flows into call`,
            });
          }
          taintPath.push({ file: file.path, line: lineNo, role: "sink", label: sink.label });
          const ruleId = "RL-TAINT-" + sink.category.toUpperCase();
          push({
            id: stableFindingId(ruleId, file.path, varName + "->" + sink.label),
            ruleId,
            category: sink.category,
            severity: sink.severity,
            confidence: "heuristic",
            needsReview: true,
            file: file.path,
            line: lineNo,
            title: `Possible tainted data flow to ${sink.label}`,
            why: `Variable '${varName}' originates from an untrusted-style input and reaches a sensitive sink without a recognized sanitizer.`,
            evidence: trimmed.slice(0, 140),
            recommendation:
              "Validate, escape, or parameterize the value before passing it to this sink. Verify manually — static taint tracing is approximate.",
            taintPath,
          });
          break;
        }
      }
    }
  }

  // 4. Lightweight 1-hop cross-file taint check:
  // If file A calls an imported function in file B whose parameter flows into a sink,
  // and file A passes a request source directly into that call.
  for (const file of files) {
    if (!file.fullyAnalyzed) continue;
    const content = inputByPath.get(file.path);
    if (!content) continue;
    if (!SOURCE_PATTERNS.some((p) => p.re.test(content))) continue;
    const lines = content.split(/\r?\n/);
    for (const targetPath of outgoing.get(file.path) ?? []) {
      const targetContent = inputByPath.get(targetPath);
      const targetFile = fileByPath.get(targetPath);
      if (!targetContent || !targetFile) continue;
      for (const fn of targetFile.functions ?? []) {
        if (fn.name === "<module>") continue;
        // Find if target file contains a sink referencing the function's first parameter
        const fnDeclMatch = targetContent.match(
          new RegExp(`(?:function\\s+${fn.name}|${fn.name}\\s*=\\s*(?:async\\s*)?)\\(([^)]*)\\)`),
        );
        const param = fnDeclMatch?.[1]
          ?.split(",")[0]
          ?.trim()
          .split(/[:=\s]/)[0];
        if (!param || !/^[a-zA-Z_]\w*$/.test(param)) continue;
        const targetLines = targetContent.split(/\r?\n/);
        let sinkHit:
          | {
              line: number;
              label: string;
              category: SecurityFinding["category"];
              severity: SecuritySeverity;
            }
          | undefined;
        for (
          let k = Math.max(0, fn.line - 1);
          k < Math.min(targetLines.length, fn.line + 40);
          k++
        ) {
          const tLine = targetLines[k]!;
          for (const sink of SINK_PATTERNS) {
            const sm = tLine.match(sink.re);
            if (sm && new RegExp("\\b" + param + "\\b").test(sm[1] ?? "")) {
              sinkHit = {
                line: k + 1,
                label: sink.label,
                category: sink.category,
                severity: sink.severity,
              };
              break;
            }
          }
          if (sinkHit) break;
        }
        if (!sinkHit) continue;
        // Check if caller calls fn(req.query...)
        for (let idx = 0; idx < lines.length; idx++) {
          const raw = lines[idx]!;
          const call = raw.match(new RegExp(`\\b${fn.name}\\s*\\(([^)]+)\\)`));
          if (!call) continue;
          const matchedSrc = SOURCE_PATTERNS.find((s) => s.re.test(call[1] ?? ""));
          if (!matchedSrc) continue;
          const ruleId = "RL-XTAINT-" + sinkHit.category.toUpperCase();
          push({
            id: stableFindingId(ruleId, file.path, fn.name + "->" + targetPath),
            ruleId,
            category: sinkHit.category,
            severity: sinkHit.severity,
            confidence: "heuristic",
            needsReview: true,
            file: file.path,
            line: idx + 1,
            title: `Cross-file input flow to ${sinkHit.label} via ${fn.name}()`,
            why: `Request input is passed to ${fn.name}() imported from ${targetPath}, where parameter '${param}' reaches a sensitive sink.`,
            evidence: raw.trim().slice(0, 140),
            recommendation:
              "Add validation/sanitization at the boundary or inside the callee. Confirm reachability manually.",
            taintPath: [
              { file: file.path, line: idx + 1, role: "source", label: matchedSrc.label },
              {
                file: targetPath,
                line: fn.line,
                role: "propagation",
                label: `Parameter '${param}' in ${fn.name}()`,
              },
              { file: targetPath, line: sinkHit.line, role: "sink", label: sinkHit.label },
            ],
          });
          break;
        }
      }
    }
  }

  findings.sort((a, b) => {
    const rank = { high: 3, medium: 2, low: 1 };
    return rank[b.severity] - rank[a.severity] || a.file.localeCompare(b.file) || a.line - b.line;
  });

  return {
    findings,
    summary: {
      total: findings.length,
      high: findings.filter((f) => f.severity === "high").length,
      medium: findings.filter((f) => f.severity === "medium").length,
      low: findings.filter((f) => f.severity === "low").length,
      taintFlows: findings.filter((f) => !!f.taintPath?.length).length,
    },
    disclaimer:
      "Local static security checks and taint traces are heuristic indicators requiring manual review — not confirmed vulnerabilities.",
  };
}
