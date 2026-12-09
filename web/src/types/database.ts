export type Row = Record<string, string | null>;

export interface Column {
  name: string;
  type: string;
  nullable: boolean;
  default: string | null;
}

export interface Table {
  name: string;
  columns: Column[];
  primaryKey: string[];
  constraints: string[];
  rows: Row[];
}

export type ChangeKind = 'INSERT' | 'UPDATE' | 'DELETE' | 'SCHEMA';

export interface Change {
  kind: ChangeKind;
  table: string;
  key: string;
  before: unknown;
  after: unknown;
  fields: string[];
}

export interface Commit {
  id: string;
  parent_id: string | null;
  merge_parent_id?: string | null;
  message: string;
  author: string;
  created_at: string;
  summary: Record<string, number>;
}

export interface Branch {
  name: string;
  database_name: string;
  head_id: string | null;
  created_at: string;
}

export interface Integrity {
  checked: number;
  valid: boolean;
  failures: string[];
}

export interface Workspace {
  branch: string;
  branches: Branch[];
  branchEnabled: boolean;
  dirty: boolean;
  versions: Commit[];

  project: {
    name: string;
    host: string;
    schema: string;
  };

  snapshot: {
    tables: Table[];
  };

  commits: Commit[];
  changes: Change[];
  baseline: boolean;
}
