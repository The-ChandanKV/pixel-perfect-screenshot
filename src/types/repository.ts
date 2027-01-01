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
  type: "static" | "dynamic";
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
  symbols: SymbolInfo[];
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
  category: "circular" | "coupling" | "large" | "isolated" | "unresolved";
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
}

export interface StoredProject {
  id: string;
  name: string;
  analyzedAt: string;
  analysis: RepositoryAnalysis;
  sourceFiles?: SourceInput[];
}
