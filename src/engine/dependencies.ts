import type { AnalyzedFile, SourceInput } from "../types/repository";
import { z } from "zod";

export type Ecosystem = "npm" | "pypi" | "cargo" | "go" | "composer" | "maven" | "unknown";

export type LicenseStatus =
  "allowed" | "review-unknown" | "review-compound" | "review-incompatible" | "review-disallowed";

export interface PackageRecord {
  id: string;
  name: string;
  ecosystem: Ecosystem;
  requested: string;
  version: string;
  license: string;
  licenseStatus: LicenseStatus;
  licenseNote?: string;
  direct: boolean;
  file: string;
  parent?: string;
  purl: string;
}

export interface Advisory {
  id: string;
  package: string;
  ecosystem?: Ecosystem;
  affectedVersions?: string[];
  affectedRange?: string;
  severity: "critical" | "high" | "medium" | "low";
  summary: string;
  fixedVersion?: string;
}

export interface AdvisoryMatch {
  advisory: Advisory;
  pkg: PackageRecord;
}

export interface DependencyInventory {
  packages: PackageRecord[];
  directCount: number;
  transitiveCount: number;
  reviewLicenses: PackageRecord[];
  ecosystems: Ecosystem[];
  advisoryMatches: AdvisoryMatch[];
}

const COPYLEFT = /^(?:GPL|AGPL|LGPL|SSPL|CPAL|EUPL|MPL|OSL|CC-BY-SA)/i;
const PERMISSIVE =
  /^(?:MIT|ISC|BSD-2-Clause|BSD-3-Clause|Apache-2\.0|Unlicense|0BSD|CC0-1\.0|BlueOak-1\.0\.0|Zlib|Python-2\.0)$/i;

export function classifyLicense(
  license: string,
  allowlist: string[],
): { status: LicenseStatus; note?: string } {
  const raw = license.trim();
  if (!raw || /^(?:unknown|unlicensed|custom|none|proprietary|see license)/i.test(raw)) {
    return {
      status: "review-unknown",
      note: "Unknown, missing, or proprietary license requires manual review.",
    };
  }
  if (/\b(?:AND|OR|WITH)\b|\(|\)/i.test(raw)) {
    return {
      status: "review-compound",
      note: "Compound SPDX expression requires manual review to verify compliance.",
    };
  }
  const allowed = allowlist.map((s) => s.trim()).filter(Boolean);
  if (allowed.length && !allowed.includes(raw)) {
    if (COPYLEFT.test(raw)) {
      return {
        status: "review-incompatible",
        note: "Strong/weak copyleft license outside allowlist may be incompatible with permissive or proprietary distribution.",
      };
    }
    return { status: "review-disallowed", note: "License is not in the configured allowlist." };
  }
  if (!allowed.length && COPYLEFT.test(raw)) {
    return {
      status: "review-incompatible",
      note: "Copyleft license should be reviewed for distribution compatibility.",
    };
  }
  if (!PERMISSIVE.test(raw) && !allowed.includes(raw)) {
    return { status: "review-unknown", note: "Unrecognized SPDX identifier; verify manually." };
  }
  return { status: "allowed" };
}

function makePurl(ecosystem: Ecosystem, name: string, version: string): string {
  const ver = version ? "@" + encodeURIComponent(version) : "";
  if (ecosystem === "npm")
    return `pkg:npm/${name.startsWith("@") ? name.replace("/", "%2F") : encodeURIComponent(name)}${ver}`;
  if (ecosystem === "pypi") return `pkg:pypi/${encodeURIComponent(name.toLowerCase())}${ver}`;
  if (ecosystem === "cargo") return `pkg:cargo/${encodeURIComponent(name)}${ver}`;
  if (ecosystem === "go") return `pkg:golang/${name}${ver}`;
  if (ecosystem === "composer") return `pkg:composer/${name}${ver}`;
  if (ecosystem === "maven") return `pkg:maven/${name}${ver}`;
  return `pkg:generic/${encodeURIComponent(name)}${ver}`;
}

