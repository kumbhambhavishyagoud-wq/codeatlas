export interface SourceFile {
  path: string;
  content: string;
}

export type Severity = 'error' | 'warning' | 'smell';

export type Category =
  | 'frontend'
  | 'backend'
  | 'database'
  | 'auth'
  | 'ai'
  | 'payments'
  | 'email'
  | 'realtime'
  | 'styling'
  | 'testing'
  | 'tooling'
  | 'library';

export type Tone = 'cyan' | 'violet' | 'green' | 'amber' | 'rose' | 'slate';

export interface LanguageStat {
  name: string;
  files: number;
  lines: number;
  color: string;
}

export interface LibraryHit {
  name: string;
  category: Category;
  evidence: string;
}

export interface RuntimeInfo {
  icon: string;
  label: string;
  value: string;
  tone: Tone;
}

export type NodeKind = 'entry' | 'client' | 'server' | 'data' | 'external';

export interface ArchNode {
  id: string;
  label: string;
  kind: NodeKind;
  detail: string;
  files: string[];
}

export interface ArchEdge {
  from: string;
  to: string;
  label: string;
}

export interface Issue {
  id: string;
  rule: string;
  severity: Severity;
  title: string;
  path: string;
  line: number;
  snippet: string;
  why: string;
  fix: string;
  patch?: { text: string };
}

export interface Analysis {
  files: number;
  lines: number;
  languages: LanguageStat[];
  libraries: LibraryHit[];
  runtime: RuntimeInfo[];
  nodes: ArchNode[];
  edges: ArchEdge[];
  issues: Issue[];
  entryPoints: string[];
}
