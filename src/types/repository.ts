export type SourceKind = "tsx" | "ts" | "jsx" | "js" | "css" | "json" | "other";

export type AnalysisMode = "ast" | "structured-parser" | "heuristic" | "metadata";

export interface SourceInput {
  path: string;
  content: string;
}

export interface SymbolInfo {
  name: string;
  kind: "function" | "class" | "interface" | "type" | "variable" | "enum" | "struct" | "trait";
  line: number;
  exported?: boolean;
}

export interface ImportInfo {
  specifier: string;
  line: number;
  type: "static" | "dynamic" | "require" | "type" | "re-export";
  names?: string[];
  alias?: string;
  resolvedPath?: string;
  confidence?: "ast" | "structured-parser" | "heuristic";
}

export interface CallDetail {
  name: string;
  qualifier?: string;
  line: number;
}

export interface FunctionMetrics {
  name: string;
  line: number;
  cost: number;
  calls: string[];
  callDetails?: CallDetail[];
  exported?: boolean;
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
  contentHash?: string;
  complexity?: number;
  functions?: FunctionMetrics[];
  namespace?: string;
  analysisMode?: AnalysisMode;
  generated?: boolean;
  isTest?: boolean;
  fullyAnalyzed: boolean;
  warnings: string[];
}

export interface DependencyEdge {
  source: string;
  target: string;
  specifier: string;
  line: number;
  kind: "internal" | "external" | "unresolved";
  confidence?: "ast" | "structured-parser" | "heuristic";
  names?: string[];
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
  security?: import("../engine/security").SecurityReport;
  inventory?: import("../engine/dependencies").DependencyInventory;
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
  boundaries?: import("../engine/boundaries").BoundaryRule[];
  history?: import("../engine/history").QualitySnapshot[];
  queries?: import("../services/graphQuery").SavedQuery[];
  testMap?: import("../engine/testMap").TestMapSummary;
  sarif?: import("../engine/sarif").SarifImportResult;
  advisories?: import("../engine/dependencies").Advisory[];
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