function parseSemver(v: string): [number, number, number] | undefined {
  const m = v
    .trim()
    .replace(/^v/, "")
    .match(/^(\d+)\.(\d+)(?:\.(\d+))?/);
  if (!m) return undefined;
  return [Number(m[1]), Number(m[2]), Number(m[3] ?? 0)];
}

function compareSemver(a: [number, number, number], b: [number, number, number]): number {
  return a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
}

export function versionMatchesRange(version: string, range: string): boolean {
  if (!version || !range) return false;
  const v = parseSemver(version);
  if (!v) return version === range.trim();
  const clauses = range.split(/[\s,]+/).filter(Boolean);
  return clauses.every((clause) => {
    const m = clause.match(/^(<=|>=|<|>|==|=)?(.+)$/);
    if (!m) return false;
    const op = m[1] || "=";
    const target = parseSemver(m[2]!);
    if (!target) return false;
    const cmp = compareSemver(v, target);
    if (op === "<") return cmp < 0;
    if (op === "<=") return cmp <= 0;
    if (op === ">") return cmp > 0;
    if (op === ">=") return cmp >= 0;
    return cmp === 0;
  });
}

export const advisorySchema = z.object({
  id: z.string().min(1),
  package: z.string().min(1),
  ecosystem: z.enum(["npm", "pypi", "cargo", "go", "composer", "maven", "unknown"]).optional(),
  affectedVersions: z.array(z.string()).optional(),
  affectedRange: z.string().optional(),
  severity: z.enum(["critical", "high", "medium", "low"]).default("medium"),
  summary: z.string().min(1),
  fixedVersion: z.string().optional(),
});

export function parseOfflineAdvisories(raw: string): Advisory[] {
  const data: unknown = JSON.parse(raw);
  const list = Array.isArray(data)
    ? data
    : data &&
        typeof data === "object" &&
        "advisories" in data &&
        Array.isArray((data as { advisories: unknown }).advisories)
      ? (data as { advisories: unknown[] }).advisories
      : null;
  if (!list) throw new Error("Advisory JSON must be an array or { advisories: [...] }.");
  return list.map((item) => {
    const p = advisorySchema.parse(item);
    return {
      id: p.id,
      package: p.package,
      severity: p.severity,
      summary: p.summary,
      ...(p.ecosystem ? { ecosystem: p.ecosystem } : {}),
      ...(p.affectedVersions ? { affectedVersions: p.affectedVersions } : {}),
      ...(p.affectedRange ? { affectedRange: p.affectedRange } : {}),
      ...(p.fixedVersion ? { fixedVersion: p.fixedVersion } : {}),
    };
  });
}

export function matchAdvisories(
  packages: PackageRecord[],
  advisories: Advisory[],
): AdvisoryMatch[] {
  const matches: AdvisoryMatch[] = [];
  for (const pkg of packages) {
    for (const adv of advisories) {
      if (adv.ecosystem && adv.ecosystem !== pkg.ecosystem) continue;
      if (adv.package.toLowerCase() !== pkg.name.toLowerCase()) continue;
      const ver = pkg.version || pkg.requested.replace(/^[~^=><\s]+/, "");
      const exact = adv.affectedVersions?.includes(ver);
      const inRange = adv.affectedRange ? versionMatchesRange(ver, adv.affectedRange) : false;
      if (exact || inRange || (!adv.affectedVersions?.length && !adv.affectedRange)) {
        matches.push({ advisory: adv, pkg });
      }
    }
  }
  return matches;
}

