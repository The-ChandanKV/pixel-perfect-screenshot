export type SourceKind = "tsx" | "ts" | "jsx" | "js" | "css" | "json" | "other";

export interface SourceInput {
  path: string;
  content: string;
}

export interface SymbolInfo {
  name: string;
  kind: "function" | "class" | "interface" | "type" | "variable" | "enum";
  line: number;
}

export interface ImportInfo {
  specifier: string;
  line: number;
  type: "static" | "dynamic" | "require" | "type" | "re-export";
  names?: string[];
  resolvedPath?: string;
}

export interface AnalyzedFile {
  path: string;
  name: string;
  directory: string;
  extension: string;
  language: string;
  kind: SourceKind;
  lines: number;
  bytes: number;
  imports: ImportInfo[];
  exports: string[];
  exportLines: Record<string, number>;
  symbols: SymbolInfo[];
  fingerprint?: string;
  complexity?: number;
  functions?: { name: string; line: number; cost: number; calls: string[] }[];
  namespace?: string;
  fullyAnalyzed: boolean;
  warnings: string[];
}

export interface DependencyEdge {
  source: string;
  target: string;
  specifier: string;
  line: number;
  kind: "internal" | "external" | "unresolved";
}

export interface AnalysisIssue {
  id: string;
  category: "circular" | "coupling" | "large" | "isolated" | "unresolved" | "package" | "export";
  recommendation: string;
  severity: "high" | "medium" | "low";
  file: string;
  title: string;
  explanation: string;
  evidence: string;
}

export interface RepositoryAnalysis {
  id: string;
  name: string;
  analyzedAt: string;
  files: AnalyzedFile[];
  edges: DependencyEdge[];
  circularGroups: string[][];
  externalPackages: string[];
  packageDependencies: string[];
  issues: AnalysisIssue[];
  warnings: string[];
  detail?: import("../engine/quality").Details;
  metrics: {
    totalFiles: number;
    sourceFiles: number;
    lines: number;
    internalDependencies: number;
    externalDependencies: number;
    unresolvedImports: number;
    functions: number;
    classes: number;
    languages: Array<{ language: string; files: number; lines: number }>;
    largestFiles: Array<{ path: string; lines: number }>;
    mostConnected: Array<{ path: string; incoming: number; outgoing: number; total: number }>;
    folders: Array<{ path: string; files: number }>;
  };
}

export interface AnalysisProgress {
  stage: string;
  progress: number;
  processed: number;
  total: number;
  detail: string;
  warnings?: number;
}

export interface StoredProject {
  id: string;
  name: string;
  analyzedAt: string;
  analysis: RepositoryAnalysis;
  github?: { slug: string; ref: string; private?: boolean };
  rules?: import("../engine/quality").Rules;
  notes?: Record<string, string>;
  views?: {
    name: string;
    path: string;
    input: string;
    dir: string;
    lang: string;
    depth: number;
    mode: string;
    cycles: boolean;
    external: boolean;
    isolated: boolean;
    grouped: boolean;
    direction: "LR" | "TB";
    positions: StoredProject["positions"];
  }[];
  sourceFiles?: SourceInput[];
  bookmarks: string[];
  positions: Record<string, { x: number; y: number }>;
}
