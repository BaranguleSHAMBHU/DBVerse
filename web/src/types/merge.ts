import type { Change, Row } from './database';

export type MergeChoice = 'target' | 'source';
export interface MergeConflict {
  id: string;
  table: string;
  key: string;
  field: string | null;
  kind: string;
  base: Row | string | null;
  target: Row | string | null;
  source: Row | string | null;
}
export interface MergePreview {
  source: string;
  target: string;
  sourceHead: string;
  targetHead: string;
  base: string;
  token: string;
  conflicts: MergeConflict[];
  unresolved: string[];
  changes: Change[];
  readyToRecord: boolean;
}
export interface MergeResult {
  id: string;
  parentId: string;
  mergeParentId: string;
}