export function buildDependencyInventory(
  files: AnalyzedFile[],
  inputs: SourceInput[],
  allowlist: string[] = ["MIT", "ISC", "Apache-2.0", "BSD-2-Clause", "BSD-3-Clause"],
  advisories: Advisory[] = [],
): DependencyInventory {
  const packages: PackageRecord[] = [];
  const directNpm = new Set<string>();
  const seen = new Set<string>();
  const add = (rec: Omit<PackageRecord, "id" | "licenseStatus" | "licenseNote" | "purl">) => {
    const id = `${rec.ecosystem}:${rec.name}@${rec.version || rec.requested}:${rec.file}`;
    if (seen.has(id)) return;
    seen.add(id);
    const lic = classifyLicense(rec.license, allowlist);
    packages.push({
      ...rec,
      id,
      licenseStatus: lic.status,
      ...(lic.note ? { licenseNote: lic.note } : {}),
      purl: makePurl(rec.ecosystem, rec.name, rec.version),
    });
  };

  for (let i = 0; i < inputs.length; i++) {
    const input = inputs[i]!;
    const f = files[i];
    if (!f) continue;
    const name = f.name.toLowerCase();
    const content = input.content;

    if (name === "package.json") {
      try {
        const pkg = JSON.parse(content) as Record<string, unknown>;
        for (const field of [
          "dependencies",
          "devDependencies",
          "peerDependencies",
          "optionalDependencies",
        ]) {
          const obj = pkg[field];
          if (!obj || typeof obj !== "object") continue;
          for (const [dep, req] of Object.entries(obj)) {
            directNpm.add(dep);
            add({
              name: dep,
              ecosystem: "npm",
              requested:
                typeof req === "string" && /^[\d~^xXv|*<>= .+-]{1,80}$/.test(req)
                  ? req
                  : typeof req === "string" && req.startsWith("workspace:")
                    ? "workspace"
                    : "custom",
              version: "",
              license: "",
              direct: true,
              file: f.path,
            });
          }
        }
      } catch {
        continue;
      }
    } else if (name === "package-lock.json") {
      try {
        const lock = JSON.parse(content) as {
          packages?: Record<
            string,
            {
              version?: string;
              license?: string;
              dev?: boolean;
              dependencies?: Record<string, string>;
            }
          >;
        };
        const rootDeps = lock.packages?.[""]?.dependencies ?? {};
        for (const d of Object.keys(rootDeps)) directNpm.add(d);
        for (const [key, entry] of Object.entries(lock.packages ?? {})) {
          if (!key.startsWith("node_modules/") || !entry || typeof entry !== "object") continue;
          const parts = key.split("node_modules/");
          const pkgName = parts.at(-1)!;
          if (!pkgName) continue;
          const isTransitive = parts.length > 2 || !directNpm.has(pkgName);
          const version = typeof entry.version === "string" ? entry.version : "";
          const license = typeof entry.license === "string" ? entry.license : "";
          // Update existing direct record if present
          const existing = packages.find(
            (p) => p.ecosystem === "npm" && p.name === pkgName && p.direct && !p.version,
          );
          if (existing && version) {
            existing.version = version;
            existing.license = license;
            existing.purl = makePurl("npm", pkgName, version);
            const cls = classifyLicense(license, allowlist);
            existing.licenseStatus = cls.status;
            if (cls.note) existing.licenseNote = cls.note;
            else delete existing.licenseNote;
          } else {
            add({
              name: pkgName,
              ecosystem: "npm",
              requested: version || "locked",
              version,
              license,
              direct: !isTransitive,
              file: f.path,
            });
          }
        }
      } catch {
        continue;
      }
    } else if (name === "yarn.lock") {
      let currentName = "";
      let currentReq = "";
      let version = "";
      for (const raw of content.split(/\r?\n/)) {
        const header = raw.match(/^"?(@?[^@\s"]+)@([^":,]+)/);
        if (header && !raw.startsWith(" ")) {
          currentName = header[1]!;
          currentReq = header[2]!;
          version = "";
        } else if (currentName && /^\s+version\s+"([^"]+)"/.test(raw)) {
          version = raw.match(/^\s+version\s+"([^"]+)"/)![1]!;
          add({
            name: currentName,
            ecosystem: "npm",
            requested: currentReq,
            version,
            license: "",
            direct: directNpm.has(currentName),
            file: f.path,
          });
          currentName = "";
        }
      }
    } else if (name === "requirements.txt") {
      for (const raw of content.split(/\r?\n/)) {
        const line = raw.split("#")[0]?.trim() ?? "";
        if (!line || line.startsWith("-")) continue;
        const m = line.match(
          /^([A-Za-z0-9_.-]+)(?:\[[^\]]+\])?\s*(==|>=|<=|~=|!=|>|<)?\s*([^\s;]+)?/,
        );
        if (m) {
          const ver = m[2] === "==" ? (m[3] ?? "") : "";
          add({
            name: m[1]!,
            ecosystem: "pypi",
            requested: m[2] && m[3] ? m[2] + m[3] : "*",
            version: ver,
            license: "",
            direct: true,
            file: f.path,
          });
        }
      }
    } else if (name === "pyproject.toml") {
      let inDeps = false;
      for (const raw of content.split(/\r?\n/)) {
        const line = raw.trim();
        if (/^\[/.test(line)) {
          inDeps = /^\[(?:project\.)?dependencies\]$|^\[tool\.poetry\.dependencies\]$/.test(line);
          continue;
        }
        if (!inDeps || !line || line.startsWith("#")) continue;
        const m = line.match(/^([A-Za-z0-9_.-]+)\s*=\s*["']([^"']+)["']/);
        if (m && m[1] !== "python") {
          add({
            name: m[1]!,
            ecosystem: "pypi",
            requested: m[2]!,
            version: m[2]!.replace(/^[~^=]+/, ""),
            license: "",
            direct: true,
            file: f.path,
          });
        }
      }
    } else if (name === "cargo.toml") {
      let inDeps = false;
      for (const raw of content.split(/\r?\n/)) {
        const line = raw.trim();
        if (/^\[/.test(line)) {
          inDeps = /^\[(?:dev-|build-)?dependencies\]$/.test(line);
          continue;
        }
        if (!inDeps || !line || line.startsWith("#")) continue;
        const m = line.match(
          /^([A-Za-z0-9_-]+)\s*=\s*(?:"([^"]+)"|\{[^}]*version\s*=\s*"([^"]+)")/,
        );
        if (m) {
          add({
            name: m[1]!,
            ecosystem: "cargo",
            requested: m[2] ?? m[3] ?? "*",
            version: "",
            license: "",
            direct: true,
            file: f.path,
          });
        }
      }
    } else if (name === "cargo.lock") {
      let pkgName = "";
      let ver = "";
      for (const raw of content.split(/\r?\n/)) {
        const line = raw.trim();
        if (line === "[[package]]") {
          pkgName = "";
          ver = "";
        } else if (line.startsWith("name = ")) {
          pkgName = line.match(/name = "([^"]+)"/)?.[1] ?? "";
        } else if (line.startsWith("version = ") && pkgName) {
          ver = line.match(/version = "([^"]+)"/)?.[1] ?? "";
          add({
            name: pkgName,
            ecosystem: "cargo",
            requested: ver,
            version: ver,
            license: "",
            direct: false,
            file: f.path,
          });
        }
      }
    } else if (name === "go.mod") {
      let inReq = false;
      for (const raw of content.split(/\r?\n/)) {
        const line = raw.split("//")[0]?.trim() ?? "";
        if (/^require\s*\(/.test(line)) {
          inReq = true;
          continue;
        }
        if (inReq && line.startsWith(")")) {
          inReq = false;
          continue;
        }
        const m = (inReq ? line : line.replace(/^require\s+/, "")).match(
          /^([^\s()]+)\s+(v[\d.][^\s]*)/,
        );
        if (m && (inReq || line.startsWith("require "))) {
          const indirect = /\/\/\s*indirect/.test(raw);
          add({
            name: m[1]!,
            ecosystem: "go",
            requested: m[2]!,
            version: m[2]!,
            license: "",
            direct: !indirect,
            file: f.path,
          });
        }
      }
    } else if (name === "composer.json") {
      try {
        const data = JSON.parse(content) as {
          require?: Record<string, string>;
          "require-dev"?: Record<string, string>;
        };
        for (const [dep, req] of Object.entries({ ...data.require, ...data["require-dev"] })) {
          if (dep === "php" || dep.startsWith("ext-")) continue;
          add({
            name: dep,
            ecosystem: "composer",
            requested: req,
            version: "",
            license: "",
            direct: true,
            file: f.path,
          });
        }
      } catch {
        continue;
      }
    } else if (name === "composer.lock") {
      try {
        const data = JSON.parse(content) as {
          packages?: { name?: string; version?: string; license?: string[] }[];
          "packages-dev"?: { name?: string; version?: string; license?: string[] }[];
        };
        for (const p of [...(data.packages ?? []), ...(data["packages-dev"] ?? [])]) {
          if (!p.name) continue;
          const license = Array.isArray(p.license) ? p.license.join(" OR ") : "";
          add({
            name: p.name,
            ecosystem: "composer",
            requested: p.version ?? "",
            version: p.version ?? "",
            license,
            direct: false,
            file: f.path,
          });
        }
      } catch {
        continue;
      }
    }
  }

  const ecosystems = [...new Set(packages.map((p) => p.ecosystem))];
  const reviewLicenses = packages.filter((p) => p.licenseStatus !== "allowed");
  const advisoryMatches = matchAdvisories(packages, advisories);

  return {
    packages,
    directCount: packages.filter((p) => p.direct).length,
    transitiveCount: packages.filter((p) => !p.direct).length,
    reviewLicenses,
    ecosystems,
    advisoryMatches,
  };
}

export function exportSPDX(
  projectName: string,
  analyzedAt: string,
  inventory: DependencyInventory,
) {
  const safeId = (s: string) => "SPDXRef-" + s.replace(/[^A-Za-z0-9.-]/g, "-").slice(0, 64);
  const packages = inventory.packages.map((p, idx) => ({
    SPDXID: `${safeId(p.name)}-${idx}`,
    name: p.name,
    versionInfo: p.version || p.requested || "NOASSERTION",
    downloadLocation: "NOASSERTION",
    filesAnalyzed: false,
    licenseConcluded: "NOASSERTION",
    licenseDeclared: p.license && p.licenseStatus !== "review-unknown" ? p.license : "NOASSERTION",
    externalRefs: [
      {
        referenceCategory: "PACKAGE-MANAGER",
        referenceType: "purl",
        referenceLocator: p.purl,
      },
    ],
    comment: p.licenseNote ?? (p.direct ? "Direct dependency" : "Transitive dependency"),
  }));
  return JSON.stringify(
    {
      spdxVersion: "SPDX-2.3",
      dataLicense: "CC0-1.0",
      SPDXID: "SPDXRef-DOCUMENT",
      name: projectName,
      documentNamespace: `urn:repolens:${safeId(projectName)}:${Date.parse(analyzedAt) || 0}`,
      creationInfo: {
        created: analyzedAt,
        creators: ["Tool: RepoLens"],
      },
      packages,
      relationships: packages.map((pkg) => ({
        spdxElementId: "SPDXRef-DOCUMENT",
        relationshipType: "DESCRIBES",
        relatedSpdxElement: pkg.SPDXID,
      })),
    },
    null,
    2,
  );
}

export function exportCycloneDX(
  projectName: string,
  analyzedAt: string,
  inventory: DependencyInventory,
) {
  return JSON.stringify(
    {
      bomFormat: "CycloneDX",
      specVersion: "1.5",
      version: 1,
      metadata: {
        timestamp: analyzedAt,
        tools: [{ vendor: "RepoLens", name: "RepoLens Local Analyzer", version: "1.0.0" }],
        component: {
          type: "application",
          name: projectName,
        },
      },
      components: inventory.packages.map((p) => ({
        type: "library",
        name: p.name,
        version: p.version || p.requested || "unknown",
        purl: p.purl,
        scope: p.direct ? "required" : "optional",
        ...(p.license
          ? {
              licenses: [
                p.licenseStatus === "review-compound" || p.licenseStatus === "review-unknown"
                  ? { expression: p.license }
                  : { license: { id: p.license } },
              ],
            }
          : {}),
        properties: [
          { name: "repolens:licenseStatus", value: p.licenseStatus },
          { name: "repolens:ecosystem", value: p.ecosystem },
          { name: "repolens:sourceFile", value: p.file },
        ],
      })),
      ...(inventory.advisoryMatches.length
        ? {
            vulnerabilities: inventory.advisoryMatches.map((m) => ({
              id: m.advisory.id,
              description: m.advisory.summary,
              ratings: [{ severity: m.advisory.severity }],
              affects: [{ ref: m.pkg.purl }],
              ...(m.advisory.fixedVersion
                ? { recommendation: `Upgrade to ${m.advisory.fixedVersion}` }
                : {}),
            })),
          }
        : {}),
    },
    null,
    2,
  );
}
